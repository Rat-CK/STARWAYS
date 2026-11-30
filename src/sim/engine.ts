import { COMMODITIES, SHIP_DESIGNS } from "./seed";
import { allocateConcurrentDeliveries, allocateProportionally, quoteMarketPurchase } from "./markets";
import { FACILITY_DEFINITIONS, INDUSTRY_RECIPES } from "./economy";
import { calculateColonyIndicators, evaluateColonyCdl, updateColonyPopulation } from "./colonies";
import type { AICompany, CargoTransportContract, CommodityId, FacilityDefinition, FacilityInstance, GameState, Location, MarketBidQuote, MarketOrder, PeoplePopulationSource, PeopleTransportContract, ColonyProcurementOrder, Ship, ShipDesign } from "./types";
import { getContractReservedInboundT, refreshCargoContractBoard, refreshNextCargoContractDeadlineTick, refreshPeopleContractBoard, releaseCargoContractEscrow, releasePeopleContractEscrow } from "./contracts";
import { consumeLocalDemandStock, getMarketAvailableStock, getMarketSurplusTargetT } from "./inventory";
import { transferCommodity } from "./transactions";
import { refreshMarketNeedProfiles } from "./procurement";
import { marketHistoryKey, recordMarketPricePoint } from "./marketHistory";
import { findCrossCompanyMatches } from "./marketOrderMatching";
import { calculateShipTravel, calculateTravel, getJourneyPhase, getJourneyPosition, getJourneyVelocity, journeyFuelBurnBetween } from "./travel";
import { addCompanyWarehouseStock, getCompanyWarehouseAverageCost, getCompanyWarehouseTotalT, reserveCompanyWarehouseStock } from "./companyWarehouse";
import { tickToHours, durationHoursToTicks, addTicks, assertValidSimTick, SIM_TICK_MINUTES, SIM_TICKS_PER_DAY, SIM_TICKS_PER_SIX_HOURS, SIM_TICKS_PER_WEEK } from "./time";

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const HOUR_MINUTES = 60;
const DAY_MINUTES = 1440;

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
/** Legacy distance-free estimate; all real dispatches use calculateShipTravel. */
export function getDepartureFuelRequirement(location: Location, design: ShipDesign, distanceAU = 0, massT = design.referenceMassT): number {
  if (design.solarSail) return 0;
  return round3((design.propellantBaseT + design.propellantPerAUT * Math.max(0, distanceAU))
    * (Math.max(0, massT) / design.referenceMassT) * (location.logistics?.departureFuelMultiplier ?? 1));
}
export function getDepartureFuelCost(location: Location, design: ShipDesign, distanceAU = 0, massT = design.referenceMassT): number {
  return round3(getDepartureFuelRequirement(location, design, distanceAU, massT)
    * (COMMODITIES.find((item) => item.id === "refined-fuels")?.basePrice ?? 0));
}

/** Authoritative estimate used by fleet controls and route planning. */
export function calculateShipJourney(
  state: GameState, shipId: string, originId: string, destinationId: string,
  cargo?: Partial<Record<CommodityId, number>>, departureHours = state.simHours
) {
  const ship = state.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  const origin = getLocation(state, originId);
  const destination = getLocation(state, destinationId);
  const forecastShip = cargo ? { ...ship, cargo } : ship;
  return calculateShipTravel(origin, destination, getDesign(ship.designId), forecastShip, departureHours);
}
export function setShipSailOrientation(state: GameState, shipId: string, orientationDeg: number): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("Sail orientation can only be set while the vessel is docked.");
  if (!getDesign(ship.designId).solarSail) throw new Error("Only solar-sail vessels have sail orientation.");
  ship.sailOrientationDeg = Math.round(clamp(orientationDeg, -80, 80) * 10) / 10;
  return next;
}

export function getShipFuelCapacity(design: ShipDesign): number {
  return design.solarSail ? 0 : round3(design.fuelCapacityT);
}


function commodityDefinition(id: CommodityId) {
  const item = COMMODITIES.find((commodity) => commodity.id === id);
  if (!item) throw new Error(`Unknown commodity: ${id}`);
  return item;
}

function getCompanyCredits(state: GameState, companyId?: string): number {
  if (!companyId || companyId === "player") return state.credits;
  return state.companies.find((company) => company.id === companyId)?.credits ?? 0;
}

function changeCompanyCredits(state: GameState, companyId: string | undefined, delta: number): void {
  if (!companyId || companyId === "player") {
    state.credits = round3(state.credits + delta);
    return;
  }
  const company = state.companies.find((item) => item.id === companyId);
  if (!company) throw new Error(`Unknown vessel owner: ${companyId}`);
  company.credits = round3(company.credits + delta);
}

export function getMarketPrice(location: Location, commodityId: CommodityId): number {
  const definition = commodityDefinition(commodityId);
  const stock = getMarketAvailableStock(location, commodityId);
  const target = getMarketSurplusTargetT(location, commodityId);
  if (stock <= 0) return Math.round(definition.basePrice * 1.85);
  const quote = quoteMarketPurchase(definition.basePrice, stock, target, Math.min(1, stock));
  return quote.averagePrice || Math.round(definition.basePrice * 1.85);
}

/** Marginal price paid by a local market for a physical delivery. */
export function quoteMarketDelivery(location: Location, commodityId: CommodityId, quantityT: number): MarketBidQuote {
  const needs = location.marketNeeds?.[commodityId];
  const target = needs?.reserveTargetT ?? location.targetStock[commodityId] ?? 0;
  const capacity = needs?.storageCapacityT
    ?? location.marketCapacity?.[commodityId]
    ?? Math.max(target * 1.75, target + 1);
  const result = allocateConcurrentDeliveries({
    basePrice: commodityDefinition(commodityId).basePrice,
    currentStockT: location.inventory[commodityId] ?? 0,
    capacityT: capacity,
    reserveTargetT: target,
    needs,
    offers: [{ offerId: "single-delivery", quantityT }]
  })[0];
  return {
    requestedT: result?.requestedT ?? 0,
    acceptedT: result?.acceptedT ?? 0,
    rejectedT: result?.rejectedT ?? 0,
    revenue: result?.revenue ?? 0,
    averagePrice: result?.averagePrice ?? 0,
    tiers: result?.tiers ?? []
  };
}


const isActiveMarketOrder = (order: MarketOrder) => order.status === "open" || order.status === "partial";
const DEFAULT_MARKET_ORDER_DURATION_HOURS = 168;
const MAX_MARKET_ORDER_DURATION_HOURS = 720;

function marketOrderLimitNumber(state: GameState): number {
  return state.nextMarketOrderNumber ?? Math.max(1, state.marketOrders.length + 1);
}

/** Market purchases are physically collected by a docked company vessel, never warehoused on order fill. */
function getDockedPurchaseShip(
  state: GameState,
  ownerCompanyId: string,
  location: Location,
  commodityId: CommodityId
): { ship: Ship; capacityT: number } | undefined {
  const buyerCompany = ownerCompanyId === "player"
    ? undefined
    : state.companies.find((company) => company.id === ownerCompanyId);
  if (ownerCompanyId !== "player" && !buyerCompany) return undefined;
  for (const ship of state.ships) {
    const ownedByBuyer = ownerCompanyId === "player"
      ? !ship.ownerCompanyId || ship.ownerCompanyId === "player"
      : ship.ownerCompanyId === ownerCompanyId && buyerCompany!.shipIds.includes(ship.id);
    if (!ownedByBuyer || ship.status !== "docked" || ship.locationId !== location.id
      || ship.activeContractId || ship.activePeopleContractId || (ship.passengersOnboard ?? 0) > 0) continue;
    const design = getDesign(ship.designId);
    if (!design.compatible.includes(commodityId)) continue;
    const loadedT = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
    const capacityT = Math.max(0, getCargoLoadLimit(location, design) - loadedT);
    if (capacityT > 0) return { ship, capacityT };
  }
  return undefined;
}

function matchBuyMarketOrder(state: GameState, order: MarketOrder, location: Location): void {
  if (!isActiveMarketOrder(order) || order.side !== "buy" || order.remainingT <= 0) return;
  const buyer = order.ownerCompanyId === "player"
    ? undefined
    : state.companies.find((company) => company.id === order.ownerCompanyId);
  if (order.ownerCompanyId !== "player" && !buyer) return;
  const pickup = getDockedPurchaseShip(state, order.ownerCompanyId, location, order.commodityId);
  if (!pickup) return;
  const quantityToQuote = Math.min(order.remainingT, pickup.capacityT);
  if (quantityToQuote <= 0) return;
  const commodity = commodityDefinition(order.commodityId);
  const quote = quoteMarketPurchase(
    commodity.basePrice,
    getMarketAvailableStock(location, order.commodityId),
    getMarketSurplusTargetT(location, order.commodityId),
    quantityToQuote
  );
  let filledT = 0;
  let spent = 0;
  for (const tier of quote.tiers) {
    if (tier.unitPrice > order.limitPriceCreditsPerT) break;
    filledT = round3(filledT + tier.quantityT);
    spent = round3(spent + tier.quantityT * tier.unitPrice);
  }
  if (filledT <= 0) return;

  const oldEscrow = order.escrowedFundsCredits;
  const newRemaining = round3(Math.max(0, order.remainingT - filledT));
  const newEscrow = round3(newRemaining * order.limitPriceCreditsPerT);
  const refund = round3(oldEscrow - spent - newEscrow);
  if (refund < -0.001) throw new Error("Market buy-order escrow invariant failed.");

  location.inventory[order.commodityId] = round3(Math.max(0, (location.inventory[order.commodityId] ?? 0) - filledT));
  pickup.ship.cargo[order.commodityId] = round3((pickup.ship.cargo[order.commodityId] ?? 0) + filledT);
  order.remainingT = newRemaining;
  order.escrowedFundsCredits = newEscrow;
  changeCompanyCredits(state, order.ownerCompanyId, Math.max(0, refund));
  order.status = newRemaining <= 0.0001 ? "filled" : "partial";
  recordMarketTrade(state, location.id, order.commodityId, order.ownerCompanyId, "local-market", filledT, spent);
  addActivity(state,
    (buyer?.name ?? "STARWAYS") + " buy order " + order.id + " at " + location.name + " filled "
      + filledT.toFixed(3) + " t " + commodity.shortName + " loaded aboard " + pickup.ship.name + " for "
      + Math.round(spent).toLocaleString("en-GB") + " cr.",
    "trade");
}

function matchSellMarketOrder(state: GameState, order: MarketOrder, location: Location): void {
  if (!isActiveMarketOrder(order) || order.side !== "sell" || order.remainingT <= 0) return;
  const quote = quoteMarketDelivery(location, order.commodityId, order.remainingT);
  let filledT = 0;
  let revenue = 0;
  for (const tier of quote.tiers) {
    // Delivery bid tiers are ordered from highest to lowest value.
    if (tier.unitPrice < order.limitPriceCreditsPerT) break;
    filledT = round3(filledT + tier.quantityT);
    revenue = round3(revenue + tier.quantityT * tier.unitPrice);
  }
  if (filledT <= 0) return;

  location.inventory[order.commodityId] = round3((location.inventory[order.commodityId] ?? 0) + filledT);
  order.remainingT = round3(Math.max(0, order.remainingT - filledT));
  changeCompanyCredits(state, order.ownerCompanyId, revenue);
  order.status = order.remainingT <= 0.0001 ? "filled" : "partial";
  recordMarketTrade(state, location.id, order.commodityId, "local-market", order.ownerCompanyId, filledT, revenue);
  addActivity(state,
    "Sell order " + order.id + " at " + location.name + " filled " + filledT.toFixed(3) + " t " + commodityDefinition(order.commodityId).shortName + " for " + Math.round(revenue).toLocaleString("en-GB") + " cr.",
    "trade");
}

function matchIntercompanyOrders(state: GameState, location: Location, commodityId: CommodityId): void {
  const eligible = state.marketOrders.filter((order) =>
    order.locationId === location.id && order.commodityId === commodityId && isActiveMarketOrder(order)
  );
  const byId = new Map(eligible.map((order) => [order.id, order]));

  for (const match of findCrossCompanyMatches(eligible)) {
    const buy = byId.get(match.buyOrderId);
    const sell = byId.get(match.sellOrderId);
    if (!buy || !sell || !isActiveMarketOrder(buy) || !isActiveMarketOrder(sell)) continue;
    const buyer = buy.ownerCompanyId === "player"
      ? undefined
      : state.companies.find((company) => company.id === buy.ownerCompanyId);
    const seller = sell.ownerCompanyId === "player"
      ? undefined
      : state.companies.find((company) => company.id === sell.ownerCompanyId);
    if (buy.ownerCompanyId !== "player" && !buyer) continue;
    if (sell.ownerCompanyId !== "player" && !seller) continue;

    const pickup = getDockedPurchaseShip(state, buy.ownerCompanyId, location, commodityId);
    if (!pickup) continue;
    const filledT = round3(Math.min(match.quantityT, buy.remainingT, sell.remainingT, pickup.capacityT));
    const spent = round3(filledT * match.executionPriceCreditsPerT);
    const newBuyRemaining = round3(Math.max(0, buy.remainingT - filledT));
    const newEscrow = round3(newBuyRemaining * buy.limitPriceCreditsPerT);
    const refund = round3(buy.escrowedFundsCredits - spent - newEscrow);
    if (filledT <= 0 || refund < -0.001) throw new Error("Cross-company market settlement invariant failed.");

    pickup.ship.cargo[commodityId] = round3((pickup.ship.cargo[commodityId] ?? 0) + filledT);

    changeCompanyCredits(state, buy.ownerCompanyId, Math.max(0, refund));
    changeCompanyCredits(state, sell.ownerCompanyId, spent);
    buy.remainingT = newBuyRemaining;
    buy.escrowedFundsCredits = newEscrow;
    sell.remainingT = round3(Math.max(0, sell.remainingT - filledT));
    buy.status = newBuyRemaining <= 0.0001 ? "filled" : "partial";
    sell.status = sell.remainingT <= 0.0001 ? "filled" : "partial";

    const buyerName = buyer?.name ?? "STARWAYS";
    const sellerName = seller?.name ?? "STARWAYS";
    recordMarketTrade(state, location.id, commodityId, buy.ownerCompanyId, sell.ownerCompanyId, filledT, spent);
    addActivity(state,
      buyerName + " bought " + filledT.toFixed(3) + " t of " + commodityDefinition(commodityId).shortName
        + " from " + sellerName + " at " + location.name + " aboard " + pickup.ship.name + " for "
        + Math.round(spent).toLocaleString("en-GB") + " cr.",
      "trade");
  }
}

function matchMarketOrdersAtLocation(state: GameState, locationId: string, commodityId?: CommodityId): void {
  const location = getLocation(state, locationId);
  const commodities = commodityId ? [commodityId] : COMMODITIES.map((item) => item.id);
  for (const id of commodities) {
    matchIntercompanyOrders(state, location, id);
    const orders = state.marketOrders.filter((order) =>
      order.locationId === locationId && order.commodityId === id && isActiveMarketOrder(order)
    );
    const buys = orders.filter((order) => order.side === "buy")
      .sort((a, b) => b.limitPriceCreditsPerT - a.limitPriceCreditsPerT
        || a.createdAtHours - b.createdAtHours || a.id.localeCompare(b.id));
    const sells = orders.filter((order) => order.side === "sell")
      .sort((a, b) => a.limitPriceCreditsPerT - b.limitPriceCreditsPerT
        || a.createdAtHours - b.createdAtHours || a.id.localeCompare(b.id));
    for (const order of buys) matchBuyMarketOrder(state, order, location);
    for (const order of sells) matchSellMarketOrder(state, order, location);
  }
}

function processMarketOrderExpiries(state: GameState): void {
  const scheduledExpiry = state.nextMarketOrderExpiryTick ?? -1;
  if (scheduledExpiry < 0 || state.simTick < scheduledExpiry) return;

  let nextExpiry = Infinity;
  for (const order of state.marketOrders) {
    if (!isActiveMarketOrder(order)) continue;
    const expiryTick = order.expiresAtTick ?? Math.ceil(order.expiresAtHours * 4 - 1e-9);
    if (state.simTick < expiryTick) {
      nextExpiry = Math.min(nextExpiry, expiryTick);
      continue;
    }
    const location = state.locations.find((item) => item.id === order.locationId);
    if (order.side === "buy") {
      changeCompanyCredits(state, order.ownerCompanyId, order.escrowedFundsCredits);
      order.escrowedFundsCredits = 0;
    } else if (location && order.ownerCompanyId === "player") {
      location.companyInventory[order.commodityId] = round3(
        (location.companyInventory[order.commodityId] ?? 0) + order.remainingT
      );
    } else if (location) {
      const company = state.companies.find((item) => item.id === order.ownerCompanyId);
      if (company) {
        addCompanyWarehouseStock(
          company, location.id, order.commodityId, order.remainingT,
          order.reservedCostBasisCreditsPerT ?? commodityDefinition(order.commodityId).basePrice
        );
      }
    }
    order.status = "expired";
    addActivity(state, "Market order " + order.id + " expired at " + (location?.name ?? order.locationId) + "; its unfilled reservation was released.", "trade");
  }
  state.nextMarketOrderExpiryTick = Number.isFinite(nextExpiry) ? nextExpiry : -1;
}

