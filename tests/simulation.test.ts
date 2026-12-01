import test from "node:test";
import assert from "node:assert/strict";
import { allocateConcurrentDeliveries, quoteMarketPurchase } from "../src/sim/markets";
import { COMMODITIES, createInitialState } from "../src/sim/seed";
import { acceptCargoContract, acceptPeopleContract, advanceHours, advanceMinutes, boardPeopleContract, cancelMarketOrder, calculateShipJourney, setShipSailOrientation, getShipFuelCapacity, getDesign, launchShip, loadCargo, pickupCargoContract, placeMarketOrder, refuelShip, sellCargoToMarket, startAutomatedRoute, startResourceSurvey } from "../src/sim/engine";
import { calculateTravel } from "../src/sim/travel";
import { getLocationPositionAU } from "../src/sim/orbits";
import { getJourneyPosition } from "../src/sim/travel";
import { assertWorldCatalogueValid, validateWorldProfile } from "../src/sim/worlds";
import { BODY_ARCHETYPES, assertBodyArchetypeCatalogueValid, getBodyArchetype, getDevelopmentParameters, isCapabilityEligible, selectSeededBodyArchetype, validateBodyArchetypeAssignment } from "../src/sim/bodyArchetypes";
import { applyFundedDevelopmentWork, calculateDevelopmentReadiness, calculateLocationDevelopmentReadiness, getRealisedDevelopmentPotentialUnits, installCommittedMachinery, installDeliveredRobotics } from "../src/sim/development";
import { advanceProductiveCapacityProjectConstruction, cancelProductiveCapacityProject, commissionProductiveCapacityProject, createProductiveCapacityProject, fundProductiveCapacityProject, reserveProductiveCapacityProjectMaterials } from "../src/sim/productiveCapacityProjects";
import { assertCelestialCatalogueValid, CELESTIAL_BODIES, getCelestialBody, getEconomicLocationsForBody } from "../src/sim/celestialBodies";
import { centerMapOnPoint, MAX_MAP_ZOOM, MIN_MAP_ZOOM, zoomMapAtPoint } from "../src/components/mapNavigation";
import { calculateColonyIndicators, evaluateColonyCdl, refreshPopulationDemand } from "../src/sim/colonies";
import { DEFAULT_COLONY_CDL_POLICY } from "../src/sim/colony-ai/configuration/cdl-policy";
import { processProductiveCapacityTick } from "../src/sim/capacityProduction";
import { WORLD_PROFILES } from "../src/sim/worlds";
import { deserializeGameState, serializeGameState } from "../src/sim/persistence";
import { consumeLocalDemandStock, consumeDevelopmentStock, getMarketAvailableStock, getStockBuckets, releaseDevelopmentStock, reserveDevelopmentStock, reserveLocalStock, releaseLocalStock } from "../src/sim/inventory";
import { transferCommodity } from "../src/sim/transactions";
import { refreshMarketNeedProfiles } from "../src/sim/procurement";
import { marketHistoryKey, recordMarketPricePoint } from "../src/sim/marketHistory";
import { findCrossCompanyMatches } from "../src/sim/marketOrderMatching";
import type { ColonyIndicators, GameState } from "../src/sim/types";
import { addTicks, assertValidSimTick, durationHoursToTicks, getRenderInterpolationHours, SIM_TICKS_PER_DAY, SIM_TICKS_PER_SIX_HOURS, SIM_TICKS_PER_WEEK, SIM_TICKS_PER_30_DAYS } from "../src/sim/time";
import { refreshNextCargoContractDeadlineTick } from "../src/sim/contracts";
import { settleCompanyLoss, settleCompanySale, settleCompanyTrade } from "../src/sim/companySettlement";

test("render interpolation matches the authoritative 15-minute tick at every playback speed", () => {
  assert.equal(getRenderInterpolationHours(0.5, 1, false), 0.125);
  assert.equal(getRenderInterpolationHours(1, 1, false), 0.25);
  assert.equal(getRenderInterpolationHours(1, 2, false), 0.5);
  assert.equal(getRenderInterpolationHours(1, 16, false), 4);
  assert.equal(getRenderInterpolationHours(2, 1, false), 0.25, "a delayed frame never interpolates beyond the next simulation update");
  assert.equal(getRenderInterpolationHours(0.5, 8, true), 0, "paused rendering does not advance game time");
  assert.equal(getRenderInterpolationHours(-1, 1, false), 0);
  assert.equal(getRenderInterpolationHours(1, 0, false), 0);
});

test("map zoom preserves the world point beneath its screen anchor", () => {
  const viewport = { width: 1200, height: 800 };
  const initial = { panX: 85, panY: -42, zoom: 1.4 };
  const anchor = { x: 870, y: 315 };
  const baseScale = Math.min(viewport.width, viewport.height) * 0.40 / 1.68;
  const worldBefore = {
    x: (anchor.x - (viewport.width / 2 + initial.panX)) / (baseScale * initial.zoom),
    y: (anchor.y - (viewport.height / 2 + initial.panY)) / (baseScale * initial.zoom)
  };
  const zoomed = zoomMapAtPoint(initial, anchor, viewport, 3.2);
  const worldAfter = {
    x: (anchor.x - (viewport.width / 2 + zoomed.panX)) / (baseScale * zoomed.zoom),
    y: (anchor.y - (viewport.height / 2 + zoomed.panY)) / (baseScale * zoomed.zoom)
  };
  assert.ok(Math.abs(worldBefore.x - worldAfter.x) < 1e-10);
  assert.ok(Math.abs(worldBefore.y - worldAfter.y) < 1e-10);
  assert.equal(MAX_MAP_ZOOM, 200, "the system map supports 20000% planetary close-up zoom");
  assert.equal(zoomMapAtPoint(initial, anchor, viewport, 999).zoom, MAX_MAP_ZOOM);
  assert.equal(zoomMapAtPoint(initial, anchor, viewport, 0.01).zoom, MIN_MAP_ZOOM);
});

test("map focus centres a selected body without changing zoom", () => {
  const viewport = { width: 1000, height: 700 };
  const initial = { panX: 14, panY: 22, zoom: 2.5 };
  const body = { x: -0.72, y: 1.13 };
  const focused = centerMapOnPoint(initial, body, viewport);
  const baseScale = Math.min(viewport.width, viewport.height) * 0.40 / 1.68;
  assert.ok(Math.abs(viewport.width / 2 + focused.panX + body.x * baseScale * focused.zoom - viewport.width / 2) < 1e-10);
  assert.ok(Math.abs(viewport.height / 2 + focused.panY + body.y * baseScale * focused.zoom - viewport.height / 2) < 1e-10);
  assert.equal(focused.zoom, initial.zoom);
});

test("celestial body identities exist independently of economic locations", () => {
  assertCelestialCatalogueValid();
  const state = createInitialState();
  const ids = CELESTIAL_BODIES.map((body) => body.id);
  assert.equal(ids.length, new Set(ids).size, "body ids are unique");

  const earth = getCelestialBody("earth");
  assert.equal(earth.parentBodyId, "sol");
  assert.deepEqual(getEconomicLocationsForBody(earth, state.locations).map((location) => location.id), ["earth-surface"]);

  const luna = getCelestialBody("luna");
  assert.equal(luna.parentBodyId, "earth");
  assert.deepEqual(getEconomicLocationsForBody(luna, state.locations).map((location) => location.id), ["luna-surface"]);

  const mars = getCelestialBody("mars");
  assert.equal(mars.worldProfileId, "mars");
  assert.deepEqual(getEconomicLocationsForBody(mars, state.locations), [], "Mars is registered despite having no active market or colony");

  const mercury = getCelestialBody("mercury");
  assert.equal(mercury.kind, "planet");
  assert.equal(mercury.worldProfileId, undefined, "no unsupported physical profile is fabricated");
  assert.deepEqual(getEconomicLocationsForBody(mercury, state.locations), []);

  const station = getCelestialBody("earth-orbit-station");
  assert.equal(station.kind, "orbital-infrastructure");
  assert.equal(station.parentBodyId, "earth");
  assert.deepEqual(getEconomicLocationsForBody(station, state.locations), []);

  for (const profile of state.worlds) {
    assert.equal(CELESTIAL_BODIES.filter((body) => body.worldProfileId === profile.id).length, 1,
      `world profile ${profile.id} has one owning body identity`);
  }
});

test("celestial catalogue rejects broken parent and physical-profile links", () => {
  const valid = [...CELESTIAL_BODIES];
  assert.throws(
    () => assertCelestialCatalogueValid([...valid, { id: "broken-child", name: "Broken Child", kind: "moon", parentBodyId: "missing-parent" }]),
    /unknown parent body/
  );
  assert.throws(
    () => assertCelestialCatalogueValid([...valid, { id: "broken-profile", name: "Broken Profile", kind: "planet", worldProfileId: "missing-profile" }]),
    /unknown world profile/
  );
});

test("local market price history is isolated by location, ordered and bounded", () => {
  const history: import("../src/sim/marketHistory").MarketPriceHistory = {};
  const key = marketHistoryKey("luna-surface", "food");
  recordMarketPricePoint(history, key, {
    simHours: 24, stockT: 20, referencePrice: 100,
    marginalBuyPrice: 185, marginalSellPrice: 185
  }, 2);
  recordMarketPricePoint(history, key, {
    simHours: 48, stockT: 16, referencePrice: 100,
    marginalBuyPrice: 160, marginalSellPrice: 160
  }, 2);
  recordMarketPricePoint(history, key, {
    simHours: 72, stockT: 12, referencePrice: 100,
    marginalBuyPrice: 135, marginalSellPrice: 135
  }, 2);
  assert.equal(history[key].length, 2);
  assert.equal(history[key][0].simHours, 48);
  assert.equal(history[key][1].simHours, 72);
  recordMarketPricePoint(history, key, {
    simHours: 72, stockT: 10, referencePrice: 100,
    marginalBuyPrice: 150, marginalSellPrice: 145
  }, 2);
  assert.equal(history[key].length, 2);
  assert.equal(history[key][1].stockT, 10, "same-time corrections replace rather than duplicate");
  const other = marketHistoryKey("earth-surface", "food");
  recordMarketPricePoint(history, other, {
    simHours: 72, stockT: 500, referencePrice: 100,
    marginalBuyPrice: 100, marginalSellPrice: 100
  }, 2);
  assert.equal(history[other][0].stockT, 500);
  recordMarketPricePoint(history, key, {
    simHours: 96, stockT: -1, referencePrice: 100,
    marginalBuyPrice: 100, marginalSellPrice: 100
  }, 2);
  assert.equal(history[key].length, 2, "invalid observations are ignored");
});

test("default market price history retains a full year of daily observations", () => {
  const history: import("../src/sim/marketHistory").MarketPriceHistory = {};
  const key = marketHistoryKey("mars", "water");
  for (let day = 1; day <= 370; day += 1) {
    recordMarketPricePoint(history, key, {
      simHours: day * 24, stockT: day, referencePrice: 100,
      marginalBuyPrice: 100 + day, marginalSellPrice: 100 + day
    });
  }
  assert.equal(history[key].length, 365);
  assert.equal(history[key][0].simHours, 6 * 24);
  assert.equal(history[key][364].simHours, 370 * 24);
  const state = createInitialState();
  state.marketPriceHistory[key] = history[key];
  const restored = deserializeGameState(serializeGameState(state));
  assert.equal(restored.marketPriceHistory[key].length, 365, "save/load must preserve the one-year chart window");
});

test("daily market review records location-specific prices and save/load preserves them", () => {
  const initial = createInitialState();
  const next = advanceHours(initial, 24);
  const earthKey = marketHistoryKey("earth-surface", "food");
  const lunaKey = marketHistoryKey("luna-surface", "food");
  assert.equal(next.marketPriceHistory[earthKey].length, 1);
  assert.equal(next.marketPriceHistory[earthKey][0].simHours, 24);
  assert.equal(next.marketPriceHistory[lunaKey].length, 1);
  assert.notEqual(
    next.marketPriceHistory[earthKey][0].stockT,
    next.marketPriceHistory[lunaKey][0].stockT,
    "each location must retain its own physical stock observation"
  );
  const restored = deserializeGameState(serializeGameState(next));
  assert.deepEqual(restored.marketPriceHistory, next.marketPriceHistory);
});

test("legacy separate stock accounts migrate into the one local stockpile", () => {
  const legacy = structuredClone(createInitialState()) as unknown as {
    schemaVersion: number;
    locations: Array<Record<string, unknown>>;
    companies: Array<Record<string, unknown>>;
    contracts: Array<Record<string, unknown>>;
    marketOrders: Array<Record<string, unknown>>;
  };
  legacy.schemaVersion = 17;
  const earth = legacy.locations.find((item) => item.id === "earth-surface")!;
  const oldCompanyStock = { food: 2.25 };
  earth.companyInventory = oldCompanyStock;
  legacy.contracts[0].status = "accepted";
  legacy.contracts[0].quantityT = 0.75;
  legacy.contracts[0].originId = "earth-surface";
  legacy.marketOrders = [{
    id: "MKT-LEGACY", locationId: "earth-surface", ownerCompanyId: "player", side: "sell", commodityId: "food",
    quantityT: 1, remainingT: 0.5, limitPriceCreditsPerT: 1000, createdAtHours: 0, expiresAtHours: 168,
    status: "partial", escrowedFundsCredits: 0, reservedCostBasisCreditsPerT: 900
  }];
  const helios = legacy.companies.find((item) => item.id === "helios-freight")!;
  helios.warehouseInventory = { "earth-surface": { water: 3.5 } };
  helios.warehouseCapacityT = 30;
  helios.warehouseAverageCostCreditsPerT = { "earth-surface": { water: 640 } };

  const migrated = deserializeGameState(JSON.stringify(legacy));
  const migratedEarth = migrated.locations.find((item) => item.id === "earth-surface")!;
  const migratedHelios = migrated.companies.find((item) => item.id === "helios-freight")!;
  assert.equal(migrated.schemaVersion, 19);
  assert.equal(migratedEarth.inventory.food, createInitialState().locations.find((item) => item.id === "earth-surface")!.inventory.food + 2.75);
  assert.equal(migratedEarth.inventory.water, createInitialState().locations.find((item) => item.id === "earth-surface")!.inventory.water + 3.5);
  assert.equal(migratedEarth.stockAllocations?.food?.marketReservedT, 0.5);
  assert.equal(migratedEarth.stockAllocations?.food?.freightReservedT, 0.75);
  assert.equal("companyInventory" in migratedEarth, false);
  assert.equal("warehouseInventory" in migratedHelios, false);
  assert.equal("warehouseCapacityT" in migratedHelios, false);
});

test("scheduled population consumption cannot consume market- or freight-reserved stock", () => {
  const state = createInitialState();
  const earth = state.locations.find((item) => item.id === "earth-surface")!;
  earth.inventory.food = 10;
  earth.consumptionPerDay.food = 0;
  reserveLocalStock(earth, "food", 2, "marketReservedT");
  reserveLocalStock(earth, "food", 4, "freightReservedT");
  const result = consumeLocalDemandStock(earth, "food", 8);
  assert.equal(result.consumedT, 4, "only unreserved physical stock is available to population consumption");
  assert.equal(earth.inventory.food, 6);
  assert.equal(earth.stockAllocations?.food?.marketReservedT, 2);
  assert.equal(earth.stockAllocations?.food?.freightReservedT, 4);
  earth.consumptionPerDay.food = 100;
  const shortage = consumeLocalDemandStock(earth, "food", 5);
  assert.equal(shortage.consumedT, 0, "a rising essential-reserve target cannot consume goods already committed to orders or freight");
  assert.equal(earth.inventory.food, 6);
  assert.equal(getStockBuckets(earth, "food").marketReservedT, 2);
  assert.equal(getStockBuckets(earth, "food").freightReservedT, 4);
});

test("each ship cargo hold is an independent physical inventory", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const first = initial.ships.find((ship) => ship.id === "SW-001")!;
  const second = { ...structuredClone(first), id: "SW-TEST-02", name: "Independent Test Vessel", cargo: {} };
  initial.ships.push(second);
  const earth = initial.locations.find((item) => item.id === first.locationId)!;
  const before = earth.inventory.food;
  const loaded = loadCargo(initial, first.id, "food", 1);
  assert.equal(loaded.ships.find((ship) => ship.id === first.id)!.cargo.food, 1);
  assert.equal(loaded.ships.find((ship) => ship.id === second.id)!.cargo.food, undefined);
  assert.equal(loaded.locations.find((item) => item.id === earth.id)!.inventory.food, before - 1);
  const advanced = advanceHours(loaded, 6);
  assert.equal(advanced.ships.find((ship) => ship.id === first.id)!.cargo.food, 1,
    "planetary consumption never draws from a ship's cargo hold");
  assert.equal(advanced.ships.find((ship) => ship.id === second.id)!.cargo.food, undefined);
});

test("local stock reservations do not move goods and are released independently", () => {
  const state = createInitialState();
  const earth = state.locations.find((item) => item.id === "earth-surface")!;
  earth.consumptionPerDay.food = 0;
  const before = earth.inventory.food;
  reserveLocalStock(earth, "food", 2, "marketReservedT");
  reserveLocalStock(earth, "food", 3, "freightReservedT");
  assert.equal(earth.inventory.food, before, "reservations are metadata, not physical transfers");
  assert.equal(getMarketAvailableStock(earth, "food"), before - 5);
  releaseLocalStock(earth, "food", 2, "marketReservedT");
  assert.equal(getMarketAvailableStock(earth, "food"), before - 3);
  releaseLocalStock(earth, "food", 3, "freightReservedT");
  assert.equal(getMarketAvailableStock(earth, "food"), before);
});

test("cross-company order matching applies price-time priority and never self-trades", () => {
  const base = {
    locationId: "earth-surface", commodityId: "food" as const,
    quantityT: 2, remainingT: 2, createdAtHours: 0, expiresAtHours: 168,
    status: "open" as const, escrowedFundsCredits: 0
  };
  const orders = [
    { ...base, id: "ask-late", ownerCompanyId: "seller-a", side: "sell" as const, limitPriceCreditsPerT: 110 },
    { ...base, id: "ask-early", ownerCompanyId: "seller-b", side: "sell" as const, limitPriceCreditsPerT: 100, createdAtHours: -1 },
    { ...base, id: "bid-early", ownerCompanyId: "buyer-a", side: "buy" as const, limitPriceCreditsPerT: 120, createdAtHours: -2 },
    { ...base, id: "bid-self", ownerCompanyId: "seller-b", side: "buy" as const, limitPriceCreditsPerT: 130, createdAtHours: -3 }
  ];
  const matches = findCrossCompanyMatches(orders);
  assert.equal(matches[0].buyOrderId, "bid-self");
  assert.equal(matches[0].sellOrderId, "ask-late");
  assert.equal(matches[0].executionPriceCreditsPerT, 130);
  assert.equal(matches.reduce((sum, item) => sum + item.quantityT, 0), 4);
  assert.ok(matches.every((match) =>
    orders.find((order) => order.id === match.buyOrderId)!.ownerCompanyId
      !== orders.find((order) => order.id === match.sellOrderId)!.ownerCompanyId
  ));
  const tied = findCrossCompanyMatches([
    { ...base, id: "MKT-0010", ownerCompanyId: "seller", side: "sell" as const, limitPriceCreditsPerT: 100 },
    { ...base, id: "MKT-0011", ownerCompanyId: "buyer", side: "buy" as const, limitPriceCreditsPerT: 120 }
  ]);
  assert.equal(tied[0].executionPriceCreditsPerT, 100, "the earlier same-time order sets the resting price");
});


test("AI sell orders reserve the shared local stockpile and expire without moving goods", () => {
  const initial = createInitialState();
  const helios = initial.companies.find((company) => company.id === "helios-freight")!;
  helios.shipIds = [];
  helios.credits = helios.operatingReserveCredits;
  helios.preferredCommodities = ["food"];
  const earth = initial.locations.find((item) => item.id === "earth-surface")!;
  earth.inventory.food = 1.5;
  earth.consumptionPerDay.food = 0;
  delete earth.consumptionPerPersonPerDay;
  earth.productionPerDay.food = 0;
  earth.marketNeeds.food = { emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0, reserveTargetT: 0, storageCapacityT: 10 };
  initial.companies.filter((company) => company.id !== helios.id).forEach((company) => { company.active = false; });
  const reviewed = advanceHours(initial, 24);
  const ask = reviewed.marketOrders.find((order) => order.ownerCompanyId === helios.id && order.side === "sell" && order.commodityId === "food")!;
  assert.ok(ask, "AI sellers use the same market order book");
  assert.equal(ask.quantityT, 1);
  const reviewedEarth = reviewed.locations.find((item) => item.id === earth.id)!;
  assert.equal(reviewedEarth.inventory.food, 1.5, "placing an order does not move goods out of the planetary stockpile");
  assert.equal(reviewedEarth.stockAllocations?.food?.marketReservedT, 1);
  ask.expiresAtHours = reviewed.simHours + 6;
  ask.expiresAtTick = reviewed.simTick + durationHoursToTicks(6);
  reviewed.nextMarketOrderExpiryTick = ask.expiresAtTick;
  const expired = advanceHours(reviewed, 6);
  const expiredEarth = expired.locations.find((item) => item.id === earth.id)!;
  assert.equal(expiredEarth.inventory.food, 1.5);
  assert.equal(expiredEarth.stockAllocations?.food?.marketReservedT ?? 0, 0, "expiry releases the reservation without a physical return transfer");
});

