import { COMMODITIES, SHIP_DESIGNS } from "./seed";
import { FACILITY_DEFINITIONS } from "./economy";
import type { CommodityId, GameState, Location, MarketBidQuote, Ship, ShipDesign } from "./types";

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const HOUR_MINUTES = 60;
const SIX_HOURS_MINUTES = 360;
const DAY_MINUTES = 1440;
const WEEK_MINUTES = 10080;

export function getDesign(designId: string): ShipDesign {
  const design = SHIP_DESIGNS.find((item) => item.id === designId);
  if (!design) throw new Error(`Unknown ship design: ${designId}`);
  return design;
}
export function getLocation(state: GameState, locationId: string): Location {
  const location = state.locations.find((item) => item.id === locationId);
  if (!location) throw new Error(`Unknown location: ${locationId}`);
  return location;
}
export function getCargoLoadLimit(location: Location, design: ShipDesign): number {
  return round3(Math.min(design.capacityT, location.logistics?.cargoHandlingLimitT ?? 8));
}
export function getDepartureFuelCost(location: Location, design: ShipDesign): number {
  return round3(design.fuelCostPerTrip * (location.logistics?.departureFuelMultiplier ?? 1));
}

function commodityDefinition(id: CommodityId) {
  const item = COMMODITIES.find((commodity) => commodity.id === id);
  if (!item) throw new Error(`Unknown commodity: ${id}`);
  return item;
}

export function getMarketPrice(location: Location, commodityId: CommodityId): number {
  const definition = commodityDefinition(commodityId);
  const stock = location.inventory[commodityId] ?? 0;
  const target = Math.max(1, location.marketNeeds?.[commodityId]?.reserveTargetT ?? location.targetStock[commodityId] ?? 1);
  const coverage = stock / target;
  let multiplier = 1;
  if (coverage < 0.08) multiplier = 1.85;
  else if (coverage < 0.25) multiplier = 1.6;
  else if (coverage < 0.5) multiplier = 1.35;
  else if (coverage < 0.8) multiplier = 1.15;
  else if (coverage <= 1.15) multiplier = 1;
  else if (coverage <= 1.5) multiplier = 0.82;
  else if (coverage <= 2) multiplier = 0.62;
  else multiplier = 0.42;
  const needs = location.marketNeeds?.[commodityId];
  if (needs?.emergencyDemandT && needs.emergencyDemandT > 0) multiplier = Math.max(multiplier, 1.85);
  else if (needs?.expansionDemandT && needs.expansionDemandT > 0) multiplier = Math.max(multiplier, 1.28);
  return Math.round(definition.basePrice * clamp(multiplier, 0.35, 2));
}

/** Marginal price paid by a local market for a physical delivery. */
export function quoteMarketDelivery(location: Location, commodityId: CommodityId, quantityT: number): MarketBidQuote {
  const needs = location.marketNeeds?.[commodityId];
  const current = location.inventory[commodityId] ?? 0;
  const capacity = location.marketCapacity?.[commodityId] ?? Math.max(location.targetStock[commodityId] * 1.75, location.targetStock[commodityId] + 1);
  const requested = Math.max(0, round3(quantityT));
  let remaining = requested;
  let stock = current;
  let revenue = 0;
  const tiers: MarketBidQuote["tiers"] = [];
  const base = commodityDefinition(commodityId).basePrice;
  const take = (label: string, amount: number, multiplier: number) => {
    const room = Math.max(0, capacity - stock);
    const quantity = round3(Math.min(remaining, Math.max(0, amount), room));
    if (quantity <= 0) return;
    const unitPrice = Math.round(base * multiplier);
    tiers.push({ label, quantityT: quantity, unitPrice });
    revenue += quantity * unitPrice;
    remaining = round3(remaining - quantity);
    stock = round3(stock + quantity);
  };
  if (needs) {
    take("Emergency", needs.emergencyDemandT, 1.85);
    take("Expansion", needs.expansionDemandT, 1.3);
    take("Operational", needs.operationalDemandT, 1);
  }
  const reserveTarget = needs?.reserveTargetT ?? location.targetStock[commodityId] ?? 0;
  take("Reserve replenishment", Math.max(0, reserveTarget - stock), 0.97);
  // Beyond planned demand, the local market only buys modest top-ups at a steep discount.
  take("Surplus absorption", Math.max(0, capacity - stock), 0.42);
  const acceptedT = round3(requested - remaining);
  return {
    requestedT: requested,
    acceptedT,
    rejectedT: round3(remaining),
    revenue: round3(revenue),
    averagePrice: acceptedT > 0 ? round3(revenue / acceptedT) : 0,
    tiers
  };
}