function processMarketOrders(state: GameState): void {
  for (const location of state.locations) matchMarketOrdersAtLocation(state, location.id);
}

export function placeMarketOrder(
  state: GameState,
  locationId: string,
  commodityId: CommodityId,
  side: "buy" | "sell",
  quantityT: number,
  limitPriceCreditsPerT: number,
  durationHours = DEFAULT_MARKET_ORDER_DURATION_HOURS
): GameState {
  const next = structuredClone(state);
  const location = getLocation(next, locationId);
  const quantity = round3(quantityT);
  const limitPrice = Math.round(limitPriceCreditsPerT);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Order quantity must be greater than zero.");
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) throw new Error("Enter a positive limit price per tonne.");
  if (!Number.isFinite(durationHours) || durationHours < 1 || durationHours > MAX_MARKET_ORDER_DURATION_HOURS) {
    throw new Error("Market orders must remain active for between one hour and thirty days.");
  }

  let escrowedFundsCredits = 0;
  if (side === "buy") {
    escrowedFundsCredits = round3(quantity * limitPrice);
    if (next.credits + 0.0001 < escrowedFundsCredits) {
      throw new Error("Not enough available capital to reserve the full buy-order value.");
    }
    next.credits = round3(next.credits - escrowedFundsCredits);
  } else {
    const contractReservations = next.contracts
      .filter((contract) => contract.status === "accepted"
        && contract.originId === locationId && contract.commodityId === commodityId)
      .reduce((sum, contract) => sum + contract.quantityT, 0);
    const availableCompanyStock = Math.max(0, (location.companyInventory[commodityId] ?? 0) - contractReservations);
    if (availableCompanyStock + 0.0001 < quantity) {
      throw new Error("Sell orders require uncommitted physical company stock at this location.");
    }
    location.companyInventory[commodityId] = round3(Math.max(0, (location.companyInventory[commodityId] ?? 0) - quantity));
  }

  const number = marketOrderLimitNumber(next);
  const order: MarketOrder = {
    id: "MKT-" + String(number).padStart(4, "0"),
    locationId,
    ownerCompanyId: "player",
    side,
    commodityId,
    quantityT: quantity,
    remainingT: quantity,
    limitPriceCreditsPerT: limitPrice,
    createdAtHours: next.simHours,
    expiresAtHours: next.simHours + durationHours,
    expiresAtTick: addTicks(next.simTick, durationHoursToTicks(durationHours)),
    status: "open",
    escrowedFundsCredits
  };
  next.marketOrders.push(order);
  next.nextMarketOrderNumber = number + 1;
  next.nextMarketOrderExpiryTick = next.nextMarketOrderExpiryTick !== undefined && next.nextMarketOrderExpiryTick >= 0
    ? Math.min(next.nextMarketOrderExpiryTick, order.expiresAtTick!)
    : order.expiresAtTick!;
  addActivity(next, side.toUpperCase() + " order " + order.id + " placed at " + location.name + ": " + quantity.toFixed(3) + " t " + commodityDefinition(commodityId).shortName + " at limit " + limitPrice.toLocaleString("en-GB") + " cr/t.", "trade");
  matchMarketOrdersAtLocation(next, locationId, commodityId);
  return next;
}

export function cancelMarketOrder(state: GameState, orderId: string): GameState {
  const next = structuredClone(state);
  const order = next.marketOrders.find((item) => item.id === orderId);
  if (!order || !isActiveMarketOrder(order)) throw new Error("This market order is no longer active.");
  if (order.ownerCompanyId !== "player") throw new Error("Only player-owned market orders can be withdrawn.");
  const location = getLocation(next, order.locationId);
  if (order.side === "buy") {
    changeCompanyCredits(next, order.ownerCompanyId, order.escrowedFundsCredits);
    order.escrowedFundsCredits = 0;
  } else {
    location.companyInventory[order.commodityId] = round3(
      (location.companyInventory[order.commodityId] ?? 0) + order.remainingT
    );
  }
  order.status = "cancelled";
  addActivity(next, "Market order " + order.id + " cancelled; its unfilled reservation was released.", "trade");
  return next;
}

export function getFacilityDefinition(definitionId: string) {
  const definition = FACILITY_DEFINITIONS.find((item) => item.id === definitionId);
  if (!definition) throw new Error(`Unknown facility definition: ${definitionId}`);
  return definition;
}

function recordMarketTrade(
  state: GameState,
  locationId: string,
  commodityId: CommodityId,
  buyerCompanyId: string,
  sellerCompanyId: string,
  quantityT: number,
  totalValueCredits: number
): void {
  if (quantityT <= 0 || totalValueCredits < 0) return;
  const number = state.nextMarketTradeNumber ?? 1;
  state.marketTrades.push({
    id: "TRD-" + String(number).padStart(5, "0"),
    simHours: state.simHours,
    locationId,
    commodityId,
    buyerCompanyId,
    sellerCompanyId,
    quantityT: round3(quantityT),
    priceCreditsPerT: round3(totalValueCredits / quantityT),
    totalValueCredits: round3(totalValueCredits)
  });
  state.nextMarketTradeNumber = number + 1;
  if (state.marketTrades.length > 300) state.marketTrades.splice(0, state.marketTrades.length - 300);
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
    designId, ownerCompanyId: "player", locationId: "earth-surface", status: "docked", cargo: {},
    journeyRemainingHours: 0, journeyTotalHours: 0, passengersOnboard: 0, fuelT: design.fuelCapacityT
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
  next.productionOrders.push({
    id: `ORD-${String(next.nextOrderNumber).padStart(3, "0")}`,
    designId, remainingHours: design.productionHours, totalHours: design.productionHours,
    completesAtTick: addTicks(next.simTick, durationHoursToTicks(design.productionHours))
  });
  next.nextOrderNumber += 1;
  addActivity(next, `Commission accepted for one ${design.name}. Materials reserved.`, "ship");
  return next;
}
export function acceptCargoContract(state: GameState, contractId: string, shipId: string): GameState {
  const next = structuredClone(state);
  const contract = next.contracts.find((item) => item.id === contractId);
  if (!contract || contract.status !== "available") throw new Error("This freight offer is no longer available.");
  if (next.simTick > (contract.pickupDeadlineTick ?? Math.ceil(contract.pickupDeadlineHours * 4 - 1e-9))) throw new Error("The pickup deadline for this offer has passed.");
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a company vessel first.");
  if (ship.ownerCompanyId && ship.ownerCompanyId !== "player") throw new Error("Only a player-owned vessel can accept this offer.");
  if (ship.status !== "docked" || ship.locationId !== contract.originId) throw new Error("The selected vessel must be docked at the contract pickup location.");
  if (ship.activeContractId || ship.activePeopleContractId || ship.routeOrder) throw new Error("The selected vessel is already assigned to an operation.");
  if (Object.values(ship.cargo).some((value) => (value ?? 0) > 0)) throw new Error("The selected vessel must have an empty cargo hold.");
  const design = getDesign(ship.designId);
  if (!design.compatible.includes(contract.commodityId)) throw new Error(`${design.name} cannot carry this contract commodity.`);
  const origin = getLocation(next, contract.originId);
  const destination = getLocation(next, contract.destinationId);
  if (contract.quantityT > design.capacityT || contract.quantityT > getCargoLoadLimit(origin, design)) {
    throw new Error("The contract quantity exceeds this vessel or pickup port capacity.");
  }
  if (Math.abs(contract.quantityT / design.slotSizeT - Math.round(contract.quantityT / design.slotSizeT)) > 0.0001) {
    throw new Error(`This contract requires cargo in ${design.slotSizeT} t increments.`);
  }
  if (getMarketAvailableStock(origin, contract.commodityId) + 0.0001 < contract.quantityT) {
    throw new Error("The origin no longer has enough surplus stock after essential reserves and development commitments.");
  }
  const capacity = destination.marketNeeds[contract.commodityId]?.storageCapacityT
    ?? destination.marketCapacity[contract.commodityId]
    ?? Infinity;
  const reservedInbound = getContractReservedInboundT(next, destination.id, contract.commodityId);
  if ((destination.inventory[contract.commodityId] ?? 0) + reservedInbound + contract.quantityT > capacity + 0.0001) {
    throw new Error("The destination no longer has enough reserved receiving capacity for this cargo.");
  }

  // Acceptance reserves existing physical stock in the company's warehouse.
  origin.inventory[contract.commodityId] = round3(origin.inventory[contract.commodityId] - contract.quantityT);
  origin.companyInventory[contract.commodityId] = round3(origin.companyInventory[contract.commodityId] + contract.quantityT);
  contract.status = "accepted";
  contract.assignedShipId = ship.id;
  ship.activeContractId = contract.id;
  addActivity(next, `${ship.name} accepted ${contract.id}: ${contract.quantityT.toFixed(1)} t ${commodityDefinition(contract.commodityId).shortName} for delivery to ${destination.name}.`, "trade");
  return next;
}

export function pickupCargoContract(state: GameState, contractId: string): GameState {
  const next = structuredClone(state);
  const contract = next.contracts.find((item) => item.id === contractId);
  if (!contract || contract.status !== "accepted") throw new Error("This contract is not awaiting cargo pickup.");
  if (next.simTick > (contract.pickupDeadlineTick ?? Math.ceil(contract.pickupDeadlineHours * 4 - 1e-9))) throw new Error("The pickup deadline for this contract has passed.");
  const ship = next.ships.find((item) => item.id === contract.assignedShipId);
  if (!ship || ship.activeContractId !== contract.id) throw new Error("The assigned vessel is no longer available for this contract.");
  if (ship.status !== "docked" || ship.locationId !== contract.originId) throw new Error("The assigned vessel must be docked at the pickup location.");
  if (Object.values(ship.cargo).some((value) => (value ?? 0) > 0)) throw new Error("The vessel must have an empty cargo hold before contract pickup.");
  const origin = getLocation(next, contract.originId);
  if ((origin.companyInventory[contract.commodityId] ?? 0) + 0.0001 < contract.quantityT) {
    throw new Error("The reserved company cargo is no longer available at the pickup location.");
  }

  transferCommodity(origin.companyInventory, ship.cargo, contract.commodityId, contract.quantityT);
  contract.status = "picked_up";
  contract.pickedUpAtHours = next.simHours;
  addActivity(next, `${ship.name} collected ${contract.quantityT.toFixed(1)} t of ${commodityDefinition(contract.commodityId).shortName} under ${contract.id}.`, "trade");
  return next;
}

function settleCargoContractInPlace(state: GameState, ship: Ship, contract: CargoTransportContract): boolean {
  if (contract.status !== "picked_up" || contract.assignedShipId !== ship.id) return false;
  if (ship.status !== "docked" || ship.locationId !== contract.destinationId) return false;
  if (state.simTick > (contract.deliveryDeadlineTick ?? Math.ceil(contract.deliveryDeadlineHours * 4 - 1e-9))) return false;
  const destination = getLocation(state, contract.destinationId);
  const carried = ship.cargo[contract.commodityId] ?? 0;
  if (carried + 0.0001 < contract.quantityT) return false;
  const capacity = destination.marketNeeds[contract.commodityId]?.storageCapacityT
    ?? destination.marketCapacity[contract.commodityId]
    ?? Infinity;
  if ((destination.inventory[contract.commodityId] ?? 0) + contract.quantityT > capacity + 0.0001) return false;

  transferCommodity(ship.cargo, destination.inventory, contract.commodityId, contract.quantityT);

  const payment = releaseCargoContractEscrow(state, contract, false);
  changeCompanyCredits(state, ship.ownerCompanyId, payment);
  contract.status = "completed";
  contract.completedAtHours = state.simHours;
  ship.activeContractId = undefined;
  addActivity(state, `${ship.name} fulfilled ${contract.id} at ${destination.name}. Delivered ${contract.quantityT.toFixed(1)} t of ${commodityDefinition(contract.commodityId).shortName}; ${Math.round(payment).toLocaleString()} cr. released from escrow.`, "arrival");
  return true;
}

export function completeCargoContract(state: GameState, contractId: string): GameState {
  const next = structuredClone(state);
  const contract = next.contracts.find((item) => item.id === contractId);
  if (!contract || contract.status !== "picked_up") throw new Error("This contract is not awaiting delivery.");
  const ship = next.ships.find((item) => item.id === contract.assignedShipId);
  if (!ship) throw new Error("The contract's assigned vessel cannot be found.");
  if (!settleCargoContractInPlace(next, ship, contract)) {
    throw new Error("Delivery cannot be settled yet. Check the deadline, cargo manifest and destination storage capacity.");
  }
  return next;
}

function processCargoContractDeadlines(state: GameState): void {
  const nextDeadline = state.nextCargoContractDeadlineTick ?? -1;
  if (nextDeadline < 0 || state.simTick < nextDeadline) return;
  for (const contract of state.contracts) {
    const pickupExpired = (contract.status === "available" || contract.status === "accepted")
      && state.simTick >= (contract.pickupDeadlineTick ?? Math.ceil(contract.pickupDeadlineHours * 4 - 1e-9));
    const deliveryExpired = contract.status === "picked_up"
      && state.simTick >= (contract.deliveryDeadlineTick ?? Math.ceil(contract.deliveryDeadlineHours * 4 - 1e-9));
    if (!pickupExpired && !deliveryExpired) continue;

    if (contract.status === "accepted") {
      const origin = getLocation(state, contract.originId);
      const reserved = Math.min(contract.quantityT, origin.companyInventory[contract.commodityId] ?? 0);
      if (reserved > 0) transferCommodity(origin.companyInventory, origin.inventory, contract.commodityId, reserved);
    }
    const ship = contract.assignedShipId
      ? state.ships.find((item) => item.id === contract.assignedShipId)
      : undefined;
    if (ship?.activeContractId === contract.id) ship.activeContractId = undefined;

    releaseCargoContractEscrow(state, contract, true);
    contract.status = deliveryExpired ? "breached" : "expired";
    addActivity(state,
      deliveryExpired
        ? `${contract.id} was breached after its delivery deadline. The cargo remains aboard ${ship?.name ?? "the assigned vessel"}; the escrow was returned to ${contract.issuerName}.`
        : `${contract.id} expired before pickup. Reserved cargo was returned to the origin market and the escrow was released.`,
      "economy");
  }
  refreshNextCargoContractDeadlineTick(state);
}


type PopulationGroupKey = Exclude<PeoplePopulationSource, "general">;

function ensurePopulationGroups(location: Location) {
  if (!location.colony) return undefined;
  const colony = location.colony;
  colony.populationGroups ??= {
    residents: Math.max(0, location.population - colony.contractWorkers),
    contractWorkers: colony.contractWorkers,
    rotationalWorkers: 0,
    dependants: 0,
    visitors: 0
  };
  return colony.populationGroups;
}

function removePeopleFromLocation(
  location: Location,
  count: number,
  purpose: PeopleTransportContract["purpose"]
): Partial<Record<PeoplePopulationSource, number>> {
  if (!location.colony) {
    if (location.population + 0.0001 < count) throw new Error("The origin does not have enough people available to travel.");
    location.population = Math.max(0, location.population - count);
    return { general: count };
  }
  const groups = ensurePopulationGroups(location)!;
  let remaining = count;
  const source: Partial<Record<PeoplePopulationSource, number>> = {};
  const priority: PopulationGroupKey[] = purpose === "workforce"
    ? ["residents", "contractWorkers", "rotationalWorkers", "visitors", "dependants"]
    : ["visitors", "residents", "rotationalWorkers", "dependants", "contractWorkers"];
  for (const key of priority) {
    const moved = Math.min(Math.max(0, groups[key]), remaining);
    if (moved <= 0) continue;
    groups[key] -= moved;
    source[key] = moved;
    remaining -= moved;
    if (remaining <= 0) break;
  }
  if (remaining > 0.0001) throw new Error("The origin does not have enough recorded population in its transportable groups.");
  location.population = Math.max(0, location.population - count);
  location.colony.contractWorkers = groups.contractWorkers;
  return source;
}

function restorePeopleToLocation(
  location: Location,
  count: number,
  source: Partial<Record<PeoplePopulationSource, number>> | undefined
): void {
  if (!location.colony) {
    location.population += count;
    return;
  }
  const groups = ensurePopulationGroups(location)!;
  if (source?.general) {
    groups.residents += count;
  } else {
    for (const key of ["residents", "contractWorkers", "rotationalWorkers", "dependants", "visitors"] as const) {
      groups[key] += source?.[key] ?? 0;
    }
  }
  location.population += count;
  location.colony.contractWorkers = groups.contractWorkers;
}

function addPeopleToColony(location: Location, count: number, purpose: PeopleTransportContract["purpose"]): void {
  location.population += count;
  if (!location.colony) return;
  const groups = ensurePopulationGroups(location)!;
  if (purpose === "workforce") {
    groups.contractWorkers += count;
    location.colony.contractWorkers = groups.contractWorkers;
  } else {
    groups.visitors += count;
  }
}

function removeContractWorkers(location: Location, count: number): void {
  if (!location.colony) throw new Error("The workforce destination no longer has a colony administration.");
  const groups = ensurePopulationGroups(location)!;
  if (groups.contractWorkers + 0.0001 < count) throw new Error("The contracted workforce is no longer present at the destination.");
  groups.contractWorkers = Math.max(0, groups.contractWorkers - count);
  location.colony.contractWorkers = groups.contractWorkers;
  location.population = Math.max(0, location.population - count);
}