test("AI sell orders cross player buy orders from the shared stockpile", () => {
  const initial = createInitialState();
  const helios = initial.companies.find((company) => company.id === "helios-freight")!;
  helios.shipIds = [];
  helios.credits = helios.operatingReserveCredits;
  helios.preferredCommodities = ["food"];
  initial.companies.filter((company) => company.id !== helios.id).forEach((company) => { company.active = false; });
  const earth = initial.locations.find((item) => item.id === "earth-surface")!;
  earth.inventory.food = 1.5;
  earth.consumptionPerDay.food = 0;
  delete earth.consumptionPerPersonPerDay;
  earth.productionPerDay.food = 0;
  earth.marketNeeds.food = { emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0, reserveTargetT: 0, storageCapacityT: 10 };
  const reviewed = advanceHours(initial, 24);
  const aiAskBefore = reviewed.marketOrders.find((order) => order.ownerCompanyId === helios.id && order.side === "sell")!;
  assert.ok(aiAskBefore, "AI posts a sell order into the shared market");
  assert.equal(aiAskBefore.status, "open");
  const crossed = placeMarketOrder(reviewed, earth.id, "food", "buy", 1, 3000);
  const aiAsk = crossed.marketOrders.find((order) => order.id === aiAskBefore.id)!;
  const buyerOrder = crossed.marketOrders.find((order) => order.ownerCompanyId === "player" && order.side === "buy")!;
  const buyerShip = crossed.ships.find((ship) => ship.id === "SW-001")!;
  const seller = crossed.companies.find((company) => company.id === helios.id)!;
  const trade = crossed.marketTrades[crossed.marketTrades.length - 1];
  assert.equal(aiAsk.status, "filled");
  assert.equal(buyerOrder.status, "filled");
  assert.equal(buyerShip.cargo.food, 1, "player vessel collects the AI-listed physical goods");
  assert.equal(crossed.credits, reviewed.credits - trade.totalValueCredits, "player pays the AI seller once");
  assert.ok(seller.credits > helios.credits, "the AI receives the sale proceeds");
  assert.equal(trade.sellerCompanyId, helios.id);
  assert.equal(trade.buyerCompanyId, "player");
  assert.equal(crossed.locations.find((item) => item.id === earth.id)!.inventory.food, 0.5);
});

test("AI buy orders wait for an assigned vessel and collect goods into that ship's own cargo", () => {
  const initial = createInitialState();
  initial.contracts = [];
  initial.peopleContracts = [];
  const helios = initial.companies.find((company) => company.id === "helios-freight")!;
  helios.shipIds = ["HF-001"];
  helios.preferredCommodities = ["food"];
  initial.companies.filter((company) => company.id !== helios.id).forEach((company) => { company.active = false; });
  const earth = initial.locations.find((item) => item.id === "earth-surface")!;
  earth.marketNeeds.food = { emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0, reserveTargetT: 0, storageCapacityT: 10000 };
  const food = COMMODITIES.find((item) => item.id === "food")!;
  const listed = placeMarketOrder(initial, earth.id, "food", "sell", 1, Math.round(food.basePrice * 1.1));
  const baselineState = structuredClone(listed);
  baselineState.companies.forEach((company) => { company.active = false; });
  const baseline = advanceHours(baselineState, 24);
  const crossed = advanceHours(listed, 24);
  const rivalBid = crossed.marketOrders.find((order) => order.ownerCompanyId === helios.id && order.side === "buy" && order.commodityId === "food");
  const rivalShip = crossed.ships.find((ship) => ship.id === "HF-001")!;
  assert.ok(rivalBid, "AI buyers use the same buy order book");
  assert.ok((rivalShip.cargo.food ?? 0) > 0, "the purchased goods enter the assigned ship directly");
  assert.equal(crossed.locations.find((item) => item.id === earth.id)!.inventory.food,
    baseline.locations.find((item) => item.id === earth.id)!.inventory.food - (rivalShip.cargo.food ?? 0),
    "the buyer's ship pickup is the only difference from the same economic interval without active carriers");
});

test("AI buy orders remain funded while awaiting a docked collection vessel", () => {
  const initial = createInitialState();
  const helios = initial.companies.find((company) => company.id === "helios-freight")!;
  helios.shipIds = [];
  helios.preferredCommodities = ["food"];
  initial.companies.filter((company) => company.id !== helios.id).forEach((company) => { company.active = false; });
  const reviewed = advanceHours(initial, 24);
  const company = reviewed.companies.find((item) => item.id === helios.id)!;
  const activeBuys = reviewed.marketOrders.filter((order) =>
    order.ownerCompanyId === helios.id && order.side === "buy" && (order.status === "open" || order.status === "partial")
  );
  assert.ok(activeBuys.length > 0, "a funded buy order can wait for the company's ship to arrive");
  assert.ok(activeBuys.every((order) => order.escrowedFundsCredits > 0));
  assert.equal("warehouseInventory" in company, false);
  assert.equal("warehouseCapacityT" in company, false);
});

test("shared stock transfer is atomic, conserves mass and rejects overdrafts", () => {
  const market = { food: 12 };
  const destinationStock = { food: 0 };
  assert.equal(transferCommodity(market, destinationStock, "food", 4.5), 4.5);
  assert.equal(market.food, 7.5);
  assert.equal(destinationStock.food, 4.5);
  assert.equal(market.food + destinationStock.food, 12);
  assert.throws(() => transferCommodity(market, destinationStock, "food", 8), /Insufficient physical/);
  assert.equal(market.food, 7.5, "a rejected transfer must not debit its source");
  assert.equal(destinationStock.food, 4.5, "a rejected transfer must not credit its destination");
  assert.throws(() => transferCommodity(market, destinationStock, "food", 0), /greater than zero/);
  assert.throws(() => transferCommodity(market, destinationStock, "food", Number.NaN), /greater than zero/);
  assert.throws(() => transferCommodity(market, market, "food", 1), /same inventory account/);
  assert.equal(market.food, 7.5, "invalid operations must leave the source unchanged");
  assert.equal(destinationStock.food, 4.5, "invalid operations must leave the destination unchanged");
  const finalCargo = { food: 1 };
  const finalMarket = { food: 0 };
  transferCommodity(finalCargo, finalMarket, "food", 1);
  assert.equal(finalCargo.food, 0, "stock accounts retain explicit zero balances");

  const fractionalMarket = { food: 12.123625 };
  const fractionalWarehouse = { food: 0.000125 };
  const initialMass = fractionalMarket.food + fractionalWarehouse.food;
  transferCommodity(fractionalMarket, fractionalWarehouse, "food", 4.5);
  assert.equal(fractionalMarket.food, 7.623625, "source balances retain sub-kilogram stock precision");
  assert.equal(fractionalWarehouse.food, 4.500125, "destination balances retain sub-kilogram stock precision");
  assert.ok(Math.abs((fractionalMarket.food + fractionalWarehouse.food) - initialMass) < 1e-12,
    "physical transfers must conserve fractional inventory within floating-point noise");
});

test("market demand policy partitions shortage and respects storage and expansion eligibility", () => {
  const state = createInitialState();
  const location = state.locations.find((item) => item.id === "earth-surface")!;
  location.inventory.food = 2;
  location.targetStock.food = 100;
  location.consumptionPerDay.food = 10;
  location.marketCapacity.food = 120;
  refreshMarketNeedProfiles(location, state.simHours);
  const profile = location.marketNeeds.food;
  assert.equal(profile.emergencyDemandT, 28);
  assert.equal(profile.operationalDemandT, 40);
  assert.equal(profile.expansionDemandT, 0);
  assert.ok(profile.emergencyDemandT + profile.operationalDemandT <= 98);
  assert.equal(profile.storageCapacityT, 120);
});


test("body archetype catalogue keeps physical family, I-X class and environmental class separate", () => {
  assert.doesNotThrow(() => assertBodyArchetypeCatalogueValid());
  assert.deepEqual(BODY_ARCHETYPES.map((item) => item.id), [
    "asteroid", "moon", "planetoid", "planet", "gas-giant", "asteroid-ring"
  ]);

  const earth = WORLD_PROFILES.find((world) => world.id === "earth")!;
  const mars = WORLD_PROFILES.find((world) => world.id === "mars")!;
  const luna = WORLD_PROFILES.find((world) => world.id === "luna-surface")!;
  assert.equal(earth.archetypeId, "planetoid");
  assert.equal(earth.bodyClass, 10);
  assert.equal(earth.intrinsicEnvironmentalClass, 5);
  assert.equal(mars.archetypeId, "planetoid");
  assert.equal(mars.bodyClass, 8);
  assert.equal(mars.intrinsicEnvironmentalClass, 3);
  assert.equal(luna.archetypeId, "moon");
  assert.equal(luna.bodyClass, undefined, "Luna's exact body class remains an explicit open scenario assignment");

  for (const asteroid of WORLD_PROFILES.filter((world) => world.id.startsWith("belt-prospect"))) {
    assert.equal(asteroid.archetypeId, "asteroid");
    assert.equal(asteroid.bodyClass, undefined, "asteroid class assignments remain open rather than guessed");
  }
  assert.deepEqual(validateBodyArchetypeAssignment(earth), []);
  assert.deepEqual(validateBodyArchetypeAssignment(luna), []);
});

test("body archetype assignment rejects incompatible physical types and class bands", () => {
  const luna = WORLD_PROFILES.find((world) => world.id === "luna-surface")!;
  assert.ok(validateBodyArchetypeAssignment({ ...luna, archetypeId: "planetoid" })
    .some((message) => message.includes("not compatible")));
  assert.ok(validateBodyArchetypeAssignment({ ...luna, bodyClass: 10 })
    .some((message) => message.includes("outside the configured class bands")));
  assert.ok(validateBodyArchetypeAssignment({ ...luna, intrinsicEnvironmentalClass: 4 })
    .some((message) => message.includes("environmental class")));
  assert.throws(
    () => assertBodyArchetypeCatalogueValid([
      ...BODY_ARCHETYPES.filter((item) => item.id !== "moon"),
      { ...getBodyArchetype("moon"), classBands: [
        ...getBodyArchetype("moon").classBands,
        { id: "overlap", minimumClass: 4, maximumClass: 5, generationWeight: 1 }
      ] }
    ]),
    /overlapping class bands/
  );
});

test("seeded body archetype selection is reproducible and returns an eligible class", () => {
  const first = selectSeededBodyArchetype(2080);
  assert.deepEqual(selectSeededBodyArchetype(2080), first);
  assert.equal(first.seed, 2080);
  assert.equal(first.generatorConfigVersion, 1);

  const allowed = ["asteroid", "moon"];
  for (let seed = 0; seed < 500; seed += 1) {
    const result = selectSeededBodyArchetype(seed, allowed);
    assert.ok(allowed.includes(result.archetypeId));
    const archetype = getBodyArchetype(result.archetypeId);
    const band = archetype.classBands.find((item) => item.id === result.classBandId)!;
    assert.ok(result.bodyClass >= band.minimumClass && result.bodyClass <= band.maximumClass);
  }

  assert.throws(() => selectSeededBodyArchetype(Number.NaN), /safe integer/);
  assert.throws(() => selectSeededBodyArchetype(1, []), /[Aa]t least one/);
  assert.throws(() => selectSeededBodyArchetype(1, ["moon", "moon"]), /unique/);
  assert.throws(() => selectSeededBodyArchetype(1, ["unknown"]), /Unknown body archetype/);
  assert.equal(isCapabilityEligible("asteroid", "extraction"), true);
  assert.equal(isCapabilityEligible("gas-giant", "agriculture"), false);
});

test("celestial catalogue enforces archetype celestial-kind and parent compatibility", () => {
  const wrongKind = CELESTIAL_BODIES.map((body) => body.id === "earth" ? { ...body, kind: "moon" as const } : body);
  assert.throws(() => assertCelestialCatalogueValid(wrongKind), /cannot use celestial kind/);

  const wrongParent = CELESTIAL_BODIES.map((body) => body.id === "earth" ? { ...body, parentBodyId: "mercury" } : body);
  assert.throws(() => assertCelestialCatalogueValid(wrongParent), /cannot orbit a planet/);
});

test("world catalogue obeys body-type environmental class limits", () => {
  assert.doesNotThrow(() => assertWorldCatalogueValid());
  const asteroid = WORLD_PROFILES.find((world) => world.bodyType === "metallic-asteroid")!;
  assert.ok(validateWorldProfile({ ...asteroid, intrinsicEnvironmentalClass: 3 }).some((message) => message.includes("Asteroid")));
  const moon = WORLD_PROFILES.find((world) => world.bodyType === "rocky-moon")!;
  assert.ok(validateWorldProfile({ ...moon, intrinsicEnvironmentalClass: 3 }).some((message) => message.includes("Moon")));
});

test("local market purchases are marginal and cannot exceed physical stock", () => {
  const quote = quoteMarketPurchase(100, 6, 10, 9);
  assert.equal(quote.availableT, 6);
  assert.equal(quote.purchasedT, 6);
  assert.equal(quote.rejectedT, 3);
  assert.ok(quote.tiers.length > 1);
  assert.ok(quote.tiers.every((tier, index) => index === 0 || tier.unitPrice >= quote.tiers[index - 1].unitPrice));
});

test("simultaneous delivery shares scarce demand proportionally", () => {
  const allocations = allocateConcurrentDeliveries({
    basePrice: 100,
    currentStockT: 0,
    capacityT: 1000,
    reserveTargetT: 500,
    needs: { emergencyDemandT: 500, expansionDemandT: 0, operationalDemandT: 0, reserveTargetT: 500, storageCapacityT: 1000 },
    offers: [{ offerId: "player", quantityT: 480 }, { offerId: "rival", quantityT: 300 }]
  });
  const player = allocations.find((item) => item.offerId === "player")!;
  const rival = allocations.find((item) => item.offerId === "rival")!;
  assert.ok(Math.abs(player.acceptedT - 480) < 0.01);
  assert.ok(Math.abs(rival.acceptedT - 300) < 0.01);
  assert.equal(player.acceptedT + rival.acceptedT, 780);
  assert.ok(player.tiers.some((tier) => tier.label === "Emergency"));
  assert.ok(player.tiers.some((tier) => tier.label === "Surplus absorption"));
});

test("market purchases debit credits and transfer stock directly into a docked ship", () => {
  const state = createInitialState();
  const beforeCredits = state.credits;
  const beforeStock = state.locations.find((location) => location.id === "earth-surface")!.inventory.food;
  const next = loadCargo(state, "SW-001", "food", 1);
  const afterStock = next.locations.find((location) => location.id === "earth-surface")!.inventory.food;
  assert.equal(afterStock, beforeStock - 1);
  assert.equal(next.ships.find((ship) => ship.id === "SW-001")!.cargo.food, 1);
  assert.equal(next.locations.find((location) => location.id === "earth-surface")!.inventory.food, afterStock);
  assert.ok(next.credits < beforeCredits);
  assert.equal(state.credits, beforeCredits, "commands must not mutate the input state");
});

test("colony indicators are six separate minimum-gate measures", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const indicators = calculateColonyIndicators(luna, state.simHours);
  const report = evaluateColonyCdl(luna, indicators);
  assert.equal(Object.keys(indicators).filter((key) => key !== "updatedAtHours").length, 6);
  assert.ok(report.minimumIndicator <= report.averageIndicator);
  assert.equal(report.nextCdlEligible, report.unmetRequirements.length === 0);
});


test("CDL indicators use aggregate capacity reliability, workforce and research rather than legacy facilities", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const baseline = calculateColonyIndicators(luna, state.simHours);

  // Legacy facility health is migration-only input and cannot affect CDL.
  luna.facilities = [{
    id: "legacy-failed-installation", definitionId: "small-mine", name: "Legacy mine",
    commissionedAtHours: 0, condition: 0, operatingMode: "staffed", staffedWorkers: 0,
    productionEnabled: false, failureStartedAtHours: 0
  }];
  const withBrokenLegacyRecords = calculateColonyIndicators(luna, state.simHours);
  assert.equal(withBrokenLegacyRecords.productionReliability, baseline.productionReliability,
    "facility records are no longer the source of CDL production reliability");

  // The active aggregate catalogue is now the source of production performance.
  for (const capacity of luna.productiveCapacities ?? []) {
    for (const id of Object.keys(capacity.effectiveOutputPerDay) as CommodityId[]) {
      capacity.effectiveOutputPerDay[id] = 0;
    }
  }
  const withStoppedCapacities = calculateColonyIndicators(luna, state.simHours);
  assert.ok(withStoppedCapacities.productionReliability < baseline.productionReliability,
    "stopped aggregate output lowers production reliability");
  assert.equal(withStoppedCapacities.administrationAndResearch, baseline.administrationAndResearch,
    "research/administration uses the capability catalogue, not legacy facility names");
});

test("CDL administration and research indicator does not self-reference current CDL", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const before = calculateColonyIndicators(luna, state.simHours).administrationAndResearch;
  luna.colony!.cdl = 5;
  const after = calculateColonyIndicators(luna, state.simHours).administrationAndResearch;
  assert.equal(after, before);
});
test("CDL workforce gate compares available workers with aggregate capacity requirements", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.population = 100;
  luna.colony!.cdl = 1;
  luna.colony!.contractWorkers = 40;
  luna.colony!.populationGroups = {
    residents: 60, contractWorkers: 40, rotationalWorkers: 0, dependants: 0, visitors: 0
  };
  luna.productiveCapacities = [{
    id: "cdl-workforce-test",
    capability: "manufacturing",
    baseOutputPerDay: { metals: 1 },
    effectiveOutputPerDay: { metals: 1 },
    inputPerDay: {},
    energyMwhPerWeek: 0,
    workforceRequired: 100,
    installedAtTick: 0
  }];
  // Facility records may be absent entirely once cleanup is complete.
  luna.facilities = [];
  const allIndicators: ColonyIndicators = {
    populationAndCivic: 100,
    productionReliability: 100,
    economicSurplus: 100,
    financialHealth: 100,
    resilienceAndLogistics: 100,
    administrationAndResearch: 100,
    updatedAtHours: state.simHours
  };
  const eligible = evaluateColonyCdl(luna, allIndicators);
  assert.equal(eligible.nextCdlEligible, true,
    "40 available workers satisfy the 40% workforce gate against 100 required worker units");

  luna.productiveCapacities[0].workforceRequired = 101;
  const ineligible = evaluateColonyCdl(luna, allIndicators);
  assert.equal(ineligible.nextCdlEligible, false);
  assert.ok(ineligible.unmetRequirements.some((item) => item.includes("installed productive-capacity requirements")));
  assert.ok(ineligible.nextCdlReadiness < eligible.nextCdlReadiness);
});

test("one simulated week processes aggregate capacities, populations and rival accounts without creating reserves", () => {
  const state = createInitialState();
  const before = state.locations.find((location) => location.id === "luna-surface")!;
  const rawDepositBefore = before.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT;
  const rival = state.companies[0];
  const rivalBefore = rival.credits;
  rival.shipIds = []; // isolate scheduled overhead from new autonomous freight/trade earnings
  const next = advanceHours(state, 24 * 7);
  const luna = next.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(next.simHours, 168);
  assert.equal(luna.facilities.length, 0, "runtime has no facility instances");
  assert.ok((luna.productiveCapacities?.length ?? 0) > 0, "colony uses aggregate capacity");
  assert.ok(luna.inventory["raw-metals"] >= 0);
  assert.ok(luna.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT < rawDepositBefore,
    "the aggregate lunar extraction capacity should consume a finite deposit allowance; refining may use its output in the same interval");
  assert.equal(luna.colony?.lastPopulationUpdateHours, 168);
  assert.ok(next.companies[0].credits < rivalBefore, "rival overhead should be paid from its own account");
  assert.ok(next.locations.every((location) => location.deposits.every((deposit) => deposit.remainingReserveT >= 0)));
});


test("weekly strategic review stores deterministic colony controller priorities and plans", () => {
  const initial = createInitialState();
  const initialProjects = initial.locations.find((location) => location.id === "luna-surface")!.productiveCapacityProjects?.length ?? 0;
  const reviewed = advanceHours(initial, 24 * 7);
  const luna = reviewed.locations.find((location) => location.id === "luna-surface")!;
  const controller = luna.colony!.controllerState;
  assert.ok(controller, "weekly strategic review invokes the autonomous controller");
  assert.equal(controller!.lastReviewedAtHours, 168);
  assert.equal(controller!.lastReviewedAtTick, SIM_TICKS_PER_WEEK);
  assert.ok(["critical", "strained", "stable"].includes(controller!.overallStatus));
  assert.ok(Array.isArray(controller!.goals));
  assert.ok(Array.isArray(controller!.plans));
  assert.equal(luna.productiveCapacityProjects?.length ?? 0, initialProjects,
    "controller does not create unpriced or unfunded projects");
  const restored = deserializeGameState(serializeGameState(reviewed));
  assert.deepEqual(restored.locations.find((location) => location.id === "luna-surface")!.colony!.controllerState, controller);
  const repeated = advanceHours(createInitialState(), 24 * 7);
  assert.deepEqual(repeated.locations.find((location) => location.id === "luna-surface")!.colony!.controllerState, controller);
});
test("new game publishes only escrow-funded freight backed by physical stock and receiving capacity", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(state.contracts.length, 4);
  assert.ok(state.contracts.every((contract) => contract.status === "available"));
  assert.ok(state.contracts.every((contract) => contract.escrowedCredits === contract.rewardCredits));
  assert.ok(state.contracts.every((contract) => contract.quantityT > 0));
  assert.ok(state.contracts.every((contract) => contract.destinationId === "luna-surface"));
  const feedstockOffer = state.contracts.find((contract) => contract.commodityId === "raw-metals");
  assert.ok(feedstockOffer, "the starting board should offer physical asteroid feedstock to the lunar refinery");
  assert.equal(feedstockOffer!.originId, "belt-prospect-01");
  assert.equal(feedstockOffer!.quantityT, 4);
  assert.ok(state.contracts.filter((contract) => contract.commodityId !== "raw-metals").every((contract) => contract.originId === "earth-surface"));
  assert.equal(luna.colony!.finances.availableCapital, 1_100);
  assert.equal(luna.colony!.finances.committedFunds, 108_900);
  assert.equal(state.peopleContracts.length, 2);
  assert.ok(state.peopleContracts.every((contract) => contract.status === "available"));
  assert.ok(state.peopleContracts.every((contract) => contract.escrowedCredits === contract.rewardCredits));
  assert.ok(state.peopleContracts.some((contract) => contract.purpose === "passenger"));
  const workforceOffer = state.peopleContracts.find((contract) => contract.purpose === "workforce")!;
  assert.equal(workforceOffer.employmentTermHours, 18 * 30 * 24);
});