export function getFacilityDefinition(definitionId: string) {
  const definition = FACILITY_DEFINITIONS.find((item) => item.id === definitionId);
  if (!definition) throw new Error(`Unknown facility definition: ${definitionId}`);
  return definition;
}

function addActivity(state: GameState, message: string, kind: GameState["activities"][number]["kind"]): void {
  state.activities.unshift({
    id: `event-${state.simHours.toFixed(4)}-${state.activities.length}-${state.nextOrderNumber}`,
    simHours: state.simHours,
    message,
    kind
  });
  state.activities = state.activities.slice(0, 60);
}
function addCommodityStock(location: Location, id: CommodityId, amount: number): void {
  location.inventory[id] = round3(Math.max(0, (location.inventory[id] ?? 0) + amount));
}

export function purchaseGoods(state: GameState, locationId: string, commodityId: CommodityId, quantityT: number): GameState {
  const next = structuredClone(state);
  const location = getLocation(next, locationId);
  const quantity = round3(quantityT);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Enter a quantity greater than zero.");
  if ((location.inventory[commodityId] ?? 0) + 0.0001 < quantity) throw new Error("The market does not have enough physical stock.");
  const price = getMarketPrice(location, commodityId);
  const total = price * quantity;
  if (next.credits < total) throw new Error("Your company does not have enough credits.");
  location.inventory[commodityId] = round3(location.inventory[commodityId] - quantity);
  location.companyInventory[commodityId] = round3(location.companyInventory[commodityId] + quantity);
  next.credits = round3(next.credits - total);
  addActivity(next, `Purchased ${quantity.toFixed(1)} t of ${commodityDefinition(commodityId).shortName} at ${location.name} for ${Math.round(total).toLocaleString()} cr.`, "trade");
  return next;
}

