import type { CommodityId, Location } from "./types";

const ESSENTIAL_COMMODITIES = new Set<CommodityId>(["food", "water", "medicine"]);
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

export interface LocationStockBuckets {
  physicalT: number;
  essentialReserveTargetT: number;
  essentialReserveT: number;
  developmentCommittedT: number;
  surplusT: number;
}

function nonNegative(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
}

/**
 * Essential reserve coverage is derived from actual local use:
 * colonies follow their reserve policy in months; non-colony locations use a
 * seven-day continuity buffer. This is an allocation of existing stock, not
 * a second inventory and never creates goods.
 */
export function getEssentialReserveTargetT(location: Location, commodityId: CommodityId): number {
  if (!ESSENTIAL_COMMODITIES.has(commodityId)) return 0;
  const dailyUse = nonNegative(location.consumptionPerDay[commodityId]);
  const reserveDays = location.colony
    ? nonNegative(location.colony.reservePolicyMonths ?? 1) * 30
    : 7;
  return round3(dailyUse * reserveDays);
}

export function getStockBuckets(location: Location, commodityId: CommodityId): LocationStockBuckets {
  const physicalT = nonNegative(location.inventory[commodityId]);
  const essentialReserveTargetT = getEssentialReserveTargetT(location, commodityId);
  const essentialReserveT = Math.min(physicalT, essentialReserveTargetT);
  const recordedCommitment = nonNegative(location.stockAllocations?.[commodityId]?.developmentCommittedT);
  const developmentCommittedT = Math.min(
    Math.max(0, physicalT - essentialReserveT),
    recordedCommitment
  );
  const surplusT = Math.max(0, physicalT - essentialReserveT - developmentCommittedT);

  return {
    physicalT: round3(physicalT),
    essentialReserveTargetT,
    essentialReserveT: round3(essentialReserveT),
    developmentCommittedT: round3(developmentCommittedT),
    surplusT: round3(surplusT)
  };
}

/** Quantity that can be sold or committed to ordinary player/AI cargo operations. */
export function getMarketAvailableStock(location: Location, commodityId: CommodityId): number {
  return getStockBuckets(location, commodityId).surplusT;
}

/** Reserve target used when marginally pricing the marketable portion of stock. */
export function getMarketSurplusTargetT(location: Location, commodityId: CommodityId): number {
  const essentialTarget = getEssentialReserveTargetT(location, commodityId);
  const physicalTarget = nonNegative(location.marketNeeds?.[commodityId]?.reserveTargetT
    ?? location.targetStock[commodityId]);
  return Math.max(1, round3(Math.max(0, physicalTarget - essentialTarget)));
}

/** Mark existing surplus as committed to a build, expansion or repair project. */
export function reserveDevelopmentStock(
  location: Location,
  commodityId: CommodityId,
  quantityT: number
): void {
  const quantity = round3(nonNegative(quantityT));
  if (quantity <= 0) throw new Error("Development commitment must be greater than zero.");
  const buckets = getStockBuckets(location, commodityId);
  if (buckets.surplusT + 0.0001 < quantity) {
    throw new Error("Insufficient surplus stock to make this development commitment.");
  }
  location.stockAllocations ??= {};
  const current = nonNegative(location.stockAllocations[commodityId]?.developmentCommittedT);
  location.stockAllocations[commodityId] = { developmentCommittedT: round3(current + quantity) };
}

/** Release a project allocation without moving or creating physical stock. */
export function releaseDevelopmentStock(
  location: Location,
  commodityId: CommodityId,
  quantityT: number
): number {
  const allocation = location.stockAllocations?.[commodityId];
  if (!allocation) return 0;
  const release = Math.min(
    nonNegative(quantityT),
    nonNegative(allocation.developmentCommittedT)
  );
  allocation.developmentCommittedT = round3(Math.max(0, allocation.developmentCommittedT - release));
  return round3(release);
}

