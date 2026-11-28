import { COMMODITIES, SHIP_DESIGNS } from "./seed";
import type { CommodityId, GameState, Location, Ship, ShipDesign } from "./types";

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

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
  const facilityLimit = location.logistics?.cargoHandlingLimitT ?? 8;
  return round3(Math.min(design.capacityT, facilityLimit));
}

export function getDepartureFuelCost(location: Location, design: ShipDesign): number {
  return round3(design.fuelCostPerTrip * (location.logistics?.departureFuelMultiplier ?? 1));
}

export function getMarketPrice(location: Location, commodityId: CommodityId): number {
  const commodity = COMMODITIES.find((item) => item.id === commodityId)!;
  const stock = location.inventory[commodityId];
  const target = location.targetStock[commodityId] || 1;
  const scarcity = Math.pow(target / Math.max(stock, 1), 0.22);
  return Math.round(commodity.basePrice * clamp(scarcity, 0.65, 3.2));
}

function addActivity(state: GameState, message: string, kind: GameState["activities"][number]["kind"]): void {
  state.activities.unshift({
    id: `event-${state.simHours}-${state.activities.length}-${state.nextOrderNumber}`,
    simHours: state.simHours,
    message,
    kind
  });
  state.activities = state.activities.slice(0, 30);
}

export function purchaseGoods(
  state: GameState,
  locationId: string,
  commodityId: CommodityId,
  quantityT: number
): GameState {
  const next = structuredClone(state);
  const location = getLocation(next, locationId);
  const quantity = round3(quantityT);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Enter a quantity greater than zero.");
  if (location.inventory[commodityId] + 0.0001 < quantity) throw new Error("The market does not have enough physical stock.");
  const price = getMarketPrice(location, commodityId);
  const total = price * quantity;
  if (next.credits < total) throw new Error("Your company does not have enough credits.");
  location.inventory[commodityId] = round3(location.inventory[commodityId] - quantity);
  location.companyInventory[commodityId] = round3(location.companyInventory[commodityId] + quantity);
  next.credits = round3(next.credits - total);
  const name = COMMODITIES.find((item) => item.id === commodityId)!.shortName;
  addActivity(next, `Purchased ${quantity.toFixed(1)} t of ${name} at ${location.name} for ${Math.round(total).toLocaleString()} cr.`, "trade");
  return next;
}

export function buyShip(state: GameState, designId: string): GameState {
  const next = structuredClone(state);
  const design = getDesign(designId);
  if ((next.shipyardStock[designId] ?? 0) < 1) throw new Error("No completed vessels of this design are currently in stock.");
  if (next.credits < design.price) throw new Error("Your company cannot afford this vessel.");
  next.shipyardStock[designId] -= 1;
  next.credits -= design.price;
  const ship: Ship = {
    id: `SW-${String(next.nextShipNumber).padStart(3, "0")}`,
    name: design.id === "small-solar" ? `Wayfarer ${next.nextShipNumber}` : `Freighter ${next.nextShipNumber}`,
    designId,
    locationId: "earth-surface",
    status: "docked",
    cargo: {},
    journeyRemainingHours: 0,
    journeyTotalHours: 0
  };
  next.nextShipNumber += 1;
  next.ships.push(ship);
  addActivity(next, `${ship.name} purchased from the government shipyard and assigned to Earth.`, "ship");
  return next;
}

export function commissionShip(state: GameState, designId: string): GameState {
  const next = structuredClone(state);
  const design = getDesign(designId);
  if (next.credits < design.price) throw new Error("Insufficient credits to commission this vessel.");
  if (next.shipyardMaterials.metals < design.metalRequirementT || next.shipyardMaterials.machinery < design.machineryRequirementT) {
    throw new Error("The government shipyard lacks the physical materials required for this build.");
  }
  next.credits -= design.price;
  next.shipyardMaterials.metals -= design.metalRequirementT;
  next.shipyardMaterials.machinery -= design.machineryRequirementT;
  next.productionOrders.push({
    id: `ORD-${String(next.nextOrderNumber).padStart(3, "0")}`,
    designId,
    remainingHours: design.productionHours,
    totalHours: design.productionHours
  });
  next.nextOrderNumber += 1;
  addActivity(next, `Commission accepted for one ${design.name}. Materials reserved; production has entered the shipyard queue.`, "ship");
  return next;
}

