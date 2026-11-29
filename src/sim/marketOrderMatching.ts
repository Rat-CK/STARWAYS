import type { MarketOrder } from "./types";

export interface MarketOrderMatch {
  buyOrderId: string;
  sellOrderId: string;
  quantityT: number;
  executionPriceCreditsPerT: number;
}

/**
 * Deterministic price-time matching for orders belonging to distinct companies.
 * The earlier resting order sets the execution price. This module is pure:
 * inventory and escrow settlement remain the simulation engine's responsibility.
 */
function isEarlierOrder(a: MarketOrder, b: MarketOrder): boolean {
  return a.createdAtHours < b.createdAtHours
    || (a.createdAtHours === b.createdAtHours && a.id.localeCompare(b.id) <= 0);
}

export function findCrossCompanyMatches(orders: readonly MarketOrder[]): MarketOrderMatch[] {
  const active = orders.filter((order) =>
    (order.status === "open" || order.status === "partial") && order.remainingT > 0
  );
  const buys = active.filter((order) => order.side === "buy")
    .sort((a, b) => b.limitPriceCreditsPerT - a.limitPriceCreditsPerT
      || a.createdAtHours - b.createdAtHours || a.id.localeCompare(b.id));
  const sells = active.filter((order) => order.side === "sell")
    .sort((a, b) => a.limitPriceCreditsPerT - b.limitPriceCreditsPerT
      || a.createdAtHours - b.createdAtHours || a.id.localeCompare(b.id));
  const remaining = new Map(active.map((order) => [order.id, order.remainingT]));
  const matches: MarketOrderMatch[] = [];

  for (const buy of buys) {
    for (const sell of sells) {
      if (buy.ownerCompanyId === sell.ownerCompanyId) continue;
      if (buy.limitPriceCreditsPerT < sell.limitPriceCreditsPerT) break;
      const buyRemaining = remaining.get(buy.id) ?? 0;
      if (buyRemaining <= 0) break;
      const sellRemaining = remaining.get(sell.id) ?? 0;
      if (sellRemaining <= 0) continue;
      const quantityT = Math.round(Math.min(buyRemaining, sellRemaining) * 1000) / 1000;
      if (quantityT <= 0) continue;
      matches.push({
        buyOrderId: buy.id,
        sellOrderId: sell.id,
        quantityT,
        executionPriceCreditsPerT: isEarlierOrder(buy, sell)
          ? buy.limitPriceCreditsPerT
          : sell.limitPriceCreditsPerT
      });
      remaining.set(buy.id, Math.round((buyRemaining - quantityT) * 1000) / 1000);
      remaining.set(sell.id, Math.round((sellRemaining - quantityT) * 1000) / 1000);
    }
  }
  return matches;
}