export function buyShip(state: GameState, designId: string): GameState {
  const next = structuredClone(state);
  const design = getDesign(designId);
  if ((next.shipyardStock[designId] ?? 0) < 1) throw new Error("No completed vessels of this design are currently in stock.");
  if (next.credits < design.price) throw new Error("Your company cannot afford this vessel.");
  next.shipyardStock[designId] -= 1;
  next.credits = round3(next.credits - design.price);
  const ship: Ship = {
    id: `SW-${String(next.nextShipNumber).padStart(3, "0")}`,
    name: design.id === "small-solar" ? `Wayfarer ${next.nextShipNumber}` : `Freighter ${next.nextShipNumber}`,
    designId, locationId: "earth-surface", status: "docked", cargo: {},
    journeyRemainingHours: 0, journeyTotalHours: 0
  };
  next.nextShipNumber += 1;
  next.ships.push(ship);
  addActivity(next, `${ship.name} purchased and assigned to Earth.`, "ship");
  return next;
}
export function commissionShip(state: GameState, designId: string): GameState {
  const next = structuredClone(state);
  const design = getDesign(designId);
  if (next.credits < design.price) throw new Error("Insufficient credits to commission this vessel.");
  if (next.shipyardMaterials.metals < design.metalRequirementT || next.shipyardMaterials.machinery < design.machineryRequirementT) throw new Error("The shipyard lacks the physical materials required.");
  next.credits = round3(next.credits - design.price);
  next.shipyardMaterials.metals = round3(next.shipyardMaterials.metals - design.metalRequirementT);
  next.shipyardMaterials.machinery = round3(next.shipyardMaterials.machinery - design.machineryRequirementT);
  next.productionOrders.push({ id: `ORD-${String(next.nextOrderNumber).padStart(3, "0")}`, designId, remainingHours: design.productionHours, totalHours: design.productionHours });
  next.nextOrderNumber += 1;
  addActivity(next, `Commission accepted for one ${design.name}. Materials reserved.`, "ship");
  return next;
}
export function loadCargo(state: GameState, shipId: string, commodityId: CommodityId, quantityT: number): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("Cargo can only be loaded while a vessel is docked.");
  const design = getDesign(ship.designId);
  if (!design.compatible.includes(commodityId)) throw new Error(`${design.name} cannot transport this commodity.`);
  const location = getLocation(next, ship.locationId);
  const quantity = round3(quantityT);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Enter a quantity greater than zero.");
  if (Math.abs(quantity / design.slotSizeT - Math.round(quantity / design.slotSizeT)) > 0.0001) throw new Error(`Cargo must be loaded in increments of ${design.slotSizeT} t.`);
  const total = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
  if (total + quantity > getCargoLoadLimit(location, design) + 0.0001) throw new Error(`${location.name}'s facilities can handle up to ${getCargoLoadLimit(location, design)} t per departure.`);
  if (location.companyInventory[commodityId] + 0.0001 < quantity) throw new Error("Your company does not own enough stock here. Purchase it from the local market first.");
  location.companyInventory[commodityId] = round3(location.companyInventory[commodityId] - quantity);
  ship.cargo[commodityId] = round3((ship.cargo[commodityId] ?? 0) + quantity);
  addActivity(next, `${quantity.toFixed(1)} t of ${commodityDefinition(commodityId).shortName} loaded aboard ${ship.name}.`, "trade");
  return next;
}
function launchShipInPlace(state: GameState, ship: Ship, destinationId: string): void {
  if (ship.status !== "docked") throw new Error("This vessel is not currently docked.");
  if (ship.locationId === destinationId) throw new Error("Choose a different destination.");
  const destination = state.locations.find((item) => item.id === destinationId);
  if (!destination) throw new Error("Destination not found.");
  const design = getDesign(ship.designId);
  const origin = getLocation(state, ship.locationId);
  const cargoT = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
  if (cargoT > getCargoLoadLimit(origin, design) + 0.0001) throw new Error("The cargo load exceeds the local facility limit.");
  const fuelCost = getDepartureFuelCost(origin, design);
  if (state.credits < fuelCost) throw new Error(`Insufficient departure funds (${Math.round(fuelCost).toLocaleString()} cr.).`);
  state.credits = round3(state.credits - fuelCost);
  ship.status = "in_transit";
  ship.destinationId = destinationId;
  ship.journeyRemainingHours = design.travelHours;
  ship.journeyTotalHours = design.travelHours;
  addActivity(state, `${ship.name} departed ${origin.name} for ${destination.name}.`, "ship");
}
export function launchShip(state: GameState, shipId: string, destinationId: string): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  launchShipInPlace(next, ship, destinationId);
  return next;
}