export function loadCargo(
  state: GameState,
  shipId: string,
  commodityId: CommodityId,
  quantityT: number
): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("Cargo can only be loaded while a vessel is docked.");
  const design = getDesign(ship.designId);
  if (!design.compatible.includes(commodityId)) throw new Error(`${design.name} cannot transport this commodity in its current configuration.`);
  const location = getLocation(next, ship.locationId);
  const quantity = round3(quantityT);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Enter a quantity greater than zero.");
  if (Math.abs(quantity / design.slotSizeT - Math.round(quantity / design.slotSizeT)) > 0.0001) throw new Error(`Cargo must be loaded in increments of ${design.slotSizeT} t.`);
  const currentCargo = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
  const loadLimit = getCargoLoadLimit(location, design);
  if (currentCargo + quantity > loadLimit + 0.0001) {
    throw new Error(`${location.name}'s facilities can handle up to ${loadLimit} t on this vessel per departure.`);
  }
  if (location.companyInventory[commodityId] + 0.0001 < quantity) throw new Error("Your company does not own enough of this commodity at this location. Purchase it from the market first.");
  location.companyInventory[commodityId] = round3(location.companyInventory[commodityId] - quantity);
  ship.cargo[commodityId] = round3((ship.cargo[commodityId] ?? 0) + quantity);
  const name = COMMODITIES.find((item) => item.id === commodityId)!.shortName;
  addActivity(next, `${quantity.toFixed(1)} t of ${name} loaded aboard ${ship.name} at ${location.name}.`, "trade");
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
  const loadLimit = getCargoLoadLimit(origin, design);
  if (cargoT > loadLimit + 0.0001) throw new Error(`${origin.name}'s facilities cannot dispatch more than ${loadLimit} t aboard this vessel.`);
  const fuelCost = getDepartureFuelCost(origin, design);
  if (state.credits < fuelCost) throw new Error(`Insufficient credits for the ${origin.name} departure fuel and operating charge (${Math.round(fuelCost).toLocaleString()} cr.).`);
  state.credits = round3(state.credits - fuelCost);
  ship.status = "in_transit";
  ship.destinationId = destinationId;
  ship.journeyRemainingHours = design.travelHours;
  ship.journeyTotalHours = design.travelHours;
  addActivity(state, cargoT > 0
    ? `${ship.name} departed ${getLocation(state, ship.locationId).name} for ${destination.name} with ${cargoT.toFixed(1)} t aboard.`
    : `${ship.name} departed ${getLocation(state, ship.locationId).name} for ${destination.name} on an empty repositioning leg.`, "ship");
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
  const requested = COMMODITIES
    .map((commodity) => ({ id: commodity.id, quantity: round3(order.manifest[commodity.id] ?? 0) }))
    .filter((item) => item.quantity > 0);

  if (requested.length === 0) throw new Error("Add at least one commodity to the route manifest.");
  if (Object.values(ship.cargo).some((quantity) => (quantity ?? 0) > 0)) {
    throw new Error("The cargo bay must be empty before an automated loading cycle.");
  }

  let totalTonnes = 0;
  let purchaseCost = 0;
  for (const item of requested) {
    if (!design.compatible.includes(item.id)) {
      throw new Error(`${design.name} cannot carry ${COMMODITIES.find((commodity) => commodity.id === item.id)!.shortName}.`);
    }
    if (Math.abs(item.quantity / design.slotSizeT - Math.round(item.quantity / design.slotSizeT)) > 0.0001) {
      throw new Error(`Route quantities must use ${design.slotSizeT} t cargo-slot increments.`);
    }
    if (origin.inventory[item.id] + 0.0001 < item.quantity) {
      throw new Error(`The ${origin.name} market does not have enough ${COMMODITIES.find((commodity) => commodity.id === item.id)!.shortName} in stock.`);
    }
    totalTonnes += item.quantity;
    purchaseCost += getMarketPrice(origin, item.id) * item.quantity;
  }

  const loadLimit = getCargoLoadLimit(origin, design);
  if (totalTonnes > loadLimit + 0.0001) {
    throw new Error(`${origin.name}'s facilities can load up to ${loadLimit} t on this vessel per departure.`);
  }
  const fuelCost = getDepartureFuelCost(origin, design);
  const requiredCredits = purchaseCost + fuelCost;
  if (state.credits + 0.0001 < requiredCredits) {
    throw new Error(`The route needs ${Math.round(requiredCredits).toLocaleString()} cr. for cargo and departure costs.`);
  }

  for (const item of requested) {
    const price = getMarketPrice(origin, item.id);
    origin.inventory[item.id] = round3(origin.inventory[item.id] - item.quantity);
    ship.cargo[item.id] = item.quantity;
    const name = COMMODITIES.find((commodity) => commodity.id === item.id)!.shortName;
    addActivity(state, `${ship.name} automatically purchased and loaded ${item.quantity.toFixed(1)} t of ${name} at ${origin.name} (${Math.round(price * item.quantity).toLocaleString()} cr.).`, "trade");
  }
  launchShipInPlace(state, ship, order.destinationId);
}

