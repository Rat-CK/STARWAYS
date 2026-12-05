import { COMMODITIES, SHIP_DESIGNS } from "./seed";
import { allocateConcurrentDeliveries, quoteMarketPurchase } from "./markets";
import { calculateColonyIndicators, applyOvercrowdingDemand, refreshPopulationDemand, updateColonyPopulation } from "./colonies";
import { advanceProjectCycle } from "./projectCycle";
import { postSubsidyRequests, refreshSubsidyRequests } from "./subsidies";
import type { AICompany, CargoTransportContract, CommodityId, GameState, Location, MarketBidQuote, MarketOrder, PeoplePopulationSource, PeopleTransportContract, Ship, ShipDesign } from "./types";
import { getContractReservedInboundT, refreshCargoContractBoard, refreshNextCargoContractDeadlineTick, refreshPeopleContractBoard, releaseCargoContractEscrow, releasePeopleContractEscrow } from "./contracts";
import { consumeLocalDemandStock, getMarketAvailableStock, getMarketSurplusTargetT, releaseLocalStock, reserveLocalStock } from "./inventory";
import { transferCommodity } from "./transactions";
import { refreshMarketNeedProfiles } from "./procurement";
import { marketHistoryKey, recordMarketPricePoint } from "./marketHistory";
import { findCrossCompanyMatches } from "./marketOrderMatching";
import { calculateShipTravel, calculateTravel, getJourneyPhase, getJourneyPosition, getJourneyVelocity, journeyFuelBurnBetween } from "./travel";
import { tickToHours, durationHoursToTicks, addTicks, assertValidSimTick, SIM_TICK_MINUTES, SIM_TICKS_PER_DAY, SIM_TICKS_PER_SIX_HOURS, SIM_TICKS_PER_WEEK } from "./time";
import { processProductiveCapacityTick } from "./capacityProduction";
import { decayGoods } from "./populationSupport";
import { OVERCROWDING_MARGIN, postSurplusPeopleContract, refreshSurplusPeopleNeed, SURPLUS_DAYS_REQUIRED } from "./surplusPeople";
import { getEffectivePlanetaryCeiling } from "./resourceGeneration";
import { getWorldProfile } from "./worlds";
import { refreshPopulationProduction } from "./populationProduction";
import { advanceDevelopmentAndTerraforming, getTerraformingCeilingForProfile } from "./developmentTerraforming";
import { roundCredits, settleCompanyLoss, settleCompanySale, settleCompanyTrade, tradeTaxCredits } from "./companySettlement";
import {
  acceptFoundingOpportunity as acceptFoundingOpportunityInPlace,
  isFoundingSiteWithoutColony,
  postFoundingOpportunity as postFoundingOpportunityInPlace,
  refreshFoundingOpportunities,
  tryCompleteFounding as tryCompleteFoundingInPlace,
  unloadFoundingCargo as unloadFoundingCargoInPlace
} from "./colonyFounding";

const round3 = (value: number) => Math.round(value * 1000) / 1000;
// Step 13, 4 Dec 2026: daily consumption is recorded to 6 places, the
// same precision as refreshPopulationDemand. At ITC rates a colony burns
// about 0.000007 units of food a day, and 3 place rounding erases that
// to 0, so the colony would stop eating, never starve, and always read
// as essentials secure. round3 stays for fuel, cargo and money.
const round6 = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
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

/** Planetary ceiling for one location, read from its world profile, never from its name. Undefined when the location has no profile or no ceiling row. Terraforming applies: a world at class 5 reads the Earthlike row. */
export function getPlanetaryCeiling(state: GameState, location: Location): number | undefined {
  if (!location.worldProfileId) return undefined;
  try {
    return getTerraformingCeilingForProfile(getWorldProfile(state.worlds, location.worldProfileId));
  } catch {
    return undefined;
  }
}

/** The home world location, by flag, never by name. Undefined when no home world is set. */
export function getHomeWorldLocation(state: GameState): Location | undefined {
  return state.locations.find((location) => location.homeWorld === true);
}

/**
 * Offer passenger or workforce transport from the home world to a colony,
 * using the existing people transport system. The offer is made explicitly,
 * by a company, not auto-published by a colony, and it carries no money:
 * no reward, no escrow, no colony payment. Colonies never publish
 * colony-funded offers, so the daily review does not create these.
 * The home world is the source because it holds a population in billions;
 * any colony could be an origin through the same accept and board path,
 * but only a home world has people to spare at this scale.
 */
export function offerPeopleFromHomeWorld(
  state: GameState,
  destinationId: string,
  purpose: PeopleTransportContract["purpose"],
  passengerCount: number
): GameState {
  const next = structuredClone(state);
  const home = getHomeWorldLocation(next);
  if (!home) throw new Error("No home world is set, so no home world people offer can be made.");
  const destination = getLocation(next, destinationId);
  const contract = postSurplusPeopleContract(next, destination, purpose, passengerCount, {
    planetaryCeiling: getPlanetaryCeiling(next, destination)
  });
  addActivity(next, `${contract.issuerName} offered ${contract.passengerCount} ${purpose === "workforce" ? "contract workers" : "passengers"} from ${home.name} to ${destination.name}. No colony-funded payment was made.`, "economy");
  return next;
}

/**
 * Colony founding, rebuild step 7. The central committee posts a founding
 * opportunity for a surveyed world. The player is offered 60 percent first,
 * with a one year timeout, then it goes to an AI at random. 40 percent go
 * straight to an AI. No colony money, no founding grant, no budget.
 */