function dispatchAutomatedOutbound(state: GameState, ship: Ship): void {
  const order = ship.routeOrder;
  if (!order) throw new Error("This vessel has no automated route order.");
  const origin = getLocation(state, order.originId);
  const design = getDesign(ship.designId);
  const requested = COMMODITIES.map((commodity) => ({ id: commodity.id, quantity: round3(order.manifest[commodity.id] ?? 0) })).filter((item) => item.quantity > 0);
  if (!requested.length) throw new Error("Add at least one commodity to the route manifest.");
  if (Object.values(ship.cargo).some((value) => (value ?? 0) > 0)) throw new Error("The cargo bay must be empty before an automated loading cycle.");
  let total = 0;
  let purchaseCost = 0;
  for (const item of requested) {
    if (!design.compatible.includes(item.id)) throw new Error(`${design.name} cannot carry ${commodityDefinition(item.id).shortName}.`);
    if (Math.abs(item.quantity / design.slotSizeT - Math.round(item.quantity / design.slotSizeT)) > 0.0001) throw new Error(`Route quantities must use ${design.slotSizeT} t increments.`);
    if (origin.inventory[item.id] + 0.0001 < item.quantity) throw new Error(`The ${origin.name} market lacks enough ${commodityDefinition(item.id).shortName}.`);
    total += item.quantity;
    purchaseCost += getMarketPrice(origin, item.id) * item.quantity;
  }
  if (total > getCargoLoadLimit(origin, design) + 0.0001) throw new Error("The route exceeds local cargo handling capacity.");
  const fuelCost = getDepartureFuelCost(origin, design);
  if (state.credits + 0.0001 < purchaseCost + fuelCost) throw new Error("Insufficient credits for route cargo and departure costs.");
  for (const item of requested) {
    origin.inventory[item.id] = round3(origin.inventory[item.id] - item.quantity);
    ship.cargo[item.id] = item.quantity;
  }
  launchShipInPlace(state, ship, order.destinationId);
}
export function startAutomatedRoute(state: GameState, shipId: string, destinationId: string, manifest: Partial<Record<CommodityId, number>>, repeat = true): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("A route can only be programmed while the vessel is docked.");
  if (ship.locationId === destinationId) throw new Error("Choose a destination different from the vessel's current location.");
  const design = getDesign(ship.designId);
  const normalized: Partial<Record<CommodityId, number>> = {};
  let total = 0;
  for (const commodity of COMMODITIES) {
    const quantity = round3(Number(manifest[commodity.id] ?? 0));
    if (!Number.isFinite(quantity) || quantity < 0) throw new Error("Route quantities must be zero or greater.");
    if (quantity > 0) {
      if (!design.compatible.includes(commodity.id)) throw new Error(`${design.name} cannot carry ${commodity.shortName}.`);
      normalized[commodity.id] = quantity; total += quantity;
    }
  }
  if (total <= 0) throw new Error("Add at least one commodity to the route manifest.");
  if (total > getCargoLoadLimit(getLocation(next, ship.locationId), design) + 0.0001) throw new Error("The planned route exceeds local load capacity.");
  getLocation(next, destinationId);
  ship.routeOrder = { originId: ship.locationId, destinationId, manifest: normalized, repeat, phase: "outbound" };
  dispatchAutomatedOutbound(next, ship);
  addActivity(next, `${ship.name} route set: ${ship.routeOrder.originId} → ${destinationId} → return.`, "system");
  return next;
}
export function stopAutomatedRoute(state: GameState, shipId: string): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship?.routeOrder) throw new Error("This vessel has no automated route.");
  ship.routeOrder.repeat = false;
  addActivity(next, `${ship.name} will stop after its current return journey.`, "system");
  return next;
}