export function acceptPeopleContract(state: GameState, contractId: string, shipId: string): GameState {
  const next = structuredClone(state);
  const contract = next.peopleContracts.find((item) => item.id === contractId);
  if (!contract || contract.status !== "available") throw new Error("This passenger/workforce offer is no longer available.");
  if (next.simTick > (contract.departureDeadlineTick ?? Math.ceil(contract.departureDeadlineHours * 4 - 1e-9))) throw new Error("The departure deadline for this offer has passed.");
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship || (ship.ownerCompanyId && ship.ownerCompanyId !== "player")) throw new Error("A player-owned vessel is required.");
  if (ship.status !== "docked" || ship.locationId !== contract.originId) throw new Error("The selected vessel must be docked at the passenger origin.");
  if (ship.activeContractId || ship.activePeopleContractId || ship.routeOrder) throw new Error("The vessel is already assigned to an operation.");
  if (Object.values(ship.cargo).some((value) => (value ?? 0) > 0) || (ship.passengersOnboard ?? 0) > 0) {
    throw new Error("Passenger contracts require an empty cargo hold and passenger cabin.");
  }
  const design = getDesign(ship.designId);
  if (design.passengerCapacity < contract.passengerCount) throw new Error("The selected vessel does not have enough passenger berths.");
  const origin = getLocation(next, contract.originId);
  const destination = getLocation(next, contract.destinationId);
  if (origin.population < contract.passengerCount) throw new Error("The origin no longer has enough people available to fulfil this offer.");
  if (contract.purpose === "workforce") {
    if (!destination.colony) throw new Error("A workforce contract requires an administered colony at its destination.");
    const groups = ensurePopulationGroups(destination)!;
    const employmentSlots = destination.colony.capacities?.employmentSlots ?? 0;
    if (employmentSlots - groups.contractWorkers - groups.rotationalWorkers < contract.passengerCount) {
      throw new Error("The destination no longer has enough approved employment capacity.");
    }
  } else if (destination.colony) {
    const capacities = destination.colony.capacities;
    const freeCapacity = Math.min(
      (capacities?.housingPersons ?? Infinity) - destination.population,
      (capacities?.lifeSupportPersons ?? Infinity) - destination.population,
      (capacities?.servicesPersons ?? Infinity) - destination.population
    );
    if (freeCapacity + 0.0001 < contract.passengerCount) throw new Error("The destination has insufficient visitor accommodation and life-support capacity.");
  }
  contract.status = "accepted";
  contract.assignedShipId = ship.id;
  ship.activePeopleContractId = contract.id;
  addActivity(next, ship.name + " accepted " + contract.id + " for " + contract.passengerCount + " " + (contract.purpose === "workforce" ? "contract workers" : "passengers") + ".", "trade");
  return next;
}

export function boardPeopleContract(state: GameState, contractId: string): GameState {
  const next = structuredClone(state);
  const contract = next.peopleContracts.find((item) => item.id === contractId);
  if (!contract || contract.status !== "accepted") throw new Error("This people transport contract is not awaiting embarkation.");
  if (next.simTick > (contract.departureDeadlineTick ?? Math.ceil(contract.departureDeadlineHours * 4 - 1e-9))) throw new Error("The departure deadline for this contract has passed.");
  const ship = next.ships.find((item) => item.id === contract.assignedShipId);
  if (!ship || ship.activePeopleContractId !== contract.id) throw new Error("The assigned vessel is no longer available.");
  if (ship.status !== "docked" || ship.locationId !== contract.originId) throw new Error("The assigned vessel must be docked at the origin to embark passengers.");
  const design = getDesign(ship.designId);
  if (contract.passengerCount > design.passengerCapacity) throw new Error("Passenger count exceeds the ship's available berths.");
  if ((ship.passengersOnboard ?? 0) > 0 || Object.values(ship.cargo).some((value) => (value ?? 0) > 0)) {
    throw new Error("Passengers cannot board while the cargo hold or passenger cabin is occupied.");
  }
  const origin = getLocation(next, contract.originId);
  contract.sourcePopulation = removePeopleFromLocation(origin, contract.passengerCount, contract.purpose);
  ship.passengersOnboard = contract.passengerCount;
  contract.status = "aboard";
  contract.boardedAtHours = next.simHours;
  addActivity(next, ship.name + " embarked " + contract.passengerCount + " people at " + origin.name + " under " + contract.id + ".", "ship");
  return next;
}

function settlePeopleContractArrival(
  state: GameState,
  ship: Ship,
  contract: PeopleTransportContract,
  destination: Location
): void {
  if (contract.status === "aboard" && destination.id === contract.destinationId) {
    if ((ship.passengersOnboard ?? 0) < contract.passengerCount) {
      contract.breachedAtHours ??= state.simHours;
      releasePeopleContractEscrow(state, contract, true);
      contract.status = "breached";
      ship.activePeopleContractId = undefined;
      return;
    }
    if (contract.purpose === "passenger") {
      addPeopleToColony(destination, contract.passengerCount, "passenger");
      ship.passengersOnboard = Math.max(0, ship.passengersOnboard - contract.passengerCount);
      const breached = contract.breachedAtHours !== undefined || state.simTick > (contract.arrivalDeadlineTick ?? Math.ceil(contract.arrivalDeadlineHours * 4 - 1e-9));
      if (breached) {
        releasePeopleContractEscrow(state, contract, true);
        contract.status = "breached";
        addActivity(state, ship.name + " delivered " + contract.passengerCount + " passengers to " + destination.name + " after the contract deadline; no fare was paid.", "arrival");
      } else {
        const payment = releasePeopleContractEscrow(state, contract, false);
        changeCompanyCredits(state, ship.ownerCompanyId, payment);
        contract.status = "completed";
        addActivity(state, ship.name + " delivered " + contract.passengerCount + " passengers to " + destination.name + "; " + Math.round(payment).toLocaleString("en-GB") + " cr. released from escrow.", "arrival");
      }
      contract.arrivedAtHours = state.simHours;
      contract.completedAtHours = state.simHours;
      ship.activePeopleContractId = undefined;
      return;
    }

    addPeopleToColony(destination, contract.passengerCount, "workforce");
    ship.passengersOnboard = 0;
    contract.status = "working";
    contract.arrivedAtHours = state.simHours;
    contract.workEndsAtHours = state.simHours + (contract.employmentTermHours ?? 60 * 24);
    contract.workEndsAtTick = addTicks(state.simTick, durationHoursToTicks(contract.employmentTermHours ?? 60 * 24));
    if (state.simTick > (contract.arrivalDeadlineTick ?? Math.ceil(contract.arrivalDeadlineHours * 4 - 1e-9)) && contract.breachedAtHours === undefined) {
      contract.breachedAtHours = state.simHours;
      releasePeopleContractEscrow(state, contract, true);
    }
    addActivity(state, contract.passengerCount + " contract workers arrived at " + destination.name + " and entered a " + Math.round((contract.employmentTermHours ?? 60 * 24) / 24) + "-day assignment.", "arrival");
    return;
  }

  if (contract.status === "returning" && destination.id === contract.originId) {
    restorePeopleToLocation(destination, contract.passengerCount, contract.sourcePopulation);
    ship.passengersOnboard = Math.max(0, ship.passengersOnboard - contract.passengerCount);
    if (contract.breachedAtHours !== undefined) {
      contract.status = "breached";
      releasePeopleContractEscrow(state, contract, true);
      addActivity(state, contract.passengerCount + " workers returned to " + destination.name + " after a breached assignment; no payment was released.", "arrival");
    } else {
      const payment = releasePeopleContractEscrow(state, contract, false);
      changeCompanyCredits(state, ship.ownerCompanyId, payment);
      contract.status = "completed";
      addActivity(state, contract.passengerCount + " workers completed their term and returned to " + destination.name + "; " + Math.round(payment).toLocaleString("en-GB") + " cr. released from escrow.", "arrival");
    }
    contract.completedAtHours = state.simHours;
    ship.activePeopleContractId = undefined;
  }
}

function processPeopleContractEvents(state: GameState): void {
  for (const contract of state.peopleContracts) {
    if ((contract.status === "available" || contract.status === "accepted")
      && state.simTick >= (contract.departureDeadlineTick ?? Math.ceil(contract.departureDeadlineHours * 4 - 1e-9))) {
      const assigned = contract.assignedShipId ? state.ships.find((item) => item.id === contract.assignedShipId) : undefined;
      if (assigned?.activePeopleContractId === contract.id) assigned.activePeopleContractId = undefined;
      releasePeopleContractEscrow(state, contract, true);
      contract.status = "expired";
      addActivity(state, contract.id + " expired before passenger departure; its escrow was returned to the issuer.", "economy");
      continue;
    }

    if (contract.status === "aboard" && contract.breachedAtHours === undefined
      && state.simTick > (contract.arrivalDeadlineTick ?? Math.ceil(contract.arrivalDeadlineHours * 4 - 1e-9))) {
      contract.breachedAtHours = state.simHours;
      releasePeopleContractEscrow(state, contract, true);
      addActivity(state, contract.id + " missed its passenger arrival deadline; passengers remain aboard until safely delivered.", "economy");
    }

    if (contract.status === "working" && contract.workEndsAtTick !== undefined && state.simTick >= contract.workEndsAtTick) {
      contract.status = "return_due";
      addActivity(state, contract.passengerCount + " contract workers at " + contract.destinationId + " have completed their term and are awaiting return transport.", "economy");
    }

    if (contract.status !== "return_due") continue;
    if (contract.lastReturnAttemptTick !== undefined && state.simTick - contract.lastReturnAttemptTick < SIM_TICKS_PER_DAY) continue;
    contract.lastReturnAttemptTick = state.simTick;
    const ship = contract.assignedShipId ? state.ships.find((item) => item.id === contract.assignedShipId) : undefined;
    const destination = state.locations.find((item) => item.id === contract.destinationId);
    if (!ship || !destination || ship.status !== "docked" || ship.locationId !== contract.destinationId) continue;
    const returnDesign = getDesign(ship.designId);
    const returnPlan = calculateShipTravel(destination, getLocation(state, contract.originId), returnDesign,
      { ...ship, passengersOnboard: contract.passengerCount }, state.simHours).plan;
    const fuelCost = round3(returnPlan.plannedPropellantT * commodityDefinition("refined-fuels").basePrice);
    if ((ship.fuelT ?? 0) + 0.0001 < returnPlan.plannedPropellantT) {
      addActivity(state, ship.name + " cannot start the workforce return: insufficient propellant for the calculated journey.", "economy");
      continue;
    }
    if (getCompanyCredits(state, ship.ownerCompanyId) + 0.0001 < fuelCost) {
      addActivity(state, ship.name + " cannot fund the required workforce return departure; " + Math.round(fuelCost).toLocaleString("en-GB") + " cr. is needed.", "economy");
      continue;
    }
    let removed = false;
    try {
      removeContractWorkers(destination, contract.passengerCount);
      removed = true;
      ship.passengersOnboard = contract.passengerCount;
      contract.status = "returning";
      launchShipInPlace(state, ship, contract.originId);
      addActivity(state, ship.name + " departed " + destination.name + " with " + contract.passengerCount + " returning workers.", "ship");
    } catch (error) {
      if (removed) addPeopleToColony(destination, contract.passengerCount, "workforce");
      ship.passengersOnboard = 0;
      contract.status = "return_due";
      addActivity(state, ship.name + " could not start the workforce return: " + (error instanceof Error ? error.message : "departure unavailable") + ".", "economy");
    }
  }
}

export function sellCargoToMarket(state: GameState, shipId: string, commodityId: CommodityId, quantityT: number): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("Cargo can only be sold while a vessel is docked.");
  if (ship.activeContractId || ship.activePeopleContractId || (ship.passengersOnboard ?? 0) > 0) {
    throw new Error("Contract cargo cannot be sold on the general market.");
  }
  const quantity = round3(quantityT);
  const aboard = Math.max(0, ship.cargo[commodityId] ?? 0);
  if (!Number.isFinite(quantity) || quantity <= 0 || aboard + 0.0001 < quantity) {
    throw new Error("The vessel does not carry that quantity of this commodity.");
  }
  const location = getLocation(next, ship.locationId);
  const quote = quoteMarketDelivery(location, commodityId, quantity);
  if (quote.acceptedT <= 0) throw new Error("The local market has no current demand or storage capacity for this delivery.");
  ship.cargo[commodityId] = round3(Math.max(0, aboard - quote.acceptedT));
  location.inventory[commodityId] = round3((location.inventory[commodityId] ?? 0) + quote.acceptedT);
  changeCompanyCredits(next, ship.ownerCompanyId, quote.revenue);
  recordMarketTrade(next, location.id, commodityId, "local-market", ship.ownerCompanyId ?? "player", quote.acceptedT, quote.revenue);
  addActivity(next, `${ship.name} sold ${quote.acceptedT.toFixed(1)} t of ${commodityDefinition(commodityId).shortName} to the general market at ${location.name} for ${Math.round(quote.revenue).toLocaleString("en-GB")} cr.`, "trade");
  if (quote.rejectedT > 0.0001) addActivity(next, `${quote.rejectedT.toFixed(1)} t of ${commodityDefinition(commodityId).shortName} remained aboard ${ship.name}; the market could not accept the full delivery.`, "system");
  return next;
}