export function postFoundingOpportunity(
  state: GameState,
  worldProfileId: string,
  options: { firstSettlers?: number; offeredTo?: "player" | "ai"; randomValue?: number } = {}
): GameState {
  const next = structuredClone(state);
  const opportunity = postFoundingOpportunityInPlace(next, worldProfileId, options);
  const profile = next.worlds.find((item) => item.id === opportunity.worldProfileId);
  addActivity(next, `${opportunity.issuerName} posted a founding opportunity for ${profile?.name ?? opportunity.worldProfileId} for ${opportunity.firstSettlers} first settlers, offered to ${opportunity.offeredTo === "player" ? "the player" : "an AI company"} first. No colony-funded payment was made.`, "economy");
  return next;
}

/** Accept a founding opportunity by delivering the first wave, not by paying a fee. */
export function acceptFoundingOpportunity(
  state: GameState,
  opportunityId: string,
  companyId?: string
): GameState {
  const next = structuredClone(state);
  const opportunity = acceptFoundingOpportunityInPlace(next, opportunityId, companyId);
  addActivity(next, `${opportunity.acceptedByCompanyId === "player" ? "The player" : opportunity.acceptedByCompanyId} accepted founding opportunity ${opportunity.id}. The first wave of ${opportunity.firstSettlers} settlers is to be delivered by ship.`, "economy");
  return next;
}

/** Unload a docked ship's whole cargo into a founding site, for the first wave. */
export function unloadFoundingCargo(state: GameState, shipId: string): GameState {
  const next = structuredClone(state);
  const transferred = unloadFoundingCargoInPlace(next, shipId);
  const ship = next.ships.find((item) => item.id === shipId);
  const total = Object.values(transferred).reduce((sum, amount) => sum + (amount ?? 0), 0);
  addActivity(next, `${ship?.name ?? shipId} unloaded ${total} units of first wave cargo at ${ship?.locationId ? getLocation(next, ship.locationId).name : "the founding site"}.`, "economy");
  return next;
}