function completeArrival(state: GameState, ship: Ship): void {
  if (!ship.destinationId) return;
  const destination = getLocation(state, ship.destinationId);
  const order = ship.routeOrder;
  let revenue = 0;
  const delivered: string[] = [];
  const remaining: Partial<Record<CommodityId, number>> = {};
  for (const commodity of COMMODITIES) {
    const quantity = ship.cargo[commodity.id] ?? 0;
    if (quantity <= 0) continue;
    const quote = quoteMarketDelivery(destination, commodity.id, quantity);
    if (quote.acceptedT > 0) {
      addCommodityStock(destination, commodity.id, quote.acceptedT);
      revenue += quote.revenue;
      delivered.push(`${quote.acceptedT.toFixed(1)} t ${commodity.shortName} (${quote.tiers.map((tier) => tier.label.toLowerCase()).join(", ")})`);
    }
    if (quote.rejectedT > 0) remaining[commodity.id] = quote.rejectedT;
  }
  state.credits = round3(state.credits + revenue);
  ship.locationId = destination.id;
  ship.status = "docked";
  ship.destinationId = undefined;
  ship.journeyRemainingHours = 0;
  ship.journeyTotalHours = 0;
  ship.cargo = remaining;
  addActivity(state,
    delivered.length
      ? `${ship.name} arrived at ${destination.name}. Sold ${delivered.join("; ")} for ${Math.round(revenue).toLocaleString()} cr.${Object.keys(remaining).length ? " Some cargo was refused and remains aboard." : ""}`
      : `${ship.name} arrived at ${destination.name}. The market refused the entire delivery; cargo remains aboard.`,
    "arrival");
  if (!order) return;
  if (Object.keys(remaining).length) {
    ship.routeOrder = undefined;
    return;
  }
  if (order.phase === "outbound") {
    order.phase = "returning";
    try { launchShipInPlace(state, ship, order.originId); }
    catch (error) {
      ship.routeOrder = undefined;
      addActivity(state, `${ship.name}'s automatic return stopped: ${error instanceof Error ? error.message : "departure failed"}.`, "system");
    }
    return;
  }
  if (order.repeat) {
    order.phase = "outbound";
    try { dispatchAutomatedOutbound(state, ship); }
    catch (error) {
      ship.routeOrder = undefined;
      addActivity(state, `${ship.name}'s next route cycle stopped: ${error instanceof Error ? error.message : "purchase failed"}.`, "system");
    }
  } else {
    ship.routeOrder = undefined;
    addActivity(state, `${ship.name} completed its round trip.`, "system");
  }
}

function nextRandom(state: GameState): number {
  state.randomSeed = (Math.imul(state.randomSeed || 2080, 1664525) + 1013904223) >>> 0;
  return state.randomSeed / 0x100000000;
}

function processSixHourEconomy(state: GameState): void {
  for (const location of state.locations) {
    // Physical stock changes in six-hour tranches, while the displayed clock remains minute-accurate.
    for (const commodity of COMMODITIES) {
      const id = commodity.id;
      let production = (location.productionPerDay[id] ?? 0) / 4;
      const consumption = (location.consumptionPerDay[id] ?? 0) / 4;
      const matchingDeposits = location.deposits.filter((deposit) => deposit.commodityId === id && deposit.remainingReserveT > 0);
      if (matchingDeposits.length) {
        const available = matchingDeposits.reduce((sum, deposit) => sum + deposit.remainingReserveT, 0);
        production = Math.min(production, available);
        let remaining = production;
        for (const deposit of matchingDeposits) {
          const extracted = Math.min(remaining, deposit.remainingReserveT);
          deposit.remainingReserveT = round3(deposit.remainingReserveT - extracted);
          remaining = round3(remaining - extracted);
          if (remaining <= 0) break;
        }
      }
      let energyFactor = 1;
      if (location.energy && location.energy.consumptionMwhPerWeek > 0) {
        const generation = location.energy.generationMwhPerWeek;
        const demand = location.energy.consumptionMwhPerWeek;
        energyFactor = clamp(generation / demand, 0, 1);
        const weeklyBalance = (generation - demand) / 28;
        location.energy.storageMwh = round3(clamp(location.energy.storageMwh + weeklyBalance, 0, location.energy.storageCapacityMwh));
      }
      const produced = production * energyFactor;
      location.inventory[id] = round3(Math.max(0, (location.inventory[id] ?? 0) + produced - consumption));
    }

    // Facility condition is local to its commissioned/service timer, not the calendar year.
    for (const facility of location.facilities) {
      const ageDays = (state.simHours - facility.commissionedAtHours) / 24;
      if (facility.failureStartedAtHours !== undefined) {
        const graceDays = (state.simHours - facility.failureStartedAtHours) / 24;
        if (graceDays > 28) facility.condition = round3(Math.max(0, facility.condition - 0.002));
        continue;
      }
      if (ageDays >= 20) {
        const dailyChance = ageDays < 30 ? 0.0001 : 0.00025;
        if (nextRandom(state) < dailyChance / 4) {
          facility.failureStartedAtHours = state.simHours;
          facility.replacementPartsRequiredT = 1;
          addActivity(state, `${facility.name} at ${location.name} has a component fault. Replacement parts are required within 28 days.`, "economy");
        }
      }
    }
  }
}