export function startAutomatedRoute(
  state: GameState,
  shipId: string,
  destinationId: string,
  manifest: Partial<Record<CommodityId, number>>,
  repeat = true
): GameState {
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
      normalized[commodity.id] = quantity;
      total += quantity;
    }
  }
  if (total <= 0) throw new Error("Add at least one commodity to the route manifest.");
  const origin = getLocation(next, ship.locationId);
  const loadLimit = getCargoLoadLimit(origin, design);
  if (total > loadLimit + 0.0001) {
    throw new Error(`${origin.name}'s facilities can load up to ${loadLimit} t on this vessel per departure.`);
  }
  for (const quantity of Object.values(normalized)) {
    if (Math.abs((quantity ?? 0) / design.slotSizeT - Math.round((quantity ?? 0) / design.slotSizeT)) > 0.0001) {
      throw new Error(`Route quantities must use ${design.slotSizeT} t cargo-slot increments.`);
    }
  }
  getLocation(next, destinationId);
  ship.routeOrder = {
    originId: ship.locationId,
    destinationId,
    manifest: normalized,
    repeat,
    phase: "outbound"
  };
  dispatchAutomatedOutbound(next, ship);
  addActivity(next, `${ship.name} route programmed: ${getLocation(next, ship.routeOrder.originId).name} → ${getLocation(next, destinationId).name} → return.${repeat ? " Automatic repeat enabled." : ""}`, "system");
  return next;
}

export function stopAutomatedRoute(state: GameState, shipId: string): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship?.routeOrder) throw new Error("This vessel has no automated route to stop.");
  ship.routeOrder.repeat = false;
  addActivity(next, `${ship.name} will finish its current round trip, then stop repeating the route.`, "system");
  return next;
}

