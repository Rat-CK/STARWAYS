import { COMMODITIES } from "./seed";
import type { CommodityId, Location, MarketNeedProfile } from "./types";
import { allocateConcurrentDeliveries } from "./markets";
import { getDepositDisplay, type DepositDisplay } from "./resourceGeneration";

// Earth lore, agreed 4 Dec 2026: Earth stays abundant for food, water and
// medicine, and needs raw metals, luxury goods and refined goods. An abundant
// good pays nothing for delivery while Earth stock is at or above target.
// A needed good pays the smooth market price. Only companies own money, so
// this list is display data only. It never creates credits or goods.
//
// Step 13, 4 Dec 2026: the cargo list is no longer Earth only. Every colony
// has the same three numbers per good, as in Interstellar Transport Company.
// Weekly flow is production minus consumption per week, in units. Stockpile
// is current stock against a target stockpile. Need is target stockpile
// minus current stock, not weekly burn. A ship fills the stockpile to its
// target, it does not feed the weekly burn. Mars burns about 0.17 units of
// food a week but needs 42 units in stock, so about 3 ships of 20 units
// fill it, then occasional top ups cover the burn. Earth food flows about
// plus 598 units a week, and its stockpile surplus is about 45,811 units,
// two different numbers, and the earlier notes mixed them up.

export const EARTH_ABUNDANT_COMMODITIES: CommodityId[] = ["food", "water", "medicine"];

export type EarthCargoStatus = "surplus" | "deficit" | "balanced";

export interface EarthCargoRow {
  commodityId: CommodityId;
  name: string;
  shortName: string;
  basePrice: number;
  stockT: number;
  targetT: number;
  capacityT: number;
  surplusDeficitT: number;
  status: EarthCargoStatus;
  deliveryPrice: number;
  /**
   * Step 13: stockpile need, target stock minus current stock, never below
   * 0. This is what a ship contract fills. It is not the weekly burn.
   */
  needT: number;
  /**
   * Step 13: weekly flow, production minus consumption per week, in units.
   * Positive means the stockpile grows on its own, negative means it drains
   * and needs ships. For factory goods this is gross production minus
   * population use, not net of factory inputs.
   */
  weeklyFlowT: number;
  /**
   * Step 9: deposit display for this commodity at this location, when
   * there is a deposit. Availability percent of maximum output, remaining
   * reserve in units, and years remaining at the current extraction rate,
   * or null for a renewable resource. The cargo list is where the player
   * already looks at Earth supply, so this is where the display surfaces.
   * A future UI screen can show the same data for any location through
   * getLocationDepositDisplay.
   */
  deposit?: DepositDisplay;
}

const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;

function storageCapacityFor(location: Location, commodityId: CommodityId, needs: MarketNeedProfile | undefined, targetT: number): number {
  return needs?.storageCapacityT ?? location.marketCapacity?.[commodityId] ?? Math.max(targetT * 1.75, targetT + 10);
}

/** Step 13: stockpile need for one good at one location, target minus stock, never below 0. A ship fills this, not the weekly burn. */
export function getStockpileNeed(location: Location, commodityId: CommodityId): number {
  return round3(Math.max(0, safe(location.targetStock[commodityId] ?? 0) - safe(location.inventory[commodityId] ?? 0)));
}

/** Step 13: weekly flow for one good at one location, production minus consumption per week, in units. */
export function getWeeklyFlow(location: Location, commodityId: CommodityId): number {
  const production = location.productionPerDay[commodityId] ?? 0;
  const consumption = location.consumptionPerDay[commodityId] ?? 0;
  return round6((production - consumption) * 7);
}

// Price paid for delivering one unit to a location. Abundant home world
// goods pay 0 while stock is at or above target. Everything else pays the
// price from the shared delivery allocator, which follows the smooth price
// curve. The abundant list is empty for a colony that is not a home world.
export function earthDeliveryPrice(
  commodityId: CommodityId,
  stockT: number,
  targetT: number,
  capacityT: number,
  basePrice: number,
  needs: MarketNeedProfile | undefined,
  abundantCommodities: CommodityId[] = EARTH_ABUNDANT_COMMODITIES
): number {
  const stock = safe(stockT);
  const target = safe(targetT);
  if (abundantCommodities.includes(commodityId) && stock >= target) return 0;
  const allocation = allocateConcurrentDeliveries({
    basePrice: Math.max(0, basePrice),
    currentStockT: stock,
    capacityT: safe(capacityT),
    reserveTargetT: target,
    needs,
    offers: [{ offerId: "single-delivery", quantityT: 1 }]
  })[0];
  return allocation?.averagePrice ?? 0;
}

export interface ColonyCargoListOptions {
  /** Goods that pay 0 for delivery while stock is at or above target. Empty for a colony that is not a home world. */
  abundantCommodities?: CommodityId[];
}

// One row per commodity for a colony supply and demand list, in the same
// style as the Interstellar Transport Company cargo list: stock, target,
// surplus or deficit, stockpile need, weekly flow, and delivery price.
// Pure: it reads the location and returns new rows without changing the
// location. Step 13: this is the shared list for every colony, Earth
// included. The Earth list below is this list with the abundant rule.
export function buildColonyCargoList(location: Location, options: ColonyCargoListOptions = {}): EarthCargoRow[] {
  const abundant = options.abundantCommodities ?? [];
  return COMMODITIES.map((commodity) => {
    const stockT = round3(safe(location.inventory[commodity.id] ?? 0));
    const targetT = round3(safe(location.targetStock[commodity.id] ?? 0));
    const needs = location.marketNeeds?.[commodity.id];
    const capacityT = round3(storageCapacityFor(location, commodity.id, needs, targetT));
    const surplusDeficitT = round3(stockT - targetT);
    const status: EarthCargoStatus = surplusDeficitT > 0 ? "surplus" : surplusDeficitT < 0 ? "deficit" : "balanced";
    const deposit = location.deposits.find((item) => item.commodityId === commodity.id);
    return {
      commodityId: commodity.id,
      name: commodity.name,
      shortName: commodity.shortName,
      basePrice: commodity.basePrice,
      stockT,
      targetT,
      capacityT,
      surplusDeficitT,
      status,
      deliveryPrice: earthDeliveryPrice(commodity.id, stockT, targetT, capacityT, commodity.basePrice, needs, abundant),
      needT: round3(Math.max(0, targetT - stockT)),
      weeklyFlowT: getWeeklyFlow(location, commodity.id),
      ...(deposit ? { deposit: getDepositDisplay(deposit, location) } : {})
    };
  });
}

// The Earth list is the colony list with the abundant rule: food, water
// and medicine pay 0 for delivery while Earth stock is at or above target.
export function buildEarthCargoList(location: Location): EarthCargoRow[] {
  return buildColonyCargoList(location, { abundantCommodities: EARTH_ABUNDANT_COMMODITIES });
}