function processDailyReview(state: GameState): void {
  for (const location of state.locations) {
    // Market needs are refreshed from current physical stock and real local consumption.
    // These are purchase needs, not virtual goods; actual delivery still waits for a ship.
    for (const commodity of COMMODITIES) {
      const id = commodity.id;
      const stock = location.inventory[id] ?? 0;
      const target = location.targetStock[id] ?? 0;
      const dailyUse = location.consumptionPerDay[id] ?? 0;
      const shortage = Math.max(0, target - stock);
      const profile = location.marketNeeds[id] ?? {
        emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0,
        reserveTargetT: target, storageCapacityT: location.marketCapacity[id] ?? target * 1.75
      };
      profile.emergencyDemandT = dailyUse > 0 && stock < dailyUse * 3
        ? Math.min(shortage, dailyUse * 7)
        : 0;
      const expansionEligible = !!location.colony
        && location.colony.cdl >= 2
        && location.colony.finances.availableCapital > 50000
        && state.simHours >= location.colony.expansionCooldownUntilHours;
      profile.expansionDemandT = expansionEligible
        ? Math.min(Math.max(0, shortage - profile.emergencyDemandT), Math.max(1, target * 0.12))
        : 0;
      profile.operationalDemandT = dailyUse > 0 ? dailyUse * 7 : 0;
      profile.reserveTargetT = target;
      profile.storageCapacityT = location.marketCapacity[id] ?? Math.max(target * 1.75, target + 1);
      location.marketNeeds[id] = profile;
    }

    if (!location.colony) continue;
    const colony = location.colony;
    colony.finances.operatingFunds = round3(Math.max(0, colony.finances.operatingFunds - colony.finances.annualOperatingCosts / 365));
    const yearsByDeposit = location.deposits.filter((deposit) => deposit.remainingReserveT > 0).map((deposit) => deposit.remainingReserveT / Math.max(0.001, deposit.baseAnnualExtractionT));
    const lowestYears = yearsByDeposit.length ? Math.min(...yearsByDeposit) : Infinity;
    if (lowestYears < 2) {
      // Survival and continuity outrank expansion; no automatic new settlement is created.
      colony.expansionCooldownUntilHours = Math.max(colony.expansionCooldownUntilHours, state.simHours + 365 * 24);
    } else if (lowestYears >= 5 && colony.cdl < 5 && colony.finances.availableCapital > 100000) {
      colony.finances.availableCapital = round3(colony.finances.availableCapital - 250);
      colony.finances.committedFunds = round3(colony.finances.committedFunds + 250);
    }
    if (colony.finances.operatingFunds <= 0 && colony.cdl > 0 && state.simHours - colony.lastStrategicReviewHours > WEEK_MINUTES / 60) {
      colony.cdl = Math.max(0, colony.cdl - 1) as 0 | 1 | 2 | 3 | 4 | 5;
      colony.lastStrategicReviewHours = state.simHours;
      addActivity(state, `${location.name} has entered financial retrenchment; its development level has fallen to CDL ${colony.cdl}.`, "economy");
    }
  }
}
function processWeeklyReview(state: GameState): void {
  for (const location of state.locations) {
    if (!location.colony) continue;
    const colony = location.colony;
    const reserveYears = location.deposits.filter((deposit) => deposit.remainingReserveT > 0)
      .map((deposit) => deposit.remainingReserveT / Math.max(0.001, deposit.baseAnnualExtractionT));
    if (reserveYears.length && Math.min(...reserveYears) < 4) {
      addActivity(state, `${location.name} has prioritised prospecting and replacement supply over expansion.`, "economy");
    }
    colony.lastStrategicReviewHours = state.simHours;
  }
}