export function loadCargo(state: GameState, shipId: string, commodityId: CommodityId, quantityT: number): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("Cargo can only be loaded while a vessel is docked.");
  if (ship.activeContractId || ship.activePeopleContractId || (ship.passengersOnboard ?? 0) > 0) throw new Error("This vessel is assigned to a passenger or freight contract.");
  const design = getDesign(ship.designId);
  if (!design.compatible.includes(commodityId)) throw new Error(`${design.name} cannot transport this commodity.`);
  const location = getLocation(next, ship.locationId);
  const quantity = round3(quantityT);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Enter a quantity greater than zero.");
  if (Math.abs(quantity / design.slotSizeT - Math.round(quantity / design.slotSizeT)) > 0.0001) throw new Error(`Cargo must be loaded in increments of ${design.slotSizeT} t.`);
  const total = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
  if (total + quantity > getCargoLoadLimit(location, design) + 0.0001) throw new Error(`${location.name}'s facilities can handle up to ${getCargoLoadLimit(location, design)} t per departure.`);
  const warehouseStockT = Math.max(0, location.companyInventory[commodityId] ?? 0);
  const fromWarehouseT = Math.min(warehouseStockT, quantity);
  const marketPurchaseT = round3(quantity - fromWarehouseT);
  if (marketPurchaseT > 0) {
    const availableStockT = getMarketAvailableStock(location, commodityId);
    if (availableStockT + 0.0001 < marketPurchaseT) throw new Error("The local market does not have enough available stock for this pickup.");
    const quote = quoteMarketPurchase(commodityDefinition(commodityId).basePrice, availableStockT, getMarketSurplusTargetT(location, commodityId), marketPurchaseT);
    if (quote.purchasedT + 0.0001 < marketPurchaseT) throw new Error("The market cannot fulfil this vessel pickup.");
    if (next.credits + 0.0001 < quote.totalCost) throw new Error("Your company does not have enough credits to purchase this cargo.");
    location.inventory[commodityId] = round3(Math.max(0, (location.inventory[commodityId] ?? 0) - marketPurchaseT));
    ship.cargo[commodityId] = round3((ship.cargo[commodityId] ?? 0) + marketPurchaseT);
    next.credits = round3(next.credits - quote.totalCost);
    recordMarketTrade(next, location.id, commodityId, "player", "local-market", marketPurchaseT, quote.totalCost);
    addActivity(next, `Purchased ${marketPurchaseT.toFixed(1)} t of ${commodityDefinition(commodityId).shortName} from ${location.name} and loaded it directly aboard ${ship.name} for ${Math.round(quote.totalCost).toLocaleString("en-GB")} cr.`, "trade");
  }
  if (fromWarehouseT > 0) transferCommodity(location.companyInventory, ship.cargo, commodityId, fromWarehouseT);
  addActivity(next, `${quantity.toFixed(1)} t of ${commodityDefinition(commodityId).shortName} loaded aboard ${ship.name} at ${location.name}.`, "trade");
  return next;
}
function launchShipInPlace(state: GameState, ship: Ship, destinationId: string): void {
  if (ship.status !== "docked") throw new Error("This vessel is not currently docked.");
  if (ship.activeContractId) {
    const contract = state.contracts.find((item) => item.id === ship.activeContractId);
    if (contract?.status !== "picked_up") throw new Error("Pick up the accepted contract cargo before departing.");
    if (contract.destinationId !== destinationId) throw new Error("This vessel must travel to its freight contract destination.");
  }
  if (ship.activePeopleContractId) {
    const peopleContract = state.peopleContracts.find((item) => item.id === ship.activePeopleContractId);
    if (!peopleContract) throw new Error("The vessel's passenger assignment cannot be found.");
    const permittedDestination = peopleContract.status === "returning"
      ? peopleContract.originId
      : peopleContract.status === "aboard" ? peopleContract.destinationId : undefined;
    if (!permittedDestination || permittedDestination !== destinationId) {
      throw new Error("This vessel is committed to its current passenger/workforce contract.");
    }
  }
  if (ship.locationId === destinationId) throw new Error("Choose a different destination.");
  const destination = state.locations.find((item) => item.id === destinationId);
  if (!destination) throw new Error("Destination not found.");
  const design = getDesign(ship.designId);
  const origin = getLocation(state, ship.locationId);
  const cargoT = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
  if (cargoT > getCargoLoadLimit(origin, design) + 0.0001) throw new Error("The cargo load exceeds the local facility limit.");
  const calculation = calculateShipTravel(origin, destination, design, ship, state.simHours);
  if (!calculation.feasible) throw new Error(calculation.failureReason ?? "The selected vessel cannot complete this journey.");
  const plan = calculation.plan;
  if ((ship.fuelT ?? 0) + 0.0001 < plan.plannedPropellantT) {
    throw new Error("Insufficient propellant: " + (ship.fuelT ?? 0).toFixed(2) + " t aboard; "
      + plan.plannedPropellantT.toFixed(2) + " t required for the calculated journey. Refuel at " + origin.name + " before departure.");
  }
  if (ship.routeOrder) ship.routeOrder.blockedReason = undefined;
  ship.status = "in_transit";
  ship.destinationId = destinationId;
  ship.journeyRemainingHours = plan.totalHours;
  ship.journeyTotalHours = plan.totalHours;
  ship.journeyArrivalTick = addTicks(state.simTick, durationHoursToTicks(plan.totalHours));
  ship.journeyElapsedHours = 0;
  ship.journeyPhase = getJourneyPhase(plan, 0);
  ship.journeyPlan = plan;
  ship.journeyLegacyFuelSettled = false;
  ship.journeyPropellantConsumedT = 0;
  ship.journeyVelocityMps = 0;
  ship.journeyPositionAU = plan.originPositionAU;
  addActivity(state, `${ship.name} departed ${origin.name} for ${destination.name}.`, "ship");
}
export function refuelShip(state: GameState, shipId: string, requestedT?: number): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("A vessel can only refuel while docked.");
  const design = getDesign(ship.designId);
  const capacity = getShipFuelCapacity(design);
  if (capacity <= 0 || design.solarSail) throw new Error("Solar-sail vessels do not use conventional propellant.");
  const room = round3(Math.max(0, capacity - (ship.fuelT ?? 0)));
  if (room <= 0.0001) throw new Error("The vessel's propellant tanks are already full.");
  const location = getLocation(next, ship.locationId);
  const available = getMarketAvailableStock(location, "refined-fuels");
  const quantity = round3(requestedT === undefined ? Math.min(room, available) : Math.min(room, Number(requestedT)));
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("No surplus refined propellant is available to refuel this vessel.");
  if (available + 0.0001 < quantity) throw new Error(`${location.name} has only ${available.toFixed(2)} t of surplus refined fuel available.`);
  const definition = commodityDefinition("refined-fuels");
  const quote = quoteMarketPurchase(definition.basePrice, available, getMarketSurplusTargetT(location, "refined-fuels"), quantity);
  if (quote.purchasedT + 0.0001 < quantity) throw new Error("The local market cannot supply that quantity of refined propellant.");
  if (getCompanyCredits(next, ship.ownerCompanyId) + 0.0001 < quote.totalCost) throw new Error("Insufficient company funds to purchase refined propellant.");
  location.inventory["refined-fuels"] = round3(location.inventory["refined-fuels"] - quantity);
  ship.fuelT = round3((ship.fuelT ?? 0) + quantity);
  changeCompanyCredits(next, ship.ownerCompanyId, -quote.totalCost);
  addActivity(next, `${ship.name} refuelled ${quantity.toFixed(2)} t at ${location.name} for ${Math.round(quote.totalCost).toLocaleString()} cr.`, "ship");
  if (ship.routeOrder) {
    const order = ship.routeOrder;
    try {
      if (order.phase === "returning") launchShipInPlace(next, ship, order.originId);
      else dispatchAutomatedOutbound(next, ship);
      order.blockedReason = undefined;
    } catch (error) {
      order.blockedReason = error instanceof Error ? error.message : "Route step remains blocked.";
      addActivity(next, `${ship.name}'s route remains blocked: ${order.blockedReason}`, "system");
    }
  }
  return next;
}

export function launchShip(state: GameState, shipId: string, destinationId: string): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  launchShipInPlace(next, ship, destinationId);
  return next;
}

function dispatchAutomatedOutbound(state: GameState, ship: Ship, manifest?: Partial<Record<CommodityId, number>>, destinationId?: string, allowEmpty = false): void {
  const order = ship.routeOrder;
  if (!order) throw new Error("This vessel has no automated route order.");
  const origin = getLocation(state, ship.locationId);
  const design = getDesign(ship.designId);
  const cargoManifest = manifest ?? order.manifest;
  const targetId = destinationId ?? order.destinationId;
  const requested = COMMODITIES.map((commodity) => ({ id: commodity.id, quantity: round3(cargoManifest[commodity.id] ?? 0) })).filter((item) => item.quantity > 0);
  if (!requested.length && !allowEmpty) throw new Error("Add at least one commodity to the route manifest.");
  if (Object.values(ship.cargo).some((value) => (value ?? 0) > 0)) throw new Error("The cargo bay must be empty before an automated loading cycle.");
  let total = 0;
  let purchaseCost = 0;
  for (const item of requested) {
    if (!design.compatible.includes(item.id)) throw new Error(`${design.name} cannot carry ${commodityDefinition(item.id).shortName}.`);
    if (Math.abs(item.quantity / design.slotSizeT - Math.round(item.quantity / design.slotSizeT)) > 0.0001) throw new Error(`Route quantities must use ${design.slotSizeT} t increments.`);
    const available = getMarketAvailableStock(origin, item.id);
    if (available + 0.0001 < item.quantity) throw new Error(`The ${origin.name} market lacks enough surplus ${commodityDefinition(item.id).shortName} after protected reserves.`);
    total += item.quantity;
    const purchaseQuote = quoteMarketPurchase(
      commodityDefinition(item.id).basePrice,
      getMarketAvailableStock(origin, item.id),
      getMarketSurplusTargetT(origin, item.id),
      item.quantity
    );
    if (purchaseQuote.purchasedT + 0.0001 < item.quantity) {
      throw new Error(`The ${origin.name} market cannot supply the requested ${commodityDefinition(item.id).shortName} quantity.`);
    }
    purchaseCost += purchaseQuote.totalCost;
  }
  if (total > getCargoLoadLimit(origin, design) + 0.0001) throw new Error("The route exceeds local cargo handling capacity.");
  const forecastCargo = { ...ship.cargo };
  for (const item of requested) forecastCargo[item.id] = round3((forecastCargo[item.id] ?? 0) + item.quantity);
  const preview = calculateShipTravel(origin, getLocation(state, targetId), design, { ...ship, cargo: forecastCargo }, state.simHours);
  if (!preview.feasible) throw new Error(preview.failureReason ?? "The route is not feasible.");
  if ((ship.fuelT ?? 0) + 0.0001 < preview.plan.plannedPropellantT) {
    throw new Error("Insufficient propellant for route departure: " + preview.plan.plannedPropellantT.toFixed(2) + " t required, " + (ship.fuelT ?? 0).toFixed(2) + " t aboard.");
  }
  if (getCompanyCredits(state, ship.ownerCompanyId) + 0.0001 < purchaseCost) throw new Error("Insufficient credits for route cargo.");
  for (const item of requested) {
    transferCommodity(origin.inventory, ship.cargo, item.id, item.quantity);
  }
  // Cargo is bought from real local stock before launch. Propellant is a
  // separate physical inventory aboard the ship and is consumed by launch.
  changeCompanyCredits(state, ship.ownerCompanyId, -purchaseCost);
  if (total > 0) addActivity(state, `${ship.name} bought ${total.toFixed(1)} t of route cargo at ${origin.name} for ${Math.round(purchaseCost).toLocaleString()} cr.`, "trade");
  launchShipInPlace(state, ship, targetId);
}
export function startAutomatedRoute(
  state: GameState, shipId: string, destinationId: string,
  manifest: Partial<Record<CommodityId, number>>, repeat = true,
  additionalWaypoints: string[] = [],
  returnManifest: Partial<Record<CommodityId, number>> = {}
): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error("Select a vessel first.");
  if (ship.status !== "docked") throw new Error("A route can only be programmed while the vessel is docked.");
  if (ship.activeContractId || ship.activePeopleContractId || (ship.passengersOnboard ?? 0) > 0) throw new Error("A vessel assigned to a passenger or freight contract cannot start an automated trade route.");

  const itinerary = [destinationId, ...additionalWaypoints];
  if (!itinerary.length || itinerary.length > 8) throw new Error("A route must contain between one and eight delivery stops.");
  let previousLocationId = ship.locationId;
  const seen = new Set<string>();
  for (const stopId of itinerary) {
    getLocation(next, stopId);
    if (seen.has(stopId)) throw new Error("An ordered route cannot contain the same delivery stop twice.");
    if (stopId === previousLocationId) throw new Error("Each route leg must travel to a different location.");
    seen.add(stopId);
    previousLocationId = stopId;
  }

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
  if (total > getCargoLoadLimit(getLocation(next, ship.locationId), design) + 0.0001) throw new Error("The planned route exceeds local load capacity.");

  const normalizedReturn: Partial<Record<CommodityId, number>> = {};
  let returnTotal = 0;
  for (const commodity of COMMODITIES) {
    const quantity = round3(Number(returnManifest[commodity.id] ?? 0));
    if (!Number.isFinite(quantity) || quantity < 0) throw new Error("Return quantities must be zero or greater.");
    if (quantity > 0) {
      if (!design.compatible.includes(commodity.id)) throw new Error(`${design.name} cannot carry ${commodity.shortName} on the return leg.`);
      if (Math.abs(quantity / design.slotSizeT - Math.round(quantity / design.slotSizeT)) > 0.0001) throw new Error(`Return quantities must use ${design.slotSizeT} t increments.`);
      normalizedReturn[commodity.id] = quantity;
      returnTotal += quantity;
    }
  }
  if (returnTotal > getCargoLoadLimit(getLocation(next, itinerary[itinerary.length - 1]), design) + 0.0001) {
    throw new Error("The return cargo exceeds destination loading capacity.");
  }
  if (total <= 0 && returnTotal <= 0) throw new Error("Add cargo for at least one direction of the route.");

  ship.routeOrder = {
    originId: ship.locationId, destinationId: itinerary[0], manifest: normalized,
    returnManifest: normalizedReturn, repeat, phase: "outbound", waypoints: itinerary, waypointIndex: 0
  };
  dispatchAutomatedOutbound(next, ship, undefined, undefined, returnTotal > 0);
  addActivity(next, `${ship.name} ordered route: ${ship.routeOrder.originId} → ${itinerary.join(" → ")} → return to base.`, "system");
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

function completeArrivalBatch(state: GameState, arrivingShips: Ship[]): void {
  const remainingByShip = new Map<string, Partial<Record<CommodityId, number>>>();
  const revenueByShip = new Map<string, number>();
  const deliveredByShip = new Map<string, string[]>();
  const destinationByShip = new Map<string, Location>();
  const batches = new Map<string, {
    destination: Location;
    commodityId: CommodityId;
    offers: Array<{ offerId: string; quantityT: number }>;
  }>();

  for (const ship of arrivingShips) {
    if (!ship.destinationId) continue;
    const destination = getLocation(state, ship.destinationId);
    destinationByShip.set(ship.id, destination);
    remainingByShip.set(ship.id, { ...ship.cargo });
    revenueByShip.set(ship.id, 0);
    deliveredByShip.set(ship.id, []);

    if (ship.activeContractId || ship.activePeopleContractId) continue;

    for (const commodity of COMMODITIES) {
      const quantity = ship.cargo[commodity.id] ?? 0;
      if (quantity <= 0) continue;
      const key = `${destination.id}::${commodity.id}`;
      let batch = batches.get(key);
      if (!batch) {
        batch = { destination, commodityId: commodity.id, offers: [] };
        batches.set(key, batch);
      }
      batch.offers.push({ offerId: ship.id, quantityT: quantity });
    }
  }

  // Settle every same-minute delivery together. No ship gets priority merely
  // because it happens to appear earlier in the fleet array.
  for (const batch of batches.values()) {
    const { destination, commodityId } = batch;
    const needs = destination.marketNeeds[commodityId];
    const reserveTarget = needs?.reserveTargetT ?? destination.targetStock[commodityId] ?? 0;
    const capacity = needs?.storageCapacityT
      ?? destination.marketCapacity[commodityId]
      ?? Math.max(reserveTarget * 1.75, reserveTarget + 1);
    const offersRemaining = batch.offers.map((offer) => ({
      offerId: offer.offerId,
      remainingT: round3(offer.quantityT)
    }));
    const procurementOrders = state.colonyProcurementOrders
      .filter((order) => isActiveColonyProcurementOrder(order)
        && order.locationId === destination.id
        && order.commodityId === commodityId
        && order.escrowedFundsCredits > 0)
      .sort((a, b) => b.limitPriceCreditsPerT - a.limitPriceCreditsPerT
        || a.createdAtHours - b.createdAtHours
        || a.id.localeCompare(b.id));

    for (const order of procurementOrders) {
      const orderLocation = state.locations.find((item) => item.id === order.locationId);
      const colony = orderLocation?.colony;
      if (!colony || order.remainingT <= 0) continue;
      const contractReserved = getContractReservedInboundT(state, destination.id, commodityId);
      const otherOrderReserved = getColonyProcurementReservedInboundT(state, destination.id, commodityId, order.id);
      const room = Math.max(0, capacity - (destination.inventory[commodityId] ?? 0) - contractReserved - otherOrderReserved);
      const totalOffered = offersRemaining.reduce((sum, offer) => sum + offer.remainingT, 0);
      const targetFill = Math.min(order.remainingT, room, totalOffered);
      if (targetFill <= 0.0001) continue;

      const shares = allocateProportionally(targetFill, offersRemaining);
      let orderFilledT = 0;
      for (const offer of offersRemaining) {
        const filled = shares.get(offer.offerId) ?? 0;
        if (filled <= 0) continue;
        orderFilledT = round3(orderFilledT + filled);
        offer.remainingT = round3(Math.max(0, offer.remainingT - filled));
        revenueByShip.set(offer.offerId, round3((revenueByShip.get(offer.offerId) ?? 0) + filled * order.limitPriceCreditsPerT));
        const delivered = deliveredByShip.get(offer.offerId) ?? [];
        delivered.push(filled.toFixed(1) + " t " + commodityDefinition(commodityId).shortName + " (colony " + order.priority + " buy order)");
        deliveredByShip.set(offer.offerId, delivered);

        const remainingManifest = remainingByShip.get(offer.offerId) ?? {};
        transferCommodity(remainingManifest, destination.inventory, commodityId, filled);
        if ((remainingManifest[commodityId] ?? 0) <= 0.0001) delete remainingManifest[commodityId];
        remainingByShip.set(offer.offerId, remainingManifest);
      }

      if (orderFilledT <= 0) continue;
      reduceProcurementDemandTiers(destination, order, orderFilledT);
      order.remainingT = round3(Math.max(0, order.remainingT - orderFilledT));
      const spent = round3(Math.min(order.escrowedFundsCredits, orderFilledT * order.limitPriceCreditsPerT));
      order.escrowedFundsCredits = round3(Math.max(0, order.escrowedFundsCredits - spent));
      colony.finances.committedFunds = round3(Math.max(0, colony.finances.committedFunds - spent));
      if (order.remainingT <= 0.0001) {
        if (order.escrowedFundsCredits > 0) {
          colony.finances.committedFunds = round3(Math.max(0, colony.finances.committedFunds - order.escrowedFundsCredits));
          colony.finances.operatingFunds = round3(colony.finances.operatingFunds + order.escrowedFundsCredits);
          order.escrowedFundsCredits = 0;
        }
        order.remainingT = 0;
        order.status = "filled";
      } else {
        order.status = "partial";
      }
      addActivity(state,
        destination.name + " received " + orderFilledT.toFixed(1) + " t " + commodityDefinition(commodityId).shortName
          + " against colony buy order " + order.id + "; " + Math.round(spent).toLocaleString("en-GB") + " cr. paid from escrow.",
        "economy");
    }

    const remainingOffers = offersRemaining
      .filter((offer) => offer.remainingT > 0.0001)
      .map((offer) => ({ offerId: offer.offerId, quantityT: offer.remainingT }));
    const reservedInbound = getContractReservedInboundT(state, destination.id, commodityId)
      + getColonyProcurementReservedInboundT(state, destination.id, commodityId);
    const marketCapacityAfterReservations = Math.max(destination.inventory[commodityId] ?? 0, capacity - reservedInbound);
    const allocations = allocateConcurrentDeliveries({
      basePrice: commodityDefinition(commodityId).basePrice,
      currentStockT: destination.inventory[commodityId] ?? 0,
      capacityT: marketCapacityAfterReservations,
      reserveTargetT: reserveTarget,
      needs,
      offers: remainingOffers
    });
    for (const allocation of allocations) {
      if (allocation.acceptedT <= 0) continue;
      revenueByShip.set(allocation.offerId, round3((revenueByShip.get(allocation.offerId) ?? 0) + allocation.revenue));
      const delivered = deliveredByShip.get(allocation.offerId) ?? [];
      delivered.push(`${allocation.acceptedT.toFixed(1)} t ${commodityDefinition(commodityId).shortName} (${allocation.tiers.map((tier) => tier.label.toLowerCase()).join(", ")})`);
      deliveredByShip.set(allocation.offerId, delivered);

      const remaining = remainingByShip.get(allocation.offerId) ?? {};
      transferCommodity(remaining, destination.inventory, commodityId, allocation.acceptedT);
      if ((remaining[commodityId] ?? 0) <= 0.0001) delete remaining[commodityId];
      remainingByShip.set(allocation.offerId, remaining);
    }
  }

  // The whole same-minute settlement is atomic: return-fuel decisions see
  // the full proceeds from every delivery in the batch.
  const revenueByCompany = new Map<string, number>();
  for (const ship of arrivingShips) {
    const owner = ship.ownerCompanyId ?? "player";
    revenueByCompany.set(owner, round3((revenueByCompany.get(owner) ?? 0) + (revenueByShip.get(ship.id) ?? 0)));
  }
  for (const [owner, revenue] of revenueByCompany) {
    changeCompanyCredits(state, owner, revenue);
  }

  for (const ship of arrivingShips) {
    const destination = destinationByShip.get(ship.id);
    if (!destination) continue;
    const order = ship.routeOrder;
    const revenue = revenueByShip.get(ship.id) ?? 0;
    const delivered = deliveredByShip.get(ship.id) ?? [];
    const remaining = remainingByShip.get(ship.id) ?? { ...ship.cargo };

    ship.locationId = destination.id;
    ship.status = "docked";
    ship.destinationId = undefined;
    ship.journeyRemainingHours = 0;
    ship.journeyTotalHours = 0;
    ship.journeyArrivalTick = undefined;
    ship.journeyElapsedHours = 0;
    ship.journeyPhase = undefined;
    ship.journeyPlan = undefined;
    ship.journeyPropellantConsumedT = 0;
    ship.journeyLegacyFuelSettled = false;
    ship.journeyVelocityMps = 0;
    ship.journeyPositionAU = undefined;
    ship.cargo = remaining;

    const peopleContract = ship.activePeopleContractId
      ? state.peopleContracts.find((item) => item.id === ship.activePeopleContractId)
      : undefined;
    if (peopleContract) {
      settlePeopleContractArrival(state, ship, peopleContract, destination);
      continue;
    }

    const transportContract = ship.activeContractId
      ? state.contracts.find((item) => item.id === ship.activeContractId)
      : undefined;
    if (transportContract) {
      if (transportContract.status === "picked_up" && destination.id === transportContract.destinationId) {
        const settled = settleCargoContractInPlace(state, ship, transportContract);
        if (!settled) {
          addActivity(state, `${ship.name} arrived at ${destination.name} with ${transportContract.id} cargo aboard. Delivery is waiting for receiving capacity or deadline validation.`, "arrival");
        }
      } else {
        addActivity(state, `${ship.name} arrived at ${destination.name} while carrying freight for ${transportContract.id}. Contract cargo remains aboard.`, "arrival");
      }
      continue;
    }

    addActivity(state,
      delivered.length
        ? `${ship.name} arrived at ${destination.name}. Sold ${delivered.join("; ")} for ${Math.round(revenue).toLocaleString()} cr.${Object.keys(remaining).length ? " Some cargo was refused and remains aboard." : ""}`
        : `${ship.name} arrived at ${destination.name}. The market refused the entire delivery; cargo remains aboard.`,
      "arrival");

    if (!order) continue;
    if (Object.keys(remaining).length) {
      ship.routeOrder = undefined;
      continue;
    }
    const itinerary = order.waypoints?.length ? order.waypoints : [order.destinationId];
    if (order.phase === "outbound") {
      const currentIndex = order.waypointIndex ?? 0;
      const nextStop = itinerary[currentIndex + 1];
      if (nextStop) {
        order.waypointIndex = currentIndex + 1;
        order.destinationId = nextStop;
        try {
          dispatchAutomatedOutbound(state, ship);
        } catch (error) {
          order.blockedReason = error instanceof Error ? error.message : "Next leg could not be funded or loaded.";
          addActivity(state, ship.name + "'s route is blocked at " + destination.name + ": " + order.blockedReason, "system");
        }
        continue;
      }
      // An explicit final waypoint at the base completes the route without
      // attempting an impossible zero-distance return.
      if (ship.locationId === order.originId) {
        if (order.repeat) {
          order.waypointIndex = 0;
          order.destinationId = itinerary[0];
          try {
            dispatchAutomatedOutbound(state, ship);
          } catch (error) {
            order.blockedReason = error instanceof Error ? error.message : "Purchase failed.";
            addActivity(state, ship.name + "'s next route cycle is blocked: " + order.blockedReason, "system");
          }
        } else {
          ship.routeOrder = undefined;
          addActivity(state, ship.name + " completed its ordered route at base.", "system");
        }
        continue;
      }
      order.phase = "returning";
      try {
        dispatchAutomatedOutbound(state, ship, order.returnManifest ?? {}, order.originId, true);
      } catch (error) {
        order.blockedReason = error instanceof Error ? error.message : "Return departure failed.";
        addActivity(state, `${ship.name}'s automatic return is blocked: ${order.blockedReason}`, "system");
      }
      continue;
    }
    if (order.repeat) {
      order.phase = "outbound";
      order.waypointIndex = 0;
      order.destinationId = itinerary[0];
      try {
        dispatchAutomatedOutbound(state, ship);
      } catch (error) {
        order.blockedReason = error instanceof Error ? error.message : "Purchase failed.";
        addActivity(state, `${ship.name}'s next route cycle is blocked: ${order.blockedReason}`, "system");
      }
    } else {
      ship.routeOrder = undefined;
      addActivity(state, `${ship.name} completed its ordered route and returned to base.`, "system");
    }
  }
}

