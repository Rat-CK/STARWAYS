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
  if (currentCargo + quantity > design.capacityT + 0.0001) throw new Error("That load would exceed the vessel's usable cargo capacity.");
  if (location.companyInventory[commodityId] + 0.0001 < quantity) throw new Error("Your company does not own enough of this commodity at this location. Purchase it from the market first.");
  location.companyInventory[commodityId] = round3(location.companyInventory[commodityId] - quantity);
  ship.cargo[commodityId] = round3((ship.cargo[commodityId] ?? 0) + quantity);
  const name = COMMODITIES.find((item) => item.id === commodityId)!.shortName;
  addActivity(next, `${quantity.toFixed(1)} t of ${name} loaded aboard ${ship.name} at ${location.name}.`, "trade");
  return next;
}

export function launchShip(state: GameState, shipId: string, destinationId: string): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("This vessel is not currently docked.");
  if (ship.locationId === destinationId) throw new Error("Choose a different destination.");
  const destination = next.locations.find((item) => item.id === destinationId);
  if (!destination) throw new Error("Destination not found.");
  const design = getDesign(ship.designId);
  const cargoT = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
  if (next.credits < design.fuelCostPerTrip) throw new Error("Insufficient credits for the vessel's fuel and departure costs.");
  next.credits -= design.fuelCostPerTrip;
  ship.status = "in_transit";
  ship.destinationId = destinationId;
  ship.journeyRemainingHours = design.travelHours;
  ship.journeyTotalHours = design.travelHours;
  addActivity(next, cargoT > 0
    ? `${ship.name} departed ${getLocation(next, ship.locationId).name} for ${destination.name} with ${cargoT.toFixed(1)} t aboard.`
    : `${ship.name} departed ${getLocation(next, ship.locationId).name} for ${destination.name} on an empty repositioning leg.`, "ship");
  return next;
}

function completeArrival(state: GameState, ship: Ship): void {
  if (!ship.destinationId) return;
  const destination = getLocation(state, ship.destinationId);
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
  const origin = ship.locationId;
  ship.locationId = destination.id;
  ship.status = "docked";
  ship.destinationId = undefined;
  ship.journeyRemainingHours = 0;
  ship.journeyTotalHours = 0;
  ship.cargo = {};
  addActivity(
    state,
    delivered.length > 0
      ? `${ship.name} arrived at `${destination.name}`. Delivered `${delivered.join(", ")}`; market sale returned `${Math.round(revenue).toLocaleString()}` cr.`
      : `${ship.name} arrived at `${destination.name}` after an empty repositioning leg. No goods were bought or sold.`,
    "arrival"
  );
  void origin;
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