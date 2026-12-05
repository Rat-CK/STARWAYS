import type { CommodityId, Location } from "./types";

/**
 * Population support, rebuild step 18, 5 Dec 2026: Infrastructure is
 * binned, keep Development and Population like ITC.
 *
 * The surviving physical rules from the deleted infrastructure.ts live
 * here, with no Infrastructure in them. Supportable population comes
 * from food and water only, the population cap is the smallest of the
 * planetary ceiling and the supportable population, and goods decay at
 * 0.1 percent of stock per day. Nothing here is a capacity in persons,
 * and nothing here is built by a project.
 */

/** Goods decrease arbitrarily at a low scale: 0.1 percent of stock per day. */
export const GOODS_DECAY_RATE_PER_DAY = 0.001;

const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

/**
 * Supportable population from food and water only, using a 30 day stock
 * horizon plus daily production. A world with no per person rate recorded for
 * an essential is not limited by that essential here. Step 10, Option C,
 * 4 Dec 2026: medicine does not cap how many people a world can hold.
 * Medicine is a mortality and growth modifier, not a famine essential, so
 * a medicine shortage slows growth, it never makes a world overcrowded.
 * Before step 10, medicine capped Earth at about 216,000 supportable
 * people, which made 8.2 billion people overcrowded and doubled deaths.
 */
export function getSupportablePopulation(location: Location): number {
  const rates = location.consumptionPerPersonPerDay
    ?? location.colony?.consumptionPerPersonPerDay;
  if (!rates) return Infinity;
  let supportable = Infinity;
  for (const id of ["food", "water"] as const) {
    const rate = rates[id] ?? 0;
    if (rate <= 0) continue;
    const stock = location.inventory[id] ?? 0;
    const production = location.productionPerDay[id] ?? 0;
    const dailySupply = stock / 30 + production;
    supportable = Math.min(supportable, dailySupply / rate);
  }
  return Math.max(0, supportable);
}

/**
 * Population cap is the smallest of planetary ceiling and supportable
 * population. Step 18: Infrastructure capacity is gone, so it is no
 * longer one of the parts. The ceiling is optional here, a location
 * with no ceiling recorded is not limited by it.
 */
export function getPopulationCap(location: Location, planetaryCeiling?: number): number {
  const parts = [getSupportablePopulation(location)];
  if (planetaryCeiling !== undefined) parts.push(planetaryCeiling);
  return Math.max(0, Math.min(...parts));
}

/** Goods decrease arbitrarily at a low scale, 0.1 percent of stock per day. */
export function decayGoods(location: Location, elapsedDays: number): void {
  if (!Number.isFinite(elapsedDays) || elapsedDays <= 0) return;
  const factor = Math.max(0, 1 - GOODS_DECAY_RATE_PER_DAY * elapsedDays);
  for (const id of Object.keys(location.inventory) as CommodityId[]) {
    const stock = location.inventory[id] ?? 0;
    if (stock <= 0) continue;
    location.inventory[id] = round6(stock * factor);
  }
}