test("freight contract acceptance, pickup, travel and escrow settlement move physical cargo exactly once", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const contract = initial.contracts.find((item) => item.commodityId === "food")!;
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const initialCredits = initial.credits;

  const accepted = acceptCargoContract(initial, contract.id, ship.id);
  const acceptedContract = accepted.contracts.find((item) => item.id === contract.id)!;
  const acceptedOrigin = accepted.locations.find((item) => item.id === contract.originId)!;
  assert.equal(acceptedContract.status, "accepted");
  assert.equal(acceptedOrigin.inventory[contract.commodityId], initial.locations.find((item) => item.id === contract.originId)!.inventory[contract.commodityId]);
  assert.equal(acceptedOrigin.stockAllocations?.[contract.commodityId]?.freightReservedT, contract.quantityT);
  assert.throws(() => launchShip(accepted, ship.id, contract.destinationId), /Pick up/);

  const pickedUp = pickupCargoContract(accepted, contract.id);
  const pickedContract = pickedUp.contracts.find((item) => item.id === contract.id)!;
  const pickedShip = pickedUp.ships.find((item) => item.id === ship.id)!;
  assert.equal(pickedContract.status, "picked_up");
  assert.equal(pickedShip.cargo[contract.commodityId], contract.quantityT);
  assert.equal(pickedUp.locations.find((item) => item.id === contract.originId)!.inventory[contract.commodityId], acceptedOrigin.inventory[contract.commodityId] - contract.quantityT);

  const dispatched = launchShip(pickedUp, ship.id, contract.destinationId);
  const dispatchedShip = dispatched.ships.find((item) => item.id === ship.id)!;
  assert.equal(dispatchedShip.journeyArrivalTick, dispatched.simTick + Math.ceil(dispatchedShip.journeyTotalHours * 4 - 1e-9));
  // Compare against an idle control advanced to the exact same authoritative
  // arrival tick, not a separately rounded floating-point duration.
  const arrivalTick = dispatchedShip.journeyArrivalTick!;
  const idleBaseline = advanceMinutes(pickedUp, (arrivalTick - pickedUp.simTick) * 15);
  const delivered = advanceMinutes(dispatched, (arrivalTick - dispatched.simTick) * 15);
  assert.equal(idleBaseline.simTick, arrivalTick);
  assert.equal(delivered.simTick, arrivalTick);
  const completedContract = delivered.contracts.find((item) => item.id === contract.id)!;
  const deliveredShip = delivered.ships.find((item) => item.id === ship.id)!;
  const deliveredLuna = delivered.locations.find((item) => item.id === contract.destinationId)!;
  const baselineLuna = idleBaseline.locations.find((item) => item.id === contract.destinationId)!;

  assert.equal(completedContract.status, "completed");
  assert.equal(completedContract.escrowedCredits, 0);
  assert.equal(deliveredShip.activeContractId, undefined);
  assert.equal(deliveredShip.cargo[contract.commodityId] ?? 0, 0);
  assert.equal(deliveredLuna.inventory[contract.commodityId] - baselineLuna.inventory[contract.commodityId], contract.quantityT);
  assert.equal(delivered.credits, initialCredits + contract.rewardCredits, "fuel is consumed from the ship tank rather than charged as an abstract launch fee");
  assert.equal(initial.credits, initialCredits, "simulation commands must not mutate their input state");
});

test("cargo deadlines resolve on their first due tick, even between daily reviews", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const contract = initial.contracts.find((item) => item.commodityId === "food")!;
  // Cargo delivery windows may fall between calendar review boundaries.
  contract.pickupDeadlineTick = initial.simTick + 1;
  contract.pickupDeadlineHours = initial.simHours + 0.25;
  refreshNextCargoContractDeadlineTick(initial);
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const accepted = acceptCargoContract(initial, contract.id, ship.id);
  const expired = advanceMinutes(accepted, 15);
  const expiredContract = expired.contracts.find((item) => item.id === contract.id)!;
  const origin = expired.locations.find((item) => item.id === contract.originId)!;
  const expiredShip = expired.ships.find((item) => item.id === ship.id)!;
  assert.equal(expiredContract.status, "expired");
  assert.equal(expiredContract.escrowedCredits, 0);
  assert.equal(origin.inventory[contract.commodityId], initial.locations.find((item) => item.id === contract.originId)!.inventory[contract.commodityId]);
  assert.equal(expiredShip.activeContractId, undefined);
  assert.equal(expiredShip.cargo[contract.commodityId] ?? 0, 0);
});


test("save/load round-trip preserves dynamic world, colony, industry, fleet, finance and contract state", () => {
  const state = createInitialState();
  state.simTick = 386;
  state.simHours = 96.5;
  state.credits = 487_250;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 17.25;
  luna.stockAllocations = { metals: { developmentCommittedT: 1.25 } };
  luna.inventory.machinery = 2.5;
  luna.deposits[0].remainingReserveT = 1_234.5;
  luna.productiveCapacities![0].effectiveOutputPerDay["raw-metals"] = 0.123;
  luna.development = { levelPercent: 23, installedMachineryT: 1.75, installedRoboticsUnits: 2.5 };
  luna.colony!.controllerState = {
    lastReviewedAtTick: 386, lastReviewedAtHours: 96.5, overallStatus: "strained",
    highestPriority: "survival", primaryGoalId: "survival-essential-food",
    goals: [{ id: "survival-essential-food", priority: "survival", subject: "food supply", utilityScore: 50, reasons: ["Stored report."] }],
    plans: [{
      goalId: "survival-essential-food", priority: "survival", subject: "food supply",
      status: "conditional", rationale: ["Await physical supply."],
      steps: [{ id: "verify-supply-food", kind: "verify-supply", description: "Verify supplier.",
        prerequisites: ["Check offers."], status: "conditional" }]
    }]
  };
  luna.colony!.finances.availableCapital = 21_500;
  luna.colony!.finances.committedFunds = 77_000;
  luna.colony!.populationGroups!.residents = 145;

  const playerShip = state.ships.find((ship) => ship.id === "SW-001")!;
  const contract = state.contracts.find((item) => item.status === "available")!;
  contract.status = "picked_up";
  contract.assignedShipId = playerShip.id;
  contract.pickedUpAtHours = state.simHours;
  playerShip.activeContractId = contract.id;
  playerShip.status = "in_transit";
  playerShip.destinationId = contract.destinationId;
  playerShip.journeyRemainingHours = 37.5;
  playerShip.journeyTotalHours = 96;
  playerShip.cargo[contract.commodityId] = contract.quantityT;

  state.companies[0].credits = 321_000;
  state.productionOrders.push({ id: "ORD-TEST", designId: "light-courier", remainingHours: 36, totalHours: 72, completesAtTick: 530 });
  state.shipyardMaterials.metals = 8.25;
  state.shipyardStock["light-courier"] = 2;
  state.nextContractNumber = 29;
  state.nextPeopleContractNumber = 7;
  state.nextColonyProcurementOrderNumber = 43;
  const procurementOrder = {
    id: "BUY-SAVE",
    locationId: "luna-surface",
    commodityId: "food" as const,
    quantityT: 5,
    remainingT: 2,
    priority: "operational" as const,
    limitPriceCreditsPerT: 1200,
    createdAtHours: 40,
    expiresAtHours: 200,
    expiresAtTick: 800,
    status: "partial" as const,
    escrowedFundsCredits: 2400
  };
  state.colonyProcurementOrders.push(procurementOrder);
  const peopleContract = state.peopleContracts.find((item) => item.purpose === "workforce")!;
  peopleContract.status = "working";
  peopleContract.assignedShipId = "HF-001";
  peopleContract.sourcePopulation = { general: peopleContract.passengerCount };
  peopleContract.workEndsAtHours = state.simHours + 72;
  peopleContract.workEndsAtTick = Math.ceil(peopleContract.workEndsAtHours * 4 - 1e-9);
  peopleContract.lastReturnAttemptTick = undefined;
  state.ships.find((ship) => ship.id === "HF-001")!.activePeopleContractId = peopleContract.id;
  state.randomSeed = 991_827;

  const restored = deserializeGameState(serializeGameState(state));
  const restoredLuna = restored.locations.find((location) => location.id === "luna-surface")!;
  const restoredShip = restored.ships.find((ship) => ship.id === playerShip.id)!;
  const restoredContract = restored.contracts.find((item) => item.id === contract.id)!;

  assert.equal(restored.schemaVersion, state.schemaVersion);
  assert.equal(restored.peopleContracts.find((item) => item.id === peopleContract.id)!.workEndsAtTick,
    Math.ceil(peopleContract.workEndsAtHours! * 4 - 1e-9));
  assert.equal(restored.simHours, 96.5);
  assert.equal(restored.credits, 487_250);
  assert.equal(restoredLuna.inventory.food, 17.25);
  assert.deepEqual(restoredLuna.stockAllocations, luna.stockAllocations);
  assert.equal(restoredLuna.inventory.machinery, 2.5);
  assert.equal(restoredLuna.deposits[0].remainingReserveT, 1_234.5);
  assert.deepEqual(restoredLuna.productiveCapacities, luna.productiveCapacities);
  assert.deepEqual(restoredLuna.development, luna.development);
  assert.deepEqual(restoredLuna.colony!.controllerState, luna.colony!.controllerState);
  assert.equal(restoredLuna.facilities.length, 0);
  assert.equal(restoredLuna.colony!.finances.availableCapital, 21_500);
  assert.equal(restoredLuna.colony!.finances.committedFunds, 77_000);
  assert.equal(restoredLuna.colony!.populationGroups!.residents, 145);
  assert.equal(restoredShip.status, "in_transit");
  assert.equal(restoredShip.destinationId, contract.destinationId);
  assert.equal(restoredShip.journeyRemainingHours, 37.5);
  assert.equal(restoredShip.cargo[contract.commodityId], contract.quantityT);
  assert.equal(restoredShip.activeContractId, contract.id);
  assert.deepEqual(restoredContract, contract);
  assert.equal(restored.companies[0].credits, 321_000);
  assert.deepEqual(restored.productionOrders[0], state.productionOrders[0]);
  assert.equal(restored.shipyardMaterials.metals, 8.25);
  assert.equal(restored.shipyardStock["light-courier"], 2);
  assert.equal(restored.nextContractNumber, 29);
  assert.equal(restored.nextPeopleContractNumber, 7);
  assert.equal(restored.nextColonyProcurementOrderNumber, 43);
  assert.deepEqual(restored.colonyProcurementOrders.find((item) => item.id === procurementOrder.id), procurementOrder);
  assert.deepEqual(restored.peopleContracts.find((item) => item.id === peopleContract.id), peopleContract);
  assert.equal(restored.ships.find((ship) => ship.id === "HF-001")!.activePeopleContractId, peopleContract.id);
  assert.equal(restored.randomSeed, 991_827);
  assert.equal(restored.bodyGeneratorConfigVersion, state.bodyGeneratorConfigVersion);
});

test("legacy save migration keeps saved stocks and time without inventing new-game escrow offers", () => {
  const legacySave = JSON.stringify({
    schemaVersion: 1,
    simHours: 48,
    credits: 12_345,
    locations: [
      { id: "earth-surface", inventory: { food: 125 }, population: 8_000_000_000 },
      { id: "luna-surface", inventory: { water: 18.5 }, population: 92 }
    ]
  });

  const restored = deserializeGameState(legacySave);
  const earth = restored.locations.find((location) => location.id === "earth-surface")!;
  const luna = restored.locations.find((location) => location.id === "luna-surface")!;

  assert.equal(restored.schemaVersion, 19);
  assert.equal(restored.bodyGeneratorConfigVersion, null, "older campaigns record an unknown generator version");
  assert.equal(restored.simHours, 48);
  assert.equal(restored.credits, 12_345);
  assert.equal(earth.inventory.food, 125);
  assert.equal(luna.inventory.water, 18.5);
  assert.ok(luna.colony, "new colony defaults are supplied to older saves");
  assert.equal(restored.contracts.length, 0);
  assert.equal(restored.peopleContracts.length, 0);
  assert.equal(restored.colonyProcurementOrders.length, 0);
  assert.equal(restored.colonyProcurementOrders.length, 0);
  assert.equal(luna.colony!.finances.availableCapital, 65_000);
  assert.equal(luna.colony!.finances.committedFunds, 45_000);
});

test("corrupt or structurally invalid saves fall back to a fresh playable scenario", () => {
  const corrupt = deserializeGameState("{not-json");
  const invalid = deserializeGameState(JSON.stringify({ schemaVersion: 7, credits: 1 }));
  assert.equal(corrupt.simHours, 0);
  assert.equal(invalid.simHours, 0);
  assert.equal(corrupt.contracts.length, 4);
  assert.equal(invalid.contracts.length, 4);
  assert.equal(corrupt.peopleContracts.length, 2);
  assert.equal(invalid.peopleContracts.length, 2);
});


function assertLongRunInvariants(state: GameState, year: number): void {
  assert.equal(state.simHours, 24 * 365 * year);
  assert.ok(state.contracts.length < 500 * year, "contract history should grow at a bounded offer cadence");
  assert.ok(new Set(state.contracts.map((contract) => contract.id)).size === state.contracts.length);
  assert.ok(state.nextContractNumber > state.contracts.length);
  assert.ok(new Set(state.peopleContracts.map((contract) => contract.id)).size === state.peopleContracts.length);
  assert.ok(state.peopleContracts.length <= 300, "people contract history must remain bounded");
  assert.ok(state.nextPeopleContractNumber > 0);
  assert.ok(state.colonyProcurementOrders.length <= 300, "colony procurement history must remain bounded");
  assert.ok(new Set(state.colonyProcurementOrders.map((order) => order.id)).size === state.colonyProcurementOrders.length);
  assert.ok(state.nextColonyProcurementOrderNumber > 0);
  for (const order of state.colonyProcurementOrders) {
    assert.ok(order.remainingT >= -0.001 && order.remainingT <= order.quantityT + 0.001);
    assert.ok(order.escrowedFundsCredits >= -0.001 && Number.isFinite(order.escrowedFundsCredits));
  }

  for (const location of state.locations) {
    for (const commodity of COMMODITIES) {
      const marketStock = location.inventory[commodity.id] ?? 0;
      const buckets = getStockBuckets(location, commodity.id);
      assert.ok(Number.isFinite(marketStock) && marketStock >= -0.001, `${location.name} market ${commodity.id} stock must remain finite and non-negative`);
      assert.ok(buckets.essentialReserveT >= -0.001 && buckets.developmentCommittedT >= -0.001 && buckets.marketReservedT >= -0.001 && buckets.freightReservedT >= -0.001 && buckets.surplusT >= -0.001);
      assert.ok(Math.abs(buckets.physicalT - buckets.essentialReserveT - buckets.developmentCommittedT - buckets.marketReservedT - buckets.freightReservedT - buckets.surplusT) < 0.002,
        `${location.name} ${commodity.id} stock buckets must sum to the one physical inventory`);
      assert.ok(Number.isFinite(location.stockAllocations?.[commodity.id]?.developmentCommittedT ?? 0)
        && (location.stockAllocations?.[commodity.id]?.developmentCommittedT ?? 0) >= 0);
    }
    for (const deposit of location.deposits) {
      assert.ok(Number.isFinite(deposit.remainingReserveT));
      assert.ok(deposit.remainingReserveT >= -0.001);
      assert.ok(deposit.remainingReserveT <= deposit.initialReserveT + 0.001);
    }
    assert.ok(Number.isFinite(location.population) && location.population >= 0);
    if (location.colony?.populationGroups) {
      const groups = location.colony.populationGroups;
      const groupTotal = groups.residents + groups.contractWorkers + groups.rotationalWorkers + groups.dependants + groups.visitors;
      assert.ok(Math.abs(groupTotal - location.population) < 0.01, location.name + " population groups must conserve people");
    }
    if (location.colony) {
      for (const amount of Object.values(location.colony.finances)) {
        if (typeof amount === "number") assert.ok(Number.isFinite(amount));
      }
    }
  }

  const activeShipIds = new Set<string>();
  for (const ship of state.ships) {
    const design = getDesign(ship.designId);
    assert.ok((ship.passengersOnboard ?? 0) >= 0);
    assert.ok((ship.passengersOnboard ?? 0) <= design.passengerCapacity);
    if (ship.activePeopleContractId) {
      assert.ok(state.peopleContracts.some((contract) => contract.id === ship.activePeopleContractId), ship.name + " must reference a valid people contract");
    }
  }
  for (const contract of state.contracts) {
    assert.ok(Number.isFinite(contract.escrowedCredits) && contract.escrowedCredits >= 0);
    if (contract.status === "available") {
      assert.ok(contract.escrowedCredits > 0, `${contract.id} published offer must remain funded`);
      assert.equal(contract.assignedShipId, undefined);
      continue;
    }
    if (contract.status !== "accepted" && contract.status !== "picked_up") {
      assert.equal(contract.escrowedCredits, 0, `${contract.id} terminal contract must release its escrow`);
      continue;
    }
    assert.ok(contract.assignedShipId, `${contract.id} must have an assigned vessel`);
    assert.ok(!activeShipIds.has(contract.assignedShipId!), "a vessel cannot be assigned to multiple active contracts");
    activeShipIds.add(contract.assignedShipId!);
    const assignedShip = state.ships.find((ship) => ship.id === contract.assignedShipId);
    assert.ok(assignedShip);
    assert.equal(assignedShip!.activeContractId, contract.id);
    assert.ok(contract.escrowedCredits > 0);
  }

  for (const ship of state.ships) {
    const design = getDesign(ship.designId);
    const cargoMass = Object.values(ship.cargo).reduce((total, quantity) => total + (quantity ?? 0), 0);
    assert.ok(Number.isFinite(cargoMass) && cargoMass >= -0.001);
    assert.ok(cargoMass <= design.capacityT + 0.001, `${ship.name} cannot exceed its rated cargo capacity`);
    if (ship.status === "in_transit") {
      assert.ok(ship.destinationId, `${ship.name} in transit must have a destination`);
      assert.ok(ship.journeyRemainingHours > 0);
    }
    if (ship.activeContractId) assert.ok(activeShipIds.has(ship.id));
  }

  for (const company of state.companies) assert.ok(Number.isFinite(company.credits));
}


test("a timed physical survey reveals only a pre-existing finite deposit", () => {
  const initial = createInitialState();
  initial.randomSeed = 1;
  const asteroid = initial.locations.find((location) => location.id === "belt-prospect-01")!;
  const hidden = asteroid.deposits.find((deposit) => !deposit.discovered)!;
  const count = asteroid.deposits.length;
  const vessel = initial.ships.find((ship) => ship.id === "SW-001")!;
  vessel.locationId = asteroid.id;
  const creditsBefore = initial.credits;
  const started = startResourceSurvey(initial, asteroid.id, vessel.id);
  const mission = started.surveyMissions[0];
  assert.equal(mission.status, "active");
  assert.equal(mission.completesAtHours, 168);
  assert.equal(started.credits, creditsBefore - 2_500);
  const restored = deserializeGameState(serializeGameState(started));
  assert.deepEqual(restored.surveyMissions, started.surveyMissions);
  assert.equal(restored.nextSurveyNumber, started.nextSurveyNumber);
  const completed = advanceHours(restored, 168);
  const site = completed.locations.find((location) => location.id === asteroid.id)!;
  assert.equal(completed.surveyMissions[0].status, "revealed");
  assert.equal(completed.surveyMissions[0].resolvedAtHours, 168);
  assert.equal(completed.surveyMissions[0].resolvedAtTick, 672);
  assert.equal(site.deposits.find((deposit) => deposit.id === hidden.id)!.discovered, true);
  assert.equal(site.deposits.length, count, "survey reveals an existing reserve without creating one");
  assert.throws(() => startResourceSurvey(completed, asteroid.id, vessel.id), /No unclassified/);
});

test("a failed survey costs its fee and creates no resources", () => {
  const initial = createInitialState();
  initial.randomSeed = 999_999;
  const asteroid = initial.locations.find((location) => location.id === "belt-prospect-01")!;
  const hidden = asteroid.deposits.find((deposit) => !deposit.discovered)!;
  hidden.extractionDifficulty = "extreme";
  const vessel = initial.ships.find((ship) => ship.id === "SW-001")!;
  vessel.locationId = asteroid.id;
  const started = startResourceSurvey(initial, asteroid.id, vessel.id);
  const completed = advanceHours(started, 168);
  assert.equal(completed.surveyMissions[0].status, "failed");
  assert.equal(completed.locations.find((location) => location.id === asteroid.id)!.deposits.find((deposit) => deposit.id === hidden.id)!.discovered, false);
  assert.ok(completed.activities.some((activity) => activity.message.includes("No reserves were created")));
});


test("ships calculate propellant before dispatch and consume it during acceleration and braking", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const earth = initial.locations.find((item) => item.id === "earth-surface")!;
  const plan = calculateShipJourney(initial, ship.id, earth.id, "luna-surface").plan;
  const before = ship.fuelT;
  assert.ok(plan.plannedPropellantT > 0);
  const departed = launchShip(initial, ship.id, "luna-surface");
  const underway = departed.ships.find((item) => item.id === ship.id)!;
  assert.equal(underway.fuelT, before, "fuel is not deducted as an arbitrary lump at launch");
  assert.ok(underway.journeyPlan);
  const afterBurn = advanceHours(departed, Math.min(2, plan.accelerationHours / 2));
  assert.ok(afterBurn.ships.find((item) => item.id === ship.id)!.fuelT < before, "chemical propellant is consumed during the acceleration phase");
  const arrived = advanceHours(departed, plan.totalHours);
  const arrivedShip = arrived.ships.find((item) => item.id === ship.id)!;
  assert.ok(arrivedShip.fuelT < before, "the planned acceleration and braking burns reduce the physical tank");
  assert.equal(arrivedShip.status, "docked");
  assert.equal(arrivedShip.journeyPhase, undefined, "arrival and docking clear the live journey phase");
  assert.equal(arrivedShip.journeyPlan, undefined);
  assert.equal(departed.credits, initial.credits, "onboard propellant is consumed without a duplicate abstract departure charge");
  const underfuelled = structuredClone(initial);
  underfuelled.ships.find((item) => item.id === ship.id)!.fuelT = Math.max(0, plan.plannedPropellantT - 0.001);
  assert.throws(() => launchShip(underfuelled, ship.id, "luna-surface"), /Insufficient propellant/);
  assert.equal(underfuelled.ships.find((item) => item.id === ship.id)!.status, "docked");
});

