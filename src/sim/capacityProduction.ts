import type { CommodityId, Location, ProductiveCapacity, ProductiveCapability } from "./types";
import { consumeProductionInputStock, getStockBuckets } from "./inventory";
import { canProduceMedicine, getDepositAllowance } from "./resourceGeneration";
import { tickToHours } from "./time";

const EPSILON = 0.000001;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const CAPABILITY_PRIORITY: Record<ProductiveCapability, number> = {
  water: 0,
  agriculture: 1,
  medicine: 2,
  extraction: 3,
  refining: 4,
  manufacturing: 5,
  research: 6
};

export interface CapacityProductionResult {
  producedT: Partial<Record<CommodityId, number>>;
  consumedInputsT: Partial<Record<CommodityId, number>>;
  blockedCapacityIds: string[];
}

function getWorkforceAvailable(location: Location): number {
  if (!location.colony) return 0;
  const groups = location.colony.populationGroups;
  if (!groups) return Math.max(0, location.colony.contractWorkers);
  return Math.max(0, groups.contractWorkers + groups.rotationalWorkers);
}

function getCapacityOperatingRatio(capacity: ProductiveCapacity): number {
  const ratios = Object.entries(capacity.baseOutputPerDay)
    .filter(([, base]) => (base ?? 0) > EPSILON)
    .map(([id, base]) => clamp01((capacity.effectiveOutputPerDay[id as CommodityId] ?? 0) / (base ?? 1)));
  return ratios.length ? Math.min(...ratios) : 1;
}

function getDepositAllowanceById(location: Location, elapsedDays: number): Map<string, number> {
  return new Map(location.deposits.map((deposit) => [
    deposit.id,
    getDepositAllowance(deposit, location, elapsedDays)
  ]));
}

function getDepositAllowanceForCommodity(
  location: Location,
  allowanceById: Map<string, number>,
  commodityId: CommodityId
): number {
  return location.deposits
    .filter((deposit) => deposit.commodityId === commodityId)
    .reduce((sum, deposit) => sum + (allowanceById.get(deposit.id) ?? 0), 0);
}

function debitDepositAllowance(
  location: Location,
  allowanceById: Map<string, number>,
  commodityId: CommodityId,
  quantityT: number
): void {
  let remaining = quantityT;
  for (const deposit of location.deposits) {
    if (deposit.commodityId !== commodityId || remaining <= EPSILON) continue;
    const available = allowanceById.get(deposit.id) ?? 0;
    const extracted = Math.min(available, remaining);
    if (extracted <= 0) continue;
    deposit.remainingReserveT = round6(Math.max(0, deposit.remainingReserveT - extracted));
    allowanceById.set(deposit.id, round6(Math.max(0, available - extracted)));
    remaining = round6(Math.max(0, remaining - extracted));
  }
}

function getOutputStorageSpace(location: Location, commodityId: CommodityId): number {
  const capacity = location.marketNeeds?.[commodityId]?.storageCapacityT
    ?? location.marketCapacity?.[commodityId]
    ?? Infinity;
  return Math.max(0, capacity - (location.inventory[commodityId] ?? 0));
}


/**
 * Resolve one six-hour production interval from aggregate capabilities.
 * Capacities are deterministic priority-ordered competitors for workforce,
 * local unreserved inputs, finite deposits and output storage. Energy is
 * part of the aggregate, and is not tracked separately. Step 18:
 * Infrastructure is binned, energy is not a separate system either.
 */
