import test from "node:test";
import assert from "node:assert/strict";
import { allocateConcurrentDeliveries, quoteMarketPurchase } from "../src/sim/markets";
import { COMMODITIES, createInitialState } from "../src/sim/seed";
import { acceptCargoContract, acceptPeopleContract, advanceHours, advanceMinutes, boardPeopleContract, cancelMarketOrder, calculateShipJourney, setShipSailOrientation, getShipFuelCapacity, getDesign, launchShip, loadCargo, pickupCargoContract, placeMarketOrder, refuelShip, sellCargoToMarket, startAutomatedRoute, startColonyFacilityRepair, startFacilityRepair, startResourceSurvey } from "../src/sim/engine";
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
import { processProductiveCapacityTick } from "../src/sim/capacityProduction";
import { WORLD_PROFILES } from "../src/sim/worlds";
import { deserializeGameState, serializeGameState } from "../src/sim/persistence";
import { consumeLocalDemandStock, consumeDevelopmentStock, getMarketAvailableStock, getStockBuckets, releaseDevelopmentStock, reserveDevelopmentStock, reserveLocalStock, releaseLocalStock } from "../src/sim/inventory";
import { transferCommodity } from "../src/sim/transactions";
import { refreshMarketNeedProfiles } from "../src/sim/procurement";
import { marketHistoryKey, recordMarketPricePoint } from "../src/sim/marketHistory";
import { findCrossCompanyMatches } from "../src/sim/marketOrderMatching";
import type { GameState } from "../src/sim/types";
import { addTicks, assertValidSimTick, durationHoursToTicks, getRenderInterpolationHours, SIM_TICKS_PER_DAY, SIM_TICKS_PER_SIX_HOURS, SIM_TICKS_PER_WEEK, SIM_TICKS_PER_30_DAYS } from "../src/sim/time";
import { refreshNextCargoContractDeadlineTick } from "../src/sim/contracts";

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
  assert.equal(migrated.schemaVersion, 18);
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




test("one simulated week processes facilities, populations and rival accounts without creating reserves", () => {
  const state = createInitialState();
  const before = state.locations.find((location) => location.id === "luna-surface")!;
  const rawDepositBefore = before.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT;
  const rival = state.companies[0];
  const rivalBefore = rival.credits;
  rival.shipIds = []; // isolate scheduled overhead from new autonomous freight/trade earnings
  const next = advanceHours(state, 24 * 7);
  const luna = next.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(next.simHours, 168);
  assert.ok(luna.inventory["raw-metals"] >= 0);
  assert.ok(luna.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT < rawDepositBefore,
    "the aggregate lunar extraction capacity should consume a finite deposit allowance; refining may use its output in the same interval");
  assert.equal(luna.colony?.lastPopulationUpdateHours, 168);
  assert.ok(next.companies[0].credits < rivalBefore, "rival overhead should be paid from its own account");
  assert.ok(next.locations.every((location) => location.deposits.every((deposit) => deposit.remainingReserveT >= 0)));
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

  assert.equal(restored.schemaVersion, 18);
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