test("refuelling purchases local physical refined fuel and restores tank capacity", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  ship.fuelT = 2;
  const earth = initial.locations.find((item) => item.id === "earth-surface")!;
  const stockBefore = earth.inventory["refined-fuels"];
  const creditsBefore = initial.credits;
  const filled = refuelShip(initial, ship.id);
  const refuelledShip = filled.ships.find((item) => item.id === ship.id)!;
  const refuelledEarth = filled.locations.find((item) => item.id === earth.id)!;
  assert.equal(refuelledShip.fuelT, getShipFuelCapacity(getDesign(ship.designId)));
  assert.equal(refuelledEarth.inventory["refined-fuels"], stockBefore - 10);
  assert.ok(filled.credits < creditsBefore);
  assert.equal(initial.ships.find((item) => item.id === ship.id)!.fuelT, 2);
});

test("legacy saves migrate ships to a full physical propellant tank and round-trip fuel state", () => {
  const initial = createInitialState();
  const legacy = structuredClone(initial) as unknown as { ships: Array<Record<string, unknown>>; schemaVersion: number };
  legacy.schemaVersion = 12;
  for (const ship of legacy.ships) delete ship.fuelT;
  const migrated = deserializeGameState(JSON.stringify(legacy));
  const ship = migrated.ships.find((item) => item.id === "SW-001")!;
  assert.equal(ship.fuelT, getShipFuelCapacity(getDesign(ship.designId)));
  ship.fuelT = 1.25;
  const restored = deserializeGameState(serializeGameState(migrated));
  assert.equal(restored.ships.find((item) => item.id === ship.id)!.fuelT, 1.25);
});

test("a fuel-starved automated route stays blocked and resumes after physical refuelling", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  ship.fuelT = calculateShipJourney(initial, ship.id, ship.locationId, "luna-surface", { food: 1 }).plan.plannedPropellantT;
  const started = startAutomatedRoute(initial, ship.id, "luna-surface", { food: 1 }, false);
  const atLuna = advanceHours(started, started.ships.find((item) => item.id === ship.id)!.journeyTotalHours);
  const blockedShip = atLuna.ships.find((item) => item.id === ship.id)!;
  assert.equal(blockedShip.status, "docked");
  assert.ok(blockedShip.routeOrder?.blockedReason?.includes("Insufficient propellant"));
  const resumed = refuelShip(atLuna, ship.id);
  const returningShip = resumed.ships.find((item) => item.id === ship.id)!;
  assert.equal(returningShip.status, "in_transit");
  assert.equal(returningShip.destinationId, "earth-surface");
  assert.equal(returningShip.routeOrder?.blockedReason, undefined);
  assert.ok(returningShip.fuelT > 0, "return propellant remains aboard until the acceleration/braking burns occur");
});

test("universal travel calculations distinguish bodies, orbits, mass and propulsion", () => {
  const initial = createInitialState();
  const earth = initial.locations.find((item) => item.id === "earth-surface")!;
  const luna = initial.locations.find((item) => item.id === "luna-surface")!;
  const mars = { ...earth, id: "mars-surface", name: "Mars", worldProfileId: "mars" };
  const solar = getDesign("small-solar");
  const chemical = getDesign("heavy-chemical");
  const nuclear = getDesign("medium-nuclear");
  const lunaSolar = calculateTravel({ origin: earth, destination: luna, design: solar, departureHours: 0 });
  const marsSolar = calculateTravel({ origin: earth, destination: mars, design: solar, departureHours: 0 });
  const shiftedMarsSolar = calculateTravel({ origin: earth, destination: mars, design: solar, departureHours: 180 * 24 });
  const lunaChemical = calculateTravel({ origin: earth, destination: luna, design: chemical, departureHours: 0 });
  const lunaNuclear = calculateTravel({ origin: earth, destination: luna, design: nuclear, departureHours: 0 });
  const loadedSolar = calculateTravel({ origin: earth, destination: luna, design: solar, departureHours: 0, cargoMassT: solar.capacityT });
  const ion = { ...solar, id: "ion-test", propulsion: "Ion" as const, solarSail: false, accelerationMps2: 0.00035, maximumVelocityMps: 50000, propellantBaseT: 0.08, propellantPerAUT: 0.45, fuelCapacityT: 8 };
  const lunaIon = calculateTravel({ origin: earth, destination: luna, design: ion, departureHours: 0 });

  assert.ok(lunaSolar.plan.totalHours > 0);
  assert.notEqual(lunaSolar.plan.totalHours, marsSolar.plan.totalHours, "Earth-Luna and Earth-Mars are distance/orbit-specific");
  assert.notEqual(marsSolar.plan.totalHours, shiftedMarsSolar.plan.totalHours, "moving orbital configurations alter the calculated duration");
  assert.ok(marsSolar.plan.coastingHours > 0, "the solar sail reaches its velocity cap and coasts on the longer interplanetary leg");
  assert.ok(calculateTravel({ origin: earth, destination: mars, design: chemical, departureHours: 0 }).plan.coastingHours > 0,
    "chemical transfers include a coast phase when the distance exceeds the acceleration/braking envelope");
  assert.ok(lunaChemical.plan.totalHours < lunaSolar.plan.totalHours, "chemical thrust accelerates a comparable vessel faster than a solar sail");
  assert.ok(loadedSolar.plan.totalHours > lunaSolar.plan.totalHours, "cargo mass reduces effective acceleration");
  assert.equal(solar.propulsion, "Solar", "Solar is the propulsion family, not a ship-type label");
  assert.equal(solar.solarSail, true, "sail mechanics are an explicit ship-design capability");
  assert.equal(lunaSolar.plan.plannedPropellantT, 0, "solar sailing uses no conventional propellant");
  assert.equal(lunaSolar.feasible, true, "a solar sail can travel without conventional fuel aboard");
  assert.equal(nuclear.propulsion, "Nuclear", "Nuclear is a first-class propulsion family");
  assert.ok(lunaNuclear.plan.plannedPropellantT > 0, "nuclear thermal propulsion consumes conventional propellant");
  assert.ok(lunaNuclear.plan.totalHours !== lunaChemical.plan.totalHours, "nuclear and chemical designs have distinct performance profiles");
  assert.ok(lunaIon.plan.totalHours > lunaSolar.plan.totalHours, "ion propulsion uses a distinct low-thrust profile");
  assert.ok(lunaIon.plan.plannedPropellantT > 0, "ion propulsion is propellant-efficient rather than propellant-free");
  const predictedLuna = getLocationPositionAU(luna, lunaSolar.plan.arrivalHours);
  const missDistance = Math.hypot(
    predictedLuna.x - lunaSolar.plan.predictedDestinationPositionAU.x,
    predictedLuna.y - lunaSolar.plan.predictedDestinationPositionAU.y,
    predictedLuna.z - lunaSolar.plan.predictedDestinationPositionAU.z
  );
  assert.ok(missDistance < 0.00001, "the trajectory intercepts the predicted future destination position");

  const solarState = structuredClone(initial);
  solarState.ships.push({ ...solarState.ships[0], id: "SS-TEST", name: "Sail Test", designId: "small-solar", fuelT: 0 });
  assert.throws(() => setShipSailOrientation(solarState, "SW-001", 35), /Only solar-sail vessels/,
    "non-sail propulsion families cannot use sail steering");
  const steeredState = setShipSailOrientation(solarState, "SS-TEST", 35);
  const steeredSolar = calculateShipJourney(steeredState, "SS-TEST", earth.id, luna.id);
  assert.equal(steeredSolar.plan.sailOrientationDeg, 35, "the selected sail angle is captured in the voyage plan");
  assert.ok(steeredSolar.plan.totalHours > calculateShipJourney(solarState, "SS-TEST", earth.id, luna.id).plan.totalHours,
    "off-axis sail orientation reduces effective thrust");
  const departurePosition = getJourneyPosition(lunaSolar.plan, 0, earth);
  const arrivalPosition = getJourneyPosition(lunaSolar.plan, lunaSolar.plan.totalHours, earth);
  const lunarMidElapsed = lunaSolar.plan.totalHours * 0.5;
  const lunarMidpoint = getJourneyPosition(lunaSolar.plan, lunarMidElapsed, earth);
  const lunarOriginNow = getLocationPositionAU(earth, lunaSolar.plan.departureHours + lunarMidElapsed);
  const lunarDX = lunaSolar.plan.predictedDestinationPositionAU.x - lunaSolar.plan.predictedOriginPositionAU.x;
  const lunarDY = lunaSolar.plan.predictedDestinationPositionAU.y - lunaSolar.plan.predictedOriginPositionAU.y;
  const lunarCurve = Math.abs((lunarMidpoint.x - lunarOriginNow.x) * lunarDY
    - (lunarMidpoint.y - lunarOriginNow.y) * lunarDX) / Math.hypot(lunarDX, lunarDY);
  assert.ok(lunarCurve > 0, "the plotted lunar transfer follows a curved approach rather than a straight line");
  const marsMidElapsed = marsSolar.plan.totalHours * 0.5;
  const marsMidpoint = getJourneyPosition(marsSolar.plan, marsMidElapsed, earth);
  const marsOriginNow = getLocationPositionAU(earth, marsSolar.plan.departureHours + marsMidElapsed);
  const marsDX = marsSolar.plan.predictedDestinationPositionAU.x - marsSolar.plan.predictedOriginPositionAU.x;
  const marsDY = marsSolar.plan.predictedDestinationPositionAU.y - marsSolar.plan.predictedOriginPositionAU.y;
  const marsCurve = Math.abs((marsMidpoint.x - marsOriginNow.x) * marsDY
    - (marsMidpoint.y - marsOriginNow.y) * marsDX) / Math.hypot(marsDX, marsDY);
  assert.ok(marsCurve > lunarCurve, "the orbital arc becomes more pronounced on longer transfers");
  assert.ok(Math.hypot(departurePosition.x - lunaSolar.plan.originPositionAU.x,
    departurePosition.y - lunaSolar.plan.originPositionAU.y) < 1e-8, "the ship starts at its origin's departure position");
  assert.ok(Math.hypot(arrivalPosition.x - predictedLuna.x, arrivalPosition.y - predictedLuna.y) < 1e-5,
    "the ship ends at the destination's predicted arrival position");
});

test("repeat trade route buys separate cargo at destination for the return journey", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const luna = initial.locations.find((item) => item.id === "luna-surface")!;
  const earth = initial.locations.find((item) => item.id === "earth-surface")!;
  earth.inventory.water = 0;
  earth.targetStock.water = 100;
  earth.consumptionPerDay.water = 100;
  earth.productionPerDay.water = 0;
  earth.marketCapacity.water = 1000;
  luna.inventory.water = 20;
  luna.targetStock.water = 0;
  luna.consumptionPerDay.water = 0;
  luna.colony!.consumptionPerPersonPerDay!.water = 0;
  luna.productionPerDay.water = 0;
  luna.marketNeeds.water = { emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0, reserveTargetT: 0, storageCapacityT: 100 };
  const started = startAutomatedRoute(initial, ship.id, "luna-surface", { food: 1 }, true, [], { water: 1 });
  const atLuna = advanceHours(started, started.ships.find((item) => item.id === ship.id)!.journeyTotalHours);
  const returning = atLuna.ships.find((item) => item.id === ship.id)!;
  assert.equal(returning.status, "in_transit");
  assert.equal(returning.destinationId, "earth-surface");
  assert.equal(returning.routeOrder?.phase, "returning");
  assert.equal(returning.cargo.water, 1, "destination cargo is bought and loaded before the return flight");
  assert.equal(returning.cargo.food ?? 0, 0, "outbound cargo is sold at destination");
  const atEarth = advanceHours(atLuna, atLuna.ships.find((item) => item.id === ship.id)!.journeyTotalHours);
  const home = atEarth.ships.find((item) => item.id === ship.id)!;
  assert.equal(home.locationId, "earth-surface");
  assert.equal(home.status, "in_transit", "a repeating route immediately begins its next outbound cycle");
  assert.equal(home.destinationId, "luna-surface");
  assert.equal(home.cargo.food, 1);
  assert.equal(home.cargo.water ?? 0, 0);
});

test("automated routes execute ordered physical purchases and deliveries across multiple waypoints", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const vessel = initial.ships.find((ship) => ship.id === "SW-001")!;
  const design = getDesign(vessel.designId);
  const lunaStart = initial.locations.find((location) => location.id === "luna-surface")!;
  lunaStart.inventory.food += 10;
  const route = startAutomatedRoute(initial, vessel.id, "luna-surface", { food: 1 }, false, ["earth-surface"]);
  const routeShip = route.ships.find((ship) => ship.id === vessel.id)!;
  assert.deepEqual(routeShip.routeOrder?.waypoints, ["luna-surface", "earth-surface"]);
  assert.equal(routeShip.routeOrder?.waypointIndex, 0);
  assert.equal(routeShip.status, "in_transit");

  const atLuna = advanceHours(route, routeShip.journeyTotalHours);
  const lunaShip = atLuna.ships.find((ship) => ship.id === vessel.id)!;
  const lunaAfter = atLuna.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(lunaShip.locationId, "luna-surface");
  assert.equal(lunaShip.status, "in_transit");
  assert.equal(lunaShip.routeOrder?.waypointIndex, 1);
  assert.equal(lunaShip.destinationId, "earth-surface");
  assert.equal(lunaShip.cargo.food, 1, "the second leg must physically purchase fresh food at Luna after unloading the first leg");
  assert.ok(atLuna.activities.some((activity) => activity.message.includes("bought 1.0 t of route cargo at Luna")), "the event log must record the second physical purchase at the waypoint");
  const atEarth = advanceHours(atLuna, lunaShip.journeyTotalHours);
  const earthShip = atEarth.ships.find((ship) => ship.id === vessel.id)!;
  const earthAfter = atEarth.locations.find((location) => location.id === "earth-surface")!;
  assert.equal(earthShip.locationId, "earth-surface");
  assert.equal(earthShip.status, "docked");
  assert.equal(earthShip.routeOrder, undefined, "an explicit final waypoint at base completes without a zero-distance return leg");
  assert.equal(earthShip.cargo.food ?? 0, 0);
  assert.ok(atEarth.activities.some((activity) => activity.message.includes("arrived at Earth. Sold 1.0 t Food")), "the final waypoint must settle the second physical delivery at Earth");
  assert.throws(() => startAutomatedRoute(initial, vessel.id, "luna-surface", { food: 1 }, false, ["luna-surface"]), /same delivery stop twice/);
});

test("buy orders reserve funds, charge only physical fills and release unfilled reservations on cancellation", () => {
  const initial = createInitialState();
  const earth = initial.locations.find((location) => location.id === "earth-surface")!;
  earth.inventory.food = 0.5;
  earth.consumptionPerDay.food = 0;
  delete earth.consumptionPerPersonPerDay;
  earth.productionPerDay.food = 0;
  const limit = 100_000;
  const beforeCredits = initial.credits;

  const placed = placeMarketOrder(initial, earth.id, "food", "buy", 1, limit, 168);
  const order = placed.marketOrders[0];
  const placedEarth = placed.locations.find((location) => location.id === earth.id)!;
  assert.equal(order.status, "partial");
  assert.equal(order.remainingT, 0.5);
  assert.equal(order.escrowedFundsCredits, 50_000);
  assert.equal(placedEarth.inventory.food, 0);
  assert.equal(placed.ships.find((ship) => ship.id === "SW-001")!.cargo.food, 0.5,
    "the filled quantity is collected directly into the docked player vessel");
  const filledPurchaseValue = placed.marketTrades.reduce((total, trade) => total + trade.totalValueCredits, 0);
  assert.equal(placed.credits, beforeCredits - filledPurchaseValue, "only the completed physical purchase destroys company credits; the remaining order value is reserved");

  const cancelled = cancelMarketOrder(placed, order.id);
  const cancelledOrder = cancelled.marketOrders[0];
  const cancelledEarth = cancelled.locations.find((location) => location.id === earth.id)!;
  assert.equal(cancelledOrder.status, "cancelled");
  assert.equal(cancelledOrder.escrowedFundsCredits, 0);
  assert.equal(cancelledOrder.remainingT, 0.5);
  assert.equal(cancelled.ships.find((ship) => ship.id === "SW-001")!.cargo.food, 0.5,
    "cancelling the unfilled remainder does not remove already collected cargo");
  assert.equal(cancelled.credits, placed.credits, "cancellation only releases the reservation; it does not create or destroy credits");
  assert.throws(() => cancelMarketOrder(cancelled, order.id), /no longer active/);
});

test("sell orders reserve shared local stock and partially settle only eligible demand", () => {
  const initial = createInitialState();
  const earth = initial.locations.find((location) => location.id === "earth-surface")!;
  earth.inventory.food = 2;
  earth.consumptionPerDay.food = 0;
  delete earth.consumptionPerPersonPerDay;
  earth.productionPerDay.food = 0;
  earth.marketNeeds.food = {
    emergencyDemandT: 0.5,
    expansionDemandT: 0,
    operationalDemandT: 0,
    reserveTargetT: 0,
    storageCapacityT: 10
  };
  const beforeCredits = initial.credits;
  const limit = Math.round(COMMODITIES.find((item) => item.id === "food")!.basePrice * 1.5);

  const placed = placeMarketOrder(initial, earth.id, "food", "sell", 1, limit, 168);
  const order = placed.marketOrders[0];
  const placedEarth = placed.locations.find((location) => location.id === earth.id)!;
  assert.equal(order.status, "partial");
  assert.equal(order.remainingT, 0.5);
  assert.equal(order.escrowedFundsCredits, 0);
  assert.equal(placedEarth.stockAllocations?.food?.marketReservedT, 0.5, "the unfilled half-tonne remains reserved in place");
  assert.equal(placedEarth.inventory.food, 1.5, "only the accepted half-tonne leaves the local stockpile");
  assert.ok(placed.credits > beforeCredits, "the accepted half-tonne is paid immediately");

  const cancelled = cancelMarketOrder(placed, order.id);
  const cancelledEarth = cancelled.locations.find((location) => location.id === earth.id)!;
  assert.equal(cancelled.marketOrders[0].status, "cancelled");
  assert.equal(cancelledEarth.stockAllocations?.food?.marketReservedT ?? 0, 0, "cancelling releases the remaining reservation");
  assert.equal(cancelledEarth.inventory.food, 1.5, "settled goods have left the local stockpile");
  assert.throws(() => placeMarketOrder(initial, earth.id, "food", "sell", 3, limit), /unreserved physical stock/);
});

test("market orders use price priority, reserve company credits and release reservations on expiry", () => {
  const initial = createInitialState();
  const earth = initial.locations.find((location) => location.id === "earth-surface")!;
  earth.inventory.food = 0;
  earth.consumptionPerDay.food = 0;
  delete earth.consumptionPerPersonPerDay;
  earth.productionPerDay.food = 0;
  const basePrice = COMMODITIES.find((item) => item.id === "food")!.basePrice;

  const first = placeMarketOrder(initial, earth.id, "food", "buy", 0.75, basePrice * 1.9, 168);
  const second = placeMarketOrder(first, earth.id, "food", "buy", 0.75, basePrice * 2, 168);
  assert.equal(second.marketOrders[0].status, "open");
  assert.equal(second.marketOrders[1].status, "open");
  assert.equal(second.credits, initial.credits, "unfilled buy orders reserve credits without destroying them");

  const withSupply = structuredClone(second);
  withSupply.locations.find((location) => location.id === earth.id)!.inventory.food = 1;
  const cleared = advanceHours(withSupply, 6);
  assert.equal(cleared.marketOrders[1].status, "filled", "higher limit price must receive the first available stock");
  assert.equal(cleared.marketOrders[1].remainingT, 0);
  assert.equal(cleared.marketOrders[0].status, "partial");
  assert.equal(cleared.marketOrders[0].remainingT, 0.5);
  const clearedEarth = cleared.locations.find((location) => location.id === earth.id)!;
  assert.equal(clearedEarth.inventory.food, 0, "the available physical stock has been collected");
  assert.equal(cleared.ships.find((ship) => ship.id === "SW-001")!.cargo.food, 1,
    "price-priority fills are physically collected by the docked player vessel");

  const expiryStart = createInitialState();
  const expiryEarth = expiryStart.locations.find((location) => location.id === "earth-surface")!;
  expiryEarth.inventory.food = 0;
  expiryEarth.consumptionPerDay.food = 0;
  delete expiryEarth.consumptionPerPersonPerDay;
  expiryEarth.productionPerDay.food = 0;
  const beforeExpiry = expiryStart.credits;
  const resting = placeMarketOrder(expiryStart, expiryEarth.id, "food", "buy", 1, 1, 1);
  assert.equal(resting.marketOrders[0].status, "open");
  assert.equal(resting.marketOrders[0].escrowedFundsCredits, 1);
  assert.equal(resting.marketOrders[0].expiresAtTick, 4);
  const expired = advanceHours(resting, 1);
  assert.equal(expired.marketOrders[0].status, "expired");
  assert.equal(expired.marketOrders[0].escrowedFundsCredits, 0);
  assert.equal(expired.credits, beforeExpiry);
});

test("tick arithmetic rejects unsafe values and accepts the largest safe deadline", () => {
  assert.equal(addTicks(Number.MAX_SAFE_INTEGER - 1, 1), Number.MAX_SAFE_INTEGER);
  assert.throws(() => addTicks(Number.MAX_SAFE_INTEGER, 1), /Invalid simulation tick/);
  assert.throws(() => addTicks(0, Number.MAX_SAFE_INTEGER + 1), /Invalid simulation tick duration/);
  assert.throws(() => assertValidSimTick(1.5), /Invalid simulation tick/);
  assert.throws(() => durationHoursToTicks(Number.MAX_VALUE), /safe tick range/);
});