function nextRandom(state: GameState): number {
  state.randomSeed = (Math.imul(state.randomSeed || 2080, 1664525) + 1013904223) >>> 0;
  return state.randomSeed / 0x100000000;
}

const SURVEY_PARAMETERS = {
  asteroid: { durationHours: 168, costCredits: 2_500 },
  moon: { durationHours: 336, costCredits: 5_000 },
  planet: { durationHours: 504, costCredits: 15_000 }
} as const;

export function startResourceSurvey(state: GameState, locationId: string, shipId: string): GameState {
  const next = structuredClone(state);
  const location = getLocation(next, locationId);
  if (location.kind !== "asteroid" && location.kind !== "moon" && location.kind !== "planet") throw new Error("This location is not a surveyable surface or resource site.");
  const ship = next.ships.find((item) => item.id === shipId);
  if (!ship || (ship.ownerCompanyId && ship.ownerCompanyId !== "player")) throw new Error("A player-owned survey vessel is required.");
  if (ship.status !== "docked" || ship.locationId !== locationId) throw new Error("The survey vessel must be docked at the resource site.");
  if (ship.activeContractId || ship.routeOrder) throw new Error("The vessel must be free of active contracts and automated routes.");
  if (next.surveyMissions.some((mission) => mission.locationId === locationId && mission.status === "active")) throw new Error("A survey mission is already active at this location.");
  const activeTargets = new Set(next.surveyMissions.filter((mission) => mission.status === "active").map((mission) => mission.depositId));
  const target = location.deposits.find((deposit) => !deposit.discovered && !activeTargets.has(deposit.id));
  if (!target) throw new Error("No unclassified local resource targets remain. A survey cannot create new deposits.");
  const parameters = SURVEY_PARAMETERS[location.kind];
  if (next.credits + 0.0001 < parameters.costCredits) throw new Error("Your company does not have enough credits to fund this survey.");
  next.credits = round3(next.credits - parameters.costCredits);
  const number = next.nextSurveyNumber ?? 1;
  next.surveyMissions.push({
    id: `SUR-${String(number).padStart(3, "0")}`,
    locationId,
    depositId: target.id,
    startedAtHours: next.simHours,
    completesAtHours: next.simHours + parameters.durationHours,
    completesAtTick: addTicks(next.simTick, durationHoursToTicks(parameters.durationHours)),
    costCredits: parameters.costCredits,
    status: "active"
  });
  next.nextSurveyNumber = number + 1;
  addActivity(next, `${ship.name} began a ${parameters.durationHours / 24}-day resource survey at ${location.name}. Survey operations cost ${parameters.costCredits.toLocaleString()} cr.`, "system");
  return next;
}


const FACILITY_REPAIR_HOURS_PER_PART = 24;
const FACILITY_REPAIR_LABOUR_FEE_PER_PART = 2_500;

export function startFacilityRepair(state: GameState, locationId: string, facilityId: string): GameState {
  const next = structuredClone(state);
  const location = getLocation(next, locationId);
  const facility = location.facilities.find((item) => item.id === facilityId);
  if (!facility) throw new Error("The selected facility is not installed at this location.");
  if (facility.failureStartedAtHours === undefined) throw new Error("This facility has no active component failure to repair.");
  if (facility.repairCompletesAtHours !== undefined) throw new Error("A repair is already in progress for this facility.");

  const requiredParts = Math.max(0.1, facility.replacementPartsRequiredT ?? 1);
  if (getMarketAvailableStock(location, "machinery") + 0.0001 < requiredParts) {
    throw new Error("The repair requires " + requiredParts.toFixed(2) + " t of surplus Machine Parts at this location; essential reserves and development commitments are protected.");
  }
  const labourFee = round3(requiredParts * FACILITY_REPAIR_LABOUR_FEE_PER_PART);
  if (next.credits + 0.0001 < labourFee) throw new Error("Insufficient company funds for the repair crew and specialist work.");

  // Parts and funds are committed at work start; they cannot be sold, shipped
  // or spent elsewhere while the repair is underway.
  location.inventory.machinery = round3(Math.max(0, (location.inventory.machinery ?? 0) - requiredParts));
  next.credits = round3(next.credits - labourFee);
  facility.repairStartedAtHours = next.simHours;
  facility.repairCompletesAtHours = next.simHours + requiredParts * FACILITY_REPAIR_HOURS_PER_PART;
  facility.repairCompletesAtTick = addTicks(next.simTick, durationHoursToTicks(requiredParts * FACILITY_REPAIR_HOURS_PER_PART));
  facility.repairPartsReservedT = requiredParts;
  facility.lastBlockedReason = "repairing";
  addActivity(next,
    facility.name + " at " + location.name + " began a " + (requiredParts * FACILITY_REPAIR_HOURS_PER_PART) + "-hour repair using " + requiredParts.toFixed(2) + " t Machine Parts. Specialist labour cost " + labourFee.toLocaleString("en-GB") + " cr.",
    "economy");
  return next;
}


/** Starts a failed facility repair using the colony's own operating funds. */
export function startColonyFacilityRepair(state: GameState, locationId: string, facilityId: string): GameState {
  const next = structuredClone(state);
  const location = getLocation(next, locationId);
  const colony = location.colony;
  if (!colony) throw new Error("This location has no colony finance account.");
  const facility = location.facilities.find((item) => item.id === facilityId);
  if (!facility) throw new Error("The selected facility is not installed at this location.");
  if (facility.failureStartedAtHours === undefined) throw new Error("This facility has no active component failure to repair.");
  if (facility.repairCompletesAtHours !== undefined) throw new Error("A repair is already in progress for this facility.");

  const requiredParts = Math.max(0.1, facility.replacementPartsRequiredT ?? 1);
  if (getMarketAvailableStock(location, "machinery") + 0.0001 < requiredParts) {
    throw new Error("The repair requires " + requiredParts.toFixed(2) + " t of surplus Machine Parts at this location; essential reserves and development commitments are protected.");
  }
  const labourFee = round3(requiredParts * FACILITY_REPAIR_LABOUR_FEE_PER_PART);
  const operatingReserve = colony.finances.annualOperatingCosts / 365 * 14;
  const protectedFunds = operatingReserve + colony.finances.committedFunds;
  if (colony.finances.operatingFunds - protectedFunds + 0.0001 < labourFee) {
    throw new Error("The colony cannot fund this repair without using its 14-day operating reserve or committed funds.");
  }

  location.inventory.machinery = round3(Math.max(0, (location.inventory.machinery ?? 0) - requiredParts));
  colony.finances.operatingFunds = round3(colony.finances.operatingFunds - labourFee);
  facility.repairStartedAtHours = next.simHours;
  facility.repairCompletesAtHours = next.simHours + requiredParts * FACILITY_REPAIR_HOURS_PER_PART;
  facility.repairCompletesAtTick = addTicks(next.simTick, durationHoursToTicks(requiredParts * FACILITY_REPAIR_HOURS_PER_PART));
  facility.repairPartsReservedT = requiredParts;
  facility.lastBlockedReason = "repairing";
  addActivity(next,
    facility.name + " at " + location.name + " began an autonomous colony-funded "
      + (requiredParts * FACILITY_REPAIR_HOURS_PER_PART) + "-hour repair using " + requiredParts.toFixed(2)
      + " t Machine Parts. Colony specialist labour cost " + labourFee.toLocaleString("en-GB") + " cr.",
    "economy");
  return next;
}

function processFacilityRepairs(state: GameState): void {
  for (const location of state.locations) {
    for (const facility of location.facilities) {
      if (facility.repairCompletesAtTick === undefined || state.simTick < facility.repairCompletesAtTick) continue;
      const partsUsed = facility.repairPartsReservedT ?? facility.replacementPartsRequiredT ?? 1;
      facility.condition = Math.max(facility.condition, 0.85);
      facility.failureStartedAtHours = undefined;
      facility.replacementPartsRequiredT = undefined;
      facility.repairStartedAtHours = undefined;
      facility.repairCompletesAtHours = undefined;
      facility.repairCompletesAtTick = undefined;
      facility.repairPartsReservedT = undefined;
      facility.lastServicedAtHours = state.simHours;
      facility.lastBlockedReason = undefined;
      addActivity(state,
        facility.name + " at " + location.name + " completed repairs using " + partsUsed.toFixed(2) + " t Machine Parts. Condition restored to " + Math.round(facility.condition * 100) + "%.",
        "economy");
    }
  }
}

function processResourceSurveys(state: GameState): void {
  for (const mission of state.surveyMissions) {
    if (mission.status !== "active" || mission.completesAtTick === undefined || state.simTick < mission.completesAtTick) continue;
    const location = state.locations.find((item) => item.id === mission.locationId);
    const deposit = location?.deposits.find((item) => item.id === mission.depositId);
    const difficulty = deposit?.extractionDifficulty ?? "extreme";
    const chance = difficulty === "low" ? 0.85 : difficulty === "moderate" ? 0.7 : difficulty === "high" ? 0.5 : 0.3;
    const success = !!deposit && !deposit.discovered && nextRandom(state) < chance;
    mission.resolvedAtHours = state.simHours;
    mission.resolvedAtTick = state.simTick;
    if (success && deposit) {
      deposit.discovered = true;
      mission.status = "revealed";
      addActivity(state, `Survey ${mission.id} at ${location!.name} identified a ${deposit.extractionDifficulty}-confidence ${commodityDefinition(deposit.commodityId).shortName.toLowerCase()} reserve: ${deposit.initialReserveT.toLocaleString()} t estimated initial reserve.`, "economy");
    } else {
      mission.status = "failed";
      addActivity(state, `Survey ${mission.id} at ${location?.name ?? mission.locationId} did not confirm a commercial resource deposit. No reserves were created.`, "economy");
    }
  }
}

const MODE_OUTPUT_FACTOR: Record<FacilityInstance["operatingMode"], number> = {
  automated: 0.1,
  maintained: 0.4,
  staffed: 1
};

function getFacilityOperatingFactor(facility: FacilityInstance, definition: ReturnType<typeof getFacilityDefinition>): number {
  if (!facility.productionEnabled || facility.condition <= 0 || facility.failureStartedAtHours !== undefined) return 0;
  if (definition.category === "power") return clamp(facility.condition, 0, 1);
  const modeFactor = MODE_OUTPUT_FACTOR[facility.operatingMode];
  const workforceFactor = facility.operatingMode === "staffed" && definition.workforce > 0
    ? clamp(facility.staffedWorkers / definition.workforce, 0, 1)
    : 1;
  return clamp(facility.condition, 0, 1) * modeFactor * workforceFactor;
}

function facilityPriority(category: FacilityDefinition["category"]): number {
  switch (category) {
    case "life-support": return 0;
    case "extraction": return 1;
    case "processing": return 2;
    case "manufacturing": return 3;
    case "construction": return 4;
    case "power": return 5;
  }
}

