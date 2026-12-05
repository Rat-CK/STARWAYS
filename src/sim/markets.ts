import type { MarketNeedProfile } from "./types";

export interface MarketPriceTier {
  label: string;
  quantityT: number;
  unitPrice: number;
}

export interface MarketPurchaseQuote {
  requestedT: number;
  availableT: number;
  purchasedT: number;
  rejectedT: number;
  totalCost: number;
  averagePrice: number;
  tiers: MarketPriceTier[];
}

export interface DeliveryOffer {
  offerId: string;
  quantityT: number;
}

export interface DeliveryAllocation {
  offerId: string;
  requestedT: number;
  acceptedT: number;
  rejectedT: number;
  revenue: number;
  averagePrice: number;
  tiers: MarketPriceTier[];
}

export interface DeliveryBatchInput {
  basePrice: number;
  currentStockT: number;
  capacityT: number;
  reserveTargetT: number;
  needs?: Pick<MarketNeedProfile, "emergencyDemandT" | "expansionDemandT" | "operationalDemandT">;
  offers: DeliveryOffer[];
}

const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
const EPSILON = 0.0000001;

const PRICE_POINTS: Array<[number, number]> = [
  [0, 1.85],
  [0.08, 1.725],
  [0.25, 1.475],
  [0.5, 1.25],
  [0.8, 1.075],
  [1.15, 0.91],
  [1.5, 0.72],
  [2, 0.52],
  [2.5, 0.42]
];

export function marketPurchaseMultiplier(coverage: number): number {
  if (!Number.isFinite(coverage) || coverage <= 0) return 1.85;
  if (coverage >= 2.5) return 0.42;
  for (let index = 1; index < PRICE_POINTS.length; index += 1) {
    const [upperCoverage, upperMultiplier] = PRICE_POINTS[index];
    if (coverage <= upperCoverage) {
      const [lowerCoverage, lowerMultiplier] = PRICE_POINTS[index - 1];
      const fraction = (coverage - lowerCoverage) / (upperCoverage - lowerCoverage);
      return lowerMultiplier + fraction * (upperMultiplier - lowerMultiplier);
    }
  }
  return 0.42;
}

/**
 * Prices a physical purchase marginally: the first units come from today's
 * stock position, and each subsequent unit becomes more expensive as local
 * coverage falls. The quote never sells more stock than physically exists.
 */
export function quoteMarketPurchase(
  basePrice: number,
  currentStockT: number,
  targetStockT: number,
  requestedT: number
): MarketPurchaseQuote {
  const startingStock = safe(currentStockT);
  const requested = round3(safe(requestedT));
  const target = Math.max(1, safe(targetStockT));
  let stock = startingStock;
  let remaining = Math.min(requested, startingStock);
  let totalCost = 0;
  const tiers: MarketPriceTier[] = [];

  while (remaining > EPSILON && stock > EPSILON) {
    const coverage = stock / target;
    const quantity = round3(Math.min(remaining, stock, 1));
    if (quantity <= 0) break;
    const multiplier = marketPurchaseMultiplier(coverage);
    const unitPrice = Math.max(0, Math.round(basePrice * multiplier));
    const label = coverage > 2 ? "Oversupply" :
      coverage > 1.5 ? "Surplus" :
      coverage > 1.15 ? "Well supplied" :
      coverage > 0.8 ? "Balanced" :
      coverage > 0.5 ? "Tight" :
      coverage > 0.25 ? "Scarce" :
      coverage > 0.08 ? "Critical" : "Emergency";
    const lastTier = tiers[tiers.length - 1];
    if (lastTier && lastTier.label === label && lastTier.unitPrice === unitPrice) {
      lastTier.quantityT = round3(lastTier.quantityT + quantity);
    } else {
      tiers.push({ label, quantityT: quantity, unitPrice });
    }
    totalCost += quantity * unitPrice;
    stock = round3(Math.max(0, stock - quantity));
    remaining = round3(Math.max(0, remaining - quantity));
  }

  const purchasedT = round3(Math.min(requested, startingStock) - remaining);
  return {
    requestedT: requested,
    availableT: round3(startingStock),
    purchasedT,
    rejectedT: round3(requested - purchasedT),
    totalCost: round3(totalCost),
    averagePrice: purchasedT > 0 ? round3(totalCost / purchasedT) : 0,
    tiers
  };
}

/**
 * Split a limited tier among simultaneous suppliers in proportion to the
 * quantity each supplier has still offered. The final participant receives
 * the rounding remainder, so no commodity is created or lost to rounding.
 */