test("rival carriers physically fulfil colony-funded freight contracts through local markets", () => {
  const initial = createInitialState();
  const offer = initial.contracts.find((contract) =>
    contract.status === "available" && contract.originId === "earth-surface" && contract.commodityId === "food"
  )!;
  const carrier = initial.companies.find((company) => company.id === "helios-freight")!;
  carrier.preferredCommodities = ["food"];
  const ship = initial.ships.find((item) => item.ownerCompanyId === carrier.id)!;
  const design = getDesign(ship.designId);
  const origin = initial.locations.find((location) => location.id === offer.originId)!;
  const destination = initial.locations.find((location) => location.id === offer.destinationId)!;
  const profitableReward = Math.ceil(
    calculateShipJourney(initial, ship.id, origin.id, destination.id, { food: offer.quantityT }).plan.plannedPropellantT
      * COMMODITIES.find((item) => item.id === "refined-fuels")!.basePrice
    + carrier.dailyOperatingCostCredits * calculateShipJourney(initial, ship.id, origin.id, destination.id, { food: offer.quantityT }).plan.totalHours / 24
    + carrier.minimumMarginCredits
    + 1_000
  );
  const topUp = Math.max(0, profitableReward - offer.rewardCredits);
  destination.colony!.finances.availableCapital -= topUp;
  destination.colony!.finances.committedFunds += topUp;
  offer.rewardCredits += topUp;
  offer.escrowedCredits += topUp;
  const initialBalance = carrier.credits;

  const dispatched = advanceHours(initial, 25);
  const assigned = dispatched.contracts.find((contract) => contract.id === offer.id)!;
  const assignedShip = dispatched.ships.find((item) => item.id === ship.id)!;
  assert.equal(assigned.status, "picked_up", dispatched.activities.slice(0, 30).map((activity) => activity.message).join(" | "));
  assert.equal(assigned.assignedShipId, ship.id);
  assert.equal(assigned.pickedUpAtHours, 24);
  assert.equal(assignedShip.activeContractId, offer.id);
  assert.equal(assignedShip.status, "in_transit");
  assert.equal(assignedShip.cargo.food, offer.quantityT);
  const balanceAfterFuel = dispatched.companies.find((company) => company.id === carrier.id)!.credits;
  const outboundHours = assignedShip.journeyTotalHours;
  const delivered = advanceHours(dispatched, outboundHours);
  const completed = delivered.contracts.find((contract) => contract.id === offer.id)!;
  const arrivedShip = delivered.ships.find((item) => item.id === ship.id)!;
  const finalCompany = delivered.companies.find((company) => company.id === carrier.id)!;
  assert.equal(completed.status, "completed");
  assert.equal(completed.completedAtHours, Math.ceil((24 + outboundHours) * 4 - 1e-8) / 4,
    "freight completion is timestamped at the first 15-minute tick at or after arrival");
  assert.ok(arrivedShip.fuelT < assignedShip.fuelT, "the carrier burns physical propellant after departure; any dockside top-up is separate from the voyage burn");
  assert.equal(arrivedShip.activeContractId, undefined);
  assert.equal(arrivedShip.cargo.food ?? 0, 0);
  assert.ok(finalCompany.credits > balanceAfterFuel, "the carrier receives the colony's escrow only after physical delivery");
  assert.ok(delivered.activities.some((activity) => activity.message.includes(carrier.name + " accepted and dispatched " + offer.id)));
});


test("passenger contracts remove people from origin, occupy berths and disembark on arrival", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const contract = initial.peopleContracts.find((item) => item.purpose === "passenger")!;
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const design = getDesign(ship.designId);
  const earthBefore = initial.locations.find((item) => item.id === contract.originId)!.population;
  const lunaBefore = initial.locations.find((item) => item.id === contract.destinationId)!.population;
  const creditsBefore = initial.credits;

  const accepted = acceptPeopleContract(initial, contract.id, ship.id);
  assert.throws(() => launchShip(accepted, ship.id, contract.destinationId), /passenger|contract/i);
  const boarded = boardPeopleContract(accepted, contract.id);
  const boardedShip = boarded.ships.find((item) => item.id === ship.id)!;
  const boardedEarth = boarded.locations.find((item) => item.id === contract.originId)!;
  assert.equal(boardedShip.passengersOnboard, contract.passengerCount);
  assert.equal(boardedEarth.population, earthBefore - contract.passengerCount);
  assert.equal(boarded.peopleContracts.find((item) => item.id === contract.id)!.status, "aboard");

  const dispatched = launchShip(boarded, ship.id, contract.destinationId);
  const arrived = advanceHours(dispatched, dispatched.ships.find((item) => item.id === ship.id)!.journeyTotalHours);
  const deliveredContract = arrived.peopleContracts.find((item) => item.id === contract.id)!;
  const deliveredShip = arrived.ships.find((item) => item.id === ship.id)!;
  const luna = arrived.locations.find((item) => item.id === contract.destinationId)!;
  assert.equal(deliveredContract.status, "completed");
  assert.equal(deliveredContract.escrowedCredits, 0);
  assert.equal(deliveredShip.passengersOnboard, 0);
  assert.equal(deliveredShip.activePeopleContractId, undefined);
  assert.equal(luna.population, lunaBefore + contract.passengerCount);
  assert.equal(luna.colony!.populationGroups!.visitors, contract.passengerCount);
  assert.equal(arrived.locations.find((item) => item.id === contract.originId)!.population, earthBefore - contract.passengerCount);
  assert.equal(arrived.credits, creditsBefore + contract.rewardCredits);
  assert.equal(initial.locations.find((item) => item.id === contract.originId)!.population, earthBefore, "commands must not mutate their input state");
});

test("workforce contracts move aggregate workers for a fixed term and physically return them", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const contract = initial.peopleContracts.find((item) => item.purpose === "workforce")!;
  contract.employmentTermHours = 48;
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const design = getDesign(ship.designId);
  const earthBefore = initial.locations.find((item) => item.id === contract.originId)!.population;
  const lunaBefore = initial.locations.find((item) => item.id === contract.destinationId)!;
  const workersBefore = lunaBefore.colony!.populationGroups!.contractWorkers;
  const creditsBefore = initial.credits;

  const accepted = acceptPeopleContract(initial, contract.id, ship.id);
  const boarded = boardPeopleContract(accepted, contract.id);
  assert.equal(boarded.ships.find((item) => item.id === ship.id)!.passengersOnboard, contract.passengerCount);
  const outbound = launchShip(boarded, ship.id, contract.destinationId);
  const outboundHours = outbound.ships.find((item) => item.id === ship.id)!.journeyTotalHours;
  const atColony = advanceHours(outbound, outboundHours);
  const workingContract = atColony.peopleContracts.find((item) => item.id === contract.id)!;
  const workingShip = atColony.ships.find((item) => item.id === ship.id)!;
  const staffedLuna = atColony.locations.find((item) => item.id === contract.destinationId)!;
  assert.equal(workingContract.status, "working");
  assert.equal(workingContract.workEndsAtHours, atColony.simHours + 48,
    "the fixed employment term starts when workers physically arrive at the colony tick");
  assert.equal(workingShip.status, "docked");
  assert.equal(workingShip.passengersOnboard, 0);
  assert.equal(staffedLuna.colony!.populationGroups!.contractWorkers, workersBefore + contract.passengerCount);
  assert.equal(staffedLuna.population, lunaBefore.population + contract.passengerCount);

  const nextDailyReviewHours = Math.ceil((atColony.simHours + 48 - 1e-8) / 24) * 24 - atColony.simHours;
  const returning = advanceHours(atColony, nextDailyReviewHours);
  const returnContract = returning.peopleContracts.find((item) => item.id === contract.id)!;
  const returnShip = returning.ships.find((item) => item.id === ship.id)!;
  const returnedFromColony = returning.locations.find((item) => item.id === contract.destinationId)!;
  assert.equal(returnContract.status, "returning");
  assert.equal(returnShip.status, "in_transit");
  assert.equal(returnShip.passengersOnboard, contract.passengerCount);
  assert.equal(returnShip.destinationId, contract.originId);
  assert.equal(returnedFromColony.colony!.populationGroups!.contractWorkers, workersBefore);
  assert.equal(returnedFromColony.population, lunaBefore.population);

  const completed = advanceHours(returning, returnShip.journeyTotalHours);
  const completedContract = completed.peopleContracts.find((item) => item.id === contract.id)!;
  const completedShip = completed.ships.find((item) => item.id === ship.id)!;
  assert.equal(completedContract.status, "completed");
  assert.equal(completedContract.escrowedCredits, 0);
  assert.equal(completedShip.passengersOnboard, 0);
  assert.equal(completedShip.activePeopleContractId, undefined);
  assert.equal(completed.locations.find((item) => item.id === contract.originId)!.population, earthBefore);
  assert.equal(completed.credits, creditsBefore + contract.rewardCredits);
});


test("colony procurement controller publishes funded priority bids within storage and cash limits", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const luna = initial.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 0;
  const operatingBefore = luna.colony!.finances.operatingFunds;
  const committedBefore = luna.colony!.finances.committedFunds;

  const reviewed = advanceHours(initial, 24);
  const reviewedLuna = reviewed.locations.find((location) => location.id === "luna-surface")!;
  const order = reviewed.colonyProcurementOrders.find((item) => item.locationId === luna.id && item.commodityId === "food")!;
  assert.ok(order, "Luna should issue a food procurement bid when its stock is critically low");
  assert.equal(order.status, "open");
  assert.equal(order.priority, "emergency");
  assert.equal(order.quantityT, 4);
  assert.equal(order.remainingT, 4);
  assert.equal(order.limitPriceCreditsPerT, Math.round(COMMODITIES.find((item) => item.id === "food")!.basePrice * 1.85));
  assert.equal(order.escrowedFundsCredits, order.quantityT * order.limitPriceCreditsPerT);
  assert.ok(reviewedLuna.colony!.finances.operatingFunds < operatingBefore);
  assert.ok(reviewedLuna.colony!.finances.committedFunds > committedBefore);
  assert.ok(reviewedLuna.inventory.food + order.remainingT <= reviewedLuna.marketNeeds.food.storageCapacityT);
  assert.ok(reviewed.colonyProcurementOrders.filter((item) => item.status === "open" || item.status === "partial").length <= 2,
    "the colony should issue no more than two new orders in one daily review");
});

test("loading a ship can purchase local market stock directly into its hold", () => {
  const initial = createInitialState();
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const earth = initial.locations.find((location) => location.id === "earth-surface")!;
  const design = getDesign(ship.designId);
  const quantity = design.slotSizeT;
  const stockBefore = earth.inventory.food;
  const creditsBefore = initial.credits;
  const loaded = loadCargo(initial, ship.id, "food", quantity);
  const loadedShip = loaded.ships.find((item) => item.id === ship.id)!;
  const loadedEarth = loaded.locations.find((item) => item.id === earth.id)!;
  assert.equal(loadedShip.cargo.food, quantity);
  assert.equal(loadedEarth.inventory.food, stockBefore - quantity, "goods are removed from the shared local stockpile");
  assert.equal(loadedEarth.inventory.food, stockBefore - quantity, "the market transfers physical stock to the ship");
  assert.ok(loaded.credits < creditsBefore, "the purchase is paid for at pickup");
  assert.equal(loaded.marketTrades[loaded.marketTrades.length - 1]?.quantityT, quantity);
});

test("a docked vessel sells accepted cargo directly into the general market", () => {
  const initial = createInitialState();
  const ship = initial.ships.find((item) => item.id === "SW-001")!;
  const earth = initial.locations.find((location) => location.id === "earth-surface")!;
  ship.cargo.food = 1;
  earth.inventory.food = 0;
  earth.marketNeeds.food = {
    emergencyDemandT: 100, expansionDemandT: 100, operationalDemandT: 100,
    reserveTargetT: 1000, storageCapacityT: 10000
  };
  const stockBefore = earth.inventory.food;
  const creditsBefore = initial.credits;
  const sold = sellCargoToMarket(initial, ship.id, "food", 1);
  const soldShip = sold.ships.find((item) => item.id === ship.id)!;
  const soldEarth = sold.locations.find((item) => item.id === earth.id)!;
  assert.equal(soldShip.cargo.food ?? 0, 0);
  assert.equal(soldEarth.inventory.food, stockBefore + 1);
  assert.ok(sold.credits > creditsBefore, "the company receives payment from the local market");
  assert.equal(sold.marketTrades[sold.marketTrades.length - 1].sellerCompanyId, "player");
  assert.equal(sold.marketTrades[sold.marketTrades.length - 1].buyerCompanyId, "local-market");
});

test("physical player freight fulfils a colony buy order and releases payment from escrow", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const luna = initial.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 0;
  const funded = advanceHours(initial, 24);
  const order = funded.colonyProcurementOrders.find((item) => item.locationId === luna.id && item.commodityId === "food")!;
  const earth = funded.locations.find((location) => location.id === "earth-surface")!;
  const ship = funded.ships.find((item) => item.id === "SW-001")!;
  const design = getDesign(ship.designId);
  const food = COMMODITIES.find((item) => item.id === "food")!;
  const quote = quoteMarketPurchase(food.basePrice, earth.inventory.food, earth.marketNeeds.food.reserveTargetT, order.quantityT);
  assert.equal(quote.purchasedT, order.quantityT);
  const creditsBefore = funded.credits;

  const loaded = loadCargo(funded, ship.id, "food", order.quantityT);
  const departed = launchShip(loaded, ship.id, luna.id);
  const arrived = advanceHours(departed, departed.ships.find((item) => item.id === ship.id)!.journeyTotalHours);

  const settled = arrived.colonyProcurementOrders.find((item) => item.id === order.id)!;
  const arrivedShip = arrived.ships.find((item) => item.id === ship.id)!;
  const arrivedLuna = arrived.locations.find((item) => item.id === luna.id)!;
  assert.equal(settled.status, "filled");
  assert.equal(settled.remainingT, 0);
  assert.equal(settled.escrowedFundsCredits, 0);
  const arrivalIntervalConsumption = arrived.simTick % SIM_TICKS_PER_SIX_HOURS === 0
    ? arrivedLuna.consumptionPerDay.food / 4
    : 0;
  assert.equal(arrivedLuna.inventory.food, order.quantityT - arrivalIntervalConsumption,
    "the delivery settles before any six-hour economic processing scheduled on its arrival tick");
  assert.equal(arrivedShip.cargo.food ?? 0, 0);
  assert.equal(arrivedShip.status, "docked");
  assert.equal(arrived.credits, loaded.credits + order.quantityT * order.limitPriceCreditsPerT);
  assert.ok(arrived.activities.some((activity) => activity.message.includes(order.id) && activity.message.includes("received")),
    "the settlement should be visible in the activity log");
});

test("simultaneous carriers share a scarce colony procurement order proportionally", () => {
  const initial = createInitialState();
  initial.companies.forEach((company) => { company.active = false; });
  const luna = initial.locations.find((location) => location.id === "luna-surface")!;
  const earth = initial.locations.find((location) => location.id === "earth-surface")!;
  luna.inventory.food = 0;
  const funded = advanceHours(initial, 24);
  const order = funded.colonyProcurementOrders.find((item) => item.locationId === luna.id && item.commodityId === "food")!;
  assert.equal(order.quantityT, 4);

  // Put two physically distinct two-tonne consignments in transit to the same
  // destination tick. Their origin stock has already left Earth's market.
  earth.inventory.food -= 4;
  const playerShip = funded.ships.find((item) => item.id === "SW-001")!;
  const rivalShip = funded.ships.find((item) => item.id === "HF-001")!;
  for (const ship of [playerShip, rivalShip]) {
    const plan = calculateShipJourney(funded, ship.id, ship.locationId, luna.id, { food: 2 }).plan;
    ship.status = "in_transit";
    ship.destinationId = luna.id;
    ship.journeyPlan = plan;
    ship.journeyElapsedHours = plan.totalHours - 1;
    ship.journeyRemainingHours = 1;
    ship.journeyArrivalTick = funded.simTick + 4;
    ship.journeyTotalHours = plan.totalHours;
    ship.cargo.food = 2;
    ship.routeOrder = undefined;
    ship.activeContractId = undefined;
    ship.activePeopleContractId = undefined;
  }

  const playerCredits = funded.credits;
  const rivalCredits = funded.companies.find((item) => item.id === "helios-freight")!.credits;
  const arrived = advanceHours(funded, 1);
  const settled = arrived.colonyProcurementOrders.find((item) => item.id === order.id)!;
  const deliveredLuna = arrived.locations.find((item) => item.id === luna.id)!;
  const deliveredPlayer = arrived.ships.find((item) => item.id === playerShip.id)!;
  const deliveredRival = arrived.ships.find((item) => item.id === rivalShip.id)!;
  const rivalAfter = arrived.companies.find((item) => item.id === "helios-freight")!;

  assert.equal(settled.status, "filled");
  assert.equal(deliveredLuna.inventory.food, order.quantityT,
    "both deliveries settle before the next six-hour economic processing boundary");
  assert.equal(deliveredPlayer.cargo.food ?? 0, 0);
  assert.equal(deliveredRival.cargo.food ?? 0, 0);
  assert.equal(arrived.credits, playerCredits + 2 * order.limitPriceCreditsPerT);
  assert.equal(rivalAfter.credits, rivalCredits + 2 * order.limitPriceCreditsPerT);
});


test("rival carrier automatically refuels and resumes a blocked return leg", () => {
  const initial = createInitialState();
  const company = initial.companies.find((item) => item.id === "helios-freight")!;
  const ship = initial.ships.find((item) => item.id === "HF-001")!;
  const luna = initial.locations.find((item) => item.id === "luna-surface")!;
  initial.simHours = 23;
  ship.locationId = luna.id;
  ship.fuelT = 0;
  ship.routeOrder = {
    originId: "earth-surface",
    destinationId: "earth-surface",
    manifest: {},
    repeat: false,
    phase: "returning",
    waypoints: ["luna-surface"],
    waypointIndex: 0,
    blockedReason: "Insufficient propellant for return."
  };
  const stockBefore = luna.inventory["refined-fuels"];
  const reviewed = advanceHours(initial, 1);
  const reviewedShip = reviewed.ships.find((item) => item.id === ship.id)!;
  const reviewedCompany = reviewed.companies.find((item) => item.id === company.id)!;
  const reviewedLuna = reviewed.locations.find((item) => item.id === luna.id)!;
  assert.equal(reviewedShip.status, "in_transit");
  assert.equal(reviewedShip.destinationId, "earth-surface");
  assert.ok(reviewedShip.fuelT > 0 && reviewedShip.fuelT < 4,
    "the refuelled propellant remains aboard at departure and is consumed progressively during the journey");
  assert.equal(reviewedLuna.inventory["refined-fuels"], stockBefore - reviewedShip.fuelT,
    "the AI buys only the propellant required for its planned return journey");
  assert.ok(reviewedCompany.credits < company.credits);
  assert.ok(reviewed.activities.some((activity) => activity.message.includes("refuelled " + ship.name)));
});

test("rival carrier evaluates and physically fulfils a funded colony procurement order", () => {
  const initial = createInitialState();
  const luna = initial.locations.find((location) => location.id === "luna-surface")!;
  const earth = initial.locations.find((location) => location.id === "earth-surface")!;
  const helio = initial.companies.find((company) => company.id === "helios-freight")!;
  const beltline = initial.companies.find((company) => company.id === "beltline-materials")!;
  const ship = initial.ships.find((item) => item.id === "HF-001")!;
  const design = getDesign(ship.designId);

  // Set up one high-value local buy instruction. Its reward is fully escrowed
  // by the colony before the AI gets its daily commercial review.
  initial.contracts = []; // do not let this scenario dispatch a separate freight-contract job
  beltline.active = false;
  helio.active = true;
  helio.preferredCommodities = ["machinery"];
  // Isolate carrier purchasing from Earth's background industrial consumption.
  earth.productionPerDay.machinery = 0;
  earth.consumptionPerDay.machinery = 0;
  delete earth.consumptionPerPersonPerDay;
  luna.inventory.machinery = 0;
  luna.colony!.finances.operatingFunds += 600_000;
  const quantityT = 18;
  const limitPrice = 30_000;
  const escrow = quantityT * limitPrice;
  luna.colony!.finances.committedFunds += escrow;
  const order = {
    id: "BUY-AI-01",
    locationId: luna.id,
    commodityId: "machinery" as const,
    quantityT,
    remainingT: quantityT,
    priority: "operational" as const,
    limitPriceCreditsPerT: limitPrice,
    createdAtHours: 0,
    expiresAtHours: 14 * 24,
    status: "open" as const,
    escrowedFundsCredits: escrow
  };
  initial.colonyProcurementOrders.push(order);
  initial.nextColonyProcurementOrderNumber = 2;
  const companyBefore = helio.credits;
  const earthStockBefore = earth.inventory.machinery;

  const dispatched = advanceHours(initial, 24);
  const dispatchedShip = dispatched.ships.find((item) => item.id === ship.id)!;
  const companyAfterPurchase = dispatched.companies.find((item) => item.id === helio.id)!;
  assert.equal(dispatchedShip.status, "in_transit");
  assert.equal(dispatchedShip.destinationId, luna.id);
  assert.equal(dispatchedShip.cargo.machinery, quantityT);
  assert.equal(dispatched.locations.find((item) => item.id === earth.id)!.inventory.machinery, earthStockBefore - quantityT);
  assert.ok(companyAfterPurchase.credits < companyBefore, "the rival must fund its actual market purchase and departure fuel");
  assert.ok(dispatched.activities.some((activity) => activity.message.includes("dispatched") && activity.message.includes("Machine Parts")));

  const delivered = advanceHours(dispatched, dispatched.ships.find((item) => item.id === ship.id)!.journeyTotalHours);
  const settledOrder = delivered.colonyProcurementOrders.find((item) => item.id === order.id)!;
  const deliveredShip = delivered.ships.find((item) => item.id === ship.id)!;
  const finalCompany = delivered.companies.find((item) => item.id === helio.id)!;
  assert.equal(settledOrder.status, "filled");
  assert.equal(settledOrder.remainingT, 0);
  assert.equal(settledOrder.escrowedFundsCredits, 0);
  assert.equal(deliveredShip.status, "in_transit", "the carrier returns to base after its sale");
  assert.equal(deliveredShip.destinationId, earth.id);
  assert.ok(finalCompany.credits > companyAfterPurchase.credits, "the rival is paid only after physical goods arrive");
  assert.ok(delivered.activities.some((activity) => activity.message.includes(order.id) && activity.message.includes("received")));
});