/** Allocate actual six-hour MWh, rather than applying one location-wide ratio. */
function calculateFacilityPowerFactors(location: Location, elapsedHours: number): Map<string, number> {
  const factors = new Map<string, number>();
  for (const facility of location.facilities) factors.set(facility.id, 1);
  const energy = location.energy;
  if (!energy) return factors;

  const intervalWeeks = elapsedHours / 168;
  const baseGeneration = energy.baseGenerationMwhPerWeek ?? energy.generationMwhPerWeek;
  const baseConsumption = energy.baseConsumptionMwhPerWeek ?? energy.consumptionMwhPerWeek;
  energy.baseGenerationMwhPerWeek = baseGeneration;
  energy.baseConsumptionMwhPerWeek = baseConsumption;

  const solarFlux = 1 / Math.pow(Math.max(0.2, location.orbitalRadiusAU ?? 1), 2);
  let solarGenerationPerWeek = 0;
  let facilityDemandPerWeek = 0;
  const powered = location.facilities
    .map((facility) => ({ facility, definition: FACILITY_DEFINITIONS.find((item) => item.id === facility.definitionId) }))
    .filter((item): item is { facility: FacilityInstance; definition: FacilityDefinition } => !!item.definition);

  for (const { facility, definition } of powered) {
    if (facility.failureStartedAtHours !== undefined) continue;
    if (definition.energyMwhPerWeek < 0) {
      solarGenerationPerWeek += -definition.energyMwhPerWeek * clamp(facility.condition, 0, 1) * solarFlux;
      continue;
    }
    if (!facility.productionEnabled || facility.condition <= 0) continue;
    const demand = definition.id === "small-mine" && facility.operatingMode === "staffed"
      ? 10
      : definition.energyMwhPerWeek;
    facilityDemandPerWeek += Math.max(0, demand);
  }

  const generated = Math.max(0, baseGeneration + solarGenerationPerWeek) * intervalWeeks;
  let available = generated + Math.max(0, energy.storageMwh);
  const baseDemand = Math.max(0, baseConsumption) * intervalWeeks;
  const baseUsed = Math.min(available, baseDemand);
  available -= baseUsed;

  const consumers = powered
    .filter(({ facility, definition }) => facility.productionEnabled && facility.failureStartedAtHours === undefined && definition.energyMwhPerWeek > 0 && facility.condition > 0)
    .sort((a, b) =>
      facilityPriority(a.definition.category) - facilityPriority(b.definition.category)
      || a.facility.id.localeCompare(b.facility.id)
    );

  for (const { facility, definition } of consumers) {
    const weeklyDemand = definition.id === "small-mine" && facility.operatingMode === "staffed"
      ? 10
      : definition.energyMwhPerWeek;
    const demand = Math.max(0, weeklyDemand) * intervalWeeks;
    const allocated = Math.min(available, demand);
    factors.set(facility.id, demand > 0 ? clamp(allocated / demand, 0, 1) : 1);
    available = Math.max(0, available - allocated);
  }

  energy.generationMwhPerWeek = Math.max(0, baseGeneration + solarGenerationPerWeek);
  energy.consumptionMwhPerWeek = Math.max(0, baseConsumption + facilityDemandPerWeek);
  energy.storageMwh = round3(clamp(available, 0, energy.storageCapacityMwh));
  return factors;
}

function canStoreRecipeOutputs(
  location: Location,
  recipe: (typeof INDUSTRY_RECIPES)[number],
  excludingFacilityId?: string
): boolean {
  for (const [id, amount] of Object.entries(recipe.outputs)) {
    const commodityId = id as CommodityId;
    const reservedByOtherBatches = location.facilities.reduce((total, candidate) => {
      if (candidate.id === excludingFacilityId || !candidate.activeBatch) return total;
      const activeRecipe = INDUSTRY_RECIPES.find((item) => item.id === candidate.activeBatch!.recipeId);
      return total + (activeRecipe?.outputs[commodityId] ?? 0);
    }, 0);
    const capacity = location.marketNeeds?.[commodityId]?.storageCapacityT
      ?? location.marketCapacity?.[commodityId]
      ?? Infinity;
    if ((location.inventory[commodityId] ?? 0) + reservedByOtherBatches + (amount ?? 0) > capacity + 0.0001) return false;
  }
  return true;
}

function processFacilityBatches(
  state: GameState,
  location: Location,
  powerFactors: Map<string, number>,
  elapsedHours: number
): void {
  for (const facility of location.facilities) {
    const definition = FACILITY_DEFINITIONS.find((item) => item.id === facility.definitionId);
    const recipe = definition?.recipeId
      ? INDUSTRY_RECIPES.find((item) => item.id === definition.recipeId)
      : undefined;
    if (!definition || !recipe) continue;

    const powerFactor = powerFactors.get(facility.id) ?? 1;
    const operatingFactor = getFacilityOperatingFactor(facility, definition) * powerFactor;
    if (!facility.productionEnabled) {
      facility.lastBlockedReason = "disabled";
      continue;
    }
    if (facility.failureStartedAtHours !== undefined) {
      facility.lastBlockedReason = "failed";
      continue;
    }
    if (facility.condition <= 0) {
      facility.lastBlockedReason = "condition";
      continue;
    }

    if (!facility.activeBatch) {
      if (operatingFactor <= 0) {
        facility.lastBlockedReason = powerFactor <= 0
          ? "no-power"
          : facility.operatingMode === "staffed" && facility.staffedWorkers < recipe.workforce
            ? "understaffed"
            : "condition";
        continue;
      }
      const hasInputs = Object.entries(recipe.inputs).every(([id, amount]) =>
        getMarketAvailableStock(location, id as CommodityId) + 0.0001 >= (amount ?? 0)
      );
      if (!hasInputs) {
        facility.lastBlockedReason = "missing-input";
        continue;
      }
      if (!canStoreRecipeOutputs(location, recipe)) {
        facility.lastBlockedReason = "storage-full";
        continue;
      }

      const reservedInputs: Partial<Record<CommodityId, number>> = {};
      for (const [id, amount] of Object.entries(recipe.inputs)) {
        const commodityId = id as CommodityId;
        const quantity = amount ?? 0;
        location.inventory[commodityId] = round3(Math.max(0, (location.inventory[commodityId] ?? 0) - quantity));
        reservedInputs[commodityId] = quantity;
      }
      facility.activeBatch = {
        recipeId: recipe.id,
        remainingHours: recipe.batchHours,
        totalHours: recipe.batchHours,
        reservedInputs
      };
      facility.lastBlockedReason = undefined;
      addActivity(state, `${facility.name} at ${location.name} started a ${recipe.batchHours / 24}-day ${recipe.id.replaceAll("-", " ")} batch.`, "economy");
      continue;
    }

    // Inputs are reserved at batch start. A batch only accumulates operating
    // time while the facility has power, working equipment and required labour.
    if (facility.activeBatch.remainingHours > 0) {
      if (operatingFactor <= 0) {
        facility.lastBlockedReason = powerFactor <= 0
          ? "no-power"
          : facility.operatingMode === "staffed" && facility.staffedWorkers < recipe.workforce
            ? "understaffed"
            : "condition";
        continue;
      }
      facility.activeBatch.remainingHours = round3(
        Math.max(0, facility.activeBatch.remainingHours - elapsedHours * operatingFactor)
      );
      if (facility.activeBatch.remainingHours > 0) {
        facility.lastBlockedReason = undefined;
        continue;
      }
    }

    // A finished batch waits at zero progress if output storage has filled.
    if (!canStoreRecipeOutputs(location, recipe, facility.id)) {
      facility.lastBlockedReason = "storage-full";
      continue;
    }
    for (const [id, amount] of Object.entries(recipe.outputs)) {
      const commodityId = id as CommodityId;
      location.inventory[commodityId] = round3((location.inventory[commodityId] ?? 0) + (amount ?? 0));
    }
    facility.activeBatch = undefined;
    facility.lastBlockedReason = undefined;
    addActivity(state, `${facility.name} at ${location.name} completed its ${recipe.id.replaceAll("-", " ")} batch.`, "economy");
  }
}
function processSixHourEconomy(state: GameState): void {
  // Economic production, consumption and extraction retain mainline's six-hour cadence.
  const elapsedHours = 6;
  const intervalWeeks = elapsedHours / 168;
  const intervalDays = elapsedHours / 24;

  for (const location of state.locations) {
    const powerFactors = calculateFacilityPowerFactors(location, elapsedHours);
    processFacilityBatches(state, location, powerFactors, elapsedHours);

    const facilityProduction: Partial<Record<CommodityId, number>> = {};
    const facilityProducedIds = new Set<CommodityId>();

    for (const facility of location.facilities) {
      const definition = FACILITY_DEFINITIONS.find((item) => item.id === facility.definitionId);
      if (!definition?.outputPerWeek || !facility.productionEnabled) continue;
      const operatingFactor = getFacilityOperatingFactor(facility, definition)
        * (powerFactors.get(facility.id) ?? 1);
      if (operatingFactor <= 0) continue;

      const ageDays = (state.simHours - facility.commissionedAtHours) / 24;
      if (definition.id === "hydroponic-farm-small" && ageDays < 42) continue;

      for (const [id, amount] of Object.entries(definition.outputPerWeek)) {
        const commodityId = id as CommodityId;
        if (definition.category === "extraction"
          && !location.deposits.some((deposit) => deposit.discovered && deposit.commodityId === commodityId && deposit.remainingReserveT > 0)) continue;
        facilityProduction[commodityId] = (facilityProduction[commodityId] ?? 0) + (amount ?? 0) * intervalWeeks * operatingFactor;
        facilityProducedIds.add(commodityId);
      }
    }

    for (const commodity of COMMODITIES) {
      const id = commodity.id;
      let production = facilityProduction[id] ?? 0;
      const hasDedicatedExtractor = location.facilities.some((facility) => {
        const definition = FACILITY_DEFINITIONS.find((item) => item.id === facility.definitionId);
        return definition?.category === "extraction" && (definition.outputPerWeek?.[id] ?? 0) > 0;
      });

      // Seeded production only represents external supply at locations without
      // a dedicated extractor. A stopped or unpowered mine creates no stock.
      if (!facilityProducedIds.has(id) && !hasDedicatedExtractor) {
        production += (location.productionPerDay[id] ?? 0) * intervalDays;
      }

      const consumption = (location.consumptionPerDay[id] ?? 0) * intervalDays;
      const matchingDeposits = location.deposits.filter((deposit) =>
        deposit.discovered && deposit.commodityId === id && deposit.remainingReserveT > 0
      );

      if (hasDedicatedExtractor && !facilityProducedIds.has(id)) {
        production = 0;
      } else if (matchingDeposits.length) {
        const sustainableCapacity = matchingDeposits.reduce((sum, deposit) =>
          sum + Math.min(deposit.remainingReserveT, deposit.baseAnnualExtractionT / 365 * intervalDays), 0);
        production = Math.min(production, sustainableCapacity);
      } else if (hasDedicatedExtractor) {
        production = 0;
      }

      const capacity = location.marketNeeds?.[id]?.storageCapacityT
        ?? location.marketCapacity?.[id]
        ?? Infinity;
      const populationUse = consumeLocalDemandStock(location, id, consumption);
      if (populationUse.reallocatedDevelopmentT > 0) {
        addActivity(state,
          location.name + " reallocated " + populationUse.reallocatedDevelopmentT.toFixed(3)
            + " t of development-committed " + commodityDefinition(id).shortName
            + " to protect essential population consumption.",
          "economy");
      }
      const stockAfterConsumption = location.inventory[id] ?? 0;
      production = Math.min(production, Math.max(0, capacity - stockAfterConsumption));

      // Debit only accepted output, while enforcing every deposit's own annual rate.
      let remainingExtraction = production;
      for (const deposit of matchingDeposits) {
        const allowance = deposit.baseAnnualExtractionT / 365 * intervalDays;
        const extracted = Math.min(remainingExtraction, allowance, deposit.remainingReserveT);
        deposit.remainingReserveT = round3(deposit.remainingReserveT - extracted);
        remainingExtraction = round3(Math.max(0, remainingExtraction - extracted));
        if (remainingExtraction <= 0) break;
      }
      location.inventory[id] = round6(Math.max(0, (location.inventory[id] ?? 0) + production));
    }

    // Facility faults use each installation's own commissioning or last
    // completed service date. A repaired installation receives a fresh grace window.
    for (const facility of location.facilities) {
      const serviceReferenceHours = facility.lastServicedAtHours ?? facility.commissionedAtHours;
      const ageDays = (state.simHours - serviceReferenceHours) / 24;
      if (facility.failureStartedAtHours !== undefined) {
        const graceDays = (state.simHours - facility.failureStartedAtHours) / 24;
        if (graceDays > 28) facility.condition = round3(Math.max(0, facility.condition - 0.002));
        continue;
      }
      if (ageDays >= 20) {
        const dailyChance = ageDays < 30 ? 0.0001 : 0.00025;
        if (nextRandom(state) < dailyChance / 96) {
          facility.failureStartedAtHours = state.simHours;
          facility.replacementPartsRequiredT = 1;
          addActivity(state, `${facility.name} at ${location.name} has a component fault. Replacement parts are required within 28 days.`, "economy");
        }
      }
    }
  }
}

interface AITradePlan {
  destination: Location;
  commodityId: CommodityId;
  quantityT: number;
  expectedProfit: number;
}

function findBestAITrade(state: GameState, company: AICompany, ship: Ship): AITradePlan | undefined {
  if (ship.status !== "docked" || ship.routeOrder || Object.values(ship.cargo).some((amount) => (amount ?? 0) > 0)) return undefined;
  const origin = getLocation(state, ship.locationId);
  const design = getDesign(ship.designId);
  const capacity = getCargoLoadLimit(origin, design);
  let best: AITradePlan | undefined;

  for (const commodityId of company.preferredCommodities) {
    if (!design.compatible.includes(commodityId)) continue;
    const definition = commodityDefinition(commodityId);
    const available = getMarketAvailableStock(origin, commodityId);
    const target = getMarketSurplusTargetT(origin, commodityId);
    const quantity = Math.floor(Math.min(capacity, available) / design.slotSizeT) * design.slotSizeT;
    if (quantity < design.slotSizeT) continue;

    const purchase = quoteMarketPurchase(definition.basePrice, available, target, quantity);
    if (purchase.purchasedT + 0.0001 < quantity) continue;

    for (const destination of state.locations) {
      if (destination.id === origin.id) continue;
      const delivery = quoteDeliveryWithColonyOrders(state, destination, commodityId, quantity);
      if (delivery.acceptedT + 0.0001 < quantity) continue;
      const outbound = calculateTravel({ origin, destination, design, departureHours: state.simHours, cargoMassT: quantity });
      if (!outbound.feasible || (ship.fuelT ?? 0) + 0.0001 < outbound.plan.plannedPropellantT) continue;
      const returnPlan = calculateTravel({ origin: destination, destination: origin, design,
        departureHours: state.simHours + outbound.plan.totalHours, cargoMassT: 0 });
      if (!returnPlan.feasible) continue;
      const fuelPrice = commodityDefinition("refined-fuels").basePrice;
      const outboundFuel = round3(outbound.plan.plannedPropellantT * fuelPrice);
      const returnFuel = round3(returnPlan.plan.plannedPropellantT * fuelPrice);
      const expectedProfit = round3(delivery.revenue - purchase.totalCost - outboundFuel - returnFuel);
      if (expectedProfit < company.minimumMarginCredits) continue;
      if (getCompanyCredits(state, company.id) - purchase.totalCost - outboundFuel - returnFuel < company.operatingReserveCredits) continue;
      if (!best || expectedProfit > best.expectedProfit) {
        best = { destination, commodityId, quantityT: quantity, expectedProfit };
      }
    }
  }
  return best;
}

/**
 * Rival firms use the same physical stock, market quotes, cargo constraints,
 * fuel charges and arrival settlement as the player. Their route planner is
 * deliberately rule-based and financially limited rather than omniscient.
 */

/** AI carriers fulfil the same funded colony freight offers through the same
 * physical stock, port, vessel, receiving-capacity and fuel constraints. */
