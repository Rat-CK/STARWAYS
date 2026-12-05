/**
 * Atomic physical stock transfer shared by market, warehouse, ship and
 * contract operations. The caller owns the surrounding state transaction
 * (normally a structured-cloned GameState); this function guarantees that a
 * transfer either moves the requested quantity in full or changes neither
 * inventory.
 */
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

export function transferCommodity<TSource extends object, TDestination extends object>(
  source: TSource,
  destination: TDestination,
  commodityId: string,
  quantityT: number
): number {
  const quantity = round3(quantityT);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error("Physical stock transfer quantity must be greater than zero.");
  }
  if ((source as object) === (destination as object)) {
    throw new Error("Physical stock cannot be transferred to the same inventory account.");
  }

  const sourceAccount = source as unknown as Record<string, number | undefined>;
  const destinationAccount = destination as unknown as Record<string, number | undefined>;
  const available = Number.isFinite(sourceAccount[commodityId]) ? Math.max(0, sourceAccount[commodityId] ?? 0) : 0;
  if (available + 0.0001 < quantity) {
    throw new Error(`Insufficient physical ${commodityId} stock for transfer: ${quantity.toFixed(3)} units requested, ${available.toFixed(3)} units available.`);
  }

  const destinationStock = Number.isFinite(destinationAccount[commodityId])
    ? Math.max(0, destinationAccount[commodityId] ?? 0)
    : 0;
  // Keep the account balances at the simulation's six-decimal stock
  // precision. Only the transaction quantity follows the three-decimal
  // market/cargo rule; rounding whole balances to 0.001 units loses existing mass.
  const nextSource = round6(Math.max(0, available - quantity));
  const nextDestination = round6(destinationStock + quantity);
  sourceAccount[commodityId] = nextSource;
  destinationAccount[commodityId] = nextDestination;
  return quantity;
}