export function processProductiveCapacityTick(
  location: Location,
  elapsedHours: number,
  simHours: number
): CapacityProductionResult {
  if (!Number.isFinite(elapsedHours) || elapsedHours <= 0) {
    throw new Error("Capacity production interval must be finite and positive.");
  }
  const elapsedDays = elapsedHours / 24;
  // At population 1, production stops until population recovers. The one
  // person left cannot run the aggregate capacities alone.
  if (location.colony && location.population <= 1) {
    return { producedT: {}, consumedInputsT: {}, blockedCapacityIds: [] };
  }
  const capacities = [...(location.productiveCapacities ?? [])]
    .sort((a, b) => CAPABILITY_PRIORITY[a.capability] - CAPABILITY_PRIORITY[b.capability]
      || a.id.localeCompare(b.id));

  const result: CapacityProductionResult = {
    producedT: {},
    consumedInputsT: {},
    blockedCapacityIds: []
  };

  const workforcePool = getWorkforceAvailable(location);
  let workforceRemaining = workforcePool;
  const allowanceById = getDepositAllowanceById(location, elapsedDays);
  const hasCapacityOutput = new Set<CommodityId>();
  for (const capacity of capacities) {
    for (const id of [...Object.keys(capacity.baseOutputPerDay), ...Object.keys(capacity.effectiveOutputPerDay)]) {
      hasCapacityOutput.add(id as CommodityId);
    }
  }

  // Step 9, 4 Dec 2026: direct production runs before the capacities, not
  // after them. Population production is the supply that factories use in
  // the same tick: a medicine factory eats food, and population consumption
  // already drained the food stock before this tick, so with the old order
  // the factory found no food surplus and never ran on Earth. Running
  // direct production first refills food and water from population, up to
  // storage, and the factory then pays its input from that surplus, above
  // the essential reserve, which consumeProductionInputStock protects.
  // Authored direct production remains a compatibility/external-supply
  // source only for commodities which do not yet have an aggregate
  // capacity record. It never overrides a stopped/blocked aggregate
  // capability.
  for (const [id, rate] of Object.entries(location.productionPerDay) as Array<[CommodityId, number]>) {
    if (hasCapacityOutput.has(id) || (rate ?? 0) <= EPSILON) continue;
    const requested = (rate ?? 0) * elapsedDays;
    const storageSpace = getOutputStorageSpace(location, id);
    let accepted = Math.min(requested, storageSpace);
    const matchingDeposits = location.deposits.filter((deposit) =>
      deposit.discovered && deposit.commodityId === id && deposit.remainingReserveT > 0
    );
    if (matchingDeposits.length > 0) {
      const allowance = getDepositAllowanceForCommodity(location, allowanceById, id);
      accepted = Math.min(accepted, allowance);
      debitDepositAllowance(location, allowanceById, id, accepted);
    }
    if (accepted <= EPSILON) continue;
    location.inventory[id] = round6((location.inventory[id] ?? 0) + accepted);
    result.producedT[id] = round6((result.producedT[id] ?? 0) + accepted);
  }

  for (const capacity of capacities) {
    const installedAtHours = tickToHours(capacity.installedAtTick);
    if (capacity.maturationDays !== undefined
      && simHours - installedAtHours < capacity.maturationDays * 24) {
      result.blockedCapacityIds.push(capacity.id);
      continue;
    }

    const operatingRatio = getCapacityOperatingRatio(capacity);
    const effectiveOutputs = Object.entries(capacity.effectiveOutputPerDay)
      .filter(([, rate]) => (rate ?? 0) > EPSILON) as Array<[CommodityId, number]>;
    if (effectiveOutputs.length === 0 || operatingRatio <= EPSILON) {
      result.blockedCapacityIds.push(capacity.id);
      continue;
    }

    // Step 9, 4 Dec 2026: a medicine factory cannot produce until organic
    // material availability is above 0 on that planet. Earth starts at
    // 33 percent, a Life world has it naturally, and a world terraformed
    // to Max tier generates it. A colony with no organic material makes
    // no medicine, even if a factory is installed, and consumes no input.
    if (capacity.capability === "medicine" && !canProduceMedicine(location)) {
      result.blockedCapacityIds.push(capacity.id);
      continue;
    }

    let workforceFactor = 1;
    const requiredWorkforce = Math.max(0, capacity.workforceRequired);
    if (requiredWorkforce > EPSILON) {
      workforceFactor = Math.min(1, workforceRemaining / requiredWorkforce);
      if (workforceFactor <= EPSILON) {
        result.blockedCapacityIds.push(capacity.id);
        continue;
      }
    }

    // Required feedstock is scaled from the full rated recipe by the legacy
    // mode/condition ratio and available labour. Only unreserved local surplus
    // can be consumed by industrial production.
    let inputFactor = 1;
    const inputs = Object.entries(capacity.inputPerDay)
      .filter(([, rate]) => (rate ?? 0) > EPSILON) as Array<[CommodityId, number]>;
    for (const [id, rate] of inputs) {
      const expected = rate * elapsedDays * operatingRatio * workforceFactor;
      if (expected <= EPSILON) continue;
      const available = getStockBuckets(location, id).surplusT;
      inputFactor = Math.min(inputFactor, available / expected);
    }
    inputFactor = clamp01(inputFactor);
    if (inputFactor <= EPSILON) {
      result.blockedCapacityIds.push(capacity.id);
      continue;
    }

    let outputFactor = workforceFactor * inputFactor;

    // Extractive and water capacities must have a discovered, finite deposit
    // and may not exceed its annual extraction rate or remaining reserve.
    if (capacity.capability === "extraction" || capacity.capability === "water") {
      let resourceFactor = 1;
      for (const [id, rate] of effectiveOutputs) {
        const expected = rate * elapsedDays * outputFactor;
        if (expected <= EPSILON) continue;
        const allowance = getDepositAllowanceForCommodity(location, allowanceById, id);
        resourceFactor = Math.min(resourceFactor, allowance / expected);
      }
      outputFactor *= clamp01(resourceFactor);
      if (outputFactor <= EPSILON) {
        result.blockedCapacityIds.push(capacity.id);
        continue;
      }
    }

    // A multi-output recipe is scaled as a whole when any product would
    // exceed its local storage limit.
    let storageFactor = 1;
    for (const [id, rate] of effectiveOutputs) {
      const expected = rate * elapsedDays * outputFactor;
      if (expected <= EPSILON) continue;
      storageFactor = Math.min(storageFactor, getOutputStorageSpace(location, id) / expected);
    }
    outputFactor *= clamp01(storageFactor);
    if (outputFactor <= EPSILON) {
      result.blockedCapacityIds.push(capacity.id);
      continue;
    }

    // Consume inputs only after all capacity constraints have been applied.
    for (const [id, rate] of inputs) {
      const quantity = round6(rate * elapsedDays * operatingRatio * outputFactor);
      if (quantity <= EPSILON) continue;
      consumeProductionInputStock(location, id, quantity);
      result.consumedInputsT[id] = round6((result.consumedInputsT[id] ?? 0) + quantity);
    }

    let capacityProducedOutput = false;
    for (const [id, rate] of effectiveOutputs) {
      let quantity = rate * elapsedDays * outputFactor;
      if (capacity.capability === "extraction" || capacity.capability === "water") {
        const allowance = getDepositAllowanceForCommodity(location, allowanceById, id);
        quantity = Math.min(quantity, allowance);
        debitDepositAllowance(location, allowanceById, id, quantity);
      }
      quantity = round6(Math.min(quantity, getOutputStorageSpace(location, id)));
      if (quantity <= EPSILON) continue;
      location.inventory[id] = round6((location.inventory[id] ?? 0) + quantity);
      result.producedT[id] = round6((result.producedT[id] ?? 0) + quantity);
      capacityProducedOutput = true;
    }

    // A blocked capacity must not consume labour and starve a lower-priority
    // capability that has the inputs and storage to run.
    if (capacityProducedOutput && requiredWorkforce > EPSILON) {
      workforceRemaining = Math.max(0, workforceRemaining - requiredWorkforce * workforceFactor);
    }
  }

  return result;
}
