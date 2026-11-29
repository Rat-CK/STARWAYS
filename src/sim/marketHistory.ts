export interface MarketPricePoint {
  simHours: number;
  stockT: number;
  referencePrice: number;
  marginalBuyPrice: number;
  marginalSellPrice: number;
}

export type MarketPriceHistory = Record<string, MarketPricePoint[]>;

export function marketHistoryKey(locationId: string, commodityId: string): string {
  return `${locationId}:${commodityId}`;
}

/**
 * Append one daily local-market observation. Histories are bounded so long
 * simulations and saves cannot grow without limit.
 */
export function recordMarketPricePoint(
  history: MarketPriceHistory,
  key: string,
  point: MarketPricePoint,
  maxPoints = 180
): void {
  if (!key || !Number.isFinite(point.simHours) || point.simHours < 0) return;
  if (![point.stockT, point.referencePrice, point.marginalBuyPrice, point.marginalSellPrice]
    .every((value) => Number.isFinite(value) && value >= 0)) return;

  const points = history[key] ?? (history[key] = []);
  const previous = points[points.length - 1];
  if (previous && point.simHours <= previous.simHours) {
    if (point.simHours === previous.simHours) points[points.length - 1] = { ...point };
    return;
  }
  points.push({ ...point });
  if (points.length > maxPoints) points.splice(0, points.length - maxPoints);
}