/** Consume material that was previously allocated to a project. */
export function consumeDevelopmentStock(
  location: Location,
  commodityId: CommodityId,
  quantityT: number
): void {
  const quantity = round3(nonNegative(quantityT));
  const buckets = getStockBuckets(location, commodityId);
  if (quantity <= 0 || buckets.developmentCommittedT + 0.0001 < quantity) {
    throw new Error("The project does not have enough development-committed physical stock.");
  }
  location.inventory[commodityId] = round3(Math.max(0, buckets.physicalT - quantity));
  const allocation = location.stockAllocations?.[commodityId];
  if (allocation) {
    allocation.developmentCommittedT = round3(Math.max(0, allocation.developmentCommittedT - quantity));
  }
}

/**
 * Population is allowed to consume essential reserves during a shortage.
 * Development stock is protected first; if consumption would otherwise break
 * continuity, the required project commitment is released and reported.
 */
export function consumeLocalDemandStock(
  location: Location,
  commodityId: CommodityId,
  requestedT: number
): { consumedT: number; reallocatedDevelopmentT: number } {
  // The economy advances in 15-minute intervals. Keep internal physical
  // stock to gram precision so sub-kilogram consumption is accumulated rather
  // than rounded up/down independently on every tick.
  const requested = round6(nonNegative(requestedT));
  const physicalT = nonNegative(location.inventory[commodityId]);
  const recordedDevelopmentT = nonNegative(location.stockAllocations?.[commodityId]?.developmentCommittedT);
  const essentialReserveT = Math.min(physicalT, getEssentialReserveTargetT(location, commodityId));
  const developmentCommittedT = Math.min(Math.max(0, physicalT - essentialReserveT), recordedDevelopmentT);
  const uncommittedT = Math.max(0, physicalT - developmentCommittedT);
  const canReallocateForContinuity = ESSENTIAL_COMMODITIES.has(commodityId);
  const consumableT = canReallocateForContinuity ? physicalT : uncommittedT;
  const consumedT = round6(Math.min(requested, consumableT));
  const crisisReleaseT = canReallocateForContinuity
    ? round6(Math.min(developmentCommittedT, Math.max(0, consumedT - uncommittedT)))
    : 0;
  const remainingPhysicalT = round6(Math.max(0, physicalT - consumedT));
  let reallocatedDevelopmentT = crisisReleaseT;

  if (canReallocateForContinuity && location.stockAllocations?.[commodityId]) {
    // Any project allocation that no longer fits above the essential reserve
    // becomes essential continuity stock rather than a phantom commitment.
    const remainingRecorded = recordedDevelopmentT;
    const allowedDevelopmentT = Math.max(0, remainingPhysicalT - getEssentialReserveTargetT(location, commodityId));
    const nextRecorded = Math.min(Math.max(0, remainingRecorded - crisisReleaseT), allowedDevelopmentT);
    const additionalRelease = Math.max(0, remainingRecorded - crisisReleaseT - nextRecorded);
    location.stockAllocations[commodityId] = { developmentCommittedT: round6(nextRecorded) };
    reallocatedDevelopmentT = round6(crisisReleaseT + additionalRelease);
  } else if (crisisReleaseT > 0) {
    releaseDevelopmentStock(location, commodityId, crisisReleaseT);
  }

  location.inventory[commodityId] = remainingPhysicalT;
  return { consumedT, reallocatedDevelopmentT };
}

/** Normalise legacy or partial allocation records without changing inventory. */
export function normaliseStockAllocations(location: Location): void {
  const next: NonNullable<Location["stockAllocations"]> = {};
  for (const [id, value] of Object.entries(location.stockAllocations ?? {})) {
    const commodityId = id as CommodityId;
    const requested = nonNegative(value?.developmentCommittedT);
    if (requested > 0) next[commodityId] = { developmentCommittedT: requested };
  }
  location.stockAllocations = next;
}