export function allocateProportionally(
  requestedT: number,
  participants: Array<{ offerId: string; remainingT: number }>
): Map<string, number> {
  const allocations = new Map<string, number>();
  const total = participants.reduce((sum, item) => sum + item.remainingT, 0);
  const target = Math.min(safe(requestedT), total);
  if (target <= EPSILON || total <= EPSILON) return allocations;

  let unallocated = target;
  participants.forEach((participant, index) => {
    const isLast = index === participants.length - 1;
    const share = isLast
      ? unallocated
      : Math.min(participant.remainingT, target * participant.remainingT / total);
    const cleanShare = round3(Math.min(participant.remainingT, Math.max(0, share)));
    allocations.set(participant.offerId, cleanShare);
    unallocated = round3(Math.max(0, unallocated - cleanShare));
  });
  return allocations;
}

/**
 * Clears deliveries arriving at the same location and simulation minute.
 * All suppliers face the same tier order, and scarce high-value demand is
 * shared proportionally instead of being awarded to whichever ship is
 * processed first by the simulation loop.
 */
export function allocateConcurrentDeliveries(input: DeliveryBatchInput): DeliveryAllocation[] {
  const offers = input.offers
    .filter((offer) => offer.offerId.length > 0 && safe(offer.quantityT) > 0)
    .map((offer) => ({ offerId: offer.offerId, requestedT: round3(safe(offer.quantityT)), remainingT: round3(safe(offer.quantityT)) }));
  const state = new Map<string, DeliveryAllocation>();
  for (const offer of offers) {
    if (state.has(offer.offerId)) throw new Error(`Duplicate delivery offer id: ${offer.offerId}`);
    state.set(offer.offerId, { offerId: offer.offerId, requestedT: offer.requestedT, acceptedT: 0, rejectedT: offer.requestedT, revenue: 0, averagePrice: 0, tiers: [] });
  }

  const capacity = safe(input.capacityT);
  let stock = Math.min(safe(input.currentStockT), capacity);
  const basePrice = Math.max(0, input.basePrice);
  const processTier = (label: string, demandT: number, multiplier: number) => {
    const room = Math.max(0, capacity - stock);
    const totalOffered = offers.reduce((sum, offer) => sum + offer.remainingT, 0);
    const quantityToClear = Math.min(safe(demandT), room, totalOffered);
    if (quantityToClear <= EPSILON) return;

    const participants = offers.filter((offer) => offer.remainingT > EPSILON);
    const allocated = allocateProportionally(quantityToClear, participants);
    const unitPrice = Math.round(basePrice * multiplier);
    let totalAccepted = 0;

    for (const offer of offers) {
      const quantity = allocated.get(offer.offerId) ?? 0;
      if (quantity <= EPSILON) continue;
      const result = state.get(offer.offerId);
      if (!result) continue;
      result.tiers.push({ label, quantityT: quantity, unitPrice });
      result.acceptedT = round3(result.acceptedT + quantity);
      result.rejectedT = round3(Math.max(0, result.requestedT - result.acceptedT));
      result.revenue = round3(result.revenue + quantity * unitPrice);
      offer.remainingT = round3(Math.max(0, offer.remainingT - quantity));
      totalAccepted = round3(totalAccepted + quantity);
    }
    stock = round3(stock + totalAccepted);
  };

  const needs = input.needs;
  processTier("Emergency", needs?.emergencyDemandT ?? 0, 1.85);
  processTier("Expansion", needs?.expansionDemandT ?? 0, 1.3);
  processTier("Operational", needs?.operationalDemandT ?? 0, 1);
  // The reserve bid follows the same local stock-coverage curve as a
  // purchase quote. A market below its target pays a scarcity premium;
  // replenishing an already well-supplied market does not.
  const reserveCoverage = safe(input.reserveTargetT) > 0 ? stock / safe(input.reserveTargetT) : 1;
  processTier("Reserve replenishment", Math.max(0, safe(input.reserveTargetT) - stock),
    marketPurchaseMultiplier(reserveCoverage));
  processTier("Surplus absorption", Math.max(0, capacity - stock), 0.42);

  return offers.map((offer) => {
    const result = state.get(offer.offerId)!;
    result.acceptedT = round3(result.acceptedT);
    result.rejectedT = round3(Math.max(0, result.requestedT - result.acceptedT));
    result.revenue = round3(result.revenue);
    result.averagePrice = result.acceptedT > 0 ? round3(result.revenue / result.acceptedT) : 0;
    return result;
  });
}