test("physical stock is allocated between essential reserves, development commitments and surplus", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const food = getStockBuckets(luna, "food");
  assert.equal(food.physicalT, luna.inventory.food);
  assert.ok(Math.abs(food.essentialReserveTargetT - luna.consumptionPerDay.food! * 4 * 30) < 1e-9);
  assert.equal(food.essentialReserveT, food.essentialReserveTargetT);
  assert.equal(food.developmentCommittedT, 0);
  assert.ok(Math.abs(food.surplusT - (luna.inventory.food - food.essentialReserveTargetT)) < 1e-9);

  assert.ok(getMarketAvailableStock(luna, "food") < luna.inventory.food);
  assert.equal(getMarketAvailableStock(luna, "raw-metals"), luna.inventory["raw-metals"],
    "non-essential industrial stock is surplus unless committed to a project");

  luna.inventory.metals = 10;
  const startingMetals = luna.inventory.metals;
  reserveDevelopmentStock(luna, "metals", 2);
  let metalBuckets = getStockBuckets(luna, "metals");
  assert.equal(metalBuckets.developmentCommittedT, 2);
  assert.equal(metalBuckets.surplusT, startingMetals - 2);
  assert.equal(releaseDevelopmentStock(luna, "metals", 0.5), 0.5);
  metalBuckets = getStockBuckets(luna, "metals");
  assert.equal(metalBuckets.developmentCommittedT, 1.5);
  consumeDevelopmentStock(luna, "metals", 1);
  metalBuckets = getStockBuckets(luna, "metals");
  assert.equal(metalBuckets.developmentCommittedT, 0.5);
  assert.equal(metalBuckets.physicalT, startingMetals - 1);
});

test("development commitments preserve concurrent market and freight reservations", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.metals = 10;

  reserveLocalStock(luna, "metals", 2, "marketReservedT");
  reserveLocalStock(luna, "metals", 1, "freightReservedT");
  reserveDevelopmentStock(luna, "metals", 3);

  assert.deepEqual(luna.stockAllocations?.metals, {
    marketReservedT: 2,
    freightReservedT: 1,
    developmentCommittedT: 3
  });
  const buckets = getStockBuckets(luna, "metals");
  assert.equal(buckets.physicalT, 10);
  assert.equal(buckets.marketReservedT, 2);
  assert.equal(buckets.freightReservedT, 1);
  assert.equal(buckets.developmentCommittedT, 3);
  assert.equal(buckets.surplusT, 4);
});

test("player purchases and freight contracts cannot strip essential reserves or project commitments", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const ship = state.ships.find((item) => item.id === "SW-001")!;
  ship.locationId = luna.id;
  const slot = getDesign(ship.designId).slotSizeT;
  const foodAvailable = getMarketAvailableStock(luna, "food");
  assert.ok(foodAvailable > 0);
  const excessivePickup = Math.ceil((foodAvailable + 0.1) / slot) * slot;
  assert.throws(
    () => loadCargo(state, ship.id, "food", excessivePickup),
    /unreserved stock/
  );
  const smallPurchase = loadCargo(state, ship.id, "food", slot);
  assert.equal(smallPurchase.locations.find((location) => location.id === luna.id)!.inventory.food, luna.inventory.food - slot);
  assert.equal(smallPurchase.ships.find((item) => item.id === ship.id)!.cargo.food, slot);

  // The reserve test is about origin stock, so put the vessel at the contract origin
  // after completing the independent Luna market-purchase assertions.
  ship.locationId = "earth-surface";
  const contract = state.contracts.find((item) => item.originId === "earth-surface" && item.commodityId === "food")!;
  const origin = state.locations.find((location) => location.id === contract.originId)!;
  origin.inventory.food = getStockBuckets(origin, "food").essentialReserveTargetT + 2;
  contract.quantityT = 3;
  assert.throws(
    () => acceptCargoContract(state, contract.id, "SW-001"),
    /surplus stock/
  );
});

test("population consumption can use essential reserves and reallocate development stock during a crisis", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 22.4;
  reserveDevelopmentStock(luna, "food", 0.8);
  const crisis = consumeLocalDemandStock(luna, "food", 22);
  assert.equal(crisis.consumedT, 22);
  assert.equal(crisis.reallocatedDevelopmentT, 0.8, "the remaining committed stock becomes essential reserve when the physical store falls below its target");
  assert.equal(luna.inventory.food, 0.4);
  assert.equal(getStockBuckets(luna, "food").developmentCommittedT, 0);

  luna.inventory.metals = 1;
  reserveDevelopmentStock(luna, "metals", 0.5);
  const industrialUse = consumeLocalDemandStock(luna, "metals", 0.75);
  assert.equal(industrialUse.consumedT, 0.5);
  assert.equal(industrialUse.reallocatedDevelopmentT, 0);
  assert.equal(luna.inventory.metals, 0.5, "non-essential use must not consume development-committed materials");
});

test("one-year simulation preserves physical inventory, deposit, fleet and contract invariants", () => {
  const state = advanceHours(createInitialState(), 24 * 365);
  assertLongRunInvariants(state, 1);
});

test("Luna retains the 27 November 2081 food and water shortage with declining population", () => {
  // The scenario starts at 1 January 2080; 696 days reaches 27 November 2081.
  const state = advanceHours(createInitialState(), 24 * 696);
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const foodReserveTarget = (luna.consumptionPerDay.food ?? 0) * 7;
  const waterReserveTarget = (luna.consumptionPerDay.water ?? 0) * 7;

  assert.ok(luna.population < 120, `Luna's population should decline under sustained shortages (got ${luna.population})`);
  assert.ok(luna.inventory.food < foodReserveTarget,
    `Luna food should fall below seven days of current essential demand (stock ${luna.inventory.food}, target ${foodReserveTarget})`);
  assert.ok(luna.inventory.water < waterReserveTarget,
    `Luna water should fall below seven days of current essential demand (stock ${luna.inventory.water}, target ${waterReserveTarget})`);
});

test("five- and ten-year simulation checkpoints preserve core economy invariants", () => {
  let state = createInitialState();
  for (let year = 1; year <= 10; year += 1) {
    state = advanceHours(state, 24 * 365);
    if (year === 5 || year === 10) assertLongRunInvariants(state, year);
  }
});


import { observeColony } from "../src/sim/colony-ai/observer";
import { forecastColony } from "../src/sim/colony-ai/forecasting";
import { assessColony } from "../src/sim/colony-ai/assessment";

test("colony observer is read-only and reports the current colony state", () => {
  const state = createInitialState();
  const before = serializeGameState(state);
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const observation = observeColony(state, luna.id);
  assert.ok(observation);
  assert.equal(observation!.locationId, luna.id);
  assert.equal(observation!.population, luna.population);
  assert.equal(observation!.cdl, luna.colony!.cdl);
  assert.equal(observation!.finances.operatingFunds, luna.colony!.finances.operatingFunds);
  assert.equal(observation!.commodities.length, COMMODITIES.length);
  assert.equal(serializeGameState(state), before, "observation must not mutate game state");
  assert.equal(observeColony(state, "mars"), null, "locations without a colony are not observed");
});

test("colony observer includes physical inbound cargo and funded procurement obligations", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const ship = state.ships[0];
  ship.status = "in_transit";
  ship.destinationId = luna.id;
  ship.journeyRemainingHours = 36;
  ship.cargo = { food: 8 };
  state.colonyProcurementOrders.push({
    id: "BUY-TEST",
    locationId: luna.id,
    commodityId: "water",
    quantityT: 12,
    remainingT: 7,
    priority: "emergency",
    limitPriceCreditsPerT: 100,
    createdAtHours: state.simHours,
    expiresAtHours: state.simHours + 168,
    status: "partial",
    escrowedFundsCredits: 700
  });
  const observation = observeColony(state, luna.id)!;
  assert.deepEqual(observation.inboundShipments, [{
    shipId: ship.id, commodityId: "food", quantityT: 8, arrivalInHours: 36
  }]);
  assert.deepEqual(observation.procurementOrders, [{
    commodityId: "water", remainingT: 7, priority: "emergency", expiresInHours: 168
  }]);
});

test("colony forecasts report cash runway, stock coverage, inbound stock and deposit longevity", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.colony!.finances.operatingFunds = 1400;
  luna.colony!.finances.annualOperatingCosts = 36500;
  luna.inventory.food = 6;
  luna.consumptionPerDay.food = 2;
  luna.targetStock.food = 20;
  luna.deposits[0].discovered = true;
  luna.deposits[0].remainingReserveT = 500;
  luna.deposits[0].baseAnnualExtractionT = 100;
  const ship = state.ships[0];
  ship.status = "in_transit";
  ship.destinationId = luna.id;
  ship.journeyRemainingHours = 24;
  ship.cargo = { food: 4 };
  const observation = observeColony(state, luna.id)!;
  const forecast = forecastColony(observation);
  assert.equal(forecast.operatingCashRunwayDays, 14);
  const food = forecast.commodities.find((item) => item.commodityId === "food")!;
  assert.equal(food.currentCoverageDays, 3);
  assert.equal(food.coverageWithInboundDays, 5);
  assert.equal(food.stockGapT, 10);
  assert.equal(forecast.deposits.find((item) => item.depositId === luna.deposits[0].id)!.remainingYears, 5);
});

test("colony assessment explains critical supply, cash, deposit and capacity risks", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.colony!.finances.operatingFunds = 100;
  luna.colony!.finances.annualOperatingCosts = 36500;
  luna.inventory.food = 2;
  luna.consumptionPerDay.food = 1;
  luna.deposits[0].discovered = true;
  luna.deposits[0].remainingReserveT = 50;
  luna.deposits[0].baseAnnualExtractionT = 100;
  const failedCapacity = luna.productiveCapacities![0];
  for (const id of Object.keys(failedCapacity.effectiveOutputPerDay) as CommodityId[]) {
    failedCapacity.effectiveOutputPerDay[id] = 0;
  }
  const assessment = assessColony(observeColony(state, luna.id)!);
  assert.equal(assessment.overallStatus, "critical");
  assert.ok(assessment.risks.some((risk) => risk.id === "essential-critical-food"));
  assert.ok(assessment.risks.some((risk) => risk.id === "finance-cash-critical"));
  assert.ok(assessment.risks.some((risk) => risk.id.startsWith("deposit-critical-")));
  assert.ok(assessment.risks.some((risk) => risk.id === "capacity-" + failedCapacity.id && risk.severity === "critical"));
});


import { evaluateColonyGoals } from "../src/sim/colony-ai/goalEvaluation";
import { DEFAULT_COLONY_GOAL_POLICY } from "../src/sim/colony-ai/configuration/goal-policy";

test("colony goal evaluation is deterministic and read-only", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 2;
  luna.consumptionPerDay.food = 1;
  luna.colony!.finances.operatingFunds = 100;
  luna.colony!.finances.annualOperatingCosts = 36500;
  const before = serializeGameState(state);
  const observation = observeColony(state, luna.id)!;
  const first = evaluateColonyGoals(observation);
  const second = evaluateColonyGoals(observation);
  assert.deepEqual(first, second);
  assert.equal(serializeGameState(state), before, "goal evaluation must not mutate game state");
  assert.equal(first.locationId, luna.id);
  assert.equal(first.highestPriority, "survival");
  assert.ok(first.goals.some((goal) => goal.id === "survival-essential-food"));
  assert.ok(first.goals.some((goal) => goal.id === "survival-operating-cash"));
});

test("colony goal evaluation preserves the MDD priority order regardless of utility weights", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 1;
  luna.consumptionPerDay.food = 1;
  luna.colony!.finances.operatingFunds = 100;
  luna.colony!.finances.annualOperatingCosts = 36500;
  luna.deposits[0].discovered = true;
  luna.deposits[0].remainingReserveT = 50;
  luna.deposits[0].baseAnnualExtractionT = 100;
  luna.colony!.indicators = {
    populationAndCivic: 95,
    productionReliability: 95,
    economicSurplus: 95,
    financialHealth: 95,
    resilienceAndLogistics: 95,
    administrationAndResearch: 95,
    updatedAtHours: state.simHours
  };
  const policy = {
    ...DEFAULT_COLONY_GOAL_POLICY,
    weights: {
      essentialSupply: 0.01,
      operatingCash: 0.01,
      capacityContinuity: 0.01,
      energyContinuity: 0.01,
      capacityPressure: 0.01,
      resourceSecurity: 0.01,
      growthReadiness: 1000
    }
  };
  const result = evaluateColonyGoals(observeColony(state, luna.id)!, policy);
  const priorities = result.goals.map((goal) => goal.priority);
  const firstSecurity = priorities.indexOf("future-security");
  const firstGrowth = priorities.indexOf("growth");
  assert.ok(priorities[0] === "survival", "survival goals must remain first");
  assert.ok(firstSecurity > 0, "future security follows survival");
  assert.ok(firstGrowth > firstSecurity, "growth follows future security even with a much larger weight");
});

test("colony goal weights rank goals within a priority and thresholds remain configurable", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 1;
  luna.consumptionPerDay.food = 1;
  luna.inventory.water = 8;
  luna.consumptionPerDay.water = 1;
  const policy = {
    ...DEFAULT_COLONY_GOAL_POLICY,
    thresholds: { ...DEFAULT_COLONY_GOAL_POLICY.thresholds, essentialCoverageTargetDays: 14 },
    weights: { ...DEFAULT_COLONY_GOAL_POLICY.weights, essentialSupply: 1 }
  };
  const result = evaluateColonyGoals(observeColony(state, luna.id)!, policy);
  const essentialGoals = result.goals.filter((goal) => goal.kind === "essential-supply");
  assert.deepEqual(essentialGoals.slice(0, 2).map((goal) => goal.subject), ["food supply", "water supply"]);
  assert.ok(essentialGoals[0].utilityScore > essentialGoals[1].utilityScore);
  const stricter = evaluateColonyGoals(observeColony(state, luna.id)!, {
    ...policy,
    thresholds: { ...policy.thresholds, essentialCoverageTargetDays: 30 }
  });
  assert.ok(stricter.goals.find((goal) => goal.id === "survival-essential-food")!.utilityScore
    > result.goals.find((goal) => goal.id === "survival-essential-food")!.utilityScore);
});

test("growth goal is only a review signal when readiness indicators meet policy", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.colony!.indicators = {
    populationAndCivic: 95,
    productionReliability: 95,
    economicSurplus: 95,
    financialHealth: 95,
    resilienceAndLogistics: 95,
    administrationAndResearch: 95,
    updatedAtHours: state.simHours
  };
  const result = evaluateColonyGoals(observeColony(state, luna.id)!);
  const growth = result.goals.find((goal) => goal.kind === "growth-readiness");
  assert.ok(growth);
  assert.ok(growth!.reasons.some((reason) => reason.includes("no project viability")));
});


import { planColonyGoals } from "../src/sim/colony-ai/planning";
import { executeColonyProjectCycle } from "../src/sim/colony-ai/projectExecution";
import { executeColonyPlan } from "../src/sim/colony-ai/execution";

test("colony planner proposes a wait-and-reassess sequence for timely inbound essentials", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 5;
  luna.consumptionPerDay.food = 1;
  luna.targetStock.food = 20;
  const ship = state.ships[0];
  ship.status = "in_transit";
  ship.destinationId = luna.id;
  ship.journeyRemainingHours = 48;
  ship.cargo = { food: 10 };
  const before = serializeGameState(state);
  const observation = observeColony(state, luna.id)!;
  const evaluation = evaluateColonyGoals(observation);
  const planning = planColonyGoals(observation, evaluation);
  const plan = planning.plans.find((item) => item.goalId === "survival-essential-food");
  assert.ok(plan);
  assert.equal(plan!.steps[0].kind, "monitor-inbound");
  assert.equal(plan!.steps[0].status, "ready");
  assert.equal(planning.executionEnabled, false);
  assert.equal(serializeGameState(state), before, "planning must not mutate simulation state");
});

test("colony planner does not assume missing suppliers, funds or transport", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 1;
  luna.consumptionPerDay.food = 1;
  const observation = observeColony(state, luna.id)!;
  const evaluation = evaluateColonyGoals(observation);
  const planning = planColonyGoals(observation, evaluation);
  const plan = planning.plans.find((item) => item.goalId === "survival-essential-food");
  assert.ok(plan);
  assert.equal(plan!.status, "conditional");
  assert.ok(plan!.steps.some((step) => step.kind === "verify-supply"));
  assert.ok(plan!.steps.some((step) => step.kind === "secure-funding"));
  assert.ok(plan!.steps.some((step) => step.kind === "arrange-transport"));
  assert.ok(plan!.steps.every((step) => step.status !== "ready"),
    "an unverified supply chain must not be represented as an executable plan");
});

test("colony planner rejects an evaluation from a different location", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const lunaObservation = observeColony(state, luna.id)!;
  const mismatchedEvaluation = { ...evaluateColonyGoals(lunaObservation), locationId: "different-colony" };
  assert.throws(() => planColonyGoals(lunaObservation, mismatchedEvaluation), /does not match/);
});



test("colony executor records only aggregate capacity proposals and rejects stale or duplicate plans", () => {
  const initial = createInitialState();
  const luna = initial.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 1_000;
  luna.inventory.water = 1_000;
  luna.inventory.medicine = 1_000;
  luna.consumptionPerDay.food = 1;
  luna.consumptionPerDay.water = 1;
  luna.consumptionPerDay.medicine = 0.01;
  luna.colony!.finances.operatingFunds = 100_000;
  luna.colony!.finances.committedFunds = 0;
  luna.colony!.finances.annualOperatingCosts = 365_000;

  for (const capacity of luna.productiveCapacities ?? []) {
    for (const id of Object.keys(capacity.baseOutputPerDay) as CommodityId[]) {
      capacity.effectiveOutputPerDay[id] = capacity.baseOutputPerDay[id] ?? 0;
    }
  }
  const target = luna.productiveCapacities!.find((item) => item.capability === "agriculture")!;
  for (const id of Object.keys(target.effectiveOutputPerDay) as CommodityId[]) {
    target.effectiveOutputPerDay[id] = 0;
  }
  const observation = observeColony(initial, luna.id)!;
  const evaluation = evaluateColonyGoals(observation);
  const planning = planColonyGoals(observation, evaluation);
  assert.equal(evaluation.primaryGoalId, "survival-capacity-" + target.id);
  assert.ok(planning.plans.find((item) => item.goalId === evaluation.primaryGoalId)!
    .steps.some((step) => step.kind === "review-capacity"));

  const proposal = {
    id: "luna-ai-agriculture-proposal-01",
    capacity: {
      id: "luna-ai-agriculture-capacity-01",
      capability: "agriculture" as const,
      baseOutputPerDay: { food: 0.1 },
      effectiveOutputPerDay: { food: 0.1 },
      inputPerDay: { water: 0.1 },
      energyMwhPerWeek: 1,
      workforceRequired: 4,
      installedAtTick: initial.simTick
    },
    fundingAccount: "colony" as const,
    requiredCapitalCredits: 10_000,
    requiredMaterialT: { machinery: 1, metals: 2 },
    constructionWorkerDaysRequired: 20
  };

  const staleInput = { ...initial, simHours: initial.simHours + 1 };
  const stale = executeColonyPlan(staleInput, luna.id, evaluation, planning, proposal);
  assert.equal(stale.status, "rejected");
  assert.equal(stale.state, staleInput);

  const beforeCredits = initial.credits;
  const beforeOperatingFunds = luna.colony!.finances.operatingFunds;
  const beforeInventory = structuredClone(luna.inventory);
  const result = executeColonyPlan(initial, luna.id, evaluation, planning, proposal);
  assert.equal(result.status, "proposed");
  assert.equal(result.actionId, evaluation.primaryGoalId);
  assert.equal(result.projectId, proposal.id);
  const proposedLuna = result.state.locations.find((location) => location.id === luna.id)!;
  const project = proposedLuna.productiveCapacityProjects!.find((item) => item.id === proposal.id)!;
  assert.equal(project.status, "planning");
  assert.equal(project.fundedCapitalCredits, 0);
  assert.deepEqual(proposedLuna.inventory, beforeInventory, "project proposals do not consume or reserve stock");
  assert.equal(result.state.credits, beforeCredits);
  assert.equal(proposedLuna.colony!.finances.operatingFunds, beforeOperatingFunds,
    "proposal recording does not spend colony capital");

  const duplicate = executeColonyPlan(result.state, luna.id, evaluation, planning, proposal);
  assert.equal(duplicate.status, "rejected");
  assert.match(duplicate.reason, /already exists|priorities changed/);
});


test("simulation advances on fixed 15-minute ticks and never skips a quiet tick", () => {
  const initial = createInitialState();
  assert.equal(advanceMinutes(initial, 0).simHours, 0, "zero elapsed time does not advance the clock");
  const partialRequest = advanceMinutes(initial, 1);
  assert.equal(partialRequest.simHours, 0.25, "a request within the first tick resolves at the next 15-minute boundary");
  const hour = advanceHours(initial, 1);
  assert.equal(hour.simHours, 1, "one hour consists of four processed 15-minute ticks");
  assert.equal(advanceMinutes(hour, 15).simHours, 1.25, "subsequent advancement remains on the same tick grid");
});