/** Advance a founding opportunity through its stages until nothing more can advance. */
export function tryCompleteFounding(state: GameState, opportunityId: string): GameState {
  const next = structuredClone(state);
  const opportunity = tryCompleteFoundingInPlace(next, opportunityId);
  if (opportunity.status === "founded") {
    addActivity(next, `A colony was founded at ${getLocation(next, opportunity.destinationLocationId).name} with ${opportunity.firstSettlers} first settlers and a market. No colony money was created.`, "economy");
  }
  return next;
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

function getCompanyAccount(state: GameState, companyId?: string): { credits: number } {
  if (!companyId || companyId === "player") return state;
  const company = state.companies.find((item) => item.id === companyId);
  if (!company) throw new Error(`Unknown company account: ${companyId}`);
  return company;
}

function getCompanyCredits(state: GameState, companyId?: string): number {
  return getCompanyAccount(state, companyId).credits;
}

// Step 16, 4 Dec 2026: the Earth Central Committee's account, for trade
// tax. It is a live view of the committee balance on the state, not a
// copy: assigning credits through it writes straight back to the state.
function getCommitteeAccount(state: GameState): { credits: number } {
  return {
    get credits() { return state.centralCommitteeCredits; },
    set credits(value: number) { state.centralCommitteeCredits = value; }
  };
}

// Step 16: settle a completed sale with the 5 percent trade tax, and
// record the tax in the committee income total. Every completed sale
// in the engine goes through here, so the tax cannot be bypassed by
// one route and not another: local market sell orders, general market
// cargo sales, arriving ship deliveries, and company to company trades.
function settleTaxedSale(state: GameState, companyId: string | undefined, revenue: number): void {
  const tax = tradeTaxCredits(revenue);
  settleCompanySale(getCompanyAccount(state, companyId), revenue, getCommitteeAccount(state));
  state.centralCommitteeTaxCollectedCredits = roundCredits(state.centralCommitteeTaxCollectedCredits + tax);
}

function settleTaxedTrade(
  state: GameState,
  buyerAccount: { credits: number },
  sellerAccount: { credits: number },
  value: number
): void {
  const tax = tradeTaxCredits(value);
  settleCompanyTrade(buyerAccount, sellerAccount, value, getCommitteeAccount(state));
  state.centralCommitteeTaxCollectedCredits = roundCredits(state.centralCommitteeTaxCollectedCredits + tax);
}

function getReservedBuyOrderCredits(state: GameState, companyId: string): number {
  return state.marketOrders.reduce((total, order) =>
    total + (order.ownerCompanyId === companyId && order.side === "buy" && isActiveMarketOrder(order)
      ? Math.max(0, order.escrowedFundsCredits) : 0), 0);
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
  // AI bids are offers to buy from another company, not permission to buy
  // unowned location stock. AI freight purchases use the route planner so
  // every physical pickup has a destination and a dispatched vessel.
  if (order.ownerCompanyId !== "player") return;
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

  const newRemaining = round3(Math.max(0, order.remainingT - filledT));
  const newEscrow = round3(newRemaining * order.limitPriceCreditsPerT);
  const account = getCompanyAccount(state, order.ownerCompanyId);
  if (order.escrowedFundsCredits + 0.0001 < spent) throw new Error("Market buy-order reservation invariant failed.");
  if (account.credits + 0.0001 < spent) return;

  transferCommodity(location.inventory, pickup.ship.cargo, order.commodityId, filledT);
  settleCompanyLoss(account, spent);
  order.remainingT = newRemaining;
  order.escrowedFundsCredits = newEscrow;
  order.status = newRemaining <= 0.0001 ? "filled" : "partial";
  recordMarketTrade(state, location.id, order.commodityId, order.ownerCompanyId, "local-market", filledT, spent);
  addActivity(state,
    "STARWAYS buy order " + order.id + " at " + location.name + " filled "
      + filledT.toFixed(3) + " units " + commodity.shortName + " loaded aboard " + pickup.ship.name + " for "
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

  location.inventory[order.commodityId] = round3(Math.max(0, (location.inventory[order.commodityId] ?? 0) - filledT));
  releaseLocalStock(location, order.commodityId, filledT, "marketReservedT");
  order.remainingT = round3(Math.max(0, order.remainingT - filledT));
  settleTaxedSale(state, order.ownerCompanyId, revenue);
  order.status = order.remainingT <= 0.0001 ? "filled" : "partial";
  recordMarketTrade(state, location.id, order.commodityId, "local-market", order.ownerCompanyId, filledT, revenue);
  addActivity(state,
    "Sell order " + order.id + " at " + location.name + " filled " + filledT.toFixed(3) + " units " + commodityDefinition(order.commodityId).shortName + " for " + Math.round(revenue).toLocaleString("en-GB") + " cr.",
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
    if (filledT <= 0 || buy.escrowedFundsCredits + 0.0001 < spent) {
      throw new Error("Cross-company market reservation invariant failed.");
    }

    const buyerAccount = getCompanyAccount(state, buy.ownerCompanyId);
    const sellerAccount = getCompanyAccount(state, sell.ownerCompanyId);
    if (buyerAccount.credits + 0.0001 < spent) continue;
    transferCommodity(location.inventory, pickup.ship.cargo, commodityId, filledT);
    releaseLocalStock(location, commodityId, filledT, "marketReservedT");
    settleTaxedTrade(state, buyerAccount, sellerAccount, spent);
    buy.remainingT = newBuyRemaining;
    buy.escrowedFundsCredits = newEscrow;
    sell.remainingT = round3(Math.max(0, sell.remainingT - filledT));
    buy.status = newBuyRemaining <= 0.0001 ? "filled" : "partial";
    sell.status = sell.remainingT <= 0.0001 ? "filled" : "partial";

    const buyerName = buyer?.name ?? "STARWAYS";
    const sellerName = seller?.name ?? "STARWAYS";
    recordMarketTrade(state, location.id, commodityId, buy.ownerCompanyId, sell.ownerCompanyId, filledT, spent);
    addActivity(state,
      buyerName + " bought " + filledT.toFixed(3) + " units of " + commodityDefinition(commodityId).shortName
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
      order.escrowedFundsCredits = 0;
    } else if (location) {
      releaseLocalStock(location, order.commodityId, order.remainingT, "marketReservedT");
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
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) throw new Error("Enter a positive limit price per unit.");
  if (!Number.isFinite(durationHours) || durationHours < 1 || durationHours > MAX_MARKET_ORDER_DURATION_HOURS) {
    throw new Error("Market orders must remain active for between one hour and thirty days.");
  }

  let escrowedFundsCredits = 0;
  if (side === "buy") {
    escrowedFundsCredits = round3(quantity * limitPrice);
    const reserved = getReservedBuyOrderCredits(next, "player");
    if (next.credits - reserved + 0.0001 < escrowedFundsCredits) {
      throw new Error("Not enough available company credits to reserve the full buy-order value.");
    }
  } else {
    if (getMarketAvailableStock(location, commodityId) + 0.0001 < quantity) {
      throw new Error("Sell orders require unreserved physical stock in the local stockpile.");
    }
    reserveLocalStock(location, commodityId, quantity, "marketReservedT");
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
  addActivity(next, side.toUpperCase() + " order " + order.id + " placed at " + location.name + ": " + quantity.toFixed(3) + " units " + commodityDefinition(commodityId).shortName + " at limit " + limitPrice.toLocaleString("en-GB") + " cr/unit.", "trade");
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
    order.escrowedFundsCredits = 0;
  } else {
    releaseLocalStock(location, order.commodityId, order.remainingT, "marketReservedT");
  }
  order.status = "cancelled";
  addActivity(next, "Market order " + order.id + " cancelled; its unfilled reservation was released.", "trade");
  return next;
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
  settleCompanyLoss(next, design.price);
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
  settleCompanyLoss(next, design.price);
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
    throw new Error(`This contract requires cargo in ${design.slotSizeT} units increments.`);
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

  // Acceptance reserves stock in place; physical transfer occurs only at pickup.
  reserveLocalStock(origin, contract.commodityId, contract.quantityT, "freightReservedT");
  contract.status = "accepted";
  contract.assignedShipId = ship.id;
  ship.activeContractId = contract.id;
  addActivity(next, `${ship.name} accepted ${contract.id}: ${contract.quantityT.toFixed(1)} units ${commodityDefinition(contract.commodityId).shortName} for delivery to ${destination.name}.`, "trade");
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
  const reservedT = origin.stockAllocations?.[contract.commodityId]?.freightReservedT ?? 0;
  if (reservedT + 0.0001 < contract.quantityT || (origin.inventory[contract.commodityId] ?? 0) + 0.0001 < contract.quantityT) {
    throw new Error("The reserved freight cargo is no longer available in the local stockpile.");
  }

  releaseLocalStock(origin, contract.commodityId, contract.quantityT, "freightReservedT");
  transferCommodity(origin.inventory, ship.cargo, contract.commodityId, contract.quantityT);
  contract.status = "picked_up";
  contract.pickedUpAtHours = next.simHours;
  addActivity(next, `${ship.name} collected ${contract.quantityT.toFixed(1)} units of ${commodityDefinition(contract.commodityId).shortName} under ${contract.id}.`, "trade");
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

  releaseCargoContractEscrow(state, contract, false);
  contract.status = "completed";
  contract.completedAtHours = state.simHours;
  ship.activeContractId = undefined;
  addActivity(state, `${ship.name} physically delivered ${contract.quantityT.toFixed(1)} units of ${commodityDefinition(contract.commodityId).shortName} to ${destination.name} under legacy transport record ${contract.id}. No colony-funded payment was made.`, "arrival");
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
      releaseLocalStock(origin, contract.commodityId, contract.quantityT, "freightReservedT");
    }
    const ship = contract.assignedShipId
      ? state.ships.find((item) => item.id === contract.assignedShipId)
      : undefined;
    if (ship?.activeContractId === contract.id) ship.activeContractId = undefined;

    releaseCargoContractEscrow(state, contract, true);
    contract.status = deliveryExpired ? "breached" : "expired";
    addActivity(state,
      deliveryExpired
        ? `${contract.id} missed its delivery deadline. Its physical cargo remains aboard ${ship?.name ?? "the assigned vessel"}.`
        : `${contract.id} expired before pickup. Reserved cargo was returned to the origin market.`,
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
  if (destination.colony) {
    // Step 18: the acceptance guard is the planetary ceiling, not the
    // supportable population. Supportable population is a snapshot of
    // current stock, and people arrive by ship with their own supplies,
    // so a starved colony with no stock must still be rescuable. When
    // no ceiling row exists for the destination, Mars has none, there
    // is no ceiling limit to enforce, and the guard passes.
    const effectiveCeiling = getEffectivePlanetaryCeiling(getPlanetaryCeiling(next, destination), destination);
    if (effectiveCeiling !== undefined) {
      const ceilingRoom = Math.floor(effectiveCeiling * (1 + OVERCROWDING_MARGIN)) - destination.population;
      if (ceilingRoom + 0.0001 < contract.passengerCount) {
        throw new Error("The destination has insufficient room under its population cap.");
      }
    }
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
        releasePeopleContractEscrow(state, contract, false);
        contract.status = "completed";
        addActivity(state, ship.name + " physically delivered " + contract.passengerCount + " passengers to " + destination.name + " under legacy transport record " + contract.id + ". No colony-funded payment was made.", "arrival");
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
      releasePeopleContractEscrow(state, contract, false);
      contract.status = "completed";
      addActivity(state, contract.passengerCount + " workers physically completed their term and returned to " + destination.name + " under legacy transport record " + contract.id + ". No colony-funded payment was made.", "arrival");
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
  settleTaxedSale(next, ship.ownerCompanyId, quote.revenue);
  recordMarketTrade(next, location.id, commodityId, "local-market", ship.ownerCompanyId ?? "player", quote.acceptedT, quote.revenue);
  addActivity(next, `${ship.name} sold ${quote.acceptedT.toFixed(1)} units of ${commodityDefinition(commodityId).shortName} to the general market at ${location.name} for ${Math.round(quote.revenue).toLocaleString("en-GB")} cr.`, "trade");
  if (quote.rejectedT > 0.0001) addActivity(next, `${quote.rejectedT.toFixed(1)} units of ${commodityDefinition(commodityId).shortName} remained aboard ${ship.name}; the market could not accept the full delivery.`, "system");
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
  if (Math.abs(quantity / design.slotSizeT - Math.round(quantity / design.slotSizeT)) > 0.0001) throw new Error(`Cargo must be loaded in increments of ${design.slotSizeT} units.`);
  const total = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
  if (total + quantity > getCargoLoadLimit(location, design) + 0.0001) throw new Error(`${location.name}'s facilities can handle up to ${getCargoLoadLimit(location, design)} units per departure.`);
  const availableStockT = getMarketAvailableStock(location, commodityId);
  if (availableStockT + 0.0001 < quantity) throw new Error("The local market does not have enough unreserved stock for this pickup.");
  const quote = quoteMarketPurchase(commodityDefinition(commodityId).basePrice, availableStockT, getMarketSurplusTargetT(location, commodityId), quantity);
  if (quote.purchasedT + 0.0001 < quantity) throw new Error("The market cannot fulfil this vessel pickup.");
  if (next.credits + 0.0001 < quote.totalCost) throw new Error("Your company does not have enough credits to purchase this cargo.");
  transferCommodity(location.inventory, ship.cargo, commodityId, quantity);
  settleCompanyLoss(next, quote.totalCost);
  recordMarketTrade(next, location.id, commodityId, "player", "local-market", quantity, quote.totalCost);
  addActivity(next, `Purchased ${quantity.toFixed(1)} units of ${commodityDefinition(commodityId).shortName} from ${location.name} and loaded it directly aboard ${ship.name} for ${Math.round(quote.totalCost).toLocaleString("en-GB")} cr.`, "trade");
  addActivity(next, `${quantity.toFixed(1)} units of ${commodityDefinition(commodityId).shortName} loaded aboard ${ship.name} at ${location.name}.`, "trade");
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
    throw new Error("Insufficient propellant: " + (ship.fuelT ?? 0).toFixed(2) + " units aboard; "
      + plan.plannedPropellantT.toFixed(2) + " units required for the calculated journey. Refuel at " + origin.name + " before departure.");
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
  if (available + 0.0001 < quantity) throw new Error(`${location.name} has only ${available.toFixed(2)} units of surplus refined fuel available.`);
  const definition = commodityDefinition("refined-fuels");
  const quote = quoteMarketPurchase(definition.basePrice, available, getMarketSurplusTargetT(location, "refined-fuels"), quantity);
  if (quote.purchasedT + 0.0001 < quantity) throw new Error("The local market cannot supply that quantity of refined propellant.");
  if (getCompanyCredits(next, ship.ownerCompanyId) + 0.0001 < quote.totalCost) throw new Error("Insufficient company funds to purchase refined propellant.");
  location.inventory["refined-fuels"] = round3(location.inventory["refined-fuels"] - quantity);
  ship.fuelT = round3((ship.fuelT ?? 0) + quantity);
  settleCompanyLoss(getCompanyAccount(next, ship.ownerCompanyId), quote.totalCost);
  addActivity(next, `${ship.name} refuelled ${quantity.toFixed(2)} units at ${location.name} for ${Math.round(quote.totalCost).toLocaleString()} cr.`, "ship");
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

  const loaded = COMMODITIES
    .map((commodity) => ({ id: commodity.id, quantity: round3(ship.cargo[commodity.id] ?? 0) }))
    .filter((item) => item.quantity > 0);
  const dispatchingLoadedCargo = loaded.length > 0;
  if (dispatchingLoadedCargo && (
    requested.length !== loaded.length
    || requested.some((item) => Math.abs(item.quantity - (ship.cargo[item.id] ?? 0)) > 0.0001)
  )) {
    throw new Error("The automated route manifest must match the physical cargo already aboard.");
  }

  let total = 0;
  let purchaseCost = 0;
  for (const item of requested) {
    if (!design.compatible.includes(item.id)) throw new Error(`${design.name} cannot carry ${commodityDefinition(item.id).shortName}.`);
    if (!dispatchingLoadedCargo
      && Math.abs(item.quantity / design.slotSizeT - Math.round(item.quantity / design.slotSizeT)) > 0.0001) {
      throw new Error(`Route quantities must use ${design.slotSizeT} units increments.`);
    }
    total += item.quantity;
    if (dispatchingLoadedCargo) continue;

    const available = getMarketAvailableStock(origin, item.id);
    if (available + 0.0001 < item.quantity) throw new Error(`The ${origin.name} market lacks enough surplus ${commodityDefinition(item.id).shortName} after protected reserves.`);
    const purchaseQuote = quoteMarketPurchase(
      commodityDefinition(item.id).basePrice,
      available,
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
  if (!dispatchingLoadedCargo) {
    for (const item of requested) forecastCargo[item.id] = round3((forecastCargo[item.id] ?? 0) + item.quantity);
  }
  const preview = calculateShipTravel(origin, getLocation(state, targetId), design, { ...ship, cargo: forecastCargo }, state.simHours);
  if (!preview.feasible) throw new Error(preview.failureReason ?? "The route is not feasible.");
  if ((ship.fuelT ?? 0) + 0.0001 < preview.plan.plannedPropellantT) {
    throw new Error("Insufficient propellant for route departure: " + preview.plan.plannedPropellantT.toFixed(2) + " units required, " + (ship.fuelT ?? 0).toFixed(2) + " units aboard.");
  }
  if (getCompanyCredits(state, ship.ownerCompanyId) + 0.0001 < purchaseCost) throw new Error("Insufficient credits for route cargo.");
  if (!dispatchingLoadedCargo) {
    for (const item of requested) {
      transferCommodity(origin.inventory, ship.cargo, item.id, item.quantity);
    }
    // Route purchases transfer real local stock to the carrier before launch.
    settleCompanyLoss(getCompanyAccount(state, ship.ownerCompanyId), purchaseCost);
    if (total > 0) addActivity(state, `${ship.name} bought ${total.toFixed(1)} units of route cargo at ${origin.name} for ${Math.round(purchaseCost).toLocaleString()} cr.`, "trade");
  }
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
      if (Math.abs(quantity / design.slotSizeT - Math.round(quantity / design.slotSizeT)) > 0.0001) throw new Error(`Return quantities must use ${design.slotSizeT} units increments.`);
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

    // A founding site has no market yet. Cargo arriving here is held aboard
    // for the founding delivery, never sold into a market that does not exist.
    if (isFoundingSiteWithoutColony(state, destination.id)) continue;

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
    const remainingOffers = offersRemaining
      .filter((offer) => offer.remainingT > 0.0001)
      .map((offer) => ({ offerId: offer.offerId, quantityT: offer.remainingT }));
    const reservedInbound = getContractReservedInboundT(state, destination.id, commodityId);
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
      delivered.push(`${allocation.acceptedT.toFixed(1)} units ${commodityDefinition(commodityId).shortName} (${allocation.tiers.map((tier) => tier.label.toLowerCase()).join(", ")})`);
      deliveredByShip.set(allocation.offerId, delivered);

      const remaining = remainingByShip.get(allocation.offerId) ?? {};
      transferCommodity(remaining, destination.inventory, commodityId, allocation.acceptedT);
      const sellingShip = state.ships.find((item) => item.id === allocation.offerId);
      recordMarketTrade(
        state,
        destination.id,
        commodityId,
        "local-market",
        sellingShip?.ownerCompanyId ?? "player",
        allocation.acceptedT,
        allocation.revenue
      );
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
    if (revenue > 0) settleTaxedSale(state, owner, revenue);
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
      // The first settlers arriving can complete the first wave, so the
      // colony and its market are founded here, not on a later tick.
      const opportunity = state.foundingOpportunities.find(
        (item) => item.destinationLocationId === destination.id && item.status === "accepted"
      );
      if (opportunity) tryCompleteFoundingInPlace(state, opportunity.id);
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

    // A cargo ship arriving at a founding site holds its cargo aboard for
    // the founding delivery. It is unloaded with unloadFoundingCargo.
    if (isFoundingSiteWithoutColony(state, destination.id)) {
      addActivity(state, `${ship.name} arrived at ${destination.name} with first wave cargo aboard. Unload it for the founding delivery.`, "arrival");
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
  settleCompanyLoss(next, parameters.costCredits);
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
      addActivity(state, `Survey ${mission.id} at ${location!.name} identified a ${deposit.extractionDifficulty}-confidence ${commodityDefinition(deposit.commodityId).shortName.toLowerCase()} reserve: ${deposit.initialReserveT.toLocaleString()} units estimated initial reserve.`, "economy");
    } else {
      mission.status = "failed";
      addActivity(state, `Survey ${mission.id} at ${location?.name ?? mission.locationId} did not confirm a commercial resource deposit. No reserves were created.`, "economy");
    }
  }
}

function processSixHourEconomy(state: GameState): void {
  // Aggregate productive capacity is the sole production model. Legacy
  // facility records are accepted only at the persistence boundary.
  const elapsedHours = 6;
  const elapsedDays = elapsedHours / 24;

  for (const location of state.locations) {
    // Population production is the same rule for every colony, including a
    // home world. Refresh it before consumption and capacity production,
    // so the rates follow the current population, development and machinery.
    refreshPopulationProduction(location);
    refreshPopulationDemand(location);
    // Inside the overcrowding margin, demand per person rises by 20
    // percent. Consumption is reset to the per person rate just above,
    // so the factor never stacks on itself.
    applyOvercrowdingDemand(location, getPlanetaryCeiling(state, location));
    for (const commodity of COMMODITIES) {
      const id = commodity.id;
      const consumption = (location.consumptionPerDay[id] ?? 0) * elapsedDays;
      const populationUse = consumeLocalDemandStock(location, id, consumption);
      if (populationUse.reallocatedDevelopmentT > 0) {
        addActivity(state,
          location.name + " reallocated " + populationUse.reallocatedDevelopmentT.toFixed(3)
            + " units of development-committed " + commodityDefinition(id).shortName
            + " to protect essential population consumption.",
          "economy");
      }
    }
    processProductiveCapacityTick(location, elapsedHours, state.simHours);
  }
}

interface AITradePlan {
  destination: Location;
  commodityId: CommodityId;
  quantityT: number;
  manifest: Partial<Record<CommodityId, number>>;
  expectedProfit: number;
}

function findBestAITrade(state: GameState, company: AICompany, ship: Ship): AITradePlan | undefined {
  if (ship.status !== "docked" || ship.routeOrder) return undefined;
  const origin = getLocation(state, ship.locationId);
  const design = getDesign(ship.designId);
  const capacity = getCargoLoadLimit(origin, design);
  const loaded = COMMODITIES
    .map((commodity) => ({ id: commodity.id, quantity: round3(ship.cargo[commodity.id] ?? 0) }))
    .filter((item) => item.quantity > 0);
  let best: AITradePlan | undefined;

  // Cargo acquired from a competing company's local sell offer is already
  // paid for and aboard the vessel. Find it a real delivery route rather than
  // treating the non-empty cargo bay as a reason to abandon the shipment.
  if (loaded.length > 0) {
    const quantityT = round3(loaded.reduce((sum, item) => sum + item.quantity, 0));
    if (quantityT > capacity + 0.0001
      || loaded.some((item) => !design.compatible.includes(item.id) || !company.preferredCommodities.includes(item.id))) {
      return undefined;
    }
    const manifest = Object.fromEntries(loaded.map((item) => [item.id, item.quantity])) as Partial<Record<CommodityId, number>>;
    for (const destination of state.locations) {
      if (destination.id === origin.id) continue;
      const deliveries = loaded.map((item) => ({
        item,
        quote: quoteMarketDelivery(destination, item.id, item.quantity)
      }));
      if (deliveries.some(({ item, quote }) => quote.acceptedT + 0.0001 < item.quantity)) continue;
      const revenue = deliveries.reduce((sum, delivery) => sum + delivery.quote.revenue, 0);
      const outbound = calculateTravel({ origin, destination, design, departureHours: state.simHours, cargoMassT: quantityT });
      if (!outbound.feasible || (ship.fuelT ?? 0) + 0.0001 < outbound.plan.plannedPropellantT) continue;
      const returnPlan = calculateTravel({ origin: destination, destination: origin, design,
        departureHours: state.simHours + outbound.plan.totalHours, cargoMassT: 0 });
      if (!returnPlan.feasible) continue;
      const fuelPrice = commodityDefinition("refined-fuels").basePrice;
      const outboundFuel = round3(outbound.plan.plannedPropellantT * fuelPrice);
      const returnFuel = round3(returnPlan.plan.plannedPropellantT * fuelPrice);
      const tripOverhead = round3(company.dailyOperatingCostCredits
        * (outbound.plan.totalHours + returnPlan.plan.totalHours) / 24);
      // Step 16: the forecast is post-tax, so the AI never dispatches on
      // a route that only looks profitable before the 5 percent tax.
      const expectedProfit = round3(revenue - tradeTaxCredits(revenue) - outboundFuel - returnFuel - tripOverhead);
      if (expectedProfit < company.minimumMarginCredits) continue;
      if (getCompanyCredits(state, company.id) - outboundFuel - returnFuel - tripOverhead < company.operatingReserveCredits) continue;
      if (!best || expectedProfit > best.expectedProfit) {
        best = { destination, commodityId: loaded[0].id, quantityT, manifest, expectedProfit };
      }
    }
    return best;
  }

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
      const delivery = quoteMarketDelivery(destination, commodityId, quantity);
      if (delivery.acceptedT + 0.0001 < quantity) continue;
      const outbound = calculateTravel({ origin, destination, design, departureHours: state.simHours, cargoMassT: quantity });
      if (!outbound.feasible || (ship.fuelT ?? 0) + 0.0001 < outbound.plan.plannedPropellantT) continue;
      const returnPlan = calculateTravel({ origin: destination, destination: origin, design,
        departureHours: state.simHours + outbound.plan.totalHours, cargoMassT: 0 });
      if (!returnPlan.feasible) continue;
      const fuelPrice = commodityDefinition("refined-fuels").basePrice;
      const outboundFuel = round3(outbound.plan.plannedPropellantT * fuelPrice);
      const returnFuel = round3(returnPlan.plan.plannedPropellantT * fuelPrice);
      const tripOverhead = round3(company.dailyOperatingCostCredits
        * (outbound.plan.totalHours + returnPlan.plan.totalHours) / 24);
      // Step 16: the forecast is post-tax, as in the loaded cargo branch.
      const expectedProfit = round3(delivery.revenue - tradeTaxCredits(delivery.revenue) - purchase.totalCost - outboundFuel - returnFuel - tripOverhead);
      if (expectedProfit < company.minimumMarginCredits) continue;
      if (getCompanyCredits(state, company.id) - purchase.totalCost - outboundFuel - returnFuel - tripOverhead < company.operatingReserveCredits) continue;
      if (!best || expectedProfit > best.expectedProfit) {
        best = { destination, commodityId, quantityT: quantity, manifest: { [commodityId]: quantity }, expectedProfit };
      }
    }
  }
  return best;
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
  settleCompanyLoss(company, quote.totalCost);
  addActivity(state, `${company.name} refuelled ${ship.name} with ${quantity.toFixed(2)} units of refined propellant at ${location.name}.`, "trade");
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

    const hasActiveSell = state.marketOrders.some((order) =>
      order.ownerCompanyId === company.id && order.side === "sell" && isActiveMarketOrder(order)
    );
    if (!hasActiveSell) {
      const sellCommodity = company.preferredCommodities.find((id) => getMarketAvailableStock(location, id) >= 0.5);
      if (sellCommodity) {
        const quantityT = round3(Math.min(1, getMarketAvailableStock(location, sellCommodity)));
        const basePrice = commodityDefinition(sellCommodity).basePrice;
        const limitPriceCreditsPerT = Math.max(
          Math.round(basePrice * 1.1),
          Math.ceil(basePrice + company.minimumMarginCredits / Math.max(0.001, quantityT))
        );
        if (quantityT > 0) {
          reserveLocalStock(location, sellCommodity, quantityT, "marketReservedT");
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
            escrowedFundsCredits: 0
          };
          state.marketOrders.push(order);
          state.nextMarketOrderNumber = number + 1;
          state.nextMarketOrderExpiryTick = state.nextMarketOrderExpiryTick !== undefined && state.nextMarketOrderExpiryTick >= 0
            ? Math.min(state.nextMarketOrderExpiryTick, order.expiresAtTick!)
            : order.expiresAtTick!;
          addActivity(state, `${company.name} listed ${quantityT.toFixed(1)} units of ${commodityDefinition(sellCommodity).shortName} from the ${location.name} stockpile at ${limitPriceCreditsPerT.toLocaleString("en-GB")} cr/unit.`, "trade");
          matchMarketOrdersAtLocation(state, location.id, sellCommodity);
        }
      }
    }

    const hasActiveBuy = state.marketOrders.some((order) =>
      order.ownerCompanyId === company.id && order.side === "buy" && isActiveMarketOrder(order)
    );
    if (hasActiveBuy || company.credits <= company.operatingReserveCredits) continue;
    const commodityId = company.preferredCommodities.find((id) =>
      getMarketAvailableStock(location, id) >= 0.5
    );
    if (!commodityId) continue;

    const quantityT = 1;
    const limitPriceCreditsPerT = Math.max(1, Math.round(commodityDefinition(commodityId).basePrice * 1.25));
    const escrowedFundsCredits = round3(quantityT * limitPriceCreditsPerT);
    const reservedCredits = getReservedBuyOrderCredits(state, company.id);
    if (company.credits - reservedCredits - company.operatingReserveCredits + 0.0001 < escrowedFundsCredits) continue;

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
    state.marketOrders.push(order);
    state.nextMarketOrderNumber = number + 1;
    state.nextMarketOrderExpiryTick = state.nextMarketOrderExpiryTick !== undefined && state.nextMarketOrderExpiryTick >= 0
      ? Math.min(state.nextMarketOrderExpiryTick, order.expiresAtTick!)
      : order.expiresAtTick!;
    addActivity(state, `${company.name} posted a reserved local buy order for ${quantityT.toFixed(1)} units of ${commodityDefinition(commodityId).shortName} at ${location.name}.`, "trade");
    matchMarketOrdersAtLocation(state, location.id, commodityId);
  }

  if (state.marketOrders.length > 300) {
    const active = state.marketOrders.filter(isActiveMarketOrder);
    const terminal = state.marketOrders.filter((order) => !isActiveMarketOrder(order));
    state.marketOrders = [...active, ...terminal.slice(-Math.max(0, 300 - active.length))];
  }
}
// Step 16, 4 Dec 2026: the player pays the same standard daily operating
// cost as the AI companies, 50 credits a day, a starting value. Before
// this step the player paid nothing at all, so the player could sit on
// 400,000 credits forever while Helios bled 85 a day and Beltline 55 a
// day. The player has no operating reserve and no inactive flag: at 0
// credits the player simply cannot buy anything, which is the same
// practical limit. The charge is floored at the player's balance, so it
// can never take the player below 0.
const PLAYER_DAILY_OPERATING_COST_CREDITS = 50;

function processPlayerOperatingCost(state: GameState): void {
  const elapsedDays = Math.max(0, (state.simHours - (state.lastPlayerOperatingCostHours ?? 0)) / 24);
  if (elapsedDays < 1) return;
  state.lastPlayerOperatingCostHours = state.simHours;
  const overhead = PLAYER_DAILY_OPERATING_COST_CREDITS * elapsedDays;
  settleCompanyLoss(state, Math.min(Math.max(0, state.credits), Math.max(0, overhead)));
}

function processAICompanyReview(state: GameState): void {
  for (const company of state.companies) {
    if (!company.active) continue;
    const elapsedDays = Math.max(0, (state.simHours - company.lastMarketReviewHours) / 24);
    if (elapsedDays < 1) continue;
    company.lastMarketReviewHours = state.simHours;
    const overhead = company.dailyOperatingCostCredits * elapsedDays;
    settleCompanyLoss(company, Math.min(Math.max(0, company.credits), Math.max(0, overhead)));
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
      // Colony-sponsored freight offers have no commercial settlement under
      // the company-only money model. Rival carriers trade through the same
      // local market and physical route path as the player instead.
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
        manifest: plan.manifest,
        repeat: false,
        phase: "outbound"
      };
      try {
        dispatchAutomatedOutbound(state, ship);
        addActivity(state,
          `${company.name} dispatched ${ship.name} with ${plan.quantityT.toFixed(1)} units of cargo for ${plan.destination.name}; forecast round-trip margin ${Math.round(plan.expectedProfit).toLocaleString()} cr.`,
          "trade");
      } catch (error) {
        ship.routeOrder = undefined;
        addActivity(state, `${company.name} cancelled a planned route: ${error instanceof Error ? error.message : "market or departure constraints changed"}.`, "economy");
      }
    }
  }
  refreshAICompanyMarketOrders(state);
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
  // Founding upkeep: a player offer times out after one year and goes to
  // an AI at random, an AI offer is accepted by a random AI company after
  // 30 days, and accepted opportunities advance through their stages.
  refreshFoundingOpportunities(state, () => nextRandom(state));
  // Step 15: the market posts subsidy requests, and the committee funds
  // the ones that reach it. No controller, no mayor, just wants and
  // funders. A colony with a deposit and no mine posts a request, and
  // a funded mine is built by the settlers, paid by the subsidy.
  refreshSubsidyRequests(state);
  for (const request of postSubsidyRequests(state, () => nextRandom(state))) {
    const location = state.locations.find((item) => item.id === request.locationId);
    addActivity(state,
      `${location?.name ?? request.locationId} posted a subsidy request for a ${request.commodityId} mine, ${request.costCredits.toLocaleString()} credits, offered to ${request.offeredTo === "player" ? "the player" : "the Earth Central Committee"} first.`,
      "economy");
  }
  for (const location of state.locations) {
    decayGoods(location, 1);
    if (location.colony) {
      // Step 18: the raw metal deficit Infrastructure fall is gone with
      // Infrastructure. A raw metal deficit still bites, because no raw
      // metals means no refining and no new machinery, but it no longer
      // falls a capacity number.
      for (const id of ["food", "water", "medicine"] as CommodityId[]) {
        const perPerson = location.colony.consumptionPerPersonPerDay?.[id];
        if (perPerson !== undefined) {
          // Step 13: 6 places, not 3. At ITC rates a day of food is about
          // 0.000007 units, and 3 place rounding erases it to 0.
          location.consumptionPerDay[id] = round6(perPerson * location.population);
        }
      }
      // Inside the overcrowding margin, demand per person rises by 20
      // percent. Consumption was just reset to the per person rate, so
      // the factor never stacks on itself.
      applyOvercrowdingDemand(location, getPlanetaryCeiling(state, location));
      // Step 19: births and deaths run at any population, for any
      // colony, with no threshold and no class eligibility gate.
      for (const message of updateColonyPopulation(location, state.simHours, getPlanetaryCeiling(state, location))) {
        addActivity(state, message, "economy");
      }
      // Surplus to people: a surplus held for 7 consecutive days posts
      // a people need as a transport job from the home world. No need is
      // posted without a surplus, and no people arrive without a ship.
      const posted = refreshSurplusPeopleNeed(state, location, getPlanetaryCeiling(state, location));
      if (posted) {
        addActivity(state, `${posted.issuerName} posted a ${posted.purpose} need for ${posted.passengerCount} people from ${getLocation(state, posted.originId).name} to ${location.name} after ${SURPLUS_DAYS_REQUIRED} days of surplus. No colony-funded payment was made.`, "economy");
      }
      // Development and terraforming: one day of work for colonies that
      // already have a development state. Seed Luna has none, so it is
      // untouched until it gains one. No committed machinery means no
      // development rise, and no stage goods in stock means
      // terraforming stalls.
      if (location.development) advanceDevelopmentAndTerraforming(state, location, 1);
    }
    refreshMarketNeedProfiles(location, state.simTick);

    if (!location.colony) continue;
  }
  recordDailyMarketHistory(state);
  for (const location of state.locations) {
    if (!location.colony) continue;
    const projectAction = advanceProjectCycle(state, location, 1);
    if (projectAction.action !== "none" && projectAction.action !== "waiting") {
      addActivity(state,
        location.name + " project " + projectAction.action.replace(/-/g, " ")
          + " for project " + projectAction.projectId + ". " + projectAction.reason,
        "economy");
    }
  }
  processAICompanyReview(state);
  // Step 16: the player pays the same 50 credits a day as the AI
  // companies, in the same daily review, so the player has to earn
  // like everyone else.
  processPlayerOperatingCost(state);
  refreshCargoContractBoard(state, SHIP_DESIGNS);
  refreshPeopleContractBoard(state);
}

function processWeeklyReview(state: GameState): void {
  for (const location of state.locations) {
    if (!location.colony) continue;
    const colony = location.colony;
    // Step 15: the controller review is binned with the controller.
    // The weekly review still refreshes the physical indicators, which
    // are measurements, not decisions, and still flags a deposit that
    // is running out. No goals are scored, no plan is written, and no
    // controller state is stored, because there is no controller.
    colony.indicators = calculateColonyIndicators(location, state.simHours);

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
    productiveCapacityCount: state.locations.reduce((sum, location) => sum + (location.productiveCapacities?.length ?? 0), 0)
  };
}
