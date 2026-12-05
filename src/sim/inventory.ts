import type { CommodityId, Location } from "./types";

const ESSENTIAL_COMMODITIES = new Set<CommodityId>(["food", "water", "medicine"]);
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

export interface LocationStockBuckets {
  physicalT: number;
  essentialReserveTargetT: number;
  essentialReserveT: number;
  developmentCommittedT: number;
  marketReservedT: number;
  freightReservedT: number;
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
  // A colony can never reserve more essential stock than the stock it aims
  // to hold. Without this cap, a home world with a population in billions
  // would reserve billions of units in a market that holds thousands,
  // leaving no marketable surplus at all, even though its daily production
  // covers its daily use. A small colony is unchanged: Luna reserves 28.8 units
  // of food, below its 55 units target.
  const target = nonNegative(location.targetStock[commodityId]);
  return round3(Math.min(dailyUse * reserveDays, target));
}

export function getStockBuckets(location: Location, commodityId: CommodityId): LocationStockBuckets {
  const physicalT = nonNegative(location.inventory[commodityId]);
  const essentialReserveTargetT = getEssentialReserveTargetT(location, commodityId);
  const recordedCommitment = nonNegative(location.stockAllocations?.[commodityId]?.developmentCommittedT);
  // Operational reservations are hard commitments. A later increase in the
  // essential reserve target cannot make already-reserved goods consumable.
  const marketReservedT = Math.min(physicalT, nonNegative(location.stockAllocations?.[commodityId]?.marketReservedT));
  const freightReservedT = Math.min(Math.max(0, physicalT - marketReservedT),
    nonNegative(location.stockAllocations?.[commodityId]?.freightReservedT));
  const unreservedPhysicalT = Math.max(0, physicalT - marketReservedT - freightReservedT);
  const essentialReserveT = Math.min(unreservedPhysicalT, essentialReserveTargetT);
  const developmentCommittedT = Math.min(
    Math.max(0, unreservedPhysicalT - essentialReserveT),
    recordedCommitment
  );
  const surplusT = Math.max(0, unreservedPhysicalT - essentialReserveT - developmentCommittedT);

  return {
    physicalT: round3(physicalT),
    essentialReserveTargetT,
    essentialReserveT: round3(essentialReserveT),
    developmentCommittedT: round3(developmentCommittedT),
    marketReservedT: round3(marketReservedT),
    freightReservedT: round3(freightReservedT),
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
  const current = location.stockAllocations[commodityId] ?? { developmentCommittedT: 0 };
  location.stockAllocations[commodityId] = {
    ...current,
    developmentCommittedT: round3(nonNegative(current.developmentCommittedT) + quantity)
  };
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
/**
 * Consume production inputs only from unreserved surplus. Unlike population
 * demand this never releases essential reserves or project/market/freight
 * commitments during a shortage.
 */
export function consumeProductionInputStock(
  location: Location,
  commodityId: CommodityId,
  requestedT: number
): number {
  const requested = round6(nonNegative(requestedT));
  if (requested <= 0) return 0;
  const available = getStockBuckets(location, commodityId).surplusT;
  if (available + 0.000001 < requested) {
    throw new Error(`Insufficient unreserved ${commodityId} stock for production input.`);
  }
  location.inventory[commodityId] = round6(Math.max(0, nonNegative(location.inventory[commodityId]) - requested));
  return requested;
}

export function consumeLocalDemandStock(
  location: Location,
  commodityId: CommodityId,
  requestedT: number
): { consumedT: number; reallocatedDevelopmentT: number } {
  // Economic consumption resolves on scheduled six-hour intervals. Keep internal
  // physical stock to gram precision so fractional use is accumulated accurately.
  const requested = round6(nonNegative(requestedT));
  const physicalT = nonNegative(location.inventory[commodityId]);
  const recordedDevelopmentT = nonNegative(location.stockAllocations?.[commodityId]?.developmentCommittedT);
  const recordedMarketReservedT = nonNegative(location.stockAllocations?.[commodityId]?.marketReservedT);
  const recordedFreightReservedT = nonNegative(location.stockAllocations?.[commodityId]?.freightReservedT);
  const marketReservedT = Math.min(physicalT, recordedMarketReservedT);
  const freightReservedT = Math.min(Math.max(0, physicalT - marketReservedT), recordedFreightReservedT);
  const reservedForOperationsT = marketReservedT + freightReservedT;
  const unreservedPhysicalT = Math.max(0, physicalT - reservedForOperationsT);
  const essentialReserveT = Math.min(unreservedPhysicalT, getEssentialReserveTargetT(location, commodityId));
  const developmentCommittedT = Math.min(Math.max(0, unreservedPhysicalT - essentialReserveT), recordedDevelopmentT);
  const uncommittedT = Math.max(0, physicalT - developmentCommittedT - reservedForOperationsT);
  const canReallocateForContinuity = ESSENTIAL_COMMODITIES.has(commodityId);
  // Essential demand can release development commitments during a shortage,
  // but never consumes goods already reserved for a market order or ship contract.
  const consumableT = canReallocateForContinuity ? Math.max(0, physicalT - reservedForOperationsT) : uncommittedT;
  const consumedT = round6(Math.min(requested, consumableT));
  const crisisReleaseT = canReallocateForContinuity
    ? round6(Math.min(developmentCommittedT, Math.max(0, consumedT - (physicalT - developmentCommittedT - reservedForOperationsT))))
    : 0;
  const remainingPhysicalT = round6(Math.max(0, physicalT - consumedT));
  let reallocatedDevelopmentT = crisisReleaseT;

  if (canReallocateForContinuity && location.stockAllocations?.[commodityId]) {
    // Any project allocation that no longer fits above the essential reserve
    // becomes essential continuity stock rather than a phantom commitment.
    const remainingRecorded = recordedDevelopmentT;
    const allowedDevelopmentT = Math.max(0, remainingPhysicalT - getEssentialReserveTargetT(location, commodityId) - marketReservedT - freightReservedT);
    const nextRecorded = Math.min(Math.max(0, remainingRecorded - crisisReleaseT), allowedDevelopmentT);
    const additionalRelease = Math.max(0, remainingRecorded - crisisReleaseT - nextRecorded);
    location.stockAllocations[commodityId] = {
      developmentCommittedT: round6(nextRecorded),
      marketReservedT: round6(marketReservedT),
      freightReservedT: round6(freightReservedT)
    };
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
    const marketReservedT = nonNegative(value?.marketReservedT);
    const freightReservedT = nonNegative(value?.freightReservedT);
    if (requested > 0 || marketReservedT > 0 || freightReservedT > 0) {
      next[commodityId] = {
        developmentCommittedT: requested,
        ...(marketReservedT > 0 ? { marketReservedT } : {}),
        ...(freightReservedT > 0 ? { freightReservedT } : {})
      };
    }
  }
  location.stockAllocations = next;
}


/** Reserve existing local physical stock for a market sell order or accepted freight contract. */
export function reserveLocalStock(
  location: Location,
  commodityId: CommodityId,
  quantityT: number,
  reservation: "marketReservedT" | "freightReservedT"
): void {
  const quantity = round3(nonNegative(quantityT));
  if (quantity <= 0) throw new Error("Stock reservation must be greater than zero.");
  if (getMarketAvailableStock(location, commodityId) + 0.0001 < quantity) {
    throw new Error("Insufficient unreserved local stock for this reservation.");
  }
  location.stockAllocations ??= {};
  const current = location.stockAllocations[commodityId] ?? { developmentCommittedT: 0 };
  location.stockAllocations[commodityId] = {
    ...current,
    [reservation]: round6(nonNegative(current[reservation]) + quantity)
  };
}

/** Release a reservation without moving or creating physical goods. */
export function releaseLocalStock(
  location: Location,
  commodityId: CommodityId,
  quantityT: number,
  reservation: "marketReservedT" | "freightReservedT"
): number {
  const current = location.stockAllocations?.[commodityId];
  if (!current) return 0;
  const released = Math.min(nonNegative(quantityT), nonNegative(current[reservation]));
  current[reservation] = round6(Math.max(0, nonNegative(current[reservation]) - released));
  if (current.developmentCommittedT <= 0.000001 && (current.marketReservedT ?? 0) <= 0.000001
    && (current.freightReservedT ?? 0) <= 0.000001) delete location.stockAllocations![commodityId];
  return round6(released);
}
