import test from "node:test";
import assert from "node:assert/strict";
import { allocateConcurrentDeliveries, quoteMarketPurchase } from "../src/sim/markets";
import { COMMODITIES, createInitialState } from "../src/sim/seed";
import { advanceHours, advanceMinutes, getDesign, launchShip, loadCargo, placeMarketOrder, quoteMarketDelivery } from "../src/sim/engine";
import { assertWorldCatalogueValid, validateWorldProfile } from "../src/sim/worlds";
import { BODY_ARCHETYPES, assertBodyArchetypeCatalogueValid, getBodyArchetype, getDevelopmentParameters, isCapabilityEligible, selectSeededBodyArchetype, validateBodyArchetypeAssignment } from "../src/sim/bodyArchetypes";
import { applyFundedDevelopmentWork, calculateDevelopmentReadiness, calculateLocationDevelopmentReadiness, getRealisedDevelopmentPotentialUnits, installCommittedMachinery, installDeliveredRobotics } from "../src/sim/development";
import { createProductiveCapacityProject } from "../src/sim/productiveCapacityProjects";
import { assertCelestialCatalogueValid, CELESTIAL_BODIES, getCelestialBody, getEconomicLocationsForBody } from "../src/sim/celestialBodies";
import { centerMapOnPoint, MAX_MAP_ZOOM, MIN_MAP_ZOOM, zoomMapAtPoint } from "../src/components/mapNavigation";
import { calculateColonyIndicators, evaluateColonyCdl, refreshPopulationDemand } from "../src/sim/colonies";
import { DEFAULT_COLONY_CDL_POLICY } from "../src/sim/colony-ai/configuration/cdl-policy";
import { processProductiveCapacityTick } from "../src/sim/capacityProduction";
import { WORLD_PROFILES } from "../src/sim/worlds";
import { deserializeGameState, serializeGameState } from "../src/sim/persistence";
import { consumeLocalDemandStock, getMarketAvailableStock, getMarketSurplusTargetT, getStockBuckets, reserveDevelopmentStock, reserveLocalStock, releaseLocalStock } from "../src/sim/inventory";
import { transferCommodity } from "../src/sim/transactions";
import { refreshMarketNeedProfiles } from "../src/sim/procurement";
import { marketHistoryKey, recordMarketPricePoint } from "../src/sim/marketHistory";
import { findCrossCompanyMatches } from "../src/sim/marketOrderMatching";
import { calculateTravel } from "../src/sim/travel";
import type { ColonyIndicators, GameState } from "../src/sim/types";
import { durationHoursToTicks, getRenderInterpolationHours, SIM_TICKS_PER_DAY, SIM_TICKS_PER_SIX_HOURS, SIM_TICKS_PER_WEEK, SIM_TICKS_PER_30_DAYS } from "../src/sim/time";
import { settleCompanyLoss, settleCompanySale, settleCompanyTrade } from "../src/sim/companySettlement";
import { evaluateColonyGoals } from "../src/sim/colony-ai/goalEvaluation";
import { DEFAULT_COLONY_GOAL_POLICY } from "../src/sim/colony-ai/configuration/goal-policy";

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
  legacy.contracts = [{
    id: "LEGACY-FREIGHT-001", issuerName: "Legacy colony board", issuerLocationId: "earth-surface",
    originId: "earth-surface", destinationId: "luna-surface", commodityId: "food",
    quantityT: 0.75, createdAtHours: 0, pickupDeadlineHours: 100, deliveryDeadlineHours: 200,
    status: "accepted", rewardCredits: 500, escrowedCredits: 500
  }];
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
  assert.equal(migrated.schemaVersion, 20);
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