function dispatchAICompanyCargoContract(state: GameState, company: AICompany, ship: Ship): boolean {
  if (ship.ownerCompanyId !== company.id || ship.status !== "docked" || ship.activeContractId || ship.routeOrder) return false;
  if (Object.values(ship.cargo).some((value) => (value ?? 0) > 0)) return false;
  const design = getDesign(ship.designId);
  const candidates = state.contracts
    .filter((contract) =>
      contract.status === "available"
      && contract.originId === ship.locationId
      && state.simTick <= (contract.pickupDeadlineTick ?? Math.ceil(contract.pickupDeadlineHours * 4 - 1e-9))
      && company.preferredCommodities.includes(contract.commodityId)
      && design.compatible.includes(contract.commodityId)
    )
    .map((contract) => {
      const origin = getLocation(state, contract.originId);
      const destination = getLocation(state, contract.destinationId);
      const travel = calculateTravel({ origin, destination, design, departureHours: state.simHours, cargoMassT: contract.quantityT });
      const fuelRequiredT = travel.plan.plannedPropellantT;
      const fuelCost = round3(fuelRequiredT * commodityDefinition("refined-fuels").basePrice);
      const operatingCost = company.dailyOperatingCostCredits * travel.plan.totalHours / 24;
      return { contract, origin, destination, fuelCost, fuelRequiredT, plannedDurationHours: travel.plan.totalHours, feasible: travel.feasible, margin: contract.rewardCredits - fuelCost - operatingCost };
    })
    .filter(({ contract, origin, destination, fuelCost, fuelRequiredT, plannedDurationHours, feasible, margin }) => {
      const capacity = destination.marketNeeds[contract.commodityId]?.storageCapacityT
        ?? destination.marketCapacity[contract.commodityId] ?? Infinity;
      const inbound = getContractReservedInboundT(state, destination.id, contract.commodityId);
      return contract.quantityT <= design.capacityT + 0.0001
        && contract.quantityT <= getCargoLoadLimit(origin, design) + 0.0001
        && Math.abs(contract.quantityT / design.slotSizeT - Math.round(contract.quantityT / design.slotSizeT)) <= 0.0001
        && getMarketAvailableStock(origin, contract.commodityId) + 0.0001 >= contract.quantityT
        && (destination.inventory[contract.commodityId] ?? 0) + inbound + contract.quantityT <= capacity + 0.0001
        && feasible && addTicks(state.simTick, durationHoursToTicks(plannedDurationHours)) <= (contract.deliveryDeadlineTick ?? Math.ceil(contract.deliveryDeadlineHours * 4 - 1e-9))
        && company.credits + 0.0001 >= fuelCost
        && (ship.fuelT ?? 0) + 0.0001 >= fuelRequiredT
        && margin >= company.minimumMarginCredits;
    })
    .sort((a, b) => b.margin - a.margin || a.contract.createdAtHours - b.contract.createdAtHours || a.contract.id.localeCompare(b.contract.id));

  const selected = candidates[0];
  if (!selected) return false;
  const { contract, origin, destination } = selected;

  // AI and player carriers use the same atomic physical stock transfer.
  transferCommodity(origin.inventory, ship.cargo, contract.commodityId, contract.quantityT);
  contract.status = "picked_up";
  contract.assignedShipId = ship.id;
  contract.pickedUpAtHours = state.simHours;
  ship.activeContractId = contract.id;
  launchShipInPlace(state, ship, destination.id);
  addActivity(state,
    company.name + " accepted and dispatched " + contract.id + ": " + contract.quantityT.toFixed(1) + " t " + commodityDefinition(contract.commodityId).shortName + " to " + destination.name + " under colony escrow.",
    "trade");
  return true;
}

function refuelAICompanyShip(state: GameState, company: AICompany, ship: Ship): boolean {
  if (ship.status !== "docked") return false;
  const design = getDesign(ship.designId);
  const location = getLocation(state, ship.locationId);
  const destinationId = ship.routeOrder?.phase === "returning" ? ship.routeOrder.originId : ship.routeOrder?.destinationId;
  const cargo = ship.routeOrder && ship.routeOrder.phase !== "returning" ? { ...ship.routeOrder.manifest } : { ...ship.cargo };
  const destination = destinationId ? state.locations.find((item) => item.id === destinationId) : undefined;
  const required = destination
    ? calculateShipTravel(location, destination, design, { ...ship, cargo }, state.simHours).plan.plannedPropellantT
    : design.fuelCapacityT;
  const deficit = round3(Math.max(0, required - (ship.fuelT ?? 0)));
  if (deficit <= 0.0001) return false;
  const quantity = round3(Math.min(deficit, getMarketAvailableStock(location, "refined-fuels")));
  if (quantity <= 0) return false;
  const fuelDefinition = commodityDefinition("refined-fuels");
  const quote = quoteMarketPurchase(fuelDefinition.basePrice, getMarketAvailableStock(location, "refined-fuels"), getMarketSurplusTargetT(location, "refined-fuels"), quantity);
  if (quote.purchasedT + 0.0001 < quantity || company.credits + 0.0001 < quote.totalCost) return false;
  location.inventory["refined-fuels"] = round3(location.inventory["refined-fuels"] - quantity);
  ship.fuelT = round3((ship.fuelT ?? 0) + quantity);
  company.credits = round3(company.credits - quote.totalCost);
  addActivity(state, `${company.name} refuelled ${ship.name} with ${quantity.toFixed(2)} t of refined propellant at ${location.name}.`, "trade");
  if (ship.routeOrder?.blockedReason?.toLowerCase().includes("propellant")) {
    const order = ship.routeOrder;
    try {
      if (order.phase === "returning") launchShipInPlace(state, ship, order.originId);
      else dispatchAutomatedOutbound(state, ship);
      order.blockedReason = undefined;
      return true;
    } catch (error) {
      order.blockedReason = error instanceof Error ? error.message : "Route remains blocked.";
      addActivity(state, `${ship.name}'s automated route remains blocked: ${order.blockedReason}`, "economy");
    }
  }
  return false;
}

function refreshAICompanyMarketOrders(state: GameState): void {
  for (const company of state.companies) {
    if (!company.active) continue;
    const location = state.locations.find((item) => item.id === company.homeLocationId);
    if (!location) continue;
    company.warehouseInventory ??= {};
    const warehouse = company.warehouseInventory[location.id] ?? (company.warehouseInventory[location.id] = {});

    const hasActiveSell = state.marketOrders.some((order) =>
      order.ownerCompanyId === company.id && order.side === "sell" && isActiveMarketOrder(order)
    );
    if (!hasActiveSell) {
      const sellCommodity = company.preferredCommodities.find((id) => (warehouse[id] ?? 0) >= 0.5);
      if (sellCommodity) {
        const quantityT = round3(Math.min(1, warehouse[sellCommodity] ?? 0));
        const basePrice = commodityDefinition(sellCommodity).basePrice;
        const reservedCostBasisCreditsPerT = getCompanyWarehouseAverageCost(
          company, location.id, sellCommodity, basePrice
        );
        const minimumMarginPerT = company.minimumMarginCredits / Math.max(0.001, quantityT);
        const limitPriceCreditsPerT = Math.max(
          Math.round(basePrice * 1.1),
          Math.ceil(reservedCostBasisCreditsPerT + minimumMarginPerT)
        );
        if (quantityT > 0) {
          const reservedCost = reserveCompanyWarehouseStock(
            company, location.id, sellCommodity, quantityT, basePrice
          );
          const number = marketOrderLimitNumber(state);
          const order: MarketOrder = {
            id: "MKT-" + String(number).padStart(4, "0"),
            locationId: location.id,
            ownerCompanyId: company.id,
            side: "sell",
            commodityId: sellCommodity,
            quantityT,
            remainingT: quantityT,
            limitPriceCreditsPerT,
            createdAtHours: state.simHours,
            expiresAtHours: state.simHours + DEFAULT_MARKET_ORDER_DURATION_HOURS,
            expiresAtTick: addTicks(state.simTick, durationHoursToTicks(DEFAULT_MARKET_ORDER_DURATION_HOURS)),
            status: "open",
            escrowedFundsCredits: 0,
            reservedCostBasisCreditsPerT: reservedCost
          };
          state.marketOrders.push(order);
          state.nextMarketOrderNumber = number + 1;
          state.nextMarketOrderExpiryTick = state.nextMarketOrderExpiryTick !== undefined && state.nextMarketOrderExpiryTick >= 0
            ? Math.min(state.nextMarketOrderExpiryTick, order.expiresAtTick!)
            : order.expiresAtTick!;
          addActivity(state,
            company.name + " listed " + quantityT.toFixed(1) + " t of "
              + commodityDefinition(sellCommodity).shortName + " for sale at " + location.name
              + " at " + limitPriceCreditsPerT.toLocaleString("en-GB") + " cr/t.",
            "trade");
          matchMarketOrdersAtLocation(state, location.id, sellCommodity);
        }
      }
    }

    const hasActiveBuy = state.marketOrders.some((order) =>
      order.ownerCompanyId === company.id && order.side === "buy" && isActiveMarketOrder(order)
    );
    if (hasActiveBuy || company.credits <= company.operatingReserveCredits) continue;
    const freeWarehouseT = Math.max(0,
      (company.warehouseCapacityT ?? 20) - getCompanyWarehouseTotalT(company)
      - state.marketOrders.filter((order) => order.ownerCompanyId === company.id
        && order.side === "buy" && isActiveMarketOrder(order))
        .reduce((sum, order) => sum + order.remainingT, 0));
    if (freeWarehouseT < 0.5) continue;
    const commodityId = company.preferredCommodities.find((id) => {
      const alreadyCommittedToFleet = state.ships.some((ship) =>
        ship.ownerCompanyId === company.id
        && ((ship.cargo[id] ?? 0) > 0 || (ship.routeOrder?.manifest[id] ?? 0) > 0)
      );
      return !alreadyCommittedToFleet && getMarketAvailableStock(location, id) >= 0.5;
    });
    if (!commodityId) continue;

    const quantityT = round3(Math.min(1, freeWarehouseT));
    const limitPriceCreditsPerT = Math.max(1, Math.round(commodityDefinition(commodityId).basePrice * 1.25));
    const escrowedFundsCredits = round3(quantityT * limitPriceCreditsPerT);
    if (company.credits - company.operatingReserveCredits + 0.0001 < escrowedFundsCredits) continue;

    const number = marketOrderLimitNumber(state);
    const order: MarketOrder = {
      id: "MKT-" + String(number).padStart(4, "0"),
      locationId: location.id,
      ownerCompanyId: company.id,
      side: "buy",
      commodityId,
      quantityT,
      remainingT: quantityT,
      limitPriceCreditsPerT,
      createdAtHours: state.simHours,
      expiresAtHours: state.simHours + DEFAULT_MARKET_ORDER_DURATION_HOURS,
      expiresAtTick: addTicks(state.simTick, durationHoursToTicks(DEFAULT_MARKET_ORDER_DURATION_HOURS)),
      status: "open",
      escrowedFundsCredits
    };
    company.credits = round3(company.credits - escrowedFundsCredits);
    state.marketOrders.push(order);
    state.nextMarketOrderNumber = number + 1;
    state.nextMarketOrderExpiryTick = state.nextMarketOrderExpiryTick !== undefined && state.nextMarketOrderExpiryTick >= 0
      ? Math.min(state.nextMarketOrderExpiryTick, order.expiresAtTick!)
      : order.expiresAtTick!;
    addActivity(state,
      company.name + " posted a funded local buy order for " + quantityT.toFixed(1) + " t of "
        + commodityDefinition(commodityId).shortName + " at " + location.name + ".",
      "trade");
    matchMarketOrdersAtLocation(state, location.id, commodityId);
  }

  if (state.marketOrders.length > 300) {
    const active = state.marketOrders.filter(isActiveMarketOrder);
    const terminal = state.marketOrders.filter((order) => !isActiveMarketOrder(order));
    const terminalCapacity = Math.max(0, 300 - active.length);
    const retainedTerminal = terminalCapacity > 0 ? terminal.slice(-terminalCapacity) : [];
    state.marketOrders = [...retainedTerminal, ...active]
      .sort((a, b) => a.createdAtHours - b.createdAtHours);
  }
}

function processAICompanyReview(state: GameState): void {
  for (const company of state.companies) {
    if (!company.active) continue;
    const elapsedDays = Math.max(0, (state.simHours - company.lastMarketReviewHours) / 24);
    if (elapsedDays < 1) continue;
    company.lastMarketReviewHours = state.simHours;
    const overhead = company.dailyOperatingCostCredits * elapsedDays;
    company.credits = round3(Math.max(0, company.credits - overhead));
    if (company.credits <= 0) {
      company.active = false;
      addActivity(state, `${company.name} has suspended operations after exhausting its operating funds.`, "economy");
      continue;
    }
    if (company.credits < company.operatingReserveCredits) continue;

    for (const shipId of company.shipIds) {
      const ship = state.ships.find((item) => item.id === shipId);
      if (!ship) continue;
      const resumedRoute = refuelAICompanyShip(state, company, ship);
      if (resumedRoute || ship.routeOrder) continue;
      if (dispatchAICompanyCargoContract(state, company, ship)) continue;
      // A player sell order is an immediate local opportunity. Keep one
      // compatible vessel docked for the funded AI buy order published after
      // higher-priority freight and procurement dispatch decisions.
      const waitingPlayerOffer = state.marketOrders.some((order) =>
        order.locationId === company.homeLocationId
        && order.ownerCompanyId === "player"
        && order.side === "sell"
        && (order.status === "open" || order.status === "partial")
        && company.preferredCommodities.includes(order.commodityId)
        && order.limitPriceCreditsPerT <= Math.round(commodityDefinition(order.commodityId).basePrice * 1.25)
      );
      if (waitingPlayerOffer) continue;
      const plan = findBestAITrade(state, company, ship);
      if (!plan) continue;
      ship.routeOrder = {
        originId: ship.locationId,
        destinationId: plan.destination.id,
        manifest: { [plan.commodityId]: plan.quantityT },
        repeat: false,
        phase: "outbound"
      };
      try {
        dispatchAutomatedOutbound(state, ship);
        addActivity(state,
          `${company.name} dispatched ${ship.name} with ${plan.quantityT.toFixed(1)} t of ${commodityDefinition(plan.commodityId).shortName} for ${plan.destination.name}; forecast round-trip margin ${Math.round(plan.expectedProfit).toLocaleString()} cr.`,
          "trade");
      } catch (error) {
        ship.routeOrder = undefined;
        addActivity(state, `${company.name} cancelled a planned route: ${error instanceof Error ? error.message : "market or departure constraints changed"}.`, "economy");
      }
    }
  }
  refreshAICompanyMarketOrders(state);
}


const isActiveColonyProcurementOrder = (order: ColonyProcurementOrder) =>
  order.status === "open" || order.status === "partial";

function getColonyProcurementReservedInboundT(
  state: GameState,
  locationId: string,
  commodityId: CommodityId,
  excludingOrderId?: string
): number {
  return state.colonyProcurementOrders.reduce((sum, order) => {
    if (order.id === excludingOrderId || !isActiveColonyProcurementOrder(order)) return sum;
    if (order.locationId !== locationId || order.commodityId !== commodityId) return sum;
    return sum + order.remainingT;
  }, 0);
}

function getUncontractedInboundT(state: GameState, locationId: string, commodityId: CommodityId): number {
  return state.ships.reduce((sum, ship) => {
    if (ship.status !== "in_transit" || ship.destinationId !== locationId) return sum;
    if (ship.activeContractId || ship.activePeopleContractId) return sum;
    return sum + (ship.cargo[commodityId] ?? 0);
  }, 0);
}

function processColonyProcurementOrderExpiries(state: GameState): void {
  for (const order of state.colonyProcurementOrders) {
    if (!isActiveColonyProcurementOrder(order) || order.expiresAtTick === undefined || state.simTick < order.expiresAtTick) continue;
    const location = state.locations.find((item) => item.id === order.locationId);
    const colony = location?.colony;
    if (colony && order.escrowedFundsCredits > 0) {
      colony.finances.committedFunds = round3(Math.max(0, colony.finances.committedFunds - order.escrowedFundsCredits));
      colony.finances.operatingFunds = round3(colony.finances.operatingFunds + order.escrowedFundsCredits);
    }
    order.escrowedFundsCredits = 0;
    order.status = "expired";
    addActivity(state, "Colony buy order " + order.id + " expired at " + (location?.name ?? order.locationId) + "; unspent funds were returned to operating funds.", "economy");
  }
}