test("economic processing retains its six-hour cadence while SimTick advances every 15 minutes", () => {
  const initial = createInitialState();
  const luna = initial.locations.find((location) => location.id === "luna-surface")!;
  const startingFood = luna.inventory.food;

  const beforeEconomicBoundary = advanceMinutes(initial, (SIM_TICKS_PER_SIX_HOURS - 1) * 15);
  const beforeLuna = beforeEconomicBoundary.locations.find((location) => location.id === luna.id)!;
  assert.equal(beforeEconomicBoundary.simTick, SIM_TICKS_PER_SIX_HOURS - 1);
  assert.equal(beforeLuna.inventory.food, startingFood,
    "quarter-hour clock ticks do not trigger unscheduled economic consumption");

  const atEconomicBoundary = advanceMinutes(beforeEconomicBoundary, 15);
  const atLuna = atEconomicBoundary.locations.find((location) => location.id === luna.id)!;
  assert.equal(atEconomicBoundary.simTick, SIM_TICKS_PER_SIX_HOURS);
  assert.equal(atEconomicBoundary.simHours, 6);
  assert.equal(atLuna.inventory.food, startingFood - luna.population * 0.002 / 4,
    "the six-hour processing interval applies exactly one quarter-day of population consumption");
});

test("SimTick is authoritative and calendar time is derived from integer ticks", () => {
  const initial = createInitialState();
  assert.equal(initial.simTick, 0);
  const oneDay = advanceMinutes(initial, 24 * 60);
  assert.equal(oneDay.simTick, 96);
  assert.equal(oneDay.simHours, 24);
  const oneWeek = advanceMinutes(initial, 7 * 24 * 60);
  assert.equal(oneWeek.simTick, SIM_TICKS_PER_WEEK);
  assert.equal(oneWeek.simHours, 168);
  assert.equal(SIM_TICKS_PER_DAY, 96);
  assert.equal(SIM_TICKS_PER_30_DAYS, 2880);
});

test("legacy saves migrate to the next tick without losing their remaining partial interval", () => {
  const initial = createInitialState();
  initial.simHours = 10.1;
  const legacy = JSON.parse(serializeGameState(initial)) as Record<string, unknown>;
  delete legacy.simTick;
  const restored = deserializeGameState(JSON.stringify(legacy));
  assert.equal(restored.simHours, 10.1);
  assert.equal(restored.simTick, 40);
  const advanced = advanceMinutes(restored, 1);
  assert.equal(advanced.simTick, 41);
  assert.equal(advanced.simHours, 10.25);
});


test("survey deadlines are stored as integer due ticks and legacy survey saves are backfilled", () => {
  const initial = createInitialState();
  const legacy = JSON.parse(serializeGameState(initial)) as Record<string, unknown>;
  legacy.surveyMissions = [{ id: "SUR-LEGACY", locationId: "luna-surface", depositId: "luna-water", startedAtHours: 0, completesAtHours: 24, costCredits: 100, status: "active" }];
  const restored = deserializeGameState(JSON.stringify(legacy));
  assert.equal(restored.surveyMissions[0].completesAtTick, 96);
});

test("market and colony procurement expiries migrate to integer due ticks", () => {
  const initial = createInitialState();
  const marketSave = JSON.parse(serializeGameState(initial)) as Record<string, any>;
  marketSave.marketOrders = [{
    id: "MKT-LEGACY", locationId: "earth-surface", ownerCompanyId: "player", side: "buy",
    commodityId: "food", quantityT: 1, remainingT: 1, limitPriceCreditsPerT: 1,
    createdAtHours: 0, expiresAtHours: 24, status: "open", escrowedFundsCredits: 1
  }];
  marketSave.colonyProcurementOrders = [{
    id: "BUY-LEGACY", locationId: "luna-surface", commodityId: "food", quantityT: 1, remainingT: 1,
    priority: "emergency", limitPriceCreditsPerT: 1, createdAtHours: 0, expiresAtHours: 48,
    status: "open", escrowedFundsCredits: 1
  }];
  delete marketSave.nextMarketOrderExpiryTick;
  const restored = deserializeGameState(JSON.stringify(marketSave));
  assert.equal(restored.marketOrders[0].expiresAtTick, 96);
  assert.equal(restored.nextMarketOrderExpiryTick, 96);
  assert.equal(restored.colonyProcurementOrders[0].expiresAtTick, 192);
});

test("identical SimTick counts produce identical state regardless of advance batching", () => {
  const initial = createInitialState();
  const advanceInBatches = (batchMinutes: number) => {
    let state = structuredClone(initial);
    const totalMinutes = 96 * 15;
    for (let elapsed = 0; elapsed < totalMinutes; elapsed += batchMinutes) {
      state = advanceMinutes(state, batchMinutes);
    }
    return state;
  };
  const singleTicks = advanceInBatches(15);
  const fourTickBatches = advanceInBatches(60);
  const sixteenTickBatches = advanceInBatches(240);
  assert.equal(singleTicks.simTick, 96);
  assert.equal(fourTickBatches.simTick, 96);
  assert.equal(sixteenTickBatches.simTick, 96);
  assert.equal(serializeGameState(singleTicks), serializeGameState(fourTickBatches));
  assert.equal(serializeGameState(singleTicks), serializeGameState(sixteenTickBatches));
});

test("legacy in-flight ships and shipyard orders migrate to due ticks", () => {
  const initial = createInitialState();
  const legacy = JSON.parse(serializeGameState(initial)) as Record<string, any>;
  const ship = legacy.ships.find((item: any) => item.id === "SW-001");
  ship.status = "in_transit";
  ship.destinationId = "luna-surface";
  ship.journeyRemainingHours = 37.5;
  ship.journeyTotalHours = 96;
  delete ship.journeyArrivalTick;
  legacy.productionOrders = [{ id: "ORD-LEGACY", designId: "light-courier", remainingHours: 36, totalHours: 72 }];
  const restored = deserializeGameState(JSON.stringify(legacy));
  const restoredShip = restored.ships.find((item) => item.id === "SW-001")!;
  assert.equal(restoredShip.journeyArrivalTick, 37.5 * 4);
  assert.equal(restored.productionOrders[0].completesAtTick, 36 * 4);
});

test("cargo and workforce contract deadlines migrate to authoritative ticks", () => {
  const initial = createInitialState();
  const legacy = JSON.parse(serializeGameState(initial)) as Record<string, any>;
  legacy.contracts = legacy.contracts.map((contract: any) => {
    const { pickupDeadlineTick, deliveryDeadlineTick, ...old } = contract;
    return old;
  });
  legacy.peopleContracts = legacy.peopleContracts.map((contract: any) => {
    const { departureDeadlineTick, arrivalDeadlineTick, workEndsAtTick, ...old } = contract;
    return old;
  });
  const restored = deserializeGameState(JSON.stringify(legacy));
  const cargo = restored.contracts[0];
  const people = restored.peopleContracts[0];
  assert.equal(cargo.pickupDeadlineTick, Math.ceil(cargo.pickupDeadlineHours * 4 - 1e-9));
  assert.equal(cargo.deliveryDeadlineTick, Math.ceil(cargo.deliveryDeadlineHours * 4 - 1e-9));
  assert.equal(restored.nextCargoContractDeadlineTick, Math.min(...restored.contracts.flatMap((item) =>
    item.status === "available" || item.status === "accepted" ? [item.pickupDeadlineTick!]
      : item.status === "picked_up" ? [item.deliveryDeadlineTick!] : []
  )));
  assert.equal(people.departureDeadlineTick, Math.ceil(people.departureDeadlineHours * 4 - 1e-9));
  assert.equal(people.arrivalDeadlineTick, Math.ceil(people.arrivalDeadlineHours * 4 - 1e-9));
});

const DEVELOPMENT_TEST_PARAMETERS = {
  potentialScaleUnits: 10000,
  machineryRequirementT: 100,
  populationRequirementPersons: 1000,
  serviceCapacityRequirementPersons: 1000,
  workforceRequirementPersons: 100,
  infrastructureRequirementUnits: 10,
  investmentWorkUnitsPerPercent: 5,
  machineryInstallationTPerWorkerDay: 2,
  roboticsMaximumUnits: 3,
  roboticsInstallationUnitsPerWorkerDay: 1
};

test("development potential is absolute scale while development level remains relative", () => {
  const asteroidParameters = { ...DEVELOPMENT_TEST_PARAMETERS, potentialScaleUnits: 12 };
  const planetParameters = { ...DEVELOPMENT_TEST_PARAMETERS, potentialScaleUnits: 12000 };
  const asteroid = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
  const planet = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
  assert.equal(asteroid.levelPercent, planet.levelPercent);
  assert.equal(getRealisedDevelopmentPotentialUnits(asteroidParameters, asteroid), 12);
  assert.equal(getRealisedDevelopmentPotentialUnits(planetParameters, planet), 12000);
  assert.equal(getDevelopmentParameters("planetoid", 10), undefined,
    "class-specific physical and economic values remain open rather than being guessed");
});

test("development readiness reports each support constraint separately", () => {
  const development = { levelPercent: 25, installedMachineryT: 50, installedRoboticsUnits: 0 };
  const report = calculateDevelopmentReadiness(DEVELOPMENT_TEST_PARAMETERS, development, {
    populationPersons: 400,
    serviceCapacityPersons: 600,
    workforcePersons: 20,
    infrastructureCapacityUnits: 10,
    environmentalSupportFactor: 0.5,
    technologySupportFactor: 0.8,
    logisticsSupportFactor: 0.7
  });
  assert.deepEqual(report, {
    machinery: 0.5,
    population: 0.4,
    services: 0.6,
    workforce: 0.2,
    infrastructure: 1,
    environment: 0.5,
    technology: 0.8,
    logistics: 0.7,
    weakestEssentialFactor: 0.2,
    limitingFactors: ["workforce"],
    fullySupported: false
  });
  assert.throws(() => calculateDevelopmentReadiness(DEVELOPMENT_TEST_PARAMETERS, development, {
    populationPersons: 400, serviceCapacityPersons: 600, workforcePersons: 20,
    infrastructureCapacityUnits: 10, environmentalSupportFactor: 1.1,
    technologySupportFactor: 0.8, logisticsSupportFactor: 0.7
  }), /between 0 and 1/);
});

test("location development readiness reads population and service capacity without inventing workforce", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.development = { levelPercent: 10, installedMachineryT: 0, installedRoboticsUnits: 0 };
  const report = calculateLocationDevelopmentReadiness(luna, DEVELOPMENT_TEST_PARAMETERS, {
    workforcePersons: 34,
    infrastructureCapacityUnits: 5,
    environmentalSupportFactor: 0.4,
    technologySupportFactor: 0.5,
    logisticsSupportFactor: 0.6
  });
  assert.equal(report.population, 0.12, "population is read from the location");
  assert.equal(report.services, 0.14, "service capacity is the weakest of housing, life support and services");
  assert.equal(report.workforce, 0.34, "only explicitly available workers contribute");
  assert.equal(report.infrastructure, 0.5);
  assert.equal(report.environment, 0.4);
  assert.equal(report.machinery, 0);
  assert.deepEqual(report.limitingFactors, ["machinery"]);
});

test("development only advances from funded work and a supplied constraint policy", () => {
  const initial = { levelPercent: 25, installedMachineryT: 50, installedRoboticsUnits: 0 };
  const noWork = applyFundedDevelopmentWork(initial, DEVELOPMENT_TEST_PARAMETERS, 0, 1);
  const blocked = applyFundedDevelopmentWork(initial, DEVELOPMENT_TEST_PARAMETERS, 10, 0);
  const funded = applyFundedDevelopmentWork(initial, DEVELOPMENT_TEST_PARAMETERS, 10, 0.5);
  const capped = applyFundedDevelopmentWork({ ...initial, levelPercent: 99.5 }, DEVELOPMENT_TEST_PARAMETERS, 100, 1);

  assert.equal(noWork.progressPercent, 0);
  assert.equal(blocked.progressPercent, 0);
  assert.equal(funded.progressPercent, 1);
  assert.equal(funded.development.levelPercent, 26);
  assert.equal(funded.realisedPotentialUnits, 2600);
  assert.equal(funded.remainingPotentialUnits, 7400);
  assert.equal(capped.development.levelPercent, 100);
  assert.equal(initial.levelPercent, 25, "the calculation does not mutate the source state");
});

test("machinery installation transfers only committed stock and is workforce-rate limited", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.development = { levelPercent: 10, installedMachineryT: 0, installedRoboticsUnits: 0 };
  const initialPhysicalMachinery = luna.inventory.machinery + luna.development.installedMachineryT;
  reserveDevelopmentStock(luna, "machinery", 5);

  assert.equal(installCommittedMachinery(luna, DEVELOPMENT_TEST_PARAMETERS, 0, 5), 0,
    "no available workforce means no installation");
  assert.equal(installCommittedMachinery(luna, DEVELOPMENT_TEST_PARAMETERS, 1, 0), 0,
    "elapsed time without workers creates no installation");

  const installed = installCommittedMachinery(luna, DEVELOPMENT_TEST_PARAMETERS, 1, 2);
  assert.equal(installed, 4, "installation is limited by two worker-days at 2 t per worker-day");
  assert.equal(luna.development.installedMachineryT, 4);
  assert.equal(luna.inventory.machinery, 4);
  assert.equal(getStockBuckets(luna, "machinery").developmentCommittedT, 1);
  assert.equal(
    luna.inventory.machinery + luna.development.installedMachineryT,
    initialPhysicalMachinery,
    "machinery moves from stock into installed assets without being created or lost"
  );

  const second = installCommittedMachinery(luna, DEVELOPMENT_TEST_PARAMETERS, 10, 10);
  assert.equal(second, 1, "installation cannot exceed remaining committed physical stock");
  assert.equal(luna.development.installedMachineryT, 5);
  assert.equal(luna.inventory.machinery + luna.development.installedMachineryT, initialPhysicalMachinery);
});

test("robotics remains a distinct delivered asset with a configured installation cap", () => {
  const development = { levelPercent: 0, installedMachineryT: 5, installedRoboticsUnits: 0 };
  const installed = installDeliveredRobotics(development, DEVELOPMENT_TEST_PARAMETERS, 5, 2, 2);
  assert.equal(installed, 3);
  assert.equal(development.installedRoboticsUnits, 3);
  assert.equal(installDeliveredRobotics(development, DEVELOPMENT_TEST_PARAMETERS, 5, 10, 10), 0,
    "no robotics can be installed beyond its configured cap");
  assert.equal(development.installedMachineryT, 5, "robotics installation does not change machinery");
});


function makeCapacityProjectInput(overrides: Partial<{
  id: string;
  requiredCapitalCredits: number;
  requiredMaterialT: Partial<Record<CommodityId, number>>;
  constructionWorkerDaysRequired: number;
  fundingAccount: "player" | "colony";
}> = {}) {
  return {
    id: overrides.id ?? "luna-agriculture-project-01",
    capacity: {
      id: "luna-agriculture-capacity-01",
      capability: "agriculture" as const,
      baseOutputPerDay: { food: 0.2 },
      effectiveOutputPerDay: { food: 0.2 },
      inputPerDay: { water: 0.1 },
      energyMwhPerWeek: 2,
      workforceRequired: 4,
      installedAtTick: 0
    },
    fundingAccount: overrides.fundingAccount ?? "colony" as const,
    requiredCapitalCredits: overrides.requiredCapitalCredits ?? 10000,
    requiredMaterialT: overrides.requiredMaterialT ?? { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: overrides.constructionWorkerDaysRequired ?? 10
  };
}

test("capacity projects require eligible capabilities, real funding, local materials and worker-days", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  // The authored people-contract board may escrow most of Luna's initial capital.
  // Give this isolated project test a known available balance rather than relying
  // on unrelated contract-board offers.
  luna.colony!.finances.availableCapital = 12000;
  const originalMachinery = luna.inventory.machinery;
  const originalMetals = luna.inventory.metals;
  const initialAvailableCapital = luna.colony!.finances.availableCapital;
  const initialCommittedCapital = luna.colony!.finances.committedFunds;
  const initialCapacityCount = luna.productiveCapacities!.length;

  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput());
  assert.equal(project.status, "planning");
  assert.equal(luna.productiveCapacities!.length, initialCapacityCount,
    "proposing a project does not install another capacity");
  assert.equal(luna.inventory.machinery, originalMachinery, "proposing a project does not create or consume stock");

  assert.equal(fundProductiveCapacityProject(state, luna, project.id, 6000), 6000);
  assert.equal(project.status, "planning", "partial capital does not unlock construction");
  assert.equal(luna.colony!.finances.availableCapital, initialAvailableCapital - 6000);
  assert.equal(luna.colony!.finances.committedFunds, initialCommittedCapital + 6000);
  assert.throws(() => reserveProductiveCapacityProjectMaterials(luna, project.id), /fully funded/);
  assert.equal(fundProductiveCapacityProject(state, luna, project.id, 4000), 4000);
  assert.equal(project.status, "funded");

  reserveProductiveCapacityProjectMaterials(luna, project.id);
  assert.equal(project.status, "materials-ready");
  assert.equal(luna.inventory.machinery, originalMachinery, "reserved materials remain physical stock");
  assert.equal(luna.inventory.metals, originalMetals);
  assert.equal(getStockBuckets(luna, "machinery").developmentCommittedT, 2);
  assert.equal(getStockBuckets(luna, "metals").developmentCommittedT, 4);

  assert.equal(advanceProductiveCapacityProjectConstruction(luna, project.id, 0), 0);
  assert.equal(project.constructionWorkerDaysCompleted, 0, "time passing without assigned work does not construct capacity");
  assert.equal(advanceProductiveCapacityProjectConstruction(luna, project.id, 4), 4);
  assert.equal(project.status, "constructing");
  assert.equal(advanceProductiveCapacityProjectConstruction(luna, project.id, 6), 6);
  assert.equal(project.status, "ready-to-commission");

  state.simTick = 48;
  const capacity = commissionProductiveCapacityProject(state, luna, project.id);
  assert.equal(project.status, "commissioned");
  assert.equal(project.commissionedAtTick, 48);
  assert.equal(capacity.installedAtTick, 48);
  assert.equal(capacity.installedMaterialMassT, 6);
  assert.equal(capacity.installedCapitalCredits, 10000);
  assert.equal(luna.inventory.machinery, originalMachinery - 2);
  assert.equal(luna.inventory.metals, originalMetals - 4);
  assert.equal(luna.productiveCapacities!.length, initialCapacityCount + 1);
  assert.ok(luna.productiveCapacities!.some((item) =>
    item.id === capacity.id && item.capability === "agriculture"
  ), "commissioning adds the new aggregate capacity alongside the seeded mirrors");
  assert.equal(luna.facilities.length, 0, "legacy facility state does not survive in runtime");
  assert.equal(luna.colony!.finances.committedFunds, initialCommittedCapital,
    "colony capital stops being committed once the asset is commissioned");
});

test("capacity project reservations are local and all-or-nothing, and cancellation releases them", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const creditsBefore = state.credits;
  const machineryBefore = luna.inventory.machinery;
  const metalsBefore = luna.inventory.metals;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "luna-player-funded-capacity",
    fundingAccount: "player",
    requiredCapitalCredits: 5000,
    requiredMaterialT: { machinery: 1, metals: 999 }
  }));
  fundProductiveCapacityProject(state, luna, project.id, 5000);
  const allocationsBefore = getStockBuckets(luna, "machinery").developmentCommittedT;
  assert.throws(() => reserveProductiveCapacityProjectMaterials(luna, project.id), /does not have enough unreserved metals/);
  assert.equal(project.reservedMaterialT.machinery, undefined, "failed preflight must not partially reserve machinery");
  assert.equal(getStockBuckets(luna, "machinery").developmentCommittedT, allocationsBefore);
  assert.equal(luna.inventory.machinery, machineryBefore);
  assert.equal(luna.inventory.metals, metalsBefore);

  project.requiredMaterialT.metals = 1;
  reserveProductiveCapacityProjectMaterials(luna, project.id);
  assert.equal(getStockBuckets(luna, "machinery").developmentCommittedT, 1);
  assert.equal(getStockBuckets(luna, "metals").developmentCommittedT, 1);
  cancelProductiveCapacityProject(state, luna, project.id);
  assert.equal(project.status, "cancelled");
  assert.equal(project.fundedCapitalCredits, 0);
  assert.equal(state.credits, creditsBefore, "cancelled player capital is refunded");
  assert.equal(getStockBuckets(luna, "machinery").developmentCommittedT, 0);
  assert.equal(getStockBuckets(luna, "metals").developmentCommittedT, 0);
  assert.equal(luna.inventory.machinery, machineryBefore, "cancellation releases stock without moving it");
  assert.equal(luna.inventory.metals, metalsBefore);
  assert.throws(() => fundProductiveCapacityProject(state, luna, project.id, 1), /already cancelled/);
});

test("capacity projects reject archetype-ineligible capability and invalid zero-cost blueprints", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const earth = state.worlds.find((world) => world.id === "earth")!;
  // createInitialState exposes the static authored catalogue by reference; isolate
  // this synthetic profile so it cannot contaminate later test seeds.
  state.worlds = [...state.worlds];
  state.worlds.push({
    ...earth,
    id: "test-gas-giant",
    name: "Test Gas Giant",
    archetypeId: "gas-giant",
    bodyType: "gas-giant",
    intrinsicEnvironmentalClass: 1
  });
  const gasLocation = { ...luna, id: "test-gas-giant-location", worldProfileId: "test-gas-giant" };
  assert.throws(
    () => createProductiveCapacityProject(state, gasLocation, makeCapacityProjectInput({ id: "gas-agriculture" })),
    /not eligible/
  );
  assert.throws(
    () => createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
      id: "zero-material-capacity",
      requiredMaterialT: { machinery: 0, metals: 0 }
    })),
    /physical construction materials/
  );
});