function completeArrival(state: GameState, ship: Ship): void {
  if (!ship.destinationId) return;
  const destination = getLocation(state, ship.destinationId);
  const routeOrder = ship.routeOrder;
  let revenue = 0;
  const delivered: string[] = [];
  for (const commodity of COMMODITIES) {
    const quantity = ship.cargo[commodity.id] ?? 0;
    if (quantity <= 0) continue;
    const salePrice = getMarketPrice(destination, commodity.id);
    revenue += quantity * salePrice;
    destination.inventory[commodity.id] = round3(destination.inventory[commodity.id] + quantity);
    delivered.push(`${quantity.toFixed(1)} t ${commodity.shortName}`);
  }
  state.credits = round3(state.credits + revenue);
  ship.locationId = destination.id;
  ship.status = "docked";
  ship.destinationId = undefined;
  ship.journeyRemainingHours = 0;
  ship.journeyTotalHours = 0;
  ship.cargo = {};
  addActivity(
    state,
    delivered.length > 0
      ? `${ship.name} arrived at ${destination.name}. Delivered ${delivered.join(", ")}; market sale returned ${Math.round(revenue).toLocaleString()} cr.`
      : `${ship.name} arrived at ${destination.name} after an empty repositioning leg. No goods were bought or sold.`,
    "arrival"
  );

  if (!routeOrder || ship.routeOrder !== routeOrder) return;

  if (routeOrder.phase === "outbound") {
    routeOrder.phase = "returning";
    try {
      launchShipInPlace(state, ship, routeOrder.originId);
      addActivity(state, `${ship.name} is returning empty to ${getLocation(state, routeOrder.originId).name} under its programmed route.`, "system");
    } catch (error) {
      ship.routeOrder = undefined;
      addActivity(state, `${ship.name}'s automatic return could not launch: ${error instanceof Error ? error.message : "departure failed."} Route automation stopped.`, "system");
    }
    return;
  }

  if (routeOrder.repeat) {
    routeOrder.phase = "outbound";
    try {
      dispatchAutomatedOutbound(state, ship);
    } catch (error) {
      ship.routeOrder = undefined;
      addActivity(state, `${ship.name}'s next automated loading cycle paused: ${error instanceof Error ? error.message : "market purchase failed."} Route automation stopped.`, "system");
    }
  } else {
    ship.routeOrder = undefined;
    addActivity(state, `${ship.name} completed its programmed round trip and is now docked at ${destination.name}.`, "system");
  }
}

function tickOneHour(state: GameState): void {
  state.simHours += 1;

  for (const location of state.locations) {
    for (const commodity of COMMODITIES) {
      const produced = (location.productionPerDay[commodity.id] ?? 0) / 24;
      const demanded = (location.consumptionPerDay[commodity.id] ?? 0) / 24;
      location.inventory[commodity.id] = round3(Math.max(0, location.inventory[commodity.id] + produced - demanded));
    }
  }

  for (const order of [...state.productionOrders]) {
    order.remainingHours -= 1;
    if (order.remainingHours > 0) continue;
    const design = getDesign(order.designId);
    const ship: Ship = {
      id: `SW-${String(state.nextShipNumber).padStart(3, "0")}`,
      name: design.id === "small-solar" ? `Wayfarer ${state.nextShipNumber}` : `Freighter ${state.nextShipNumber}`,
      designId: order.designId,
      locationId: "earth-surface",
      status: "docked",
      cargo: {},
      journeyRemainingHours: 0,
      journeyTotalHours: 0
    };
    state.nextShipNumber += 1;
    state.ships.push(ship);
    state.productionOrders = state.productionOrders.filter((item) => item.id !== order.id);
    addActivity(state, `${ship.name} completed production and is ready for collection at the government shipyard.`, "ship");
  }

  for (const ship of state.ships) {
    if (ship.status !== "in_transit") continue;
    ship.journeyRemainingHours -= 1;
    if (ship.journeyRemainingHours <= 0) completeArrival(state, ship);
  }
}

export function advanceHours(state: GameState, hours: number): GameState {
  const next = structuredClone(state);
  const safeHours = Math.max(0, Math.min(720, Math.floor(hours)));
  for (let hour = 0; hour < safeHours; hour += 1) tickOneHour(next);
  return next;
}

export function formatGameDate(simHours: number): string {
  const date = new Date(Date.UTC(2080, 0, 1) + simHours * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  }).format(date);
}

export function formatDuration(hours: number): string {
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return days > 0 ? `${days}d ${remainingHours}h` : `${remainingHours}h`;
}