function refreshColonyProcurementOrders(state: GameState): void {
  for (const location of state.locations) {
    const colony = location.colony;
    if (!colony) continue;

    const candidates: Array<{
      commodityId: CommodityId;
      quantityT: number;
      priority: ColonyProcurementOrder["priority"];
      coverageDays: number;
      limitPrice: number;
      escrow: number;
    }> = [];

    for (const commodity of COMMODITIES) {
      const commodityId = commodity.id;
      if (state.colonyProcurementOrders.some((order) =>
        isActiveColonyProcurementOrder(order)
        && order.locationId === location.id
        && order.commodityId === commodityId
      )) continue;

      const stock = Math.max(0, location.inventory[commodityId] ?? 0);
      const target = Math.max(0, location.targetStock[commodityId] ?? 0);
      const dailyUse = Math.max(0, location.consumptionPerDay[commodityId] ?? 0);
      if (target <= stock) continue;

      const capacity = location.marketNeeds[commodityId]?.storageCapacityT
        ?? location.marketCapacity[commodityId]
        ?? Math.max(target * 1.75, target + 1);
      const reservedInbound = getContractReservedInboundT(state, location.id, commodityId)
        + getColonyProcurementReservedInboundT(state, location.id, commodityId)
        + getUncontractedInboundT(state, location.id, commodityId);
      const freeCapacity = Math.max(0, capacity - stock - reservedInbound);
      const shortage = Math.max(0, target - stock - reservedInbound);
      const desiredTopUp = Math.max(1, dailyUse * 14, target * 0.08);
      const quantityT = Math.floor(Math.min(shortage, freeCapacity, desiredTopUp) + 0.000001);
      if (quantityT < 1) continue;

      const coverageDays = dailyUse > 0 ? stock / dailyUse : Infinity;
      const priority: ColonyProcurementOrder["priority"] = coverageDays <= 3
        ? "emergency"
        : coverageDays <= 14 ? "operational" : "reserve";
      const multiplier = priority === "emergency" ? 1.85
        : priority === "operational" ? 1.25 : 0.97;
      const limitPrice = Math.max(1, Math.round(commodity.basePrice * multiplier));
      const escrow = round3(quantityT * limitPrice);
      const operatingReserve = colony.finances.annualOperatingCosts / 365 * 14;
      if (colony.finances.operatingFunds - operatingReserve + 0.0001 < escrow) continue;

      candidates.push({ commodityId, quantityT, priority, coverageDays, limitPrice, escrow });
    }

    const rank: Record<ColonyProcurementOrder["priority"], number> = {
      emergency: 0,
      operational: 1,
      reserve: 2
    };
    candidates.sort((a, b) =>
      rank[a.priority] - rank[b.priority]
      || a.coverageDays - b.coverageDays
      || a.commodityId.localeCompare(b.commodityId)
    );

    // A colony can issue at most two new standing procurement orders per
    // daily review. This keeps its demand funded and prioritised rather than
    // bidding for every missing tonne at once.
    for (const candidate of candidates.slice(0, 2)) {
      const liveOperatingReserve = colony.finances.annualOperatingCosts / 365 * 14;
      if (colony.finances.operatingFunds - liveOperatingReserve + 0.0001 < candidate.escrow) continue;
      const number = state.nextColonyProcurementOrderNumber ?? 1;
      const order: ColonyProcurementOrder = {
        id: "BUY-" + String(number).padStart(4, "0"),
        locationId: location.id,
        commodityId: candidate.commodityId,
        quantityT: candidate.quantityT,
        remainingT: candidate.quantityT,
        priority: candidate.priority,
        limitPriceCreditsPerT: candidate.limitPrice,
        createdAtHours: state.simHours,
        expiresAtHours: state.simHours + 14 * 24,
        expiresAtTick: addTicks(state.simTick, durationHoursToTicks(14 * 24)),
        status: "open",
        escrowedFundsCredits: candidate.escrow
      };
      colony.finances.operatingFunds = round3(colony.finances.operatingFunds - candidate.escrow);
      colony.finances.committedFunds = round3(colony.finances.committedFunds + candidate.escrow);
      state.colonyProcurementOrders.push(order);
      state.nextColonyProcurementOrderNumber = number + 1;
      addActivity(state,
        location.name + " placed " + candidate.priority + " buy order " + order.id + " for " + candidate.quantityT.toFixed(1)
          + " t " + commodityDefinition(candidate.commodityId).shortName + " at " + candidate.limitPrice.toLocaleString("en-GB")
          + " cr/t; " + Math.round(candidate.escrow).toLocaleString("en-GB") + " cr. placed in escrow.",
        "economy");
    }
  }

  // Keep a useful recent board without unbounded history in a multi-year save.
  if (state.colonyProcurementOrders.length > 300) {
    const active = state.colonyProcurementOrders.filter(isActiveColonyProcurementOrder);
    const terminalOrders = state.colonyProcurementOrders.filter((order) => !isActiveColonyProcurementOrder(order));
    const terminalCapacity = Math.max(0, 300 - active.length);
    const terminal = terminalCapacity > 0 ? terminalOrders.slice(-terminalCapacity) : [];
    state.colonyProcurementOrders = [...terminal, ...active]
      .sort((a, b) => a.createdAtHours - b.createdAtHours);
  }
}

function reduceProcurementDemandTiers(
  location: Location,
  order: ColonyProcurementOrder,
  acceptedT: number
): void {
  const needs = location.marketNeeds[order.commodityId];
  if (!needs || acceptedT <= 0) return;
  let remaining = acceptedT;
  const reduce = (key: "emergencyDemandT" | "operationalDemandT" | "expansionDemandT") => {
    const used = Math.min(Math.max(0, needs[key]), remaining);
    needs[key] = round3(Math.max(0, needs[key] - used));
    remaining = round3(Math.max(0, remaining - used));
  };
  if (order.priority === "emergency") {
    reduce("emergencyDemandT");
  } else if (order.priority === "operational") {
    reduce("emergencyDemandT");
    reduce("operationalDemandT");
  } else {
    reduce("emergencyDemandT");
    reduce("operationalDemandT");
    reduce("expansionDemandT");
  }
}

function quoteDeliveryWithColonyOrders(
  state: GameState,
  destination: Location,
  commodityId: CommodityId,
  quantityT: number
): MarketBidQuote {
  const projected: Location = {
    ...destination,
    inventory: { ...destination.inventory },
    marketNeeds: Object.fromEntries(
      Object.entries(destination.marketNeeds).map(([id, profile]) => [id, profile ? { ...profile } : profile])
    )
  };
  let remaining = round3(Math.max(0, quantityT));
  let acceptedT = 0;
  let revenue = 0;
  const tiers: MarketBidQuote["tiers"] = [];
  const orders = state.colonyProcurementOrders
    .filter((order) => isActiveColonyProcurementOrder(order)
      && order.locationId === destination.id
      && order.commodityId === commodityId
      && order.escrowedFundsCredits > 0)
    .sort((a, b) => b.limitPriceCreditsPerT - a.limitPriceCreditsPerT
      || a.createdAtHours - b.createdAtHours
      || a.id.localeCompare(b.id));

  for (const order of orders) {
    if (remaining <= 0) break;
    const fill = round3(Math.min(remaining, order.remainingT));
    if (fill <= 0) continue;
    acceptedT = round3(acceptedT + fill);
    revenue = round3(revenue + fill * order.limitPriceCreditsPerT);
    tiers.push({ label: "Colony " + order.priority + " buy order", quantityT: fill, unitPrice: order.limitPriceCreditsPerT });
    projected.inventory[commodityId] = round3((projected.inventory[commodityId] ?? 0) + fill);
    reduceProcurementDemandTiers(projected, order, fill);
    remaining = round3(Math.max(0, remaining - fill));
  }

  if (remaining > 0) {
    const normal = quoteMarketDelivery(projected, commodityId, remaining);
    acceptedT = round3(acceptedT + normal.acceptedT);
    revenue = round3(revenue + normal.revenue);
    tiers.push(...normal.tiers);
  }
  return {
    requestedT: round3(Math.max(0, quantityT)),
    acceptedT,
    rejectedT: round3(Math.max(0, quantityT - acceptedT)),
    revenue,
    averagePrice: acceptedT > 0 ? round3(revenue / acceptedT) : 0,
    tiers
  };
}

function recordDailyMarketHistory(state: GameState): void {
  for (const location of state.locations) {
    for (const commodity of COMMODITIES) {
      const commodityId = commodity.id;
      const deliveryQuote = quoteMarketDelivery(location, commodityId, 1);
      recordMarketPricePoint(
        state.marketPriceHistory,
        marketHistoryKey(location.id, commodityId),
        {
          simHours: state.simHours,
          stockT: Math.max(0, location.inventory[commodityId] ?? 0),
          referencePrice: commodity.basePrice,
          marginalBuyPrice: getMarketPrice(location, commodityId),
          marginalSellPrice: deliveryQuote.averagePrice
        }
      );
    }
  }
}

function processDailyReview(state: GameState): void {
  // People deadlines and procurement expiries are created on whole-day
  // boundaries (including 30-day employment terms), so this daily scheduler
  // resolves them on their exact due tick without scanning history every tick.
  processPeopleContractEvents(state);
  processColonyProcurementOrderExpiries(state);
  for (const location of state.locations) {
    if (location.colony) {
      for (const id of ["food", "water", "medicine"] as CommodityId[]) {
        const perPerson = location.colony.consumptionPerPersonPerDay?.[id];
        if (perPerson !== undefined) {
          location.consumptionPerDay[id] = round3(perPerson * location.population);
        }
      }
      for (const message of updateColonyPopulation(location, state.simHours)) {
        addActivity(state, message, "economy");
      }
    }
    refreshMarketNeedProfiles(location, state.simTick);

    if (!location.colony) continue;
    const colony = location.colony;
    colony.finances.operatingFunds = round3(Math.max(0, colony.finances.operatingFunds - colony.finances.annualOperatingCosts / 365));
    const yearsByDeposit = location.deposits
      .filter((deposit) => deposit.discovered && deposit.remainingReserveT > 0)
      .map((deposit) => deposit.remainingReserveT / Math.max(0.001, deposit.baseAnnualExtractionT));
    const lowestYears = yearsByDeposit.length ? Math.min(...yearsByDeposit) : Infinity;
    if (lowestYears < 2) {
      // Survival and continuity outrank expansion; no automatic new settlement is created.
      colony.expansionCooldownUntilHours = Math.max(colony.expansionCooldownUntilHours, state.simHours + 365 * 24);
      colony.expansionCooldownUntilTick = addTicks(state.simTick, 365 * SIM_TICKS_PER_DAY);
    } else if (lowestYears >= 5 && colony.cdl < 5 && colony.finances.availableCapital > 100000) {
      colony.finances.availableCapital = round3(colony.finances.availableCapital - 250);
      colony.finances.committedFunds = round3(colony.finances.committedFunds + 250);
    }
    if (colony.finances.operatingFunds <= 0 && colony.cdl > 0 && state.simTick - (colony.lastStrategicReviewTick ?? Math.ceil(colony.lastStrategicReviewHours * 4 - 1e-9)) >= SIM_TICKS_PER_WEEK) {
      colony.cdl = Math.max(0, colony.cdl - 1) as 0 | 1 | 2 | 3 | 4 | 5;
      colony.lastStrategicReviewHours = state.simHours;
      colony.lastStrategicReviewTick = state.simTick;
      addActivity(state, `${location.name} has entered financial retrenchment; its development level has fallen to CDL ${colony.cdl}.`, "economy");
    }
  }
  recordDailyMarketHistory(state);
  refreshColonyProcurementOrders(state);
  processAICompanyReview(state);
  refreshCargoContractBoard(state, SHIP_DESIGNS);
  refreshPeopleContractBoard(state);
}

function processWeeklyReview(state: GameState): void {
  for (const location of state.locations) {
    if (!location.colony) continue;
    const colony = location.colony;
    const indicators = calculateColonyIndicators(location, state.simHours);
    colony.indicators = indicators;
    const cdlReport = evaluateColonyCdl(location, indicators);
    if (cdlReport.nextCdlEligible) {
      addActivity(state, `${location.name} meets the capability thresholds for CDL ${Math.min(5, colony.cdl + 1)}. Further investment and administrative approval are required.`, "economy");
    }
    const reserveYears = location.deposits.filter((deposit) => deposit.discovered && deposit.remainingReserveT > 0)
      .map((deposit) => deposit.remainingReserveT / Math.max(0.001, deposit.baseAnnualExtractionT));
    if (reserveYears.length && Math.min(...reserveYears) < 4) {
      addActivity(state, `${location.name} has prioritised prospecting and replacement supply over expansion.`, "economy");
    }
    colony.lastStrategicReviewHours = state.simHours;
    colony.lastStrategicReviewTick = state.simTick;
  }
}

function tickSimulation(state: GameState): void {
  const previousHours = state.simHours;
  // simTick is the sole advancing clock. simHours is derived for established
  // physical/economic formulae and player-facing calendar presentation.
  state.simTick = addTicks(state.simTick ?? Math.floor(previousHours * 4), 1);
  state.simHours = tickToHours(state.simTick);
  const elapsedHours = state.simHours - previousHours;

  // Resolve due events against the new authoritative timestamp before
  // continuous progression. Events due between ticks resolve on this tick.
  processMarketOrderExpiries(state);
  processResourceSurveys(state);
  processFacilityRepairs(state);
  processCargoContractDeadlines(state);

  for (const order of [...state.productionOrders]) {
    if (order.completesAtTick === undefined) {
      order.completesAtTick = addTicks(state.simTick - 1, durationHoursToTicks(Math.max(0, order.remainingHours)));
    }
    order.remainingHours = Math.max(0, tickToHours(order.completesAtTick - state.simTick));
    if (state.simTick >= order.completesAtTick) {
      const design = getDesign(order.designId);
      state.ships.push({
        id: `SW-${String(state.nextShipNumber).padStart(3, "0")}`,
        name: design.id === "small-solar" ? `Wayfarer ${state.nextShipNumber}` : `Freighter ${state.nextShipNumber}`,
        designId: order.designId, ownerCompanyId: "player", locationId: "earth-surface", status: "docked", cargo: {},
        journeyRemainingHours: 0, journeyTotalHours: 0, passengersOnboard: 0, fuelT: design.fuelCapacityT
      });
      state.nextShipNumber += 1;
      state.productionOrders = state.productionOrders.filter((item) => item.id !== order.id);
      addActivity(state, `A ${design.name} completed construction at the government shipyard.`, "ship");
    }
  }

  const arrivingShips: Ship[] = [];
  for (const ship of state.ships) {
    if (ship.status !== "in_transit" || !ship.destinationId) continue;
    if (!ship.journeyPlan) {
      // Backwards-compatible migration for legacy saves captured mid-flight.
      const origin = state.locations.find((item) => item.id === ship.locationId);
      const destination = state.locations.find((item) => item.id === ship.destinationId);
      if (!origin || !destination) continue;
      const legacyProgress = ship.journeyTotalHours > 0
        ? clamp(1 - ship.journeyRemainingHours / ship.journeyTotalHours, 0, 1) : 0;
      const migrated = calculateShipTravel(origin, destination, getDesign(ship.designId), ship, state.simHours);
      ship.journeyPlan = migrated.plan;
      ship.journeyTotalHours = migrated.plan.totalHours;
      ship.journeyElapsedHours = migrated.plan.totalHours * legacyProgress;
      ship.journeyRemainingHours = Math.max(0, migrated.plan.totalHours - (ship.journeyElapsedHours ?? 0));
      ship.journeyArrivalTick = addTicks(state.simTick - 1, durationHoursToTicks(ship.journeyRemainingHours));
      ship.journeyPropellantConsumedT = migrated.plan.plannedPropellantT;
      ship.journeyLegacyFuelSettled = true;
    }
    const plan = ship.journeyPlan;
    if (!plan) continue;
    const previousElapsed = ship.journeyElapsedHours ?? Math.max(0, plan.totalHours - ship.journeyRemainingHours);
    const nextElapsed = Math.min(plan.totalHours, previousElapsed + elapsedHours);
    const burn = ship.journeyLegacyFuelSettled ? 0 : journeyFuelBurnBetween(plan, previousElapsed, nextElapsed);
    ship.fuelT = Math.max(0, (ship.fuelT ?? 0) - burn);
    ship.journeyPropellantConsumedT = (ship.journeyPropellantConsumedT ?? 0) + burn;
    ship.journeyElapsedHours = nextElapsed;
    ship.journeyRemainingHours = Math.max(0, plan.totalHours - nextElapsed);
    ship.journeyPhase = getJourneyPhase(plan, nextElapsed);
    ship.journeyVelocityMps = getJourneyVelocity(plan, nextElapsed);
    const journeyOrigin = state.locations.find((item) => item.id === ship.locationId);
    if (journeyOrigin) ship.journeyPositionAU = getJourneyPosition(plan, nextElapsed, journeyOrigin);
    if (ship.journeyArrivalTick !== undefined && state.simTick >= ship.journeyArrivalTick) {
      ship.journeyRemainingHours = 0;
      ship.journeyElapsedHours = plan.totalHours;
      arrivingShips.push(ship);
    }
  }
  if (arrivingShips.length > 0) completeArrivalBatch(state, arrivingShips);

  // The 15-minute SimTick remains authoritative for clock and physical
  // deadlines. Economic processing and market matching retain the established
  // six-hour schedule and account for one complete six-hour interval.
  if (state.simTick % SIM_TICKS_PER_SIX_HOURS === 0) {
    processSixHourEconomy(state);
    processMarketOrders(state);
  }

  if (state.simTick % SIM_TICKS_PER_DAY === 0) processDailyReview(state);
  if (state.simTick % SIM_TICKS_PER_WEEK === 0) processWeeklyReview(state);
}

/** Advance to the next 15-minute simulation boundary(s), never skipping a tick. */
export function advanceMinutes(state: GameState, minutes: number): GameState {
  const next = structuredClone(state);
  const requestedMinutes = Math.max(0, Math.min(525600, Number.isFinite(minutes) ? minutes : 0));
  if (requestedMinutes <= 0) return next;
  const targetMinute = Math.floor(next.simHours * 60 + 1e-7) + requestedMinutes;
  // Match scheduled-deadline rounding so floating-point residue cannot add a spurious tick.
  const targetTick = Math.ceil(targetMinute / SIM_TICK_MINUTES - 1e-9);
  const currentTick = next.simTick ?? Math.floor(next.simHours * 4 + 1e-7);
  assertValidSimTick(currentTick);
  if (!Number.isSafeInteger(targetTick) || targetTick < 0) throw new Error("Requested simulation advance exceeds the safe tick range.");
  const ticks = Math.max(0, targetTick - currentTick);
  if (!Number.isSafeInteger(ticks) || !Number.isSafeInteger(currentTick + ticks)) throw new Error("Requested simulation advance exceeds the safe tick range.");
  for (let tick = 0; tick < ticks; tick += 1) tickSimulation(next);
  return next;
}
export function advanceHours(state: GameState, hours: number): GameState {
  return advanceMinutes(state, Math.max(0, hours) * HOUR_MINUTES);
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
    simulationTick: state.simTick,
    quarterHourBoundary: Math.abs(state.simHours * 4 - state.simTick) < 1e-7,
    colonyCount: state.locations.filter((location) => !!location.colony).length,
    depositTonnes: round3(state.locations.reduce((sum, location) => sum + location.deposits.reduce((total, deposit) => total + deposit.remainingReserveT, 0), 0)),
    facilityCount: state.locations.reduce((sum, location) => sum + location.facilities.length, 0)
  };
}