function tickMinute(state: GameState): void {
  const previousMinute = Math.floor(state.simHours * 60 + 1e-7);
  state.simHours = (previousMinute + 1) / 60;
  for (const order of [...state.productionOrders]) {
    order.remainingHours -= 1 / 60;
    if (order.remainingHours <= 0) {
      const design = getDesign(order.designId);
      state.ships.push({
        id: `SW-${String(state.nextShipNumber).padStart(3, "0")}`,
        name: design.id === "small-solar" ? `Wayfarer ${state.nextShipNumber}` : `Freighter ${state.nextShipNumber}`,
        designId: order.designId, locationId: "earth-surface", status: "docked", cargo: {},
        journeyRemainingHours: 0, journeyTotalHours: 0
      });
      state.nextShipNumber += 1;
      state.productionOrders = state.productionOrders.filter((item) => item.id !== order.id);
      addActivity(state, `A ${design.name} completed construction at the government shipyard.`, "ship");
    }
  }
  for (const ship of state.ships) {
    if (ship.status !== "in_transit") continue;
    ship.journeyRemainingHours -= 1 / 60;
    if (ship.journeyRemainingHours <= 0) completeArrival(state, ship);
  }
  const elapsedMinute = Math.floor(state.simHours * 60 + 1e-7);
  if (elapsedMinute % SIX_HOURS_MINUTES === 0) processSixHourEconomy(state);
  if (elapsedMinute % DAY_MINUTES === 0) processDailyReview(state);
  if (elapsedMinute % WEEK_MINUTES === 0) processWeeklyReview(state);
}

export function advanceMinutes(state: GameState, minutes: number): GameState {
  const next = structuredClone(state);
  const safeMinutes = Math.max(0, Math.min(525600, Math.floor(minutes)));
  for (let minute = 0; minute < safeMinutes; minute += 1) tickMinute(next);
  return next;
}
export function advanceHours(state: GameState, hours: number): GameState {
  return advanceMinutes(state, Math.round(Math.max(0, hours) * HOUR_MINUTES));
}

export function formatGameDate(simHours: number): string {
  const date = new Date(Date.UTC(2080, 0, 1) + simHours * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
export function formatGameClock(simHours: number): string {
  const minutes = ((Math.round(simHours * 60) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
export function formatDuration(hours: number): string {
  const totalMinutes = Math.max(0, Math.round(hours * 60));
  const days = Math.floor(totalMinutes / DAY_MINUTES);
  const remainingHours = Math.floor((totalMinutes % DAY_MINUTES) / HOUR_MINUTES);
  const minutes = totalMinutes % HOUR_MINUTES;
  if (days) return `${days}d ${remainingHours}h`;
  if (remainingHours) return minutes ? `${remainingHours}h ${minutes}m` : `${remainingHours}h`;
  return `${minutes}m`;
}

export function createDiagnostics(state: GameState) {
  return {
    simulationMinute: Math.round(state.simHours * 60),
    sixHourBoundary: Math.round(state.simHours * 60) % SIX_HOURS_MINUTES === 0,
    colonyCount: state.locations.filter((location) => !!location.colony).length,
    depositTonnes: round3(state.locations.reduce((sum, location) => sum + location.deposits.reduce((total, deposit) => total + deposit.remainingReserveT, 0), 0)),
    facilityCount: state.locations.reduce((sum, location) => sum + location.facilities.length, 0)
  };
}