test("Beltline sells mined raw metals only when a player physically collects them", () => {
  const initial = createInitialState();
  const beltline = initial.companies.find((company) => company.id === "beltline-materials")!;
  const helios = initial.companies.find((company) => company.id === "helios-freight")!;
  helios.active = false;
  beltline.preferredCommodities = ["raw-metals"];
  const depot = initial.locations.find((item) => item.id === beltline.homeLocationId)!;
  const playerShip = initial.ships.find((ship) => ship.id === "SW-001")!;
  playerShip.locationId = depot.id;

  const reviewed = advanceHours(initial, 24);
  const seller = reviewed.companies.find((company) => company.id === beltline.id)!;
  const stockBeforeCollection = reviewed.locations.find((item) => item.id === depot.id)!.inventory["raw-metals"] ?? 0;
  const ask = reviewed.marketOrders.find((order) =>
    order.ownerCompanyId === beltline.id && order.side === "sell" && order.commodityId === "raw-metals"
      && (order.status === "open" || order.status === "partial")
  );
  assert.ok(ask, "Beltline offers real unreserved mined stock to the shared market");
  const crossed = placeMarketOrder(reviewed, depot.id, "raw-metals", "buy", 1, 2500);
  const filledAsk = crossed.marketOrders.find((order) => order.id === ask.id)!;
  const playerBid = crossed.marketOrders.find((order) => order.ownerCompanyId === "player" && order.side === "buy" && order.commodityId === "raw-metals")!;
  const cargoShip = crossed.ships.find((ship) => ship.id === "SW-001")!;
  const sellerAfter = crossed.companies.find((company) => company.id === beltline.id)!;
  const trade = crossed.marketTrades[crossed.marketTrades.length - 1];

  assert.equal(filledAsk.status, "filled");
  assert.equal(playerBid.status, "filled");
  assert.equal(cargoShip.cargo["raw-metals"], 1, "physical stock transfers directly into the player's vessel");
  assert.equal(crossed.locations.find((item) => item.id === depot.id)!.inventory["raw-metals"], stockBeforeCollection - 1,
    "the order fill transfers exactly one tonne from the post-production stockpile");
  assert.equal(trade.sellerCompanyId, beltline.id);
  assert.equal(trade.buyerCompanyId, "player");
  assert.ok(sellerAfter.credits > seller.credits, "Beltline receives sale proceeds once the player collects the goods");
  assert.equal(crossed.credits, reviewed.credits - trade.totalValueCredits, "the player pays once for the physical collection");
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

test("reserve replenishment bids respond to local scarcity and configurable Base Price Units", () => {
  const quoteReserve = (basePrice: number, currentStockT: number) => allocateConcurrentDeliveries({
    basePrice,
    currentStockT,
    capacityT: 200,
    reserveTargetT: 100,
    needs: { emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0 },
    offers: [{ offerId: "company", quantityT: 5 }]
  })[0];

  const critical = quoteReserve(100, 10);
  const tight = quoteReserve(100, 70);
  const balancedBasePrice = quoteReserve(200, 10);

  assert.equal(critical.acceptedT, 5);
  assert.equal(critical.averagePrice, 160, "10% stock coverage attracts the configured 1.6 scarcity multiplier");
  assert.equal(tight.averagePrice, 115, "70% stock coverage attracts the configured 1.15 multiplier");
  assert.equal(balancedBasePrice.averagePrice, 320, "changing the good's Base Price Unit scales the local bid");
  assert.ok(critical.averagePrice > tight.averagePrice);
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

test("company completes a saved Earth-to-Luna physical trade and receives one sale settlement", () => {
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const ship = state.ships.find((item) => item.id === "SW-001")!;

  // Controlled scenario: real surplus stock at origin and one tonne of
  // emergency market demand at destination. No goods are added by the trade.
  earth.inventory.food = 5000;
  const originStockBeforePickup = earth.inventory.food;
  luna.inventory.food = 0;
  luna.colony = undefined;
  luna.population = 0;
  luna.consumptionPerDay = {};
  luna.productionPerDay = {};
  luna.productiveCapacities = [];
  luna.marketNeeds.food = {
    emergencyDemandT: 1,
    expansionDemandT: 0,
    operationalDemandT: 0,
    reserveTargetT: luna.targetStock.food,
    storageCapacityT: luna.marketCapacity.food
  };

  const openingCredits = state.credits;
  const expectedDestinationQuote = quoteMarketDelivery(luna, "food", 1);
  assert.equal(expectedDestinationQuote.acceptedT, 1);
  assert.ok(expectedDestinationQuote.revenue > 0);

  const loaded = loadCargo(state, ship.id, "food", 1);
  const purchaseCost = openingCredits - loaded.credits;
  assert.ok(purchaseCost > 0, "the company pays for the physical cargo at origin");
  assert.equal(loaded.locations.find((location) => location.id === earth.id)!.inventory.food,
    originStockBeforePickup - 1);
  assert.equal(loaded.ships.find((item) => item.id === ship.id)!.cargo.food, 1);
  assert.equal(loaded.credits, openingCredits - purchaseCost, "purchase settlement occurs once at loading");

  const departed = launchShip(loaded, ship.id, luna.id);
  const departedShip = departed.ships.find((item) => item.id === ship.id)!;
  assert.equal(departedShip.status, "in_transit");
  assert.equal(departed.credits, loaded.credits, "departure does not charge the same cargo purchase again");

  // Exercise the actual persistence boundary while cargo is physically aboard.
  const restoredInFlight = deserializeGameState(serializeGameState(departed));
  const restoredShip = restoredInFlight.ships.find((item) => item.id === ship.id)!;
  assert.equal(restoredShip.status, "in_transit");
  assert.equal(restoredShip.cargo.food, 1);
  assert.equal(restoredInFlight.credits, loaded.credits);

  const ticksUntilArrival = restoredShip.journeyArrivalTick! - restoredInFlight.simTick;
  assert.ok(ticksUntilArrival > 1);
  const beforeArrival = advanceMinutes(restoredInFlight, (ticksUntilArrival - 1) * 15);
  const arrivalMarket = beforeArrival.locations.find((location) => location.id === luna.id)!;
  // Hold the controlled demand constant on the arrival tick, after any daily
  // market-profile refresh that may have occurred during the voyage.
  arrivalMarket.marketNeeds.food = {
    emergencyDemandT: 1,
    expansionDemandT: 0,
    operationalDemandT: 0,
    reserveTargetT: arrivalMarket.targetStock.food,
    storageCapacityT: arrivalMarket.marketCapacity.food
  };
  const arrived = advanceMinutes(beforeArrival, 15);
  const arrivedShip = arrived.ships.find((item) => item.id === ship.id)!;
  const deliveredLuna = arrived.locations.find((location) => location.id === luna.id)!;

  assert.equal(arrivedShip.status, "docked");
  assert.equal(arrivedShip.locationId, luna.id);
  assert.equal(arrivedShip.cargo.food ?? 0, 0, "accepted cargo leaves the ship exactly once");
  assert.equal(deliveredLuna.inventory.food, 1, "the same physical tonne enters Luna's stockpile");
  assert.equal(arrived.credits, loaded.credits + expectedDestinationQuote.revenue,
    "company sale proceeds are created once on physical delivery");
  const destinationSale = arrived.marketTrades.filter((trade) =>
    trade.locationId === luna.id && trade.commodityId === "food"
      && trade.buyerCompanyId === "local-market" && trade.sellerCompanyId === "player"
  );
  assert.equal(destinationSale.length, 1);
  assert.equal(destinationSale[0].quantityT, 1);

  const afterSettlement = advanceHours(arrived, 24);
  assert.equal(afterSettlement.credits, arrived.credits, "a completed delivery cannot pay the same sale twice");
  assert.equal(afterSettlement.marketTrades.filter((trade) =>
    trade.locationId === luna.id && trade.commodityId === "food"
      && trade.buyerCompanyId === "local-market" && trade.sellerCompanyId === "player"
  ).length, 1);
});

test("seeded AI company completes a profitable physical trade through the shared company settlement path", () => {
  const state = createInitialState();
  const helios = state.companies.find((company) => company.id === "helios-freight")!;
  const beltline = state.companies.find((company) => company.id === "beltline-materials")!;
  const ship = state.ships.find((item) => item.id === "HF-001")!;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  helios.preferredCommodities = ["food"];
  helios.minimumMarginCredits = 1200;
  beltline.active = false;

  const startingCompanyCredits = helios.credits;
  const review = advanceHours(state, 24);
  const dispatchedCompany = review.companies.find((company) => company.id === helios.id)!;
  const dispatchedShip = review.ships.find((item) => item.id === ship.id)!;
  assert.equal(dispatchedShip.status, "in_transit",
    review.activities.map((activity) => activity.message).filter((message) =>
      message.includes(helios.name) || message.includes(ship.name)
    ).join(" | "));
  assert.equal(dispatchedShip.destinationId, luna.id);
  assert.ok((dispatchedShip.cargo.food ?? 0) > 0, "AI cargo is physically purchased and loaded before departure");
  const cargoBoughtT = dispatchedShip.cargo.food!;
  assert.ok(dispatchedCompany.credits < startingCompanyCredits,
    "AI pays its fuel top-up, operating overhead and physical cargo purchase from its own account");
  const creditsAfterDispatch = dispatchedCompany.credits;

  const arrived = advanceHours(review, dispatchedShip.journeyTotalHours);
  const arrivedCompany = arrived.companies.find((company) => company.id === helios.id)!;
  const arrivedShip = arrived.ships.find((item) => item.id === ship.id)!;
  const sale = arrived.marketTrades.find((trade) =>
    trade.locationId === luna.id
      && trade.commodityId === "food"
      && trade.buyerCompanyId === "local-market"
      && trade.sellerCompanyId === helios.id
  );

  assert.ok(sale, "the destination market records the AI company's accepted physical delivery");
  assert.equal(sale.quantityT, cargoBoughtT);
  assert.ok(sale.totalValueCredits > 0);
  assert.ok(arrivedCompany.credits > creditsAfterDispatch, "the AI receives sale proceeds only after arrival");
  assert.equal(arrivedShip.cargo.food ?? 0, 0, "accepted AI cargo leaves the vessel exactly once");

  const afterSettlement = advanceHours(arrived, 24);
  assert.ok(afterSettlement.marketTrades.some((trade) => trade.id === sale.id),
    "the completed AI sale remains a single auditable transaction");
});



test("seeded AI competition repeats profitable Helios routes and preserves uneconomic Beltline stock", () => {
  const state = createInitialState();
  const horizonDays = 365;
  const openingCredits = new Map(state.companies.map((company) => [company.id, company.credits]));
  const elapsed = advanceHours(state, horizonDays * 24);

  const helios = elapsed.companies.find((company) => company.id === "helios-freight")!;
  const heliosSales = elapsed.marketTrades.filter((trade) =>
    trade.sellerCompanyId === helios.id && trade.buyerCompanyId === "local-market"
      && trade.locationId !== helios.homeLocationId
  );
  const heliosSaleHours = [...new Set(heliosSales.map((sale) => sale.simHours))];
  const heliosShips = elapsed.ships.filter((ship) => helios.shipIds.includes(ship.id));
  assert.ok(helios.active, "Helios should remain active after one simulated year.");
  assert.ok(heliosSales.length >= 2, `Helios should complete repeated remote deliveries; observed ${heliosSales.length}.`);
  assert.ok(heliosSaleHours.length >= 2, "Helios deliveries must be separate completed journeys.");
  assert.ok(helios.credits >= helios.operatingReserveCredits, "Helios must retain its operating reserve.");
  const heliosVariableRecovery = helios.credits
    - (openingCredits.get(helios.id)! - helios.dailyOperatingCostCredits * horizonDays);
  assert.ok(heliosVariableRecovery > 0,
    `Helios should recover cargo/fuel spend after daily overhead; net recovery ${heliosVariableRecovery.toFixed(2)} cr.`);
  assert.ok(heliosShips.every((ship) => Object.values(ship.cargo).every((quantity) => (quantity ?? 0) >= 0)));
  assert.ok(heliosShips.every((ship) => ship.status !== "docked"
    || Object.values(ship.cargo).every((quantity) => (quantity ?? 0) <= 0.0001)
    || !!ship.routeOrder), "Helios must not leave loaded docked cargo without a delivery route.");

  const beltline = elapsed.companies.find((company) => company.id === "beltline-materials")!;
  const beltlineSales = elapsed.marketTrades.filter((trade) =>
    trade.sellerCompanyId === beltline.id && trade.buyerCompanyId === "local-market"
      && trade.locationId !== beltline.homeLocationId
  );
  const beltlineShip = elapsed.ships.find((ship) => ship.id === "BM-001")!;
  const depot = elapsed.locations.find((location) => location.id === beltline.homeLocationId)!;
  const rawMetalOpening = state.locations.find((location) => location.id === beltline.homeLocationId)!.inventory["raw-metals"] ?? 0;
  const rawMetalStock = depot.inventory["raw-metals"] ?? 0;
  assert.ok(beltline.active, "Beltline should remain solvent while it waits for a viable market opportunity.");
  assert.ok(beltline.credits >= beltline.operatingReserveCredits);
  assert.equal(beltline.credits,
    openingCredits.get(beltline.id)! - beltline.dailyOperatingCostCredits * horizonDays,
    "Beltline incurs its daily overhead but does not pay for cargo it never dispatches.");
  assert.equal(beltlineSales.length, 0,
    "The seeded Beltline export routes do not cover fuel and operating costs at current local prices.");
  assert.ok(rawMetalStock > rawMetalOpening, "Beltline's physical extraction output remains in its depot stockpile.");
  assert.equal(beltlineShip.status, "docked");
  assert.equal(beltlineShip.routeOrder, undefined);
  assert.ok(Object.values(beltlineShip.cargo).every((quantity) => (quantity ?? 0) <= 0.0001),
    "Beltline must not load local stock onto an undirected ship.");

  // Verify that the AI's best available full-load raw-metal routes really are
  // below its configured margin; it must wait rather than dispatch at a loss.
  const design = getDesign(beltlineShip.designId);
  const quantityT = Math.min(getMarketAvailableStock(depot, "raw-metals"), design.capacityT, depot.logistics?.cargoHandlingLimitT ?? design.capacityT);
  assert.ok(quantityT >= design.slotSizeT);
  const purchase = quoteMarketPurchase(
    COMMODITIES.find((commodity) => commodity.id === "raw-metals")!.basePrice,
    getMarketAvailableStock(depot, "raw-metals"),
    getMarketSurplusTargetT(depot, "raw-metals"),
    quantityT
  );
  const fuelPrice = COMMODITIES.find((commodity) => commodity.id === "refined-fuels")!.basePrice;
  const viableRouteMargins: number[] = [];
  for (const destination of elapsed.locations) {
    if (destination.id === depot.id) continue;
    const delivery = quoteMarketDelivery(destination, "raw-metals", quantityT);
    if (delivery.acceptedT + 0.0001 < quantityT) continue;
    const outbound = calculateTravel({
      origin: depot, destination, design, departureHours: elapsed.simHours, cargoMassT: quantityT
    });
    if (!outbound.feasible || outbound.plan.plannedPropellantT > (beltlineShip.fuelT ?? 0) + 0.0001) continue;
    const returning = calculateTravel({
      origin: destination, destination: depot,
      design, departureHours: elapsed.simHours + outbound.plan.totalHours, cargoMassT: 0
    });
    if (!returning.feasible) continue;
    const journeyHours = outbound.plan.totalHours + returning.plan.totalHours;
    const fuelCost = (outbound.plan.plannedPropellantT + returning.plan.plannedPropellantT) * fuelPrice;
    const operatingCost = beltline.dailyOperatingCostCredits * journeyHours / 24;
    viableRouteMargins.push(delivery.revenue - purchase.totalCost - fuelCost - operatingCost);
  }
  assert.ok(viableRouteMargins.length > 0, "The scenario should contain at least one physically feasible export market.");
  assert.ok(viableRouteMargins.every((margin) => margin < beltline.minimumMarginCredits),
    "Beltline should not dispatch until at least one destination can meet its configured commercial margin.");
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
    essentialSupplySecurity: 100,
    infrastructureReadiness: 100,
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


test("legacy save migration keeps saved physical stocks, time and company accounts without colony money", () => {
  const legacySave = JSON.stringify({
    schemaVersion: 19, simHours: 48, credits: 12_345,
    locations: [
      { id: "earth-surface", inventory: { food: 125 }, population: 8_000_000_000 },
      { id: "luna-surface", inventory: { water: 18.5 }, population: 92,
        colony: { finances: { operatingFunds: 500000, committedFunds: 100000, availableCapital: 400000,
          annualOperatingCosts: 12000, expectedAnnualRevenue: 20000 }, foundingGrantReceived: true } }
    ],
    companies: [{ id: "helios-freight", credits: 7777 }]
  });
  const restored = deserializeGameState(legacySave);
  const earth = restored.locations.find((location) => location.id === "earth-surface")!;
  const luna = restored.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(restored.schemaVersion, 20);
  assert.equal(restored.bodyGeneratorConfigVersion, null);
  assert.equal(restored.simHours, 48);
  assert.equal(restored.credits, 12_345);
  assert.equal(earth.inventory.food, 125);
  assert.equal(luna.inventory.water, 18.5);
  assert.ok(luna.colony);
  assert.equal("finances" in luna.colony!, false);
  assert.equal("foundingGrantReceived" in luna.colony!, false);
  assert.equal(restored.contracts.length, 0);
  assert.equal(restored.peopleContracts.length, 0);
  assert.equal(restored.companies.find((company) => company.id === "helios-freight")!.credits, 7777);
  assert.equal("colonyProcurementOrders" in restored, false);
});
test("corrupt or structurally invalid saves fall back to a fresh playable scenario", () => {
  const corrupt = deserializeGameState("{not-json");
  const invalid = deserializeGameState(JSON.stringify({ schemaVersion: 7, credits: 1 }));
  assert.equal(corrupt.simHours, 0);
  assert.equal(invalid.simHours, 0);
  assert.equal(corrupt.contracts.length, 0);
  assert.equal(invalid.contracts.length, 0);
  assert.equal(corrupt.peopleContracts.length, 0);
  assert.equal(invalid.peopleContracts.length, 0);
});


function assertLongRunInvariants(state: GameState, year: number): void {
  assert.equal(state.simHours, 24 * 365 * year);
  assert.equal(state.contracts.length, 0, "new colonies do not publish colony-funded freight offers");
  assert.equal(state.peopleContracts.length, 0, "new colonies do not publish colony-funded passenger offers");
  assert.equal("colonyProcurementOrders" in state, false);
  for (const company of state.companies) {
    assert.ok(Number.isFinite(company.credits) && company.credits >= 0, company.name + " company credits remain finite and non-negative");
  }
  for (const location of state.locations) {
    for (const commodity of COMMODITIES) {
      const stock = location.inventory[commodity.id] ?? 0;
      const buckets = getStockBuckets(location, commodity.id);
      assert.ok(Number.isFinite(stock) && stock >= -0.001, location.name + " " + commodity.id + " inventory is finite and non-negative");
      assert.ok(Math.abs(buckets.physicalT - buckets.essentialReserveT - buckets.developmentCommittedT
        - buckets.marketReservedT - buckets.freightReservedT - buckets.surplusT) < 0.002);
    }
    for (const deposit of location.deposits) {
      assert.ok(Number.isFinite(deposit.remainingReserveT) && deposit.remainingReserveT >= -0.001);
      assert.ok(deposit.remainingReserveT <= deposit.initialReserveT + 0.001);
    }
    assert.ok(Number.isFinite(location.population) && location.population >= 0);
    if (location.colony?.populationGroups) {
      const groups = location.colony.populationGroups;
      const total = groups.residents + groups.contractWorkers + groups.rotationalWorkers + groups.dependants + groups.visitors;
      assert.ok(Math.abs(total - location.population) < 0.01, location.name + " population groups conserve people");
      assert.equal("finances" in location.colony, false);
    }
  }
  for (const ship of state.ships) {
    const design = getDesign(ship.designId);
    const cargoMass = Object.values(ship.cargo).reduce((total, quantity) => total + (quantity ?? 0), 0);
    assert.ok(Number.isFinite(cargoMass) && cargoMass >= -0.001);
    assert.ok(cargoMass <= design.capacityT + 0.001, ship.name + " does not exceed cargo capacity");
    assert.ok((ship.passengersOnboard ?? 0) >= 0 && (ship.passengersOnboard ?? 0) <= design.passengerCapacity);
  }
  for (const location of state.locations) {
    if (location.colony) {
      assert.ok(Number.isInteger(location.colony.cdl) && location.colony.cdl >= 0 && location.colony.cdl <= 5,
        location.name + " CDL remains in its configured class band");
      const indicators = location.colony.indicators;
      if (indicators) {
        for (const value of [
          indicators.populationAndCivic,
          indicators.productionReliability,
          indicators.essentialSupplySecurity,
          indicators.infrastructureReadiness,
          indicators.resilienceAndLogistics,
          indicators.administrationAndResearch
        ]) {
          assert.ok(Number.isFinite(value) && value >= 0 && value <= 100,
            location.name + " colony indicators remain bounded physical measures");
        }
      }
    }
    for (const capacity of location.productiveCapacities ?? []) {
      for (const output of Object.values(capacity.effectiveOutputPerDay)) {
        assert.ok(Number.isFinite(output ?? 0) && (output ?? 0) >= 0,
          location.name + " productive output remains finite and non-negative");
      }
    }
  }
  const tradeIds = new Set(state.marketTrades.map((trade) => trade.id));
  assert.equal(tradeIds.size, state.marketTrades.length, "market settlement identifiers remain unique over long runs");
  for (const trade of state.marketTrades) {
    assert.ok(Number.isFinite(trade.quantityT) && trade.quantityT > 0, "settled trade volume remains physical and positive");
    assert.ok(Number.isFinite(trade.totalValueCredits) && trade.totalValueCredits >= 0, "company settlement values remain finite and non-negative");
  }
}
test("one-year simulation preserves physical inventory, deposit, fleet and contract invariants", () => {
  const state = advanceHours(createInitialState(), 24 * 365);
  assertLongRunInvariants(state, 1);
});

test("Luna retains the 27 November 2081 food and water shortage with declining population when no carrier supplies it", () => {
  // Isolate the agreed no-delivery condition: no company dispatches goods to Luna.
  // The scenario starts at 1 January 2080; 696 days reaches 27 November 2081.
  const initial = createInitialState();
  for (const company of initial.companies) company.active = false;
  const state = advanceHours(initial, 24 * 696);
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const foodReserveTarget = (luna.consumptionPerDay.food ?? 0) * 7;
  const waterReserveTarget = (luna.consumptionPerDay.water ?? 0) * 7;

  assert.ok(luna.population < 120, `Luna's population should decline under sustained shortages (got ${luna.population})`);
  assert.ok(luna.inventory.food < foodReserveTarget,
    `Luna food should fall below seven days of current essential demand (stock ${luna.inventory.food}, target ${foodReserveTarget})`);
  assert.ok(luna.inventory.water < waterReserveTarget,
    `Luna water should fall below seven days of current essential demand (stock ${luna.inventory.water}, target ${waterReserveTarget})`);
});

test("five- and ten-year simulation checkpoints preserve physical development and commercial history", () => {
  const initial = createInitialState();
  const initialEarth = initial.locations.find((location) => location.id === "earth-surface")!;
  const initialEarthFood = initialEarth.inventory.food;
  const initialEarthWater = initialEarth.inventory.water;
  const initialBeltDeposit = initial.locations.find((location) => location.id === "belt-prospect-01")!.deposits
    .find((deposit) => deposit.id === "belt-prospect-01-deposit-01")!.remainingReserveT;
  let beltDepositAtYearFive = initialBeltDeposit;
  let tradesAtYearFive = 0;
  let state = initial;

  for (let year = 1; year <= 10; year += 1) {
    state = advanceHours(state, 24 * 365);
    if (year !== 5 && year !== 10) continue;

    assertLongRunInvariants(state, year);
    const earth = state.locations.find((location) => location.id === "earth-surface")!;
    const luna = state.locations.find((location) => location.id === "luna-surface")!;
    const belt = state.locations.find((location) => location.id === "belt-prospect-01")!;
    const beltDeposit = belt.deposits.find((deposit) => deposit.id === "belt-prospect-01-deposit-01")!;

    assert.notEqual(earth.inventory.food, initialEarthFood, "Earth food stock reflects tenable production/consumption and storage limits");
    assert.notEqual(earth.inventory.water, initialEarthWater, "Earth water stock reflects ongoing physical throughput");
    assert.ok(Number.isFinite(luna.population) && luna.population >= 0, "Luna population remains a physical population value");
    assert.ok(Number.isInteger(luna.colony!.cdl) && luna.colony!.cdl >= 0 && luna.colony!.cdl <= 5);
    assert.ok(state.marketTrades.length > 0, "commercial settlement history is recorded during the long run");
    assert.ok(beltDeposit.remainingReserveT < initialBeltDeposit,
      "finite asteroid extraction reduces the actual deposit reserve");

    if (year === 5) {
      beltDepositAtYearFive = beltDeposit.remainingReserveT;
      tradesAtYearFive = state.marketTrades.length;
    } else {
      assert.ok(beltDeposit.remainingReserveT <= beltDepositAtYearFive + 0.001,
        "finite deposit reserve cannot regenerate between the five- and ten-year checkpoints");
      assert.ok(state.marketTrades.length >= tradesAtYearFive,
        "completed commercial history is append-only across checkpoints");
      const beltline = state.companies.find((company) => company.id === "beltline-materials")!;
      assert.ok(Number.isFinite(beltline.credits) && beltline.credits >= 0);
      assert.ok((belt.inventory["raw-metals"] ?? 0) >= 0,
        "Beltline's physical raw-metal stock remains non-negative after ten years");
    }
  }
});


import { observeColony } from "../src/sim/colony-ai/observer";

test("colony observer is read-only and reports physical colony conditions", () => {
  const state = createInitialState();
  const before = serializeGameState(state);
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const observation = observeColony(state, luna.id);
  assert.ok(observation);
  assert.equal(observation!.locationId, luna.id);
  assert.equal(observation!.population, luna.population);
  assert.equal(observation!.cdl, luna.colony!.cdl);
  assert.equal(observation!.commodities.length, COMMODITIES.length);
  assert.equal("finances" in observation!, false);
  assert.equal("procurementOrders" in observation!, false);
  assert.equal(serializeGameState(state), before);
  assert.equal(observeColony(state, "mars"), null);
});
test("colony observer reports physical inbound cargo without a monetary procurement account", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const ship = state.ships[0];
  ship.status = "in_transit";
  ship.destinationId = luna.id;
  ship.journeyRemainingHours = 36;
  ship.cargo = { food: 8 };
  const observation = observeColony(state, luna.id)!;
  assert.deepEqual(observation.inboundShipments, [{
    shipId: ship.id, commodityId: "food", quantityT: 8, arrivalInHours: 36
  }]);
  assert.equal("finances" in observation, false);
  assert.equal("procurementOrders" in observation, false);
});
test("colony goal evaluation is deterministic and based on physical needs", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 2;
  luna.consumptionPerDay.food = 1;
  const before = serializeGameState(state);
  const observation = observeColony(state, luna.id)!;
  const first = evaluateColonyGoals(observation);
  assert.deepEqual(first, evaluateColonyGoals(observation));
  assert.equal(serializeGameState(state), before);
  assert.equal(first.locationId, luna.id);
  assert.equal(first.highestPriority, "survival");
  assert.ok(first.goals.some((goal) => goal.id === "survival-essential-food"));
  assert.ok(first.goals.every((goal) => !goal.id.includes("cash")));
});
test("colony goal evaluation preserves the MDD priority order regardless of utility weights", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 1;
  luna.consumptionPerDay.food = 1;
  luna.deposits[0].discovered = true;
  luna.deposits[0].remainingReserveT = 50;
  luna.deposits[0].baseAnnualExtractionT = 100;
  luna.colony!.indicators = {
    populationAndCivic: 95,
    productionReliability: 95,
    essentialSupplySecurity: 95,
    infrastructureReadiness: 95,
    resilienceAndLogistics: 95,
    administrationAndResearch: 95,
    updatedAtHours: state.simHours
  };
  const policy = {
    ...DEFAULT_COLONY_GOAL_POLICY,
    weights: {
      essentialSupply: 0.01,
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

test("growth goal is only a physical readiness review signal", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.colony!.indicators = {
    populationAndCivic: 95,
    productionReliability: 95,
    essentialSupplySecurity: 95,
    infrastructureReadiness: 95,
    resilienceAndLogistics: 95,
    administrationAndResearch: 95,
    updatedAtHours: state.simHours
  };
  const result = evaluateColonyGoals(observeColony(state, luna.id)!);
  const growth = result.goals.find((goal) => goal.kind === "growth-readiness");
  assert.ok(growth);
  assert.ok(growth!.reasons.some((reason) => reason.includes("no project materials")));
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

test("colony planner does not assume missing suppliers or transport", () => {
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
    requiredMaterialT: { machinery: 1, metals: 2 },
    constructionWorkerDaysRequired: 20
  };

  const staleInput = { ...initial, simHours: initial.simHours + 1 };
  const stale = executeColonyPlan(staleInput, luna.id, evaluation, planning, proposal);
  assert.equal(stale.status, "rejected");
  assert.equal(stale.state, staleInput);

  const beforeCredits = initial.credits;
  const beforeInventory = structuredClone(luna.inventory);
  const result = executeColonyPlan(initial, luna.id, evaluation, planning, proposal);
  assert.equal(result.status, "proposed");
  assert.equal(result.actionId, evaluation.primaryGoalId);
  assert.equal(result.projectId, proposal.id);
  const proposedLuna = result.state.locations.find((location) => location.id === luna.id)!;
  const project = proposedLuna.productiveCapacityProjects!.find((item) => item.id === proposal.id)!;
  assert.equal(project.status, "planning");
  assert.deepEqual(proposedLuna.inventory, beforeInventory, "project proposals do not consume or reserve stock");
  assert.equal(result.state.credits, beforeCredits);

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

test("legacy physical cargo and passenger deadlines migrate to authoritative ticks", () => {
  const initial = createInitialState();
  const legacy = JSON.parse(serializeGameState(initial)) as Record<string, any>;
  legacy.contracts = [{
    id: "LEGACY-CARGO", issuerName: "Legacy issuer", issuerLocationId: "earth-surface",
    originId: "earth-surface", destinationId: "luna-surface", commodityId: "food",
    quantityT: 2, createdAtHours: 0, pickupDeadlineHours: 100.125, deliveryDeadlineHours: 200.25,
    status: "available", rewardCredits: 900, escrowedCredits: 900
  }];
  legacy.peopleContracts = [{
    id: "LEGACY-PASSENGERS", issuerName: "Legacy issuer", issuerLocationId: "earth-surface",
    originId: "earth-surface", destinationId: "luna-surface", purpose: "passenger",
    passengerCount: 3, createdAtHours: 0, departureDeadlineHours: 50.125,
    arrivalDeadlineHours: 120.25, status: "available", rewardCredits: 200, escrowedCredits: 200
  }];
  const restored = deserializeGameState(JSON.stringify(legacy));
  const cargo = restored.contracts[0];
  const people = restored.peopleContracts[0];
  assert.equal(cargo.pickupDeadlineTick, Math.ceil(cargo.pickupDeadlineHours * 4 - 1e-9));
  assert.equal(cargo.deliveryDeadlineTick, Math.ceil(cargo.deliveryDeadlineHours * 4 - 1e-9));
  assert.equal(restored.nextCargoContractDeadlineTick, cargo.pickupDeadlineTick);
  assert.equal(people.departureDeadlineTick, Math.ceil(people.departureDeadlineHours * 4 - 1e-9));
  assert.equal(people.arrivalDeadlineTick, Math.ceil(people.arrivalDeadlineHours * 4 - 1e-9));
  assert.equal("rewardCredits" in cargo, false);
  assert.equal("escrowedCredits" in cargo, false);
  assert.equal("rewardCredits" in people, false);
  assert.equal("escrowedCredits" in people, false);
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
  assert.equal(migrated.schemaVersion, 20);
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
    essentialSupplySecurity: 100,
    infrastructureReadiness: 100,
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


function makeCapacityProjectInput(overrides: Partial<{
  id: string;
  requiredMaterialT: Partial<Record<CommodityId, number>>;
  constructionWorkerDaysRequired: number;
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
    requiredMaterialT: overrides.requiredMaterialT ?? { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: overrides.constructionWorkerDaysRequired ?? 10
  };
}

test("autonomous colony controller reserves, constructs and commissions a viable physical capacity project", () => {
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
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const requiredWorkforce = luna.productiveCapacities!.reduce((sum, capacity) => sum + capacity.workforceRequired, 0);
  luna.colony!.contractWorkers = requiredWorkforce + 4;
  luna.colony!.populationGroups!.contractWorkers = requiredWorkforce + 4;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "controller-approved-agriculture",
    requiredMaterialT: { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: 16
  }));
  const startingMachinery = luna.inventory.machinery;
  const startingMetals = luna.inventory.metals;

  const first = executeColonyProjectCycle(state, luna, 1);
  assert.equal(first.projectId, project.id);
  assert.equal(project.status, "constructing");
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
});

test("autonomous colony controller does not invest while an essential survival shortage outranks growth", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 0;
  luna.consumptionPerDay.food = 1;
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "controller-deferred-agriculture",
  }));
  const result = executeColonyProjectCycle(state, luna, 1);
  assert.equal(result.action, "waiting");
  assert.equal(project.status, "planning");
  assert.equal(luna.inventory.machinery, 10);
  assert.equal(luna.inventory.metals, 10);
});


test("daily colony review advances a physical controller project through the simulation engine", () => {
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
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const requiredWorkforce = luna.productiveCapacities!.reduce((sum, capacity) => sum + capacity.workforceRequired, 0);
  luna.colony!.contractWorkers = requiredWorkforce + 1;
  luna.colony!.populationGroups!.contractWorkers = requiredWorkforce + 1;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "daily-review-agriculture-project",
    requiredMaterialT: { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: 2
  }));

  const reviewed = advanceHours(state, 24);
  const reviewedLuna = reviewed.locations.find((location) => location.id === "luna-surface")!;
  const reviewedProject = reviewedLuna.productiveCapacityProjects!.find((item) => item.id === project.id)!;
  assert.equal(reviewedProject.status, "constructing");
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
    essentialSupplySecurity: 100,
    infrastructureReadiness: 100,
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

test("daily colony review does not create unassigned growth capacity", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  for (const commodity of COMMODITIES) luna.inventory[commodity.id] = 100000;
  const beforeCapacity = luna.productiveCapacities!.length;
  const beforeProjects = luna.productiveCapacityProjects?.length ?? 0;
  const next = advanceHours(state, 24);
  const reviewed = next.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(reviewed.productiveCapacities!.length, beforeCapacity);
  assert.equal(reviewed.productiveCapacityProjects?.length ?? 0, beforeProjects);
});
test("colony expansion demand follows the controller's strict physical priority", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 0;
  luna.targetStock.food = 100;
  luna.consumptionPerDay.food = 0;
  luna.marketCapacity.food = 1000;
  luna.colony!.cdl = 5;
  refreshMarketNeedProfiles(luna, state.simTick);
  assert.equal(luna.marketNeeds.food!.expansionDemandT, 0);
  luna.colony!.controllerState = {
    lastReviewedAtTick: state.simTick, lastReviewedAtHours: state.simHours,
    overallStatus: "stable", highestPriority: "growth",
    primaryGoalId: "growth-capability-review", goals: [], plans: []
  };
  refreshMarketNeedProfiles(luna, state.simTick);
  assert.equal(luna.marketNeeds.food!.expansionDemandT, 12);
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
