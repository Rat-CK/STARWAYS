/**
 * Atomic physical stock transfer shared by market, warehouse, ship and
 * contract operations. The caller owns the surrounding state transaction
 * (normally a structured-cloned GameState); this function guarantees that a
 * transfer either moves the requested quantity in full or changes neither
 * inventory.
 */
export type CommodityStockAccount = Record<string, number | undefined>;

const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;

export function transferCommodity(
  source: CommodityStockAccount,
  destination: CommodityStockAccount,
  commodityId: string,
  quantityT: number
): number {
  const quantity = round3(quantityT);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error("Physical stock transfer quantity must be greater than zero.");
  }
  if (source === destination) {
    throw new Error("Physical stock cannot be transferred to the same inventory account.");
  }

  const available = Number.isFinite(source[commodityId]) ? Math.max(0, source[commodityId] ?? 0) : 0;
  if (available + 0.0001 < quantity) {
    throw new Error(`Insufficient physical ${commodityId} stock for transfer: ${quantity.toFixed(3)} t requested, ${available.toFixed(3)} t available.`);
  }

  const destinationStock = Number.isFinite(destination[commodityId])
    ? Math.max(0, destination[commodityId] ?? 0)
    : 0;
  const nextSource = round3(Math.max(0, available - quantity));
  const nextDestination = round3(destinationStock + quantity);
  source[commodityId] = nextSource;
  destination[commodityId] = nextDestination;
  return quantity;
}