test("aggregate capacity extraction is bounded by a finite deposit's six-hour allowance", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const deposit = luna.deposits.find((item) => item.commodityId === "raw-metals")!;
  luna.productiveCapacities = [{
    id: "test-luna-extraction",
    capability: "extraction",
    baseOutputPerDay: { "raw-metals": 1 },
    effectiveOutputPerDay: { "raw-metals": 1 },
    inputPerDay: {},
    energyMwhPerWeek: 0,
    workforceRequired: 0,
    installedAtTick: 0
  }];
  const inventoryBefore = luna.inventory["raw-metals"];
  const reserveBefore = deposit.remainingReserveT;
  const expectedAllowance = deposit.baseAnnualExtractionT / 365 * (6 / 24);

  const result = processProductiveCapacityTick(luna, 6, 0);
  assert.ok(Math.abs((result.producedT["raw-metals"] ?? 0) - expectedAllowance) < 0.000001);
  assert.ok(Math.abs(luna.inventory["raw-metals"] - inventoryBefore - expectedAllowance) < 0.000001);
  assert.ok(Math.abs(deposit.remainingReserveT - reserveBefore + expectedAllowance) < 0.000001);
});

test("aggregate capacity inputs, workforce and energy constrain output without consuming reserved stock", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  // The installed aggregate catalogue is replaced with one deterministic test capability.
  luna.productiveCapacities = [{
    id: "test-luna-refining",
    capability: "refining",
    baseOutputPerDay: { metals: 1 },
    effectiveOutputPerDay: { metals: 1 },
    inputPerDay: { "raw-metals": 2 },
    energyMwhPerWeek: 0,
    workforceRequired: 2,
    installedAtTick: 0
  }];
  luna.colony!.populationGroups!.contractWorkers = 1;
  luna.colony!.populationGroups!.rotationalWorkers = 0;
  luna.inventory["raw-metals"] = 0.5;
  const constrained = processProductiveCapacityTick(luna, 6, 0);
  assert.ok(Math.abs((constrained.consumedInputsT["raw-metals"] ?? 0) - 0.25) < 0.000001);
  assert.ok(Math.abs((constrained.producedT.metals ?? 0) - 0.125) < 0.000001,
    "one available worker halves rated output and input use");

  const protectedStock = structuredClone(state);
  const protectedLuna = protectedStock.locations.find((location) => location.id === "luna-surface")!;
  protectedLuna.productiveCapacities = [{
    id: "test-reserve-protection",
    capability: "refining",
    baseOutputPerDay: { metals: 1 },
    effectiveOutputPerDay: { metals: 1 },
    inputPerDay: { "raw-metals": 4 },
    energyMwhPerWeek: 0,
    workforceRequired: 0,
    installedAtTick: 0
  }];
  protectedLuna.inventory["raw-metals"] = 1;
  protectedLuna.productionPerDay["raw-metals"] = 0;
  protectedLuna.stockAllocations = {};
  reserveDevelopmentStock(protectedLuna, "raw-metals", 1);
  const protectedResult = processProductiveCapacityTick(protectedLuna, 6, 0);
  assert.equal(protectedResult.producedT.metals, undefined);
  assert.equal(protectedLuna.inventory["raw-metals"], 1);
  assert.equal(getStockBuckets(protectedLuna, "raw-metals").developmentCommittedT, 1,
    "production cannot consume project-committed feedstock");

  const energyLimited = structuredClone(state);
  const energyLuna = energyLimited.locations.find((location) => location.id === "luna-surface")!;
  energyLuna.energy = {
    generationMwhPerWeek: 0, consumptionMwhPerWeek: 0, storageMwh: 1, storageCapacityMwh: 1,
    baseGenerationMwhPerWeek: 0, baseConsumptionMwhPerWeek: 0
  };
  energyLuna.productiveCapacities = [{
    id: "test-energy-limited",
    capability: "manufacturing",
    baseOutputPerDay: { machinery: 1 },
    effectiveOutputPerDay: { machinery: 1 },
    inputPerDay: {},
    energyMwhPerWeek: 168,
    workforceRequired: 0,
    installedAtTick: 0
  }];
  const energyResult = processProductiveCapacityTick(energyLuna, 6, 0);
  assert.ok(Math.abs((energyResult.producedT.machinery ?? 0) - (1 / 24)) < 0.000001,
    "one stored MWh funds one sixth of a six-hour 6 MWh interval");
  assert.equal(energyLuna.energy.storageMwh, 0);
});


test("aggregate production feeds the local market without bypassing physical sell reservations", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.productiveCapacities = [{
    id: "test-market-metals-capacity",
    capability: "manufacturing",
    baseOutputPerDay: { metals: 10 },
    effectiveOutputPerDay: { metals: 10 },
    inputPerDay: {},
    energyMwhPerWeek: 0,
    workforceRequired: 0,
    installedAtTick: 0
  }];
  luna.productionPerDay.metals = 0;
  luna.inventory.metals = 0;

  const produced = advanceHours(state, 6);
  const producedLuna = produced.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(producedLuna.inventory.metals, 2.5,
    "aggregate production is written to the physical market stockpile");
  const marketableBefore = getStockBuckets(producedLuna, "metals").surplusT;
  assert.ok(marketableBefore >= 0.2, "the newly produced commodity has marketable surplus after essential reserves");

  const listed = placeMarketOrder(produced, "luna-surface", "metals", "sell", 0.2, 5000);
  const listedLuna = listed.locations.find((location) => location.id === "luna-surface")!;
  const order = listed.marketOrders.find((item) => item.ownerCompanyId === "player" && item.locationId === "luna-surface")!;
  assert.equal(order.status, "open");
  assert.equal(listedLuna.inventory.metals, 2.5,
    "placing an order reserves stock but does not remove physical goods");
  assert.equal(listedLuna.stockAllocations!.metals!.marketReservedT, 0.2);
  assert.ok(Math.abs(getStockBuckets(listedLuna, "metals").surplusT - (marketableBefore - 0.2)) < 0.000001);
});

test("aggregate production inputs cannot consume market, freight or project allocations", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory["raw-metals"] = 6;
  luna.productionPerDay["raw-metals"] = 0;
  luna.stockAllocations = {};
  reserveLocalStock(luna, "raw-metals", 2, "marketReservedT");
  reserveLocalStock(luna, "raw-metals", 2, "freightReservedT");
  reserveDevelopmentStock(luna, "raw-metals", 1);
  luna.productiveCapacities = [{
    id: "test-reservation-respecting-refinery",
    capability: "refining",
    baseOutputPerDay: { metals: 1 },
    effectiveOutputPerDay: { metals: 1 },
    inputPerDay: { "raw-metals": 4 },
    energyMwhPerWeek: 0,
    workforceRequired: 0,
    installedAtTick: 0
  }];

  const result = processProductiveCapacityTick(luna, 6, 0);
  assert.equal(result.consumedInputsT["raw-metals"], 1);
  assert.equal(luna.inventory["raw-metals"], 5);
  assert.deepEqual((luna.stockAllocations!)["raw-metals"], {
    marketReservedT: 2,
    freightReservedT: 2,
    developmentCommittedT: 1
  });
  assert.equal(getStockBuckets(luna, "raw-metals").surplusT, 0);
});

test("population demand scales only configured per-person commodities", () => {
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const earthRawMetalDemand = earth.consumptionPerDay["raw-metals"]!;
  earth.population += 1_000_000_000;
  luna.population = 200;

  refreshPopulationDemand(earth);
  refreshPopulationDemand(luna);

  assert.ok(earth.consumptionPerDay.food! > 145.18);
  assert.ok(earth.consumptionPerDay["raw-metals"]! > earthRawMetalDemand,
    "authored Earth per-capita demand scales with population");
  assert.equal(luna.consumptionPerDay.food, 0.4);
  assert.equal(luna.consumptionPerDay.water, 0.4);
  assert.equal(luna.consumptionPerDay.medicine, 0.006667);
  assert.equal(luna.consumptionPerDay.metals, 0.012,
    "unconfigured per-person commodity rates retain their explicit authored baseline");
});

test("legacy facility-only saves migrate once to aggregate capacity and recover batch input stock", () => {
  const initial = createInitialState();
  const legacy = JSON.parse(serializeGameState(initial)) as any;
  legacy.schemaVersion = 18;
  delete legacy.bodyGeneratorConfigVersion;
  const luna = legacy.locations.find((location: any) => location.id === "luna-surface");
  luna.inventory["raw-metals"] = 4;
  delete luna.productiveCapacities;
  delete luna.productiveCapacityProjects;
  luna.facilities = [
    { id: "legacy-solar", definitionId: "solar-farm-small", name: "Solar farm", commissionedAtHours: 0, condition: 1, operatingMode: "automated", staffedWorkers: 0, productionEnabled: true },
    { id: "legacy-mine", definitionId: "small-mine", name: "Mine", commissionedAtHours: 0, condition: 0.9, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true },
    { id: "legacy-water", definitionId: "water-station-small", name: "Water station", commissionedAtHours: 0, condition: 0.9, operatingMode: "staffed", staffedWorkers: 1, productionEnabled: true },
    { id: "legacy-hydro", definitionId: "hydroponic-farm-small", name: "Hydroponics", commissionedAtHours: 0, condition: 0.9, operatingMode: "staffed", staffedWorkers: 1, productionEnabled: true },
    { id: "legacy-refinery", definitionId: "metal-refinery-small", name: "Refinery", commissionedAtHours: 0, condition: 0.9, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true,
      activeBatch: { recipeId: "legacy-refining", remainingHours: 60, totalHours: 168, reservedInputs: { "raw-metals": 5 } } },
    { id: "legacy-machinery", definitionId: "machine-parts-factory-small", name: "Machine parts", commissionedAtHours: 0, condition: 0.9, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true },
    { id: "legacy-habitation", definitionId: "habitation-parts-factory-small", name: "Habitation parts", commissionedAtHours: 0, condition: 0.9, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true }
  ];
  const migrated = deserializeGameState(JSON.stringify(legacy));
  const migratedLuna = migrated.locations.find((location) => location.id === "luna-surface")!;
  const capacities = migratedLuna.productiveCapacities ?? [];
  assert.equal(migrated.schemaVersion, 19);
  assert.equal(migrated.bodyGeneratorConfigVersion, null);
  assert.equal(migratedLuna.facilities.length, 0);
  for (const kind of ["extraction", "agriculture", "water", "refining"] as const) {
    assert.ok(capacities.some((capacity) => capacity.capability === kind), `missing ${kind} capacity`);
  }
  assert.equal(migratedLuna.inventory["raw-metals"], 9,
    "partial batch is abandoned but its reserved stock returns to inventory");
  const loadedAgain = deserializeGameState(serializeGameState(migrated));
  const loadedAgainLuna = loadedAgain.locations.find((location) => location.id === "luna-surface")!;
  assert.deepEqual(loadedAgainLuna.productiveCapacities, capacities);
  assert.equal(loadedAgainLuna.inventory["raw-metals"], 9, "migration cannot return stock twice");
});


test("specialised small colonies are not blocked by universal CDL population thresholds", () => {
  const state = createInitialState();
  const outpost = state.locations.find((location) => location.id === "luna-surface")!;
  outpost.population = 3;
  outpost.colony!.cdl = 2;
  outpost.colony!.contractWorkers = 2;
  outpost.colony!.populationGroups = {
    residents: 1, contractWorkers: 2, rotationalWorkers: 0, dependants: 0, visitors: 0
  };
  outpost.colony!.capacities = {
    housingPersons: 4,
    lifeSupportPersons: 4,
    servicesPersons: 4,
    employmentSlots: 2
  };
  outpost.productiveCapacities = [{
    id: "specialist-research-capacity",
    capability: "research",
    baseOutputPerDay: {},
    effectiveOutputPerDay: {},
    inputPerDay: {},
    energyMwhPerWeek: 0,
    workforceRequired: 2,
    installedAtTick: 0
  }];
  const indicators: ColonyIndicators = {
    populationAndCivic: 100,
    productionReliability: 100,
    economicSurplus: 100,
    financialHealth: 100,
    resilienceAndLogistics: 100,
    administrationAndResearch: 100,
    updatedAtHours: state.simHours
  };
  const report = evaluateColonyCdl(outpost, indicators);
  assert.equal(report.nextCdlEligible, true,
    "a small specialist settlement meeting its own capability and workforce requirements can progress");
  assert.equal(report.unmetRequirements.some((item) => item.toLowerCase().includes("population target")), false);
  assert.equal(calculateColonyIndicators(outpost, state.simHours).populationAndCivic > 0, true);
});


test("autonomous colony controller funds, reserves, constructs and commissions a viable approved capacity project", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  for (const capacity of luna.productiveCapacities!) {
    for (const id of Object.keys(capacity.baseOutputPerDay) as CommodityId[]) {
      capacity.effectiveOutputPerDay[id] = capacity.baseOutputPerDay[id] ?? 0;
    }
  }
  const agriculture = luna.productiveCapacities!.find((capacity) => capacity.capability === "agriculture")!;
  for (const id of Object.keys(agriculture.effectiveOutputPerDay) as CommodityId[]) {
    agriculture.effectiveOutputPerDay[id] = 0;
  }
  luna.inventory.food = 1000;
  luna.inventory.water = 1000;
  luna.inventory.medicine = 1000;
  luna.consumptionPerDay.food = 0;
  luna.consumptionPerDay.water = 0;
  luna.consumptionPerDay.medicine = 0;
  luna.colony!.finances.availableCapital = 20000;
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const requiredWorkforce = luna.productiveCapacities!.reduce((sum, capacity) => sum + capacity.workforceRequired, 0);
  luna.colony!.contractWorkers = requiredWorkforce + 4;
  luna.colony!.populationGroups!.contractWorkers = requiredWorkforce + 4;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "controller-approved-agriculture",
    requiredCapitalCredits: 10000,
    requiredMaterialT: { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: 16
  }));
  const startingCapital = luna.colony!.finances.availableCapital;
  const startingMachinery = luna.inventory.machinery;
  const startingMetals = luna.inventory.metals;

  const first = executeColonyProjectCycle(state, luna, 1);
  assert.equal(first.projectId, project.id);
  assert.equal(project.status, "constructing");
  assert.equal(project.fundedCapitalCredits, 10000);
  assert.equal(luna.colony!.finances.availableCapital, startingCapital - 10000);
  assert.equal(luna.inventory.machinery, startingMachinery, "reserved materials remain physical stock until commissioning");
  assert.equal(luna.inventory.metals, startingMetals);
  assert.equal(getStockBuckets(luna, "machinery").developmentCommittedT, 2);
  assert.equal(getStockBuckets(luna, "metals").developmentCommittedT, 4);

  executeColonyProjectCycle(state, luna, 1);
  executeColonyProjectCycle(state, luna, 1);
  const final = executeColonyProjectCycle(state, luna, 1);
  assert.equal(final.action, "commissioned");
  assert.equal(project.status, "commissioned");
  assert.ok(luna.productiveCapacities!.some((capacity) => capacity.id === project.capacity.id));
  assert.equal(luna.inventory.machinery, startingMachinery - 2);
  assert.equal(luna.inventory.metals, startingMetals - 4);
  assert.equal(luna.colony!.finances.committedFunds >= 0, true);
});

test("autonomous colony controller does not invest while an essential survival shortage outranks growth", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 0;
  luna.consumptionPerDay.food = 1;
  luna.colony!.finances.availableCapital = 20000;
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "controller-deferred-agriculture",
    requiredCapitalCredits: 10000
  }));
  const result = executeColonyProjectCycle(state, luna, 1);
  assert.equal(result.action, "waiting");
  assert.equal(project.status, "planning");
  assert.equal(luna.colony!.finances.availableCapital, 20000);
  assert.equal(luna.inventory.machinery, 10);
  assert.equal(luna.inventory.metals, 10);
});


test("daily colony review advances a funded controller project through the simulation engine", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  for (const capacity of luna.productiveCapacities!) {
    for (const id of Object.keys(capacity.baseOutputPerDay) as CommodityId[]) {
      capacity.effectiveOutputPerDay[id] = capacity.baseOutputPerDay[id] ?? 0;
    }
  }
  const agriculture = luna.productiveCapacities!.find((capacity) => capacity.capability === "agriculture")!;
  for (const id of Object.keys(agriculture.effectiveOutputPerDay) as CommodityId[]) {
    agriculture.effectiveOutputPerDay[id] = 0;
  }
  luna.inventory.food = 1000;
  luna.inventory.water = 1000;
  luna.inventory.medicine = 1000;
  luna.consumptionPerDay.food = 0;
  luna.consumptionPerDay.water = 0;
  luna.consumptionPerDay.medicine = 0;
  luna.consumptionPerPersonPerDay = { food: 0, water: 0, medicine: 0 };
  luna.colony!.consumptionPerPersonPerDay = { food: 0, water: 0, medicine: 0 };
  if (luna.energy) {
    luna.energy.generationMwhPerWeek = 0;
    luna.energy.consumptionMwhPerWeek = 0;
    luna.energy.baseGenerationMwhPerWeek = 0;
    luna.energy.baseConsumptionMwhPerWeek = 0;
  }
  luna.colony!.finances.availableCapital = 20000;
  luna.colony!.finances.annualOperatingCosts = 0;
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const requiredWorkforce = luna.productiveCapacities!.reduce((sum, capacity) => sum + capacity.workforceRequired, 0);
  luna.colony!.contractWorkers = requiredWorkforce + 1;
  luna.colony!.populationGroups!.contractWorkers = requiredWorkforce + 1;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "daily-review-agriculture-project",
    requiredCapitalCredits: 10000,
    requiredMaterialT: { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: 2
  }));

  const reviewed = advanceHours(state, 24);
  const reviewedLuna = reviewed.locations.find((location) => location.id === "luna-surface")!;
  const reviewedProject = reviewedLuna.productiveCapacityProjects!.find((item) => item.id === project.id)!;
  assert.equal(reviewedProject.status, "constructing");
  assert.equal(reviewedProject.fundedCapitalCredits, 10000);
  assert.equal(reviewedProject.constructionWorkerDaysCompleted, 1);
  assert.ok(reviewed.activities.some((activity) => activity.message.includes("colony controller construction advanced")),
    "the controller's actual execution is visible in the activity history");
});


test("CDL scoring and progression gates are supplied by editable provisional policy", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.colony!.cdl = 1;
  const indicators: ColonyIndicators = {
    populationAndCivic: 100,
    productionReliability: 100,
    economicSurplus: 100,
    financialHealth: 100,
    resilienceAndLogistics: 100,
    administrationAndResearch: 100,
    updatedAtHours: state.simHours
  };
  const policy = structuredClone(DEFAULT_COLONY_CDL_POLICY);
  policy.levelRequirements[2].minimumIndicator = 101;
  const report = evaluateColonyCdl(luna, indicators, policy);
  assert.equal(policy.status, "provisional");
  assert.equal(report.nextCdlEligible, false,
    "the injected configuration, rather than a calculation-code constant, controls the gate");
  assert.ok(report.unmetRequirements.some((item) => item.includes("at least 101")));
});


test("Luna population demand uses the workbook-agreed food and water baselines", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(luna.colony!.consumptionPerPersonPerDay!.food, 0.002);
  assert.equal(luna.colony!.consumptionPerPersonPerDay!.water, 0.002);
  refreshPopulationDemand(luna);
  assert.equal(luna.consumptionPerDay.food, luna.population * 0.002);
  assert.equal(luna.consumptionPerDay.water, luna.population * 0.002);
});

test("daily colony review does not commit unassigned growth capital", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  for (const commodity of COMMODITIES) {
    luna.inventory[commodity.id] = 100000;
  }
  for (const deposit of luna.deposits) {
    deposit.discovered = true;
    deposit.remainingReserveT = Math.max(deposit.remainingReserveT, deposit.baseAnnualExtractionT * 20);
  }
  const availableCapital = luna.colony!.finances.availableCapital;
  const next = advanceHours(state, 24);
  const reviewed = next.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(reviewed.colony!.finances.availableCapital, availableCapital);
  assert.equal((reviewed.productiveCapacityProjects ?? []).length, (luna.productiveCapacityProjects ?? []).length);
});


test("colony expansion demand follows the controller's strict priority", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 0;
  luna.targetStock.food = 100;
  luna.consumptionPerDay.food = 0;
  luna.marketCapacity.food = 1000;
  luna.colony!.cdl = 5;
  luna.colony!.finances.availableCapital = 1_000_000;
  refreshMarketNeedProfiles(luna, state.simTick);
  assert.equal(luna.marketNeeds.food!.expansionDemandT, 0,
    "CDL and capital alone do not trigger expansion demand");

  luna.colony!.controllerState = {
    lastReviewedAtTick: state.simTick,
    lastReviewedAtHours: state.simHours,
    overallStatus: "stable",
    highestPriority: "growth",
    primaryGoalId: "growth-capability-review",
    goals: [],
    plans: []
  };
  refreshMarketNeedProfiles(luna, state.simTick);
  assert.equal(luna.marketNeeds.food!.expansionDemandT, 12,
    "growth demand is enabled only after the controller's priority review permits it");
});


test("company sale creates credits only on completed sale settlement", () => {
  const seller = { credits: 125 };
  assert.equal(settleCompanySale(seller, 1850 * 2), 3700);
  assert.equal(seller.credits, 3825);
});

test("company purchase destroys credits and inter-company sale settles both sides", () => {
  const buyer = { credits: 5000 };
  const seller = { credits: 100 };
  const result = settleCompanyTrade(buyer, seller, 1850 * 2);
  assert.equal(result.valueCredits, 3700);
  assert.equal(buyer.credits, 1300, "buyer payment is destroyed");
  assert.equal(seller.credits, 3800, "seller proceeds are created");
});

test("company operating loss destroys credits exactly once", () => {
  const company = { credits: 1000 };
  assert.equal(settleCompanyLoss(company, 250), 250);
  assert.equal(company.credits, 750);
});

test("rejected monetary settlements leave all company accounts unchanged", () => {
  const buyer = { credits: 100 };
  const seller = { credits: 50 };
  assert.throws(() => settleCompanyTrade(buyer, seller, 150), /insufficient credits/);
  assert.deepEqual(buyer, { credits: 100 });
  assert.deepEqual(seller, { credits: 50 });
  assert.throws(() => settleCompanySale(seller, 0), /greater than zero/);
  assert.deepEqual(seller, { credits: 50 });
  assert.throws(() => settleCompanyLoss(buyer, 101), /insufficient credits/);
  assert.deepEqual(buyer, { credits: 100 });
});
