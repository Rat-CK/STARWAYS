import test from "node:test";
import assert from "node:assert/strict";
import { allocateConcurrentDeliveries, quoteMarketPurchase } from "../src/sim/markets";
import { buildColonyCargoList, buildEarthCargoList, getStockpileNeed, getWeeklyFlow } from "../src/sim/earthCargoList";
import { buildPlanetPanelData } from "../src/sim/planetPanel";
import { COMMODITIES, createInitialState } from "../src/sim/seed";
import { acceptPeopleContract, acceptFoundingOpportunity, advanceHours, advanceMinutes, boardPeopleContract, getDesign, getHomeWorldLocation, getPlanetaryCeiling, launchShip, loadCargo, offerPeopleFromHomeWorld, placeMarketOrder, postFoundingOpportunity, quoteMarketDelivery, sellCargoToMarket, tryCompleteFounding, unloadFoundingCargo } from "../src/sim/engine";
import { assertWorldCatalogueValid, getWorldProfile, validateWorldProfile } from "../src/sim/worlds";
import { BODY_ARCHETYPES, assertBodyArchetypeCatalogueValid, getBodyArchetype, getDevelopmentParameters, getPopulationCeiling, getPopulationCeilingEntry, getPopulationCeilingForProfile, isCapabilityEligible, selectSeededBodyArchetype, validateBodyArchetypeAssignment } from "../src/sim/bodyArchetypes";
import { applyFundedDevelopmentWork, calculateDevelopmentGates, calculateLocationDevelopmentGates, getRealisedDevelopmentPotentialUnits, installCommittedMachinery, installDeliveredRobotics } from "../src/sim/development";
import { createProductiveCapacityProject } from "../src/sim/productiveCapacityProjects";
import { assertCelestialCatalogueValid, CELESTIAL_BODIES, getCelestialBody, getEconomicLocationsForBody } from "../src/sim/celestialBodies";
import { centerMapOnPoint, MAX_MAP_ZOOM, MIN_MAP_ZOOM, zoomMapAtPoint } from "../src/components/mapNavigation";
import { applyOvercrowdingDemand, calculateColonyIndicators, developmentBirthFactor, getDevelopmentPercent, refreshPopulationDemand, updateColonyPopulation } from "../src/sim/colonies";
import { getPopulationProductionPerDay, getPopulationProductionPerPersonPerDay, getMedicineFactoryProductionPerDay, getMedicineDevelopmentNeedFactor, isConsumerGoodsSecure, isHardEssentialsSecure, isMedicineSecure, makeHomeWorldColony, makeHomeWorldDevelopment, refreshPopulationProduction, MEDICINE_SHORT_BIRTH_FACTOR, MEDICINE_SHORT_DEATH_FACTOR, POPULATION_CONSUMPTION_PER_PERSON_PER_DAY, POPULATION_PRODUCTION_COMMODITIES } from "../src/sim/populationProduction";
import { getDepositAvailabilityPercent, getDepositCeilingBonus, getDepositDisplay, getDepositExtractionRatePerDay, getDepositReserveForBody, getDepositRichness, getEffectivePlanetaryCeiling, getExtractionDevelopmentFactor, getLocationDepositDisplay, getOrganicMaterialsAvailabilityPercent, canProduceMedicine, isRenewableCommodity, getRoboticsProductionMultiplier, scaleDepositReserve } from "../src/sim/resourceGeneration";
import { computeSurplusPeopleNeed, hasEssentialSurplus, MAX_PEOPLE_PER_CONTRACT, SURPLUS_DAYS_REQUIRED } from "../src/sim/surplusPeople";
import { decayGoods, getPopulationCap, getSupportablePopulation } from "../src/sim/populationSupport";
import { DEFAULT_COLONY_INDICATOR_POLICY } from "../src/sim/indicatorPolicy";
import { processProductiveCapacityTick } from "../src/sim/capacityProduction";
import { WORLD_PROFILES } from "../src/sim/worlds";
import { deserializeGameState, serializeGameState } from "../src/sim/persistence";
import { consumeLocalDemandStock, getMarketAvailableStock, getMarketSurplusTargetT, getStockBuckets, reserveDevelopmentStock, reserveLocalStock, releaseLocalStock } from "../src/sim/inventory";
import { transferCommodity } from "../src/sim/transactions";
import { refreshMarketNeedProfiles } from "../src/sim/procurement";
import { marketHistoryKey, recordMarketPricePoint } from "../src/sim/marketHistory";
import { findCrossCompanyMatches } from "../src/sim/marketOrderMatching";
import { calculateTravel } from "../src/sim/travel";
import type { ColonyIndicators, GameState, Location, WorldProfile } from "../src/sim/types";
import { durationHoursToTicks, getRenderInterpolationHours, SIM_TICKS_PER_DAY, SIM_TICKS_PER_SIX_HOURS, SIM_TICKS_PER_WEEK, SIM_TICKS_PER_30_DAYS } from "../src/sim/time";
import { settleCompanyLoss, settleCompanySale, settleCompanyTrade, TRADE_TAX_RATE, tradeTaxCredits } from "../src/sim/companySettlement";
import { advanceColonyStages, canFoundWorld, computeFoundingStarter, computeFoundingSupplyDays, estimateFoundingTravelDays, FOUNDING_PLAYER_FIRST_SHARE, FOUNDING_STARTER_RAW_METALS_T, listColonyStageIds, registerColonyStage, unregisterColonyStage } from "../src/sim/colonyFounding";
import { advanceDevelopment, advanceDevelopmentAndTerraforming, advanceOrganicMaterialsGeneration, advanceRobotics, advanceRoboticsFromConsumerGoods, advanceTerraforming, allowedTerraformingStages, applyTerraformingClassRise, computeDevelopmentPercent, getDevelopmentPopulationNeedPersons, getMaxMachineryT, getTerraformingCeilingForProfile, getTerraformingEffectiveEnvironmentalClass, getTerraformingFoodWaterMultiplier, getTerraformingMedicineMultiplier, getTerraformingNeedFactor, ORGANIC_GENERATION_MAX_PERCENT, registerDevelopmentTerraformingStages, unregisterDevelopmentTerraformingStages } from "../src/sim/developmentTerraforming";
import { createDeposit } from "../src/sim/economy";
import { fundSubsidyRequest, getSubsidyRequest, postSubsidyRequests, refreshSubsidyRequests } from "../src/sim/subsidies";
import { advanceProjectCycle } from "../src/sim/projectCycle";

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

test("step 12 save migration: a schema 21 save in cargo units loads as schema 25 in plain units, and a schema 20 save loads unchanged", () => {
  const fresh = createInitialState();
  const raw = JSON.parse(serializeGameState(fresh)) as Record<string, unknown>;
  // Pretend this save was written before the simplification, in cargo units.
  raw.schemaVersion = 21;
  const divideMap = (record: Record<string, unknown>, key: string) => {
    const map = record[key] as Record<string, number> | undefined;
    if (!map || typeof map !== "object") return;
    for (const id of Object.keys(map)) map[id] = map[id] / 4000;
  };
  const divideField = (record: Record<string, unknown>, key: string) => {
    if (typeof record[key] === "number") record[key] = (record[key] as number) / 4000;
  };
  for (const location of raw.locations as Array<Record<string, unknown>>) {
    for (const key of ["inventory", "targetStock", "marketCapacity", "productionPerDay", "consumptionPerDay", "consumptionPerPersonPerDay"]) divideMap(location, key);
    for (const profile of Object.values(location.marketNeeds as Record<string, Record<string, unknown>>)) {
      for (const key of ["emergencyDemandT", "expansionDemandT", "operationalDemandT", "reserveTargetT", "storageCapacityT"]) divideField(profile, key);
    }
    for (const deposit of location.deposits as Array<Record<string, unknown>>) {
      for (const key of ["remainingReserveT", "initialReserveT", "baseAnnualExtractionT"]) divideField(deposit, key);
    }
    for (const capacity of (location.productiveCapacities as Array<Record<string, unknown>> | undefined) ?? []) {
      for (const key of ["baseOutputPerDay", "effectiveOutputPerDay", "inputPerDay"]) divideMap(capacity, key);
    }
    if (location.development) divideField(location.development as Record<string, unknown>, "installedMachineryT");
  }
  for (const ship of raw.ships as Array<Record<string, unknown>>) {
    divideMap(ship, "cargo");
    divideField(ship, "fuelT");
  }
  divideMap(raw, "shipyardMaterials");
  // One market order, one trade, one price history point and one founding
  // opportunity, all in cargo units, with prices in credits per cargo unit,
  // so the price direction is checked too.
  raw.marketOrders = [{
    id: "MKT-STEP12", locationId: "earth-surface", ownerCompanyId: "player", side: "sell",
    commodityId: "food", quantityT: 0.0045, remainingT: 0.0045, limitPriceCreditsPerT: 3680000,
    createdAtHours: 0, expiresAtHours: 168, status: "open", escrowedFundsCredits: 0
  }];
  raw.marketTrades = [{
    id: "T-STEP12", simHours: 0, locationId: "earth-surface", commodityId: "food",
    buyerCompanyId: "player", sellerCompanyId: "helios-freight",
    quantityT: 0.0045, priceCreditsPerT: 3680000, totalValueCredits: 16560
  }];
  raw.marketPriceHistory = {
    [marketHistoryKey("earth-surface", "food")]: [{
      simHours: 0, stockT: 0.6095, referencePrice: 3680000, marginalBuyPrice: 3680000, marginalSellPrice: 3680000
    }]
  };
  raw.foundingOpportunities = [{
    id: "FOUND-STEP12", worldProfileId: "mars",
    starterEssentialsT: { food: 0.00134, water: 0.00134, medicine: 0.000022 },
    starterMachineryT: 0.0005, starterHabitationPartsT: 0.0005, starterRawMetalsT: 0.005
  }];

  const loaded = deserializeGameState(JSON.stringify(raw));
  assert.equal(loaded.schemaVersion, 25, "a migrated save reads as schema 25");
  const earth = loaded.locations.find((location) => location.id === "earth-surface")!;
  const luna = loaded.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(earth.inventory.food, 195811, "Earth food 48.95275 cargo units loads as 195,811 plain units, the step 14 seed stock");
  assert.equal(luna.inventory.food, 21.31, "Luna food 0.0053275 cargo units loads as 21.31 plain units");
  assert.equal(earth.deposits[0].remainingReserveT, 612106, "Earth raw reserve 153.0265 cargo units loads as 612,106 plain units");
  assert.equal(earth.deposits[0].baseAnnualExtractionT, 9855, "Earth raw extraction 2.46375 cargo units a year loads as 9,855 plain units a year");
  const ship = loaded.ships.find((item) => item.id === "SW-001")!;
  assert.equal(ship.fuelT, 12, "ship fuel 0.003 cargo units loads as 12 plain units");
  assert.equal(loaded.shipyardMaterials.metals, 260, "shipyard metals 0.065 cargo units load as 260 plain units");
  assert.equal(loaded.shipyardStock["small-solar"], 12, "shipyard stock is a count of ships, not a mass, so it is not scaled");
  const order = loaded.marketOrders.find((item) => item.id === "MKT-STEP12")!;
  assert.equal(order.quantityT, 18, "an order for 0.0045 cargo units loads as 18 plain units");
  assert.equal(order.limitPriceCreditsPerT, 920, "a price of 3,680,000 credits per cargo unit loads as 920 credits per plain unit");
  const trade = loaded.marketTrades.find((item) => item.id === "T-STEP12")!;
  assert.equal(trade.quantityT, 18, "a trade of 0.0045 cargo units loads as 18 plain units");
  assert.equal(trade.priceCreditsPerT, 920, "a trade price of 3,680,000 credits per cargo unit loads as 920 credits per plain unit");
  assert.equal(trade.totalValueCredits, 16560, "the credit total of a trade is unchanged by the unit move");
  const point = loaded.marketPriceHistory[marketHistoryKey("earth-surface", "food")][0];
  assert.equal(point.stockT, 2438, "a price history stock of 0.6095 cargo units loads as 2,438 plain units");
  assert.equal(point.referencePrice, 920, "a price history price of 3,680,000 credits per cargo unit loads as 920 credits per plain unit");
  const opportunity = loaded.foundingOpportunities.find((item) => item.id === "FOUND-STEP12")!;
  assert.equal(opportunity.starterEssentialsT.food, 5.36, "founding food 0.00134 cargo units loads as 5.36 plain units");
  assert.equal(opportunity.starterRawMetalsT, 20, "founding raw metals 0.005 cargo units load as 20 plain units");

  // A schema 20 save already holds plain units, the old tonnes, so it
  // loads unchanged.
  const old = JSON.parse(serializeGameState(fresh)) as Record<string, unknown>;
  old.schemaVersion = 20;
  const loadedOld = deserializeGameState(JSON.stringify(old));
  assert.equal(loadedOld.schemaVersion, 25, "an old save reads as schema 25");
  assert.equal(loadedOld.locations.find((location) => location.id === "earth-surface")!.inventory.food, 195811,
    "a schema 20 food stock in plain units loads as the same amount, the step 14 seed stock");
  assert.equal(loadedOld.locations.find((location) => location.id === "luna-surface")!.inventory.food, 21.31,
    "a schema 20 Luna food stock loads as the same amount");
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
  assert.equal(migrated.schemaVersion, 25);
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
  // Step 16: this bare market wants no food reserve, so the local market
  // does not value food above the AI ask. With Earth's 150,000 target,
  // the six-hour economy rebuilds a huge shortage and the local market
  // values food at the 1,702 ceiling, which is above the new 1,170 ask
  // and buys the order itself. Zeroing the target keeps the order open
  // so the reservation and expiry behaviour can be checked.
  earth.targetStock.food = 0;
  // This test isolates a bare market location, not a living colony, so the
  // Earth colony is removed here. Otherwise population production would
  // restore Earth food production and consumption every six hours.
  // Step 9: the Earth medicine factories are removed too, for the same
  // reason, or they would eat the 1.5 units of food as their recipe input
  // and leave nothing for the AI to sell.
  earth.colony = undefined;
  earth.productiveCapacities = (earth.productiveCapacities ?? []).filter(
    (capacity) => capacity.capability !== "medicine");
  earth.marketNeeds.food = { emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0, reserveTargetT: 0, storageCapacityT: 10 };
  initial.companies.filter((company) => company.id !== helios.id).forEach((company) => { company.active = false; });
  const reviewed = advanceHours(initial, 24);
  const ask = reviewed.marketOrders.find((order) => order.ownerCompanyId === helios.id && order.side === "sell" && order.commodityId === "food")!;
  assert.ok(ask, "AI sellers use the same market order book");
  assert.equal(ask.quantityT, 1);
  const reviewedEarth = reviewed.locations.find((item) => item.id === earth.id)!;
  assert.equal(reviewedEarth.inventory.food, 1.4985, "placing an order does not move goods out of the planetary stockpile; goods decay 0.1 percent per day, so 1.5 units becomes 1.4985 units after one day");
  assert.equal(reviewedEarth.stockAllocations?.food?.marketReservedT, 1);
  ask.expiresAtHours = reviewed.simHours + 6;
  ask.expiresAtTick = reviewed.simTick + durationHoursToTicks(6);
  reviewed.nextMarketOrderExpiryTick = ask.expiresAtTick;
  const expired = advanceHours(reviewed, 6);
  const expiredEarth = expired.locations.find((item) => item.id === earth.id)!;
  assert.equal(expiredEarth.inventory.food, 1.4985, "goods decay only once per day, so no further decay in the next six hours");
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
  // Step 16: this bare market wants no food reserve, so the local market
  // does not value food above the AI ask. With Earth's 150,000 target,
  // the six-hour economy rebuilds a huge shortage and the local market
  // values food at the 1,702 ceiling, which is above the new 1,170 ask
  // and buys the order itself. Zeroing the target keeps the order open
  // so the player can cross it.
  earth.targetStock.food = 0;
  // This test isolates a bare market location, not a living colony, so the
  // Earth colony is removed here. Otherwise population production would
  // restore Earth food production and consumption every six hours.
  // Step 9: the Earth medicine factories are removed too, for the same
  // reason, or they would eat the 1.5 units of food as their recipe input
  // and leave nothing for the AI to sell.
  earth.colony = undefined;
  earth.productiveCapacities = (earth.productiveCapacities ?? []).filter(
    (capacity) => capacity.capability !== "medicine");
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
  assert.equal(crossed.locations.find((item) => item.id === earth.id)!.inventory.food, 0.4985, "goods decay 0.1 percent per day, so 1.5 units becomes 1.4985 units, less 1 unit sold");
});

test("Beltline sells mined raw metals only when a player physically collects them", () => {
  const initial = createInitialState();
  const beltline = initial.companies.find((company) => company.id === "beltline-materials")!;
  const helios = initial.companies.find((company) => company.id === "helios-freight")!;
  helios.active = false;
  beltline.preferredCommodities = ["raw-metals"];
  const depot = initial.locations.find((item) => item.id === beltline.homeLocationId)!;
  // Step 16: the depot holds 30 units of raw metals, above its 21 unit
  // target and below its 48 unit capacity, so the local market does not
  // value raw metals above Beltline's new 900 ask. At the seed stock of
  // 7.2, below target, the local market values it at up to 1,202 and
  // buys the order itself. A fuller depot keeps the ask open so the
  // player can collect it.
  depot.inventory["raw-metals"] = 30;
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
    "the order fill transfers exactly one unit from the post-production stockpile");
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
  assert.equal(earth.archetypeId, "planet");
  assert.equal(earth.bodyClass, 10);
  assert.equal(earth.populationSizeClass, 5);
  assert.equal(earth.intrinsicEnvironmentalClass, 5);
  assert.equal(mars.archetypeId, "planet");
  assert.equal(mars.bodyClass, 8);
  assert.equal(mars.populationSizeClass, 4);
  assert.equal(mars.intrinsicEnvironmentalClass, 3);
  assert.equal(luna.archetypeId, "moon");
  assert.equal(luna.populationSizeClass, 2);
  assert.equal(luna.bodyClass, undefined, "Luna's exact body class remains an explicit open scenario assignment");

  for (const asteroid of WORLD_PROFILES.filter((world) => world.id.startsWith("belt-prospect"))) {
    assert.equal(asteroid.archetypeId, "asteroid");
    assert.equal(asteroid.bodyClass, undefined, "asteroid class assignments remain open rather than guessed");
  }
  assert.deepEqual(validateBodyArchetypeAssignment(earth), []);
  assert.deepEqual(validateBodyArchetypeAssignment(luna), []);
});

test("population ceiling table reads from body archetype and size class, not planet name", () => {
  assert.doesNotThrow(() => assertBodyArchetypeCatalogueValid());
  assert.doesNotThrow(() => assertWorldCatalogueValid());

  // Earth, Mars and Luna, read through their profiles, not their names.
  const earth = WORLD_PROFILES.find((world) => world.id === "earth")!;
  const mars = WORLD_PROFILES.find((world) => world.id === "mars")!;
  const luna = WORLD_PROFILES.find((world) => world.id === "luna-surface")!;
  assert.equal(getPopulationCeilingForProfile(earth), 12500000000);
  assert.equal(getPopulationCeilingForProfile(mars), 2250000000);
  assert.equal(getPopulationCeilingForProfile(luna), 43000000);
  // Size is the population limit, environmental class is habitability.
  // Mars keeps environmental class 3, and Earth keeps class 5, even though
  // their population size classes are 4 and 5.
  assert.equal(mars.intrinsicEnvironmentalClass, 3);
  assert.equal(earth.intrinsicEnvironmentalClass, 5);
  assert.equal(mars.bodyClass, 8);
  assert.equal(earth.bodyClass, 10);

  // Direct table lookup, by archetype and size class only.
  assert.equal(getPopulationCeiling("planet", 5), 12500000000);
  assert.equal(getPopulationCeiling("planet", 4), 2250000000);
  assert.equal(getPopulationCeiling("planet", 3), 800000000);
  assert.equal(getPopulationCeiling("planet", 2), 520000000);
  assert.equal(getPopulationCeiling("moon", 2), 43000000);
  assert.equal(getPopulationCeiling("moon", 1), 20000000);
  assert.equal(getPopulationCeiling("moon", 0), 1500000);
  assert.equal(getPopulationCeiling("planetoid", 3), 420000000);
  assert.equal(getPopulationCeiling("planetoid", 0), 25500000);
  assert.equal(getPopulationCeiling("asteroid", 2), 1200);
  assert.equal(getPopulationCeiling("asteroid", 1), 0);
  assert.equal(getPopulationCeiling("asteroid", 0), 0);
  assert.equal(getPopulationCeiling("gas-giant", 0), 0);
  assert.equal(getPopulationCeiling("asteroid-ring", 0), 0);

  // Rotational and orbital capacity live in the entry, not in the permanent number.
  assert.equal(getPopulationCeilingEntry("asteroid", 2).rotationalPersons, 500);
  assert.equal(getPopulationCeilingEntry("gas-giant", 0).orbitalHabitatPersons, 1000000);
  assert.equal(getPopulationCeilingEntry("gas-giant", 1).orbitalHabitatPersons, 1000000);

  // A new world, invented here with no name lookup, reads its ceiling from
  // type and size only. Changing its name must not change its ceiling.
  const newWorld = { ...mars, id: "test-world", name: "Test World" };
  assert.equal(getPopulationCeilingForProfile(newWorld), 2250000000);
  const renamedWorld = { ...newWorld, id: "another-world", name: "Another World" };
  assert.equal(getPopulationCeilingForProfile(renamedWorld), 2250000000);

  // A profile with no population size class has no ceiling to read.
  const beltProspect = WORLD_PROFILES.find((world) => world.id === "belt-prospect-01")!;
  assert.equal(beltProspect.populationSizeClass, undefined);
  assert.throws(() => getPopulationCeilingForProfile(beltProspect), /no population size class/);

  // Missing rows are loud, not a silent 0. These rows were not invented
  // in Callum's agreed table: planetoid size 4 and 5, planet size 0 and 1.
  assert.throws(() => getPopulationCeiling("planetoid", 4), /No population ceiling for planetoid size class 4/);
  assert.throws(() => getPopulationCeiling("planetoid", 5), /No population ceiling for planetoid size class 5/);
  assert.throws(() => getPopulationCeiling("planet", 0), /No population ceiling for planet size class 0/);
  assert.throws(() => getPopulationCeiling("planet", 1), /No population ceiling for planet size class 1/);
  assert.throws(() => getPopulationCeiling("asteroid-ring", 1), /No population ceiling for asteroid-ring size class 1/);
  assert.throws(() => getPopulationCeiling("unknown-archetype" as never, 2), /Unknown body archetype/);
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
  assert.equal(critical.averagePrice, 170, "10% stock coverage attracts a smooth scarcity multiplier near 1.7");
  assert.equal(tight.averagePrice, 113, "70% stock coverage attracts a smooth multiplier near 1.13");
  assert.equal(balancedBasePrice.averagePrice, 339, "changing the good's Base Price Unit scales the local bid");
  assert.ok(critical.averagePrice > tight.averagePrice);
});

test("smooth Earth metals price moves a little with every 18 units trade", () => {
  const basePrice = 1850;
  const targetT = 1450;
  const stockT = 1087;
  const firstPurchase = quoteMarketPurchase(basePrice, stockT, targetT, 18);
  const secondPurchase = quoteMarketPurchase(basePrice, stockT - 18, targetT, 18);

  assert.equal(firstPurchase.purchasedT, 18);
  assert.equal(secondPurchase.purchasedT, 18);
  assert.ok(Math.abs(firstPurchase.averagePrice - 2128) < 200, "first Earth metals quote stays near the old 2128 price");
  assert.ok(Math.abs(secondPurchase.averagePrice - 2128) < 200, "second Earth metals quote stays near the old 2128 price");
  assert.ok(secondPurchase.averagePrice > firstPurchase.averagePrice, "buying 18 units makes the next 18 units a little more expensive");
  assert.ok(secondPurchase.averagePrice - firstPurchase.averagePrice < 50, "one ship load moves the price a little, not a lot");

  const deliver = (currentStockT: number) => allocateConcurrentDeliveries({
    basePrice,
    currentStockT,
    capacityT: 3272.5,
    reserveTargetT: targetT,
    needs: { emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0 },
    offers: [{ offerId: "ship1", quantityT: 18 }]
  })[0];
  const firstDelivery = deliver(stockT);
  const secondDelivery = deliver(stockT + 18);

  assert.equal(firstDelivery.acceptedT, 18);
  assert.equal(secondDelivery.acceptedT, 18);
  assert.ok(secondDelivery.averagePrice < firstDelivery.averagePrice, "delivering 18 units makes the next 18 units a little cheaper");
  assert.ok(firstDelivery.averagePrice - secondDelivery.averagePrice < 50, "one delivery moves the price a little, not a lot");

  const fullDelivery = deliver(3272.5);
  assert.equal(fullDelivery.acceptedT, 0);
  assert.equal(fullDelivery.rejectedT, 18);
  assert.equal(fullDelivery.revenue, 0);
  assert.equal(fullDelivery.averagePrice, 0, "a rejected delivery creates no credits and moves no goods");
});

test("Earth cargo list shows surplus and a 0.00 delivery price for abundant goods", () => {
  const state = createInitialState();
  const earth = state.locations.find((item) => item.id === "earth-surface")!;
  const day30 = structuredClone(earth);
  // Step 14: the full storage probe uses the new Earth food capacity,
  // 262,500 units, target 150,000, so a full store is a surplus of
  // 112,500 units, not the old 3,272.5 against 1,870.
  day30.inventory.food = 262500;
  day30.inventory.metals = 1087;
  // Day 30 needs after the daily refresh: no emergency, expansion or
  // operational demand is left for food or metals, so both price from the
  // reserve tier, as in the audit probe.
  for (const id of ["food", "metals"] as const) {
    day30.marketNeeds[id] = {
      emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0,
      reserveTargetT: day30.targetStock[id], storageCapacityT: day30.marketCapacity[id]
    };
  }
  const rows = buildEarthCargoList(day30);
  const rowFor = (id: string) => rows.find((row) => row.commodityId === id)!;

  assert.equal(rows.length, COMMODITIES.length, "the list covers every traded commodity");
  const food = rowFor("food");
  assert.equal(food.stockT, 262500);
  assert.equal(food.targetT, 150000);
  assert.equal(food.surplusDeficitT, 112500, "Earth food is in surplus at full storage");
  assert.equal(food.status, "surplus");
  assert.equal(food.deliveryPrice, 0, "abundant Earth food pays nothing for delivery");
  const metals = rowFor("metals");
  assert.equal(metals.stockT, 1087);
  assert.equal(metals.targetT, 1450);
  assert.equal(metals.surplusDeficitT, -363, "Earth metals are in deficit at day 30");
  assert.equal(metals.status, "deficit");
  assert.ok(metals.deliveryPrice > 0, "needed Earth metals pay a real delivery price");
  assert.ok(Math.abs(metals.deliveryPrice - 2043) <= 2, "Earth metals delivery price stays near the smooth price");

  const beforeFood = day30.inventory.food;
  buildEarthCargoList(day30);
  assert.equal(day30.inventory.food, beforeFood, "building the list moves no goods");
  const fullFoodDelivery = allocateConcurrentDeliveries({
    basePrice: 920,
    currentStockT: day30.inventory.food,
    capacityT: 262500,
    reserveTargetT: 150000,
    needs: day30.marketNeeds.food,
    offers: [{ offerId: "ship1", quantityT: 18 }]
  })[0];
  assert.equal(fullFoodDelivery.acceptedT, 0);
  assert.equal(fullFoodDelivery.revenue, 0);
  assert.equal(fullFoodDelivery.averagePrice, 0, "a 0 price delivery creates no credits and moves no goods");

  const seedRows = buildEarthCargoList(earth);
  const seedFood = seedRows.find((row) => row.commodityId === "food")!;
  const seedRawMetals = seedRows.find((row) => row.commodityId === "raw-metals")!;
  assert.equal(seedFood.deliveryPrice, 0, "seed Earth food is above target, so delivery pays 0");
  assert.ok(seedRawMetals.deliveryPrice > 0, "seed Earth raw metals are below target, so delivery pays the market price");
});

test("step 13 cargo list split: every colony shows stockpile need and weekly flow, a ship fills the stockpile not the burn", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const lunaRows = buildColonyCargoList(luna);
  const lunaFood = lunaRows.find((row) => row.commodityId === "food")!;
  assert.equal(lunaFood.stockT, 21.31, "seed Luna food stock is 21.31 units");
  assert.equal(lunaFood.targetT, 42, "seed Luna food target is 42 units");
  assert.ok(Math.abs(lunaFood.needT - 20.69) < 0.001, "Luna food need is target minus stock, 20.69 units");
  assert.ok(Math.abs(lunaFood.surplusDeficitT + 20.69) < 0.001, "Luna food is in deficit by 20.69 units");
  assert.equal(lunaFood.status, "deficit");
  assert.ok(lunaFood.weeklyFlowT < 0, "Luna food flows negative, it drains and needs imports");
  assert.ok(Math.abs(lunaFood.weeklyFlowT) < 1, "Luna weekly burn is under 1 unit, far smaller than its 20.69 unit need");
  assert.ok(Math.abs(getStockpileNeed(luna, "food") - 20.69) < 0.001, "stockpile need helper matches the row");
  assert.equal(getWeeklyFlow(luna, "food"), lunaFood.weeklyFlowT, "weekly flow helper matches the row");
  assert.ok(lunaFood.deliveryPrice > 0, "Luna is not a home world, so its food pays the market price, not 0");

  // An ITC-like Mars: 520,018 people, no food in stock, a 42 unit stockpile
  // target, production about 0 and consumption about 0.17 units a week.
  // The need is the stockpile, 42, not the weekly burn, 0.17.
  const mars = structuredClone(luna);
  mars.id = "mars-surface";
  mars.name = "Mars";
  mars.homeWorld = false;
  mars.population = 520018;
  mars.inventory.food = 0;
  mars.targetStock.food = 42;
  mars.productionPerDay.food = 0;
  mars.consumptionPerDay.food = 0.17 / 7;
  const marsRows = buildColonyCargoList(mars);
  const marsFood = marsRows.find((row) => row.commodityId === "food")!;
  assert.equal(marsFood.needT, 42, "Mars food need is its 42 unit stockpile target");
  assert.ok(Math.abs(marsFood.weeklyFlowT + 0.17) < 0.001, "Mars food weekly flow is about minus 0.17 units a week");
  assert.ok(marsFood.needT > 200 * Math.abs(marsFood.weeklyFlowT), "the stockpile need is hundreds of times the weekly burn");
  const heavyShipLoad = 18;
  const twentyUnitShipLoad = 20;
  assert.ok(2 * heavyShipLoad < marsFood.needT, "two heavy ships, 36 units, do not fill a 42 unit need");
  assert.ok(3 * heavyShipLoad >= marsFood.needT, "three heavy ships, 54 units, fill a 42 unit need");
  assert.equal(Math.ceil(marsFood.needT / twentyUnitShipLoad), 3, "a 20 unit ship takes 3 loads to fill a 42 unit need");

  // The Earth list is the same list with the abundant rule, unchanged.
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const earthRows = buildEarthCargoList(earth);
  const earthFood = earthRows.find((row) => row.commodityId === "food")!;
  assert.equal(earthFood.deliveryPrice, 0, "seed Earth food is above target, so delivery pays 0");
  assert.equal(earthFood.needT, 0, "Earth food is above target, so its stockpile need is 0");
});

test("UI stage 1 planet panel: Luna and Earth show the same numbers as the sim, with the full cargo table", () => {
  const state = createInitialState();
  const lunaProfile = getWorldProfile(state.worlds, "luna-surface");
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const lunaPanel = buildPlanetPanelData(luna, lunaProfile);
  assert.equal(lunaPanel.population, 1250000, "seed Luna has 1,250,000 people");
  assert.equal(lunaPanel.residentsLine, "1,250,000 residents live here");
  assert.equal(lunaPanel.developmentPercent, 13.113, "seed Luna development is 13.113 percent");
  assert.equal(lunaPanel.machineryInstalled, 1263, "seed Luna has 1,263 machinery installed");
  assert.equal(lunaPanel.machineryCap, 2800, "Luna size class 2 machinery cap is 2,800");
  assert.equal(lunaPanel.roboticsInstalled, 0, "seed Luna has no robotics installed");
  assert.equal(lunaPanel.roboticsCap, 1000, "robotics cap is 1,000 units");
  assert.equal(lunaPanel.habitabilityPercent, 40, "Luna environmental class 2 is 40 percent habitability");
  assert.equal(lunaPanel.populationSizeClass, 2, "Luna is population size class 2");
  assert.equal(lunaPanel.cargoRows.length, 16, "the cargo table shows all 16 commodities");
  const lunaFood = lunaPanel.cargoRows.find((row) => row.commodityId === "food")!;
  assert.ok(lunaFood.deliveryPrice > 0, "Luna food pays the market price");
  assert.ok(lunaFood.weeklyFlowT < 0, "Luna food weekly flow is negative");
  assert.ok(Math.abs(lunaFood.surplusDeficitT + 20.69) < 0.001, "Luna food surplus or deficit is minus 20.69 units");
  assert.equal(
    lunaPanel.deficitCount + lunaPanel.surplusCount + lunaPanel.balancedCount, 16,
    "every cargo row is counted once, in deficit, in surplus or in balance"
  );
  assert.ok(lunaPanel.deficitCount > 0, "Luna starts with cargoes in deficit");
  const lunaRaw = lunaPanel.deposits.find((deposit) => deposit.commodityId === "raw-metals")!;
  assert.ok(lunaRaw.availabilityPercent > 0, "Luna shows its raw metals deposit availability");
  assert.equal(lunaPanel.companyReputation, undefined, "no Company Reputation number is invented, the sim has none");

  const earthProfile = getWorldProfile(state.worlds, "earth");
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const earthPanel = buildPlanetPanelData(earth, earthProfile);
  assert.equal(earthPanel.population, 8200000180, "seed Earth has 8,200,000,180 people");
  assert.equal(earthPanel.residentsLine, "8,200,000,180 residents live here");
  assert.equal(earthPanel.developmentPercent, 100, "seed Earth development is 100 percent");
  assert.equal(earthPanel.machineryInstalled, 4000, "seed Earth has 4,000 machinery installed");
  assert.equal(earthPanel.machineryCap, 4000, "Earth size class 5 machinery cap is 4,000");
  assert.equal(earthPanel.habitabilityPercent, 100, "Earth environmental class 5 is 100 percent habitability");
  assert.equal(earthPanel.populationSizeClass, 5, "Earth is population size class 5");
  const earthFood = earthPanel.cargoRows.find((row) => row.commodityId === "food")!;
  assert.equal(earthFood.deliveryPrice, 0, "seed Earth food is above target, so delivery pays 0");
  assert.ok(earthFood.surplusDeficitT > 0, "seed Earth food is in surplus");

  const noProfile = buildPlanetPanelData(luna, undefined);
  assert.equal(noProfile.machineryCap, 0, "without a world profile there is no machinery cap to show");
  assert.equal(noProfile.habitabilityPercent, 40, "habitability still comes from the colony class without a profile");
});

test("step 13 ITC rates: Earth nets about 600 food and 1800 water a week, Mars nets about minus 0.17 food a week, Luna is in deficit", () => {
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const earthFoodFlow = getWeeklyFlow(earth, "food");
  const earthWaterFlow = getWeeklyFlow(earth, "water");
  assert.ok(earthFoodFlow > 595 && earthFoodFlow < 610, `Earth food weekly flow is about plus 600, measured ${earthFoodFlow}`);
  assert.ok(earthWaterFlow > 1800 && earthWaterFlow < 1815, `Earth water weekly flow is about plus 1807, measured ${earthWaterFlow}`);
  assert.ok(earthWaterFlow > 2.5 * earthFoodFlow, "Earth water outproduces food, as in ITC");
  assert.ok(earth.productionPerDay.food! > earth.consumptionPerDay.food!, "Earth produces more food than it eats each day");

  // Seed Luna is at 13.113 percent development, so it produces a little
  // food and water, 0.00375 and 0.005125 units a day, far less than it
  // uses, 0.058375 a day, so it still drains and needs imports.
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  assert.ok(Math.abs(luna.productionPerDay.food! - 0.00375) < 0.000001, "Luna at 13.113 percent development produces 0.00375 food a day");
  assert.ok(Math.abs(luna.productionPerDay.water! - 0.005125) < 0.000001, "Luna at 13.113 percent development produces 0.005125 water a day");
  assert.ok(getWeeklyFlow(luna, "food") < 0, "seed Luna food flow is negative, it drains and needs imports");

  // An ITC-like Mars: 520,018 people, class 3, 0.0256 percent development.
  const mars = structuredClone(luna);
  mars.id = "mars-surface";
  mars.name = "Mars";
  mars.population = 520018;
  mars.colony!.environmentalClass = 3;
  mars.development = { levelPercent: 0.0256, installedMachineryT: 41, installedRoboticsUnits: 0 };
  refreshPopulationProduction(mars);
  refreshPopulationDemand(mars);
  const marsFoodFlow = getWeeklyFlow(mars, "food");
  assert.ok(marsFoodFlow > -0.18 && marsFoodFlow < -0.16, `Mars food weekly flow is about minus 0.17, measured ${marsFoodFlow}`);
  assert.ok((mars.productionPerDay.food ?? 0) < 0.001, "Mars at 0.0256 percent development produces almost no food");

  // An ITC-like Luna: 8,310,024 people, class 2, 6.7362 percent development.
  const bigLuna = structuredClone(luna);
  bigLuna.id = "luna-big";
  bigLuna.name = "Luna";
  bigLuna.population = 8310024;
  bigLuna.colony!.environmentalClass = 2;
  bigLuna.development = { levelPercent: 6.7362, installedMachineryT: 880, installedRoboticsUnits: 0 };
  refreshPopulationProduction(bigLuna);
  refreshPopulationDemand(bigLuna);
  const bigLunaFoodFlow = getWeeklyFlow(bigLuna, "food");
  const bigLunaWaterFlow = getWeeklyFlow(bigLuna, "water");
  assert.ok(bigLunaFoodFlow < -2 && bigLunaFoodFlow > -3, `ITC Luna food weekly flow is in deficit, measured ${bigLunaFoodFlow}`);
  assert.ok(bigLunaWaterFlow < -2 && bigLunaWaterFlow > -3, `ITC Luna water weekly flow is in deficit, measured ${bigLunaWaterFlow}`);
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
  // Step 16: the AI companies are parked for this test, so no AI sale can
  // pay tax into the committee during the voyage, and the committee
  // balance after arrival is exactly the player's sale tax.
  state.companies.forEach((company) => { company.active = false; });

  // Controlled scenario: real surplus stock at origin and one unit of
  // emergency market demand at destination. No goods are added by the trade.
  // Step 14: Earth food target is 150,000, and stock below target is
  // essential reserve, not marketable surplus, so the controlled stock
  // must sit above the target, 200,000 units.
  earth.inventory.food = 200000;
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
  // A removed colony is restored from the seed on load, so re-apply the
  // controlled scenario here: Luna is a bare market, with no colony and no
  // production, or population production would add food during the voyage.
  const restoredLuna = restoredInFlight.locations.find((location) => location.id === luna.id)!;
  restoredLuna.colony = undefined;
  restoredLuna.population = 0;
  restoredLuna.consumptionPerDay = {};
  restoredLuna.productionPerDay = {};
  restoredLuna.productiveCapacities = [];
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
  assert.equal(deliveredLuna.inventory.food, 1, "the same physical unit enters Luna's stockpile");
  // Step 16: the sale pays 5 percent tax to the committee, so the player
  // keeps 95 percent of the revenue, and the arrival tick also charges
  // the player's 50 credit daily operating cost when it is a day boundary.
  const saleTax = tradeTaxCredits(expectedDestinationQuote.revenue);
  const operatingCostOnArrivalTick = arrived.simTick % SIM_TICKS_PER_DAY === 0 ? 50 : 0;
  assert.equal(arrived.credits,
    beforeArrival.credits + expectedDestinationQuote.revenue - saleTax - operatingCostOnArrivalTick,
    "company sale proceeds are created once on physical delivery, less the 5 percent trade tax");
  assert.equal(arrived.centralCommitteeCredits, 500000 + saleTax,
    "the 5 percent trade tax goes to the Earth Central Committee");
  assert.equal(arrived.centralCommitteeTaxCollectedCredits, saleTax,
    "the tax is recorded in the committee income total");
  const destinationSale = arrived.marketTrades.filter((trade) =>
    trade.locationId === luna.id && trade.commodityId === "food"
      && trade.buyerCompanyId === "local-market" && trade.sellerCompanyId === "player"
  );
  assert.equal(destinationSale.length, 1);
  assert.equal(destinationSale[0].quantityT, 1);

  const afterSettlement = advanceHours(arrived, 24);
  assert.equal(afterSettlement.credits, arrived.credits - 50,
    "a completed delivery cannot pay the same sale twice; the 50 credit drop is one day of player operating cost");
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



test("seeded AI competition repeats profitable Helios routes and Beltline earns locally while its export ship stays fuel-stranded", () => {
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
  // Step 16: Beltline also sells at home. Its 1 unit sell orders at the
  // depot now fill against the local market, because the margin drop
  // lowered its ask from base plus 900 to base plus 250, 900 for raw
  // metals, and the depot local market values scarce raw metals above
  // that. The ship still never dispatches, so all of this income is
  // local, not export.
  const beltlineLocalSales = elapsed.marketTrades.filter((trade) =>
    trade.sellerCompanyId === beltline.id && trade.buyerCompanyId === "local-market"
      && trade.locationId === beltline.homeLocationId
  );
  const beltlineShip = elapsed.ships.find((ship) => ship.id === "BM-001")!;
  const depot = elapsed.locations.find((location) => location.id === beltline.homeLocationId)!;
  const rawMetalOpening = state.locations.find((location) => location.id === beltline.homeLocationId)!.inventory["raw-metals"] ?? 0;
  const rawMetalStock = depot.inventory["raw-metals"] ?? 0;
  assert.ok(beltline.active, "Beltline should remain solvent while it waits for a viable export opportunity.");
  assert.ok(beltline.credits >= beltline.operatingReserveCredits);
  assert.equal(beltline.credits, 335642.64,
    "Step 16 measured: Beltline ends the year 43,892.64 above the idle baseline of 291,750, from 67 local depot sales at 50 a day overhead and 5 percent tax, not from dispatching.");
  assert.equal(beltlineSales.length, 0,
    "The seeded Beltline export routes do not cover fuel and operating costs at current local prices.");
  assert.equal(beltlineLocalSales.length, 67,
    "Beltline sells its mined raw metals to the depot local market, one unit at a time, while its ship stays fuel-stranded.");
  assert.ok(rawMetalStock < rawMetalOpening,
    "The depot stock is sold down through those local sales, from 7.2 to 0.275, not preserved: the local market buys the mined output.");
  assert.equal(beltlineShip.status, "docked");
  assert.equal(beltlineShip.routeOrder, undefined);
  assert.ok(Object.values(beltlineShip.cargo).every((quantity) => (quantity ?? 0) <= 0.0001),
    "Beltline must not load local stock onto an undirected ship.");
  assert.ok(elapsed.centralCommitteeTaxCollectedCredits > 0,
    "Step 16: a year of AI trading pays trade tax into the committee.");
  assert.ok(elapsed.centralCommitteeCredits > 500000,
    "Step 16: the committee balance grows above its 500,000 starting balance from trade tax.");

  // Step 16, 5 Dec 2026: verify that Beltline waits because there is
  // nothing to load, not because it dispatched at a loss. After a year
  // of local sales the depot holds only 0.275 units of raw metals,
  // less than one 1 unit cargo slot, so no export load exists at all.
  // A full-load route margin cannot even be computed from real stock.
  const design = getDesign(beltlineShip.designId);
  const quantityT = Math.min(getMarketAvailableStock(depot, "raw-metals"), design.capacityT, depot.logistics?.cargoHandlingLimitT ?? design.capacityT);
  assert.ok(quantityT < design.slotSizeT,
    "after a year of step 16 local sales the depot holds less than one slot of raw metals, so no export load exists");
});

test("colony indicators are five separate minimum-gate measures", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const indicators = calculateColonyIndicators(luna, state.simHours);
  const values = Object.keys(indicators).filter((key) => key !== "updatedAtHours").map((key) => indicators[key as keyof typeof indicators]);
  assert.equal(values.length, 5);
  assert.ok(Math.min(...values) <= values.reduce((sum, value) => sum + value, 0) / values.length);
});


test("colony indicators use aggregate capacity reliability, workforce and research rather than legacy facilities", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const baseline = calculateColonyIndicators(luna, state.simHours);

  // Legacy facility health is migration-only input and cannot affect colony indicators.
  luna.facilities = [{
    id: "legacy-failed-installation", definitionId: "small-mine", name: "Legacy mine",
    commissionedAtHours: 0, condition: 0, operatingMode: "staffed", staffedWorkers: 0,
    productionEnabled: false, failureStartedAtHours: 0
  }];
  const withBrokenLegacyRecords = calculateColonyIndicators(luna, state.simHours);
  assert.equal(withBrokenLegacyRecords.productionReliability, baseline.productionReliability,
    "facility records are no longer the source of colony production reliability");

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

test("administration and research indicator does not self-reference development percent", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const before = calculateColonyIndicators(luna, state.simHours).administrationAndResearch;
  luna.development = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
  const after = calculateColonyIndicators(luna, state.simHours).administrationAndResearch;
  assert.equal(after, before);
});
test("colony indicators reflect workforce coverage against aggregate capacity requirements", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.population = 100;
  luna.colony!.contractWorkers = 40;
  luna.colony!.populationGroups = {
    residents: 60, contractWorkers: 40, rotationalWorkers: 0, dependants: 0, visitors: 0
  };
  luna.productiveCapacities = [{
    id: "workforce-test",
    capability: "manufacturing",
    baseOutputPerDay: { metals: 1 },
    effectiveOutputPerDay: { metals: 1 },
    inputPerDay: {},
    workforceRequired: 100,
    installedAtTick: 0
  }];
  // Facility records may be absent entirely once cleanup is complete.
  luna.facilities = [];
  const withShortWorkforce = calculateColonyIndicators(luna, state.simHours);
  luna.productiveCapacities[0].workforceRequired = 0;
  const withFullWorkforce = calculateColonyIndicators(luna, state.simHours);
  assert.ok(withFullWorkforce.populationAndCivic > withShortWorkforce.populationAndCivic,
    "40 available workers against 100 required worker units score lower than full workforce coverage");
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
  assert.equal(restored.schemaVersion, 25);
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
  // Step 19: a colony in surplus posts people contracts, but they are
  // issued by the Earth Central Committee and carry no reward or escrow,
  // because colonies have no money. The invariant is that no contract
  // is colony-funded, not that no contract exists at all.
  for (const contract of state.peopleContracts) {
    assert.equal(contract.issuerName, "Earth Central Committee",
      "a people contract is issued by the Earth Central Committee, colonies have no money to fund one");
    assert.equal("rewardCredits" in contract, false, "a people contract carries no colony-funded reward");
    assert.equal("escrowedCredits" in contract, false, "a people contract carries no escrow");
  }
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
      assert.equal("cdl" in location.colony, false,
        location.name + " carries no CDL field");
      const indicators = location.colony.indicators;
      if (indicators) {
        for (const value of [
          indicators.populationAndCivic,
          indicators.productionReliability,
          indicators.essentialSupplySecurity,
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
  // Step 13: at ITC style rates Luna burns about 0.058375 units of
  // food a day for 1,250,000 people, so a stockpile of 21.31 units
  // would last about a year, not millions of days. The shortage here
  // is a real one: Luna starts with no food and no water at all, so its
  // hard essentials are not secure, famine deaths run, and people leave.
  const initial = createInitialState();
  for (const company of initial.companies) company.active = false;
  const initialLuna = initial.locations.find((location) => location.id === "luna-surface")!;
  initialLuna.inventory.food = 0;
  initialLuna.inventory.water = 0;
  const state = advanceHours(initial, 24 * 696);
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const foodReserveTarget = (luna.consumptionPerDay.food ?? 0) * 7;
  const waterReserveTarget = (luna.consumptionPerDay.water ?? 0) * 7;

  assert.ok(luna.population < 1_250_000, `Luna's population should decline under sustained shortages (got ${luna.population})`);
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
    assert.equal("cdl" in luna.colony!, false, "Luna carries no CDL field after a long run");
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
  // Step 13: Luna burns about 0.000006 units of food a day at ITC rates,
  // so one quarter day is about 0.0000015 units, and the stock reads
  // 23.999998 after rounding. The point is the cadence, exactly one
  // quarter day of the recorded consumption, not the old 0.24 a day rate.
  const expectedFood = startingFood - (luna.consumptionPerDay.food ?? 0) / 4;
  assert.ok(Math.abs(atLuna.inventory.food - expectedFood) < 0.00001,
    `the six-hour processing interval applies exactly one quarter-day of population consumption (got ${atLuna.inventory.food}, expected about ${expectedFood})`);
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
  workforceRequirementPersons: 100,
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

test("development gates report population, workforce, habitability and machinery separately", () => {
  const development = { levelPercent: 25, installedMachineryT: 50, installedRoboticsUnits: 0 };
  const gates = calculateDevelopmentGates(DEVELOPMENT_TEST_PARAMETERS, development, {
    populationPersons: 400,
    workforcePersons: 20,
    environmentalSupportFactor: 0.5
  });
  assert.equal(gates.developmentPercent, 25, "development percent is the maturity measure");
  assert.equal(gates.populationPersons, 400);
  assert.equal(gates.workforcePersons, 20);
  assert.equal(gates.habitabilityFactor, 0.5);
  assert.equal(gates.installedMachineryT, 50);
  assert.equal(gates.fullySupported, false);
  assert.deepEqual(gates.limitingFactors, ["population", "workforce", "habitability", "machinery"]);
  assert.throws(() => calculateDevelopmentGates(DEVELOPMENT_TEST_PARAMETERS, development, {
    populationPersons: 400, workforcePersons: 20,
    environmentalSupportFactor: 1.1
  }), /between 0 and 1/);
});

test("location development gates read population without inventing workforce", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.development = { levelPercent: 10, installedMachineryT: 0, installedRoboticsUnits: 0 };
  const gates = calculateLocationDevelopmentGates(luna, DEVELOPMENT_TEST_PARAMETERS, {
    workforcePersons: 34,
    environmentalSupportFactor: 0.4
  });
  assert.equal(gates.populationPersons, 1_250_000, "population is read from the location");
  assert.equal(gates.workforcePersons, 34, "only explicitly available workers contribute");
  assert.equal(gates.habitabilityFactor, 0.4);
  assert.equal(gates.installedMachineryT, 0);
  // Step 19: at 1,250,000 people Luna clears the population
  // requirement, so population is no longer a limiting factor, where
  // 120 people were. Workforce, habitability and machinery still limit.
  assert.deepEqual(gates.limitingFactors, ["workforce", "habitability", "machinery"]);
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
  assert.equal(installed, 4, "installation is limited by two worker-days at 2 units per worker-day");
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
  // Step 9: extraction is capacity driven, so the allowance is the
  // installed capacity rate times availability, not a fixed annual rate.
  // A 1 unit per day capacity on a deposit at 10 percent availability gives
  // an allowance of 0.1 units per day, scaled by Luna's development
  // factor, 0.5656 at 13.113 percent development in step 19, 0.01414
  // units in six hours, and the capacity produces only that, even
  // though it is rated at 1 units per day. A large reserve and a fast
  // capacity do not mean fast supply, the allowance is the limit here.
  deposit.availabilityPercent = 10;
  luna.productiveCapacities = [{
    id: "test-luna-extraction",
    capability: "extraction",
    baseOutputPerDay: { "raw-metals": 1 },
    effectiveOutputPerDay: { "raw-metals": 1 },
    inputPerDay: {},
    workforceRequired: 0,
    installedAtTick: 0
  }];
  const inventoryBefore = luna.inventory["raw-metals"];
  const reserveBefore = deposit.remainingReserveT;
  const expectedAllowance = 1 * 0.10 * getExtractionDevelopmentFactor(luna) * (6 / 24);

  const result = processProductiveCapacityTick(luna, 6, 0);
  assert.ok(Math.abs((result.producedT["raw-metals"] ?? 0) - expectedAllowance) < 0.000001);
  assert.ok(Math.abs(luna.inventory["raw-metals"] - inventoryBefore - expectedAllowance) < 0.000001);
  assert.ok(Math.abs(deposit.remainingReserveT - reserveBefore + expectedAllowance) < 0.000001);
});

test("aggregate capacity inputs and workforce constrain output without consuming reserved stock", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  // The installed aggregate catalogue is replaced with one deterministic test capability.
  luna.productiveCapacities = [{
    id: "test-luna-refining",
    capability: "refining",
    baseOutputPerDay: { metals: 1 },
    effectiveOutputPerDay: { metals: 1 },
    inputPerDay: { "raw-metals": 2 },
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

  const noEnergyLimit = structuredClone(state);
  const noEnergyLuna = noEnergyLimit.locations.find((location) => location.id === "luna-surface")!;
  noEnergyLuna.productiveCapacities = [{
    id: "test-no-energy-limit",
    capability: "manufacturing",
    baseOutputPerDay: { machinery: 1 },
    effectiveOutputPerDay: { machinery: 1 },
    inputPerDay: {},
    workforceRequired: 0,
    installedAtTick: 0
  }];
  const noEnergyResult = processProductiveCapacityTick(noEnergyLuna, 6, 0);
  assert.ok(Math.abs((noEnergyResult.producedT.machinery ?? 0) - (1 / 4)) < 0.000001,
    "with no separate energy profile, a capacity produces its full rated output for the six-hour interval");
  assert.equal("energy" in noEnergyLuna, false, "no separate energy profile remains on a location");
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
  earth.population += 1_000_000_000;
  luna.population = 200;

  refreshPopulationDemand(earth);
  refreshPopulationDemand(luna);

  assert.ok(earth.consumptionPerDay.food! > 145.18);
  assert.equal(earth.consumptionPerDay["raw-metals"], undefined,
    "industrial goods are not per-person demand; raw metals come from deposits and productive capacities, not from population");
  // Step 13: Luna at 200 people uses 200 times 0.0000000467 units of food
  // a day, 0.000009 after the 6 place rounding, not 0.4 at the old rate.
  assert.equal(luna.consumptionPerDay.food, 0.000009);
  assert.equal(luna.consumptionPerDay.water, 0.000009);
  assert.equal(luna.consumptionPerDay.medicine, 0,
    "Step 17: Luna at 200 people uses 200 times 0.00000000066 units of medicine a day, 0 after the 6 place rounding, not 0.006667 at the old rate");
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
  assert.equal(migrated.schemaVersion, 25);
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


test("specialised small colonies are not blocked by a universal population threshold", () => {
  const state = createInitialState();
  const outpost = state.locations.find((location) => location.id === "luna-surface")!;
  outpost.population = 3;
  outpost.colony!.contractWorkers = 2;
  outpost.colony!.populationGroups = {
    residents: 1, contractWorkers: 2, rotationalWorkers: 0, dependants: 0, visitors: 0
  };
  outpost.productiveCapacities = [{
    id: "specialist-research-capacity",
    capability: "research",
    baseOutputPerDay: {},
    effectiveOutputPerDay: {},
    inputPerDay: {},
    workforceRequired: 2,
    installedAtTick: 0
  }];
  assert.equal(calculateColonyIndicators(outpost, state.simHours).populationAndCivic > 0, true,
    "a small specialist settlement meeting its own capability and workforce requirements still scores");
});


function makeCapacityProjectInput(overrides: Partial<{
  id: string;
  capacity: {
    id: string;
    capability: "agriculture" | "manufacturing" | "refining" | "extraction" | "water" | "medicine" | "research";
    baseOutputPerDay: Partial<Record<CommodityId, number>>;
    effectiveOutputPerDay: Partial<Record<CommodityId, number>>;
    inputPerDay: Partial<Record<CommodityId, number>>;
    workforceRequired: number;
    installedAtTick: number;
  };
  requiredMaterialT: Partial<Record<CommodityId, number>>;
  constructionWorkerDaysRequired: number;
}> = {}) {
  return {
    id: overrides.id ?? "luna-agriculture-project-01",
    capacity: overrides.capacity ?? {
      id: "luna-agriculture-capacity-01",
      capability: "agriculture" as const,
      baseOutputPerDay: { food: 0.2 },
      effectiveOutputPerDay: { food: 0.2 },
      inputPerDay: { water: 0.1 },
        workforceRequired: 4,
      installedAtTick: 0
    },
    requiredMaterialT: overrides.requiredMaterialT ?? { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: overrides.constructionWorkerDaysRequired ?? 10
  };
}

test("project cycle reserves, constructs and commissions a viable physical capacity project, with no controller", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  for (const capacity of luna.productiveCapacities!) {
    for (const id of Object.keys(capacity.baseOutputPerDay) as CommodityId[]) {
      capacity.effectiveOutputPerDay[id] = capacity.baseOutputPerDay[id] ?? 0;
    }
  }
  const agriculture = luna.productiveCapacities!.find((capacity) => capacity.capability === "agriculture")!;
  // Agriculture produces nothing in this setup. Give it a rated output
  // of 0.1 units of food a day and an effective output of 0, a capacity
  // that should produce but does not, so the physical project cycle
  // can reserve and build it when materials and workforce are there. Step 13: the
  // seed agriculture capacity rates 0 at 0 percent development, so a rated
  // output of 0 reads as undeveloped, not broken, and starts no project.
  agriculture.baseOutputPerDay = { food: 0.1 };
  agriculture.effectiveOutputPerDay = { food: 0 };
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
    id: "market-funded-agriculture",
    requiredMaterialT: { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: 16
  }));
  const startingMachinery = luna.inventory.machinery;
  const startingMetals = luna.inventory.metals;

  const first = advanceProjectCycle(state, luna, 1);
  assert.equal(first.projectId, project.id);
  assert.equal(project.status, "constructing");
  assert.equal(luna.inventory.machinery, startingMachinery, "reserved materials remain physical stock until commissioning");
  assert.equal(luna.inventory.metals, startingMetals);
  assert.equal(getStockBuckets(luna, "machinery").developmentCommittedT, 2);
  assert.equal(getStockBuckets(luna, "metals").developmentCommittedT, 4);

  advanceProjectCycle(state, luna, 1);
  advanceProjectCycle(state, luna, 1);
  const final = advanceProjectCycle(state, luna, 1);
  assert.equal(final.action, "commissioned");
  assert.equal(project.status, "commissioned");
  assert.ok(luna.productiveCapacities!.some((capacity) => capacity.id === project.capacity.id));
  assert.equal(luna.inventory.machinery, startingMachinery - 2);
  assert.equal(luna.inventory.metals, startingMetals - 4);
});

test("project cycle does not invest while an essential survival shortage blocks it", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  luna.inventory.food = 0;
  luna.consumptionPerDay.food = 1;
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "market-deferred-agriculture",
  }));
  const result = advanceProjectCycle(state, luna, 1);
  assert.equal(result.action, "waiting");
  assert.equal(project.status, "planning");
  assert.equal(luna.inventory.machinery, 10);
  assert.equal(luna.inventory.metals, 10);
});


test("daily project cycle advances a physical capacity project through the simulation engine", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  for (const capacity of luna.productiveCapacities!) {
    for (const id of Object.keys(capacity.baseOutputPerDay) as CommodityId[]) {
      capacity.effectiveOutputPerDay[id] = capacity.baseOutputPerDay[id] ?? 0;
    }
  }
  // Step 13: the broken capacity here is a manufacturing one, not
  // agriculture. An agriculture capacity cannot be broken in the rated
  // sense: refreshPopulationProduction rewrites its base and effective
  // output to the population rate every six hours, and at 0 percent
  // development that rate is 0, which reads as undeveloped, not broken,
  // and starts no project. A manufacturing capacity has a configured rating,
  // 1.8 units of machinery a day, and an effective output that can fall
  // below it, which is a physical gap a project can close.
  const manufacturing = luna.productiveCapacities!.find((capacity) => capacity.id === "manufacturing:fabricate-machine-parts")!;
  manufacturing.effectiveOutputPerDay = { machinery: 0 };
  luna.inventory.food = 1000;
  luna.inventory.water = 1000;
  luna.inventory.medicine = 1000;
  luna.consumptionPerDay.food = 0;
  luna.consumptionPerDay.water = 0;
  luna.consumptionPerDay.medicine = 0;
  luna.consumptionPerPersonPerDay = { food: 0, water: 0, medicine: 0 };
  luna.colony!.consumptionPerPersonPerDay = { food: 0, water: 0, medicine: 0 };
  luna.inventory.machinery = 10;
  luna.inventory.metals = 10;
  const requiredWorkforce = luna.productiveCapacities!.reduce((sum, capacity) => sum + capacity.workforceRequired, 0);
  luna.colony!.contractWorkers = requiredWorkforce + 1;
  luna.colony!.populationGroups!.contractWorkers = requiredWorkforce + 1;
  const project = createProductiveCapacityProject(state, luna, makeCapacityProjectInput({
    id: "daily-review-manufacturing-project",
    capacity: {
      id: "luna-manufacturing-capacity-01",
      capability: "manufacturing" as const,
      baseOutputPerDay: { machinery: 0.2 },
      effectiveOutputPerDay: { machinery: 0.2 },
      inputPerDay: { metals: 0.2 },
      workforceRequired: 4,
      installedAtTick: 0
    },
    requiredMaterialT: { machinery: 2, metals: 4 },
    constructionWorkerDaysRequired: 2
  }));

  const reviewed = advanceHours(state, 24);
  const reviewedLuna = reviewed.locations.find((location) => location.id === "luna-surface")!;
  const reviewedProject = reviewedLuna.productiveCapacityProjects!.find((item) => item.id === project.id)!;
  assert.equal(reviewedProject.status, "constructing");
  assert.equal(reviewedProject.constructionWorkerDaysCompleted, 1);
  assert.ok(reviewed.activities.some((activity) => activity.message.includes("project construction advanced")),
    "the project cycle's actual execution is visible in the activity history");
});


test("colony indicator weights are supplied by editable provisional policy", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const baseline = calculateColonyIndicators(luna, state.simHours);
  const policy = structuredClone(DEFAULT_COLONY_INDICATOR_POLICY);
  assert.equal(policy.status, "provisional");
  policy.indicatorWeights.workforceCoverage = 0;
  const retuned = calculateColonyIndicators(luna, state.simHours, policy);
  assert.notEqual(retuned.populationAndCivic, baseline.populationAndCivic,
    "the injected configuration, rather than a calculation-code constant, controls the indicator weights");
});


test("no CDL field remains, births rise with development percent, and immigration runs without a CDL threshold", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  assert.equal("cdl" in luna.colony!, false, "a new colony carries no CDL field");
  assert.ok(Math.abs(getDevelopmentPercent(luna) - 13.113) < 0.001, "Luna has a development state recorded at 13.113 percent");
  // Step 19: the birth factor is a gentle slope now, 0.75 at 0 percent
  // to 1.0 at 100 percent, not the old 0.02 to 0.85 that stacked with
  // the class factor to about 2 percent of base births on a Moon.
  assert.equal(developmentBirthFactor(0), 0.75);
  assert.equal(developmentBirthFactor(50), 0.875);
  assert.equal(developmentBirthFactor(100), 1);

  const runYear = (levelPercent: number): string[] => {
    const runState = createInitialState();
    const runLuna = runState.locations.find((location) => location.id === "luna-surface")!;
    runLuna.development = { levelPercent, installedMachineryT: 0, installedRoboticsUnits: 0 };
    runLuna.population = 10000;
    runLuna.colony!.populationGroups = {
      residents: 9966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
      birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
    };
    runLuna.colony!.lastPopulationUpdateHours = 0;
    runLuna.inventory.food = 100000;
    runLuna.inventory.water = 100000;
    runLuna.inventory.medicine = 100000;
    return updateColonyPopulation(runLuna, 24 * 365);
  };
  const countFrom = (events: string[], word: string): number => {
    const found = events.find((event) => event.includes(word));
    return found ? Number(found.split(":")[1].trim().split(" ")[0]) : 0;
  };
  const lowDevelopment = runYear(0);
  const highDevelopment = runYear(100);
  assert.ok(countFrom(highDevelopment, "births recorded") > countFrom(lowDevelopment, "births recorded"),
    "births rise with development percent at the same environmental class");
  assert.ok(countFrom(lowDevelopment, "residents immigrated") > 0,
    "immigration runs at 0 percent development, with no CDL threshold, when essentials are secure and spare capacity exists");
  assert.ok(countFrom(highDevelopment, "residents immigrated") > 0,
    "immigration runs at 100 percent development too");

  const raw = JSON.parse(serializeGameState(state)) as Record<string, unknown>;
  const locations = raw.locations as Array<Record<string, unknown>>;
  const savedLuna = locations.find((location) => location.id === "luna-surface")!;
  (savedLuna.colony as Record<string, unknown>).cdl = 3;
  const loaded = deserializeGameState(JSON.stringify(raw));
  const loadedLuna = loaded.locations.find((location) => location.id === "luna-surface")!;
  assert.equal("cdl" in loadedLuna.colony!, false, "a legacy save carrying a CDL value loads with the field stripped and no effect");
});

test("step 18 Infrastructure is binned: no capacity field, no projects, no fall, goods decay and legacy stripping survive", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  // No Infrastructure field anywhere at seed.
  assert.equal("capacities" in luna.colony!, false, "Luna starts with no Infrastructure capacity");
  assert.equal("infrastructureProjects" in luna.colony!, false, "Luna starts with no Infrastructure projects");
  assert.equal("infrastructureReadiness" in calculateColonyIndicators(luna, state.simHours), false,
    "no infrastructureReadiness indicator remains");
  assert.equal("energy" in luna, false, "no separate energy profile remains on a location");
  // The population cap is the smallest of the planetary ceiling and the
  // supportable population from food and water. Seed Luna holds 21.31
  // food and 21.31 water, so food supports about 15,290,864 people over
  // a 30 day horizon, below the 43,000,000 ceiling, so supportable binds.
  assert.equal(Math.floor(getPopulationCap(luna, 43_000_000)), 15_290_863,
    "supportable population binds before the planetary ceiling at seed");
  assert.equal(getPopulationCap(luna, 100), 100, "a smaller planetary ceiling bites first");
  assert.ok(getSupportablePopulation(luna) > 1_250_000, "Luna supportable population is above its 1,250,000 people");

  // Immigration and births are capped by the population cap, not by a
  // capacity number. Step 19: there is no birth threshold any more, so
  // at 1,250,000 people, far below the cap, a year passes with natural
  // births and deaths running, and population moves by a small amount,
  // about 169 people at 13.113 percent development with secure essentials.
  luna.colony!.populationGroups = {
    residents: 1_249_966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  luna.colony!.lastPopulationUpdateHours = 0;
  luna.inventory.food = 100000;
  luna.inventory.water = 100000;
  luna.inventory.medicine = 100000;
  updateColonyPopulation(luna, 24 * 365);
  assert.ok(luna.population > 1_250_000 && luna.population < 1_251_000,
    `with no threshold, population moves by natural growth as well as transport (got ${luna.population})`);

  // Goods decrease arbitrarily at a low scale, 0.1 percent per day.
  const decayState = createInitialState();
  const decayLuna = decayState.locations.find((location) => location.id === "luna-surface")!;
  decayGoods(decayLuna, 1);
  assert.equal(decayLuna.inventory.food, 21.28869, "food decays 0.1 percent in one day, 21.31 units to 21.28869 units");
  assert.equal(decayLuna.inventory.water, 21.28869, "water decays 0.1 percent in one day");

  // A raw metal deficit no longer falls anything: there is no capacity
  // number for it to fall. A colony with zero raw metals just cannot
  // refine or build machinery until more arrives.
  const fallState = createInitialState();
  const fallLuna = fallState.locations.find((location) => location.id === "luna-surface")!;
  fallLuna.inventory["raw-metals"] = 0;
  assert.equal("capacities" in fallLuna.colony!, false, "no capacity exists for a raw metal deficit to fall");

  // A legacy save carrying old support fields, or an Infrastructure
  // capacity, loads with them stripped, not converted.
  const raw = JSON.parse(serializeGameState(state)) as Record<string, unknown>;
  const locations = raw.locations as Array<Record<string, unknown>>;
  const savedLuna = locations.find((location) => location.id === "luna-surface")!;
  (savedLuna.colony as Record<string, unknown>).capacities = {
    infrastructurePersons: 140, housingPersons: 150, lifeSupportPersons: 160, servicesPersons: 140, employmentSlots: 42
  };
  (savedLuna.colony as Record<string, unknown>).infrastructureProjects = [{ id: "infra-01" }];
  (savedLuna as Record<string, unknown>).energy = {
    generationMwhPerWeek: 50, consumptionMwhPerWeek: 0, storageMwh: 40, storageCapacityMwh: 120
  };
  const loaded = deserializeGameState(JSON.stringify(raw));
  const loadedLuna = loaded.locations.find((location) => location.id === "luna-surface")!;
  assert.equal("capacities" in loadedLuna.colony!, false,
    "a legacy save carrying Infrastructure or old support capacities loads with them stripped");
  assert.equal("infrastructureProjects" in loadedLuna.colony!, false,
    "a legacy save carrying Infrastructure projects loads with them stripped");
  assert.equal("energy" in loadedLuna, false, "a legacy save carrying an energy profile loads with it stripped");
  assert.equal(loaded.schemaVersion, 25, "a legacy save reads as schema 25");
});

test("step 19 Luna starts at 1,250,000 people, births and deaths run at any population, and a 0-cap world grows no permanent population", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  // Seed Luna is an established colony, not a 120 person outpost.
  assert.equal(luna.population, 1_250_000, "Luna starts at 1,250,000 people");
  assert.equal(luna.colony!.populationGroups!.residents, 1_249_966, "residents are the population minus the 34 contract workers");
  assert.equal(luna.colony!.contractWorkers, 34, "the 34 contract workers are unchanged");
  // Development is seeded from the ITC Luna anchor: 1,263 machinery of
  // a 2,800 cap, times a 1,250,000 of 4,300,000 population share, is
  // 13.113 percent, close to ITC Luna at 13.2810 percent.
  assert.equal(luna.development!.installedMachineryT, 1263, "Luna starts with 1,263 machinery installed");
  assert.ok(Math.abs(luna.development!.levelPercent - 13.113) < 0.001,
    `Luna starts at 13.113 percent development (got ${luna.development!.levelPercent})`);
  // Stocks and targets are days of cover at the new rates, not the old
  // 120 person stock: food and water use 0.058375 units a day, so 21.31
  // units is 365 days of stock and 42 units is 720 days of target.
  assert.equal(luna.inventory.food, 21.31, "Luna food stock is 365 days of cover");
  assert.equal(luna.targetStock.food, 42, "Luna food target is 720 days of cover");
  assert.equal(luna.inventory.water, 21.31, "Luna water stock is 365 days of cover");
  assert.equal(luna.targetStock.water, 42, "Luna water target is 720 days of cover");
  assert.equal(luna.inventory.medicine, 0.294, "Luna medicine stock is 365 days of cover");
  assert.equal(luna.targetStock.medicine, 0.42, "Luna medicine target is 521 days of cover");
  assert.equal(hasEssentialSurplus(luna), false, "Luna starts below target, so it needs imports, like ITC Luna");
  // No birth threshold: a 1,000 person colony with secure essentials
  // records births over a year, where the old 10,000 threshold gave 0.
  const countFrom = (events: string[], word: string): number => {
    const found = events.find((event) => event.includes(word));
    return found ? Number(found.split(":")[1].trim().split(" ")[0]) : 0;
  };
  const smallState = createInitialState();
  const smallLuna = smallState.locations.find((location) => location.id === "luna-surface")!;
  smallLuna.population = 1000;
  smallLuna.colony!.populationGroups = {
    residents: 966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  smallLuna.inventory.food = 100000;
  smallLuna.inventory.water = 100000;
  smallLuna.inventory.medicine = 100000;
  smallLuna.colony!.lastPopulationUpdateHours = 0;
  const smallEvents = updateColonyPopulation(smallLuna, 24 * 365);
  assert.ok(countFrom(smallEvents, "births recorded") > 0, "births run at 1,000 people, with no threshold");
  assert.ok(countFrom(smallEvents, "deaths recorded") > 0, "deaths run at 1,000 people, with no threshold");
  // A 0-cap world grows no permanent population: with a ceiling of 0
  // the cap is 0, births are not allowed, and people leave or die.
  const zeroCapState = createInitialState();
  const zeroCapLuna = zeroCapState.locations.find((location) => location.id === "luna-surface")!;
  zeroCapLuna.inventory.food = 100000;
  zeroCapLuna.inventory.water = 100000;
  zeroCapLuna.inventory.medicine = 100000;
  zeroCapLuna.colony!.lastPopulationUpdateHours = 0;
  const zeroCapEvents = updateColonyPopulation(zeroCapLuna, 24 * 365, 0);
  assert.equal(countFrom(zeroCapEvents, "births recorded"), 0, "a 0-cap world records no births");
  assert.ok(zeroCapLuna.population < 1_250_000, "a 0-cap world loses its permanent population");
  // Luna grows when secure: with huge stock, births, deaths, immigration
  // and emigration net positive at 13.113 percent development.
  const secureState = createInitialState();
  const secureLuna = secureState.locations.find((location) => location.id === "luna-surface")!;
  secureLuna.inventory.food = 100000;
  secureLuna.inventory.water = 100000;
  secureLuna.inventory.medicine = 100000;
  secureLuna.colony!.lastPopulationUpdateHours = 0;
  const secureEvents = updateColonyPopulation(secureLuna, 24 * 365);
  assert.ok(countFrom(secureEvents, "births recorded") > 0, "Luna records births when secure");
  assert.ok(secureLuna.population > 1_250_000, `Luna grows over a year when secure (got ${secureLuna.population})`);
});

test("step 18 project cycle no longer builds Infrastructure projects", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  for (const capacity of luna.productiveCapacities!) {
    for (const id of Object.keys(capacity.baseOutputPerDay) as CommodityId[]) {
      capacity.effectiveOutputPerDay[id] = capacity.baseOutputPerDay[id] ?? 0;
    }
  }
  luna.inventory.food = 1000;
  luna.inventory.water = 1000;
  luna.inventory.medicine = 1000;
  luna.inventory.metals = 10;
  luna.inventory.machinery = 10;
  luna.inventory["habitation-parts"] = 10;
  luna.consumptionPerDay.food = 0;
  luna.consumptionPerDay.water = 0;
  luna.consumptionPerDay.medicine = 0;
  luna.population = 135;
  luna.colony!.populationGroups = {
    residents: 101, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  const result = advanceProjectCycle(state, luna, 1);
  assert.equal(result.action, "none", "with no capacity projects open, the project cycle does nothing");
  assert.equal(result.reason, "No open colony capacity project.");
  assert.equal("infrastructureProjects" in luna.colony!, false, "the project cycle creates no Infrastructure project");
});

test("home world is a living colony under the same rules as Luna, with a unique start", () => {
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;

  // Earth has a colony, at 100 percent development, low deposits, and
  // aggregate productive capacities. Step 18: it carries no Infrastructure
  // number any more, only Population, Development, Machinery and
  // Habitability, like ITC. The planetary ceiling is the binding cap.
  assert.ok(earth.colony, "Earth has a colony, like Luna");
  assert.equal(earth.homeWorld, true, "Earth is flagged as the home world, by flag, not by name in the economy rules");
  assert.equal(getHomeWorldLocation(state)?.id, "earth-surface");
  assert.equal(earth.development?.levelPercent, 100, "a home world starts at 100 percent development");
  assert.equal(earth.development?.installedMachineryT, 4000, "a home world starts with its machinery installed");
  assert.equal(earth.colony?.environmentalClass, 5, "a home world is environmental class 5, Earthlike");
  assert.equal("capacities" in earth.colony!, false,
    "a home world carries no Infrastructure capacity, the planetary ceiling binds first");
  assert.equal(getPlanetaryCeiling(state, earth), 12_500_000_000);
  assert.ok((earth.productiveCapacities?.length ?? 0) >= 3, "Earth has aggregate productive capacities, not buildings");
  assert.ok(earth.deposits.length > 0, "Earth has deposits");
  // Step 5: home world deposits are scaled by body size, radius squared,
  // not low for a short while only. Reserve is the balance of the body,
  // extraction rate is the balance of the industry. Step 13: Earth raw
  // metals extract at 9,855 units per year, 27 units per day, up from
  // 1,400 a year, because the consumer goods factory needs raw metals at
  // the ITC rate on top of refining, and the reserve is 612,106 units,
  // about 13.46 times the Luna base reserve, from (6371 / 1737) squared.
  assert.equal(earth.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.baseAnnualExtractionT, 9855,
    "Earth raw metals extraction rate covers refining and the consumer goods factory");
  assert.equal(earth.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT, 612106,
    "Earth raw metals reserve is scaled by surface area from the Luna base");
  assert.ok(!("productionPerDay" in earth) || earth.productionPerDay.food !== 180,
    "Earth has no flat authored food production rate");

  // Food use is at the step 13 ITC per person rate, 0.0000000467 units,
  // not 0.002, and not 0.018 grams. Earth eats about 383 units of food a
  // day for 8.2 billion people, and produces about 469, so it over
  // produces food and water, as agreed.
  assert.equal(earth.consumptionPerPersonPerDay?.food, 0.0000000467);
  assert.equal(earth.consumptionPerPersonPerDay?.water, 0.0000000467);
  assert.equal(earth.consumptionPerPersonPerDay?.medicine, 0.00000000054,
    "Step 17: Earth medicine is the ITC base 0.0000000006 times the 0.9 development factor at 100 percent development");
  assert.equal(earth.consumptionPerDay.food, 382.940008,
    "Earth food use is population times 0.0000000467 units per person per day");

  // Production is the step 13 ITC shape: population times habitability
  // times development times robotics. Earth, class 5, 100 percent
  // development, no robotics: food 0.0000000572 units per person per day,
  // water 0.0000000782, so water outproduces food. Step 9: medicine no
  // longer comes from people. It comes from the two Earth medicine
  // factories, 3.571 units per day each, 7.142 units per day together,
  // at the ITC starting recipe of 0.5 units of food per unit of medicine,
  // gated on organic materials, which Earth has at 33 percent.
  assert.equal(getPopulationProductionPerPersonPerDay(earth), 0.0000000572);
  assert.equal(earth.productionPerDay.food, 469.04001);
  assert.equal(earth.productionPerDay.water, 641.240014);
  assert.equal(earth.productionPerDay.medicine, 7.142);

  // The same formula, for Luna: at its seeded 13.113 percent
  // development, class 2, it produces about 0.000000003 units of food
  // per person per day, far less than it uses, so Luna needs imports.
  // At 7 percent development, class 2, it produces about
  // 0.0000000016 units of food per person per day.
  assert.ok(Math.abs(getPopulationProductionPerPersonPerDay(luna) - 0.000000003) < 0.0000000001,
    "Luna at 13.113 percent development produces about 0.000000003 units of food per person per day");
  const developingLuna = structuredClone(luna);
  developingLuna.development = { levelPercent: 7, installedMachineryT: 1, installedRoboticsUnits: 0 };
  assert.ok(Math.abs(getPopulationProductionPerPersonPerDay(developingLuna) - 0.0000000016) < 0.0000000001,
    "Luna at 7 percent development produces about 0.0000000016 units of food per person per day");

  // Earth population changes over time, and is capped by its ceiling.
  // Step 10, Option C: medicine is a mortality and growth modifier,
  // not a famine essential. Step 17: Earth is medicine secure now,
  // its factories make 7.142 units per day against about 4.43 units
  // per day of use, so it grows, about 1.8 per thousand a year, instead
  // of declining 0.144 percent a year under the old medicine shortage.
  const afterYear = advanceHours(state, 24 * 365);
  const earthYear = afterYear.locations.find((location) => location.id === "earth-surface")!;
  assert.equal(isHardEssentialsSecure(earthYear), true, "Earth is food and water secure after a year");
  assert.equal(isMedicineSecure(earthYear), true, "Earth is medicine secure after a year at ITC rates");
  assert.ok(earthYear.population > 8_200_000_180, `Earth population grows over a year with medicine secure (got ${earthYear.population})`);
  assert.ok(earthYear.population > 8_100_000_000, `Earth population stays roughly stable, it does not collapse in a year (got ${earthYear.population})`);
  assert.ok(earthYear.population < 12_500_000_000, "Earth population stays below its planetary ceiling");
  assert.ok(earthYear.colony, "Earth still has a colony after a year");

  // A generated Earthlike home, with a different name, reads the same rules.
  const generated = structuredClone(earth);
  generated.id = "home-2";
  generated.name = "New Earth";
  generated.population = 8_125_000_000;
  generated.colony = makeHomeWorldColony(8_125_000_000, "home-2");
  generated.development = makeHomeWorldDevelopment();
  refreshPopulationProduction(generated);
  refreshPopulationDemand(generated);
  assert.equal(getPopulationProductionPerPersonPerDay(generated), 0.0000000572,
    "a generated home world reads the same production rule, with no Earth name in it");
  assert.equal(generated.consumptionPerDay.food, 379.4375);
  assert.equal(generated.productionPerDay.food, 464.75);

  // Earth is the source of passenger and workforce contracts, with no money.
  const offered = offerPeopleFromHomeWorld(state, "luna-surface", "passenger", 20);
  assert.equal(offered.peopleContracts.length, 1, "a home world offer is made explicitly, not auto-published");
  const contract = offered.peopleContracts[0];
  assert.equal(contract.originId, "earth-surface");
  assert.equal(contract.destinationId, "luna-surface");
  assert.equal(contract.issuerName, "Earth Central Committee");
  assert.equal(contract.passengerCount, 20);
  assert.equal("rewardCredits" in contract, false, "a people offer carries no colony-funded reward");
  assert.equal("escrowedCredits" in contract, false, "a people offer carries no escrow");
  const accepted = acceptPeopleContract(offered, contract.id, "SW-001");
  const boarded = boardPeopleContract(accepted, contract.id);
  assert.equal(boarded.ships.find((ship) => ship.id === "SW-001")!.passengersOnboard, 20,
    "passengers board from the home world by ship");
  assert.equal(boarded.locations.find((location) => location.id === "earth-surface")!.population,
    8_200_000_180 - 20, "boarding removes people from the home world population");
});

test("resource generation: large reserves do not mean fast supply, extraction is limited, depleted deposits lower the ceiling, refined output falls without inputs, Luna metal covers most of Earth metal need, Earth does not collapse from recipe inputs", () => {
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const belt = state.locations.find((location) => location.id === "belt-prospect-01")!;

  // Deposits scale by body size, radius squared. Luna water ice is the
  // real lower estimate, 600 million units. Earth raw metals are 612,106 units,
  // about 13.45 times the Luna base of 45,500 units, from (6371 / 1737) squared.
  // Belt Prospect 01, radius 18 km against the 20 km asteroid reference,
  // is 360 units times 0.81, 292 units, so a small body stays finite and depleting.
  assert.equal(luna.deposits.find((deposit) => deposit.commodityId === "water")!.remainingReserveT, 600000000,
    "Luna water ice matches the real lower estimate, 600 million units");
  assert.equal(luna.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT, 45500);
  assert.equal(earth.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT, 612106);
  assert.equal(scaleDepositReserve(45500, 6371, 1737), 612106);
  assert.equal(belt.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT, 292,
    "an asteroid deposit scales down with its radius, it does not get a planetary reserve");

  // Extraction is base annual extraction / 365, scaled by workforce
  // and difficulty, not by reserve size. Step 18: the Infrastructure
  // extraction factor is gone with Infrastructure. Step 19: Luna has
  // a development state now, 13.113 percent, so the development factor
  // is 0.5 plus 0.5 times 0.13113, 0.5656, and Luna raw metals extract
  // at 650 / 365 times 0.5656, 1.007 units per day, with workforce and
  // difficulty at 1.
  const lunaRaw = luna.deposits.find((deposit) => deposit.commodityId === "raw-metals")!;
  assert.ok(Math.abs(getDepositExtractionRatePerDay(lunaRaw, luna) - 650 / 365 * getExtractionDevelopmentFactor(luna)) < 0.000001,
    "Luna raw metals extract at 1.007 units per day, not at the reserve size");
  // A large reserve does not mean fast supply: give a test location a
  // 600 million unit reserve and a capacity rated at 100 units per day, and
  // it still produces only its six-hour allowance. Step 9: the allowance
  // is the capacity rate times availability, 100 units per day at 66 percent
  // is 66 units per day, 16.5 units in six hours. The same capacity on a 100 units
  // reserve produces the same 16.5 units, so reserve size does not set the
  // rate, the mine and the availability do.
  const huge = structuredClone(luna);
  huge.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT = 600000000;
  huge.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.initialReserveT = 600000000;
  huge.productiveCapacities = [{
    id: "test-huge-reserve-extraction", capability: "extraction",
    baseOutputPerDay: { "raw-metals": 100 }, effectiveOutputPerDay: { "raw-metals": 100 },
    inputPerDay: {}, workforceRequired: 0, installedAtTick: 0
  }];
  const hugeResult = processProductiveCapacityTick(huge, 6, 0);
  assert.ok(Math.abs((hugeResult.producedT["raw-metals"] ?? 0) - 100 * 0.66 * getExtractionDevelopmentFactor(huge) * 0.25) < 0.000001,
    "a 600 million unit reserve still produces only its extraction allowance in six hours");
  const small = structuredClone(huge);
  small.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.remainingReserveT = 100;
  small.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.initialReserveT = 100;
  // The clone inherits the huge run's stockpile, which would fill storage
  // and cap output, so reset the stock before the tick.
  small.inventory["raw-metals"] = 0;
  const smallResult = processProductiveCapacityTick(small, 6, 0);
  assert.ok(Math.abs((smallResult.producedT["raw-metals"] ?? 0) - 100 * 0.66 * getExtractionDevelopmentFactor(small) * 0.25) < 0.000001,
    "a 100 unit reserve with the same mine and availability produces the same six-hour output");

  // Extraction is limited by workforce: Luna has 34 contract workers
  // against 3 required by its extraction and water capacities, factor 1.
  // With 1 worker, the factor is 1 / 3, and the rate falls to a third.
  const shortWorkforce = structuredClone(luna);
  shortWorkforce.colony!.populationGroups!.contractWorkers = 1;
  shortWorkforce.colony!.populationGroups!.rotationalWorkers = 0;
  assert.ok(Math.abs(
    getDepositExtractionRatePerDay(shortWorkforce.deposits.find((deposit) => deposit.commodityId === "raw-metals")!, shortWorkforce)
    - 650 / 365 * getExtractionDevelopmentFactor(luna) / 3) < 0.000001, "one worker against three required extracts at a third of the rate");
  // Extraction is limited by difficulty: high ground extracts at 0.85
  // of the moderate rate, low ground at 1.15.
  const hardGround = structuredClone(lunaRaw);
  hardGround.extractionDifficulty = "high";
  assert.ok(Math.abs(getDepositExtractionRatePerDay(hardGround, luna) - 650 / 365 * getExtractionDevelopmentFactor(luna) * 0.85) < 0.000001,
    "high difficulty ground extracts slower than moderate ground");

  // Robotics is a low multiplier, close to 1: no robotics is 1.0,
  // 1000 units is 1.05, and it never doubles production.
  assert.equal(getRoboticsProductionMultiplier(0), 1);
  assert.equal(getRoboticsProductionMultiplier(1000), 1.05);
  assert.equal(getRoboticsProductionMultiplier(500), 1.025);
  assert.equal(getRoboticsProductionMultiplier(100000), 1.05, "robotics caps at 1.05, it never doubles production");

  // Depleted deposits lower the ceiling: Luna has high richness deposits,
  // life 70 years or more, so its bonus is 25 percent, and its effective
  // Moon size 2 ceiling is 43,000,000 times 1.25, 53,750,000. With every
  // deposit depleted, the bonus is 0, and the ceiling is the base 43,000,000.
  assert.equal(getDepositRichness(lunaRaw), "high", "a 70 year Luna deposit is high richness");
  assert.equal(getDepositCeilingBonus(luna), 0.25);
  assert.equal(getEffectivePlanetaryCeiling(43000000, luna), 53750000);
  const depleted = structuredClone(luna);
  for (const deposit of depleted.deposits) deposit.remainingReserveT = 0;
  assert.equal(getDepositCeilingBonus(depleted), 0, "depleted deposits remove the ceiling bonus");
  assert.equal(getEffectivePlanetaryCeiling(43000000, depleted), 43000000);

  // Refined output falls when inputs run out: Luna refining with no raw
  // metal stock and no extraction produces no metals in six hours.
  const noFeedstock = structuredClone(luna);
  noFeedstock.productiveCapacities = (noFeedstock.productiveCapacities ?? []).filter(
    (capacity) => capacity.capability !== "extraction" && capacity.capability !== "water");
  noFeedstock.inventory["raw-metals"] = 0;
  noFeedstock.productionPerDay["raw-metals"] = 0;
  const noFeedstockResult = processProductiveCapacityTick(noFeedstock, 6, 0);
  assert.equal(noFeedstockResult.producedT.metals, undefined,
    "a refinery with no raw metal feedstock produces no metals");

  // Step 13: Luna metal no longer covers an Earth deficit, because there
  // is no Earth deficit any more. Earth refining makes 2.286 units of
  // metals per day and its two remaining metals recipes, habitation and
  // ship parts, take 2.0 units per day, so Earth net metals is a surplus
  // of 0.286 units per day. The machine parts factory takes rare metals
  // now, not metals, so Luna metals are a tradeable surplus, not a
  // lifeline. Luna, starting with no raw metal stock, extracts 1.007
  // units of raw per day and refines about 0.81 units of metals per day
  // in 24 hours, as before, lower than the old 1.37 because extraction
  // now scales with Luna's 13.113 percent development.
  const earthRefining = earth.productiveCapacities!.find((capacity) => capacity.id === "earth-refining")!;
  const earthMachine = earth.productiveCapacities!.find((capacity) => capacity.id === "earth-machine-parts")!;
  const earthHabitation = earth.productiveCapacities!.find((capacity) => capacity.id === "earth-habitation-parts")!;
  const earthShip = earth.productiveCapacities!.find((capacity) => capacity.id === "earth-ship-parts")!;
  assert.equal(earthRefining.recipeId, "refine-standard-metals", "Earth refining uses the recipe, not an aggregate rate");
  assert.equal(earthMachine.recipeId, "fabricate-machine-parts");
  assert.equal(earthMachine.inputPerDay.metals, undefined, "the machine parts factory takes rare metals now, not metals");
  const earthNetMetalsNeed = (earthMachine.inputPerDay.metals ?? 0) + (earthHabitation.inputPerDay.metals ?? 0)
    + (earthShip.inputPerDay.metals ?? 0) - (earthRefining.baseOutputPerDay.metals ?? 0);
  assert.ok(Math.abs(earthNetMetalsNeed - (-0.286)) < 0.001, `Earth net metals is a surplus of 0.286 units per day, not a 1.714 deficit (got ${earthNetMetalsNeed})`);
  const lunaDay = structuredClone(luna);
  lunaDay.inventory["raw-metals"] = 0;
  lunaDay.inventory.metals = 0;
  let lunaMetalsPerDay = 0;
  for (let tick = 0; tick < 4; tick += 1) {
    lunaMetalsPerDay += processProductiveCapacityTick(lunaDay, 6, tick * 6).producedT.metals ?? 0;
  }
  assert.ok(lunaMetalsPerDay > 0.7 && lunaMetalsPerDay < 1.0,
    `Luna refines about 0.81 units of metals per day from its own extraction (got ${lunaMetalsPerDay})`);
  assert.ok(lunaMetalsPerDay > 0 && earthNetMetalsNeed < 0,
    "Luna metals are a tradeable surplus now, Earth makes more metals than its factories use");

  // Earth does not collapse from recipe inputs: after a year, raw metal
  // stock is still above zero, because extraction at 3.84 units per day
  // covers the refining recipe input of 2.857 units per day. Step 10,
  // Option C: Earth population no longer falls to about 7,894,000,000
  // over the year. Step 17: with medicine secure at ITC rates, Earth
  // grows over the year instead of declining 0.144 percent a year under
  // the old medicine shortage. Step 18: there is no Infrastructure
  // capacity to collapse any more, Earth is bounded by its planetary
  // ceiling and its food and water. Raw metals still hold.
  const afterYear = advanceHours(state, 24 * 365);
  const earthYear = afterYear.locations.find((location) => location.id === "earth-surface")!;
  assert.ok(earthYear.population > 8_200_000_180 && earthYear.population < 12_500_000_000,
    `Earth population grows over a year with medicine secure, not collapses (got ${earthYear.population})`);
  assert.ok((earthYear.inventory["raw-metals"] ?? 0) > 0,
    `Earth raw metal stock stays above zero after a year (got ${earthYear.inventory["raw-metals"]})`);
  assert.equal("capacities" in earthYear.colony!, false,
    "a year of market ticks creates no Infrastructure capacity on Earth");
});

test("surplus to people: a surplus posts a transport job, people arrive only by ship, depleted deposits lower the need, births and deaths run at any population, no threshold", () => {
  // Surplus detection and need size, pure. Seed Luna is below target on
  // food and water, so it has no surplus, and its need is 14,040,863
  // people: supportable room binds, not Infrastructure, which is binned
  // in step 18. Seed Luna holds 21.31 food and 21.31 water, so food
  // supports about 15,290,864 people over a 30 day horizon, minus the
  // 1,250,000 people already there. Ceiling room is far larger, about
  // 59 million. Step 10: medicine is not part of the surplus check, so
  // Luna would still have no surplus here on food and water alone.
  const seedState = createInitialState();
  const seedLuna = seedState.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(hasEssentialSurplus(seedLuna), false, "seed Luna is below target on food and water, so no surplus");
  assert.deepEqual(computeSurplusPeopleNeed(seedLuna, 43_000_000), { totalPersons: 14_040_863 },
    "the need is the smallest of ceiling room and supportable room, and supportable room binds first");
  // Step 19: the natural growth threshold is scrapped. There is no
  // getNaturalGrowthThreshold and no isNaturalGrowthEligible any more,
  // births and deaths run at any population, for any colony that exists.

  const countFrom = (events: string[], word: string): number => {
    const found = events.find((event) => event.includes(word));
    return found ? Number(found.split(":")[1].trim().split(" ")[0]) : 0;
  };
  const makeSurplusState = () => {
    const state = createInitialState();
    for (const company of state.companies) company.active = false;
    const luna = state.locations.find((location) => location.id === "luna-surface")!;
    luna.inventory.food = 1000;
    luna.inventory.water = 1000;
    luna.inventory.medicine = 1000;
    // Raw metal stock stays above zero. Step 18: there is no
    // Infrastructure for a raw metal deficit to fall any more, so the
    // stock is just kept realistic while this test measures the surplus.
    luna.inventory["raw-metals"] = 100;
    return { state, luna };
  };

  // No need without a surplus: seed Luna, with no deliveries, posts no
  // people need in 30 days, and its streak stays 0.
  const noSurplus = createInitialState();
  for (const company of noSurplus.companies) company.active = false;
  const noSurplusAfter = advanceHours(noSurplus, 24 * 30);
  assert.equal(noSurplusAfter.peopleContracts.length, 0, "no surplus means no people need is posted");
  assert.equal(noSurplusAfter.locations.find((location) => location.id === "luna-surface")!.colony!.surplusStreakDays, 0,
    "the surplus streak stays 0 without a surplus");

  // A surplus posts a people need after 7 consecutive days, not before.
  // Six days of surplus posts nothing, the seventh day posts one
  // passenger contract for 24 people, one ship load, the contract cap.
  // The need itself is about 17 million, so the cap binds, not the need.
  let surplus = makeSurplusState();
  surplus.state = advanceHours(surplus.state, 24 * 6);
  assert.equal(surplus.state.peopleContracts.length, 0, "six days of surplus posts no need yet");
  assert.equal(surplus.state.locations.find((location) => location.id === "luna-surface")!.colony!.surplusStreakDays, 6);
  surplus.state = advanceHours(surplus.state, 24);
  const lunaAfterWeek = surplus.state.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(lunaAfterWeek.colony!.surplusStreakDays, 7, "seven consecutive surplus days");
  assert.equal(surplus.state.peopleContracts.length, 1, "one people need is posted on the seventh day");
  const contract = surplus.state.peopleContracts[0];
  assert.equal(contract.purpose, "passenger", "passengers come first, for new residents");
  assert.equal(contract.passengerCount, 24, "the contract is capped at one ship load of 24, the need is far larger");
  assert.ok(contract.passengerCount <= MAX_PEOPLE_PER_CONTRACT, "a posted contract never exceeds one ship load");
  assert.equal(contract.originId, "earth-surface", "the home world is the source");
  assert.equal(contract.issuerName, "Earth Central Committee");
  assert.equal("rewardCredits" in contract, false, "a surplus people need carries no colony-funded reward");
  assert.equal("escrowedCredits" in contract, false, "a surplus people need carries no escrow");

  // No growth without transport: with the need posted and no ship sent,
  // Luna population is still about 1,250,000 after the surplus week,
  // natural growth adds only a handful of people in a week.
  assert.ok(lunaAfterWeek.population > 1_250_000 && lunaAfterWeek.population < 1_251_000,
    `a posted need adds no people by itself, only a ship does (got ${lunaAfterWeek.population})`);

  // Population and demand rise after transport: accept the offer, board
  // the passengers on the player ship at Earth, fly them to Luna, and
  // Luna grows by the transported passengers, with demand rising with it.
  let carried = acceptPeopleContract(surplus.state, contract.id, "SW-001");
  carried = boardPeopleContract(carried, contract.id);
  assert.equal(carried.ships.find((ship) => ship.id === "SW-001")!.passengersOnboard, 24, "24 passengers board by ship");
  carried = launchShip(carried, "SW-001", "luna-surface");
  for (let day = 0; day < 30; day += 1) {
    carried = advanceHours(carried, 24);
    const ship = carried.ships.find((item) => item.id === "SW-001")!;
    if (ship.locationId === "luna-surface" && ship.status === "docked") break;
  }
  const arrivedLuna = carried.locations.find((location) => location.id === "luna-surface")!;
  assert.ok(arrivedLuna.population >= lunaAfterWeek.population + 24 && arrivedLuna.population < lunaAfterWeek.population + 200,
    `population rises by the 24 transported passengers, plus a little natural growth on the flight (got ${arrivedLuna.population})`);
  assert.ok(Math.abs(arrivedLuna.consumptionPerDay.food! - 0.0584) < 0.001, "demand rises with population, about 1,250,000 people at 0.0000000467 units of food per person per day");
  const deliveredContract = carried.peopleContracts.find((item) => item.id === contract.id)!;
  assert.equal(deliveredContract.status, "completed", "the transport contract completes on delivery");
  // Step 18: a second need may already be posted, because Luna still
  // has surplus and room under its cap. Growth is bounded by transport,
  // one ship load at a time, not by a capacity number any more.
  assert.equal(new Set(carried.peopleContracts.map((item) => item.id)).size, carried.peopleContracts.length,
    "no contract is posted twice");

  // Depleted deposits lower the need: a large colony where the ceiling
  // binds. With high richness deposits, the need is
  // 19,125,000 people. With every deposit depleted, the ceiling bonus
  // falls to 0 and the need is 7,300,000.
  const bigState = createInitialState();
  const bigLuna = bigState.locations.find((location) => location.id === "luna-surface")!;
  bigLuna.population = 40_000_000;
  bigLuna.colony!.populationGroups = {
    residents: 39_999_966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  bigLuna.inventory.food = 10_000_000;
  bigLuna.inventory.water = 10_000_000;
  bigLuna.inventory.medicine = 100_000;
  assert.deepEqual(computeSurplusPeopleNeed(bigLuna, 43_000_000), { totalPersons: 19_125_000 },
    "with high richness deposits, ceiling room is 53,750,000 times 1.1 minus 40,000,000");
  const depletedBig = structuredClone(bigLuna);
  for (const deposit of depletedBig.deposits) deposit.remainingReserveT = 0;
  assert.deepEqual(computeSurplusPeopleNeed(depletedBig, 43_000_000), { totalPersons: 7_300_000 },
    "with depleted deposits, ceiling room is 43,000,000 times 1.1 minus 40,000,000, so the need is smaller");

  // Step 19: there is no threshold any more. Births and deaths run at
  // any population. At 1,250,000 people, with secure essentials and
  // 100 percent development, a year records births, and population
  // grows. At 10,000 people, natural births run too.
  const smallState = createInitialState();
  const smallLuna = smallState.locations.find((location) => location.id === "luna-surface")!;
  smallLuna.development = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
  smallLuna.inventory.food = 100000;
  smallLuna.inventory.water = 100000;
  smallLuna.inventory.medicine = 100000;
  smallLuna.colony!.lastPopulationUpdateHours = 0;
  const smallEvents = updateColonyPopulation(smallLuna, 24 * 365);
  assert.ok(countFrom(smallEvents, "births recorded") > 0, "with no threshold, natural births run at 1,250,000 people");
  assert.ok(smallLuna.population > 1_250_000, "with no threshold, population grows by natural growth, not only by transport");
  const thresholdState = createInitialState();
  const thresholdLuna = thresholdState.locations.find((location) => location.id === "luna-surface")!;
  thresholdLuna.development = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
  thresholdLuna.population = 10000;
  thresholdLuna.colony!.populationGroups = {
    residents: 9966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  thresholdLuna.inventory.food = 100000;
  thresholdLuna.inventory.water = 100000;
  thresholdLuna.inventory.medicine = 100000;
  thresholdLuna.colony!.lastPopulationUpdateHours = 0;
  const thresholdEvents = updateColonyPopulation(thresholdLuna, 24 * 365);
  assert.ok(countFrom(thresholdEvents, "births recorded") > 0, "at 10,000 people, natural births run");

  // Overcrowding: inside the 10 percent margin over the cap, demand per
  // person rises, births fall to zero, deaths double, and emigration
  // quadruples. Luna's ceiling is 43,000,000, with a deposit bonus to
  // 53,750,000, so 54,000,000 people are above the cap and inside the
  // margin. The demand factor is checked directly, not through a run,
  // so deaths over the run cannot move the number under test.
  const crowdedState = createInitialState();
  const crowdedLuna = crowdedState.locations.find((location) => location.id === "luna-surface")!;
  crowdedLuna.population = 54_000_000;
  crowdedLuna.colony!.populationGroups = {
    residents: 53_999_966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  crowdedLuna.inventory.food = 100000;
  crowdedLuna.inventory.water = 100000;
  crowdedLuna.inventory.medicine = 100000;
  refreshPopulationDemand(crowdedLuna);
  applyOvercrowdingDemand(crowdedLuna, 43_000_000);
  assert.equal(crowdedLuna.consumptionPerDay.food, 3.02616,
    "inside the margin, 54,000,000 people use 54,000,000 times 0.0000000467 times 1.2 units of food per day");
  const overcrowdedState = createInitialState();
  const overcrowdedLuna = overcrowdedState.locations.find((location) => location.id === "luna-surface")!;
  overcrowdedLuna.development = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
  overcrowdedLuna.population = 54_000_000;
  overcrowdedLuna.colony!.populationGroups = {
    residents: 53_999_966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  overcrowdedLuna.inventory.food = 100000;
  overcrowdedLuna.inventory.water = 100000;
  overcrowdedLuna.inventory.medicine = 100000;
  overcrowdedLuna.colony!.lastPopulationUpdateHours = 0;
  const overcrowdedEvents = updateColonyPopulation(overcrowdedLuna, 24 * 365, 43_000_000);
  const roomyState = createInitialState();
  const roomyLuna = roomyState.locations.find((location) => location.id === "luna-surface")!;
  roomyLuna.development = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
  roomyLuna.population = 19000;
  roomyLuna.colony!.populationGroups = {
    residents: 18966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
    birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
  };
  roomyLuna.inventory.food = 100000;
  roomyLuna.inventory.water = 100000;
  roomyLuna.inventory.medicine = 100000;
  roomyLuna.colony!.lastPopulationUpdateHours = 0;
  const roomyEvents = updateColonyPopulation(roomyLuna, 24 * 365, 43_000_000);
  assert.equal(countFrom(overcrowdedEvents, "births recorded"), 0, "inside the margin, births fall to zero");
  assert.ok(countFrom(overcrowdedEvents, "deaths recorded") > countFrom(roomyEvents, "deaths recorded"),
    "inside the margin, deaths double");
  assert.ok(countFrom(overcrowdedEvents, "residents emigrated") > countFrom(roomyEvents, "residents emigrated"),
    "inside the margin, emigration quadruples");

  // The loop runs backwards when deliveries stop: after the surplus
  // posts a need, stock falls to zero, the streak resets, no new need
  // is posted, and population declines over a year with no deliveries.
  let backwards = makeSurplusState();
  backwards.state = advanceHours(backwards.state, 24 * 7);
  assert.equal(backwards.state.peopleContracts.length, 1, "the surplus posts a need first");
  const backwardsLuna = backwards.state.locations.find((location) => location.id === "luna-surface")!;
  backwardsLuna.inventory.food = 0;
  backwardsLuna.inventory.water = 0;
  backwardsLuna.inventory.medicine = 0;
  backwards.state = advanceHours(backwards.state, 24 * 365);
  const backwardsAfter = backwards.state.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(backwardsAfter.colony!.surplusStreakDays, 0, "without stock, the surplus streak resets and the need stops");
  assert.equal(backwards.state.peopleContracts.filter((item) => item.destinationId === "luna-surface" && item.status === "available").length, 0,
    "no new need is posted once the surplus is gone");
  assert.ok(backwardsAfter.population < 1_250_000, `population declines when deliveries stop (got ${backwardsAfter.population})`);
  assert.equal(SURPLUS_DAYS_REQUIRED, 7, "the surplus must hold for 7 consecutive days before it posts a need");
});

test("Luna population demand uses the workbook-agreed food and water baselines", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  // Step 13: the per person rates are the ITC style rates, food and water
  // 0.0000000467 units per person per day, not the old 0.002.
  assert.equal(luna.colony!.consumptionPerPersonPerDay!.food, 0.0000000467);
  assert.equal(luna.colony!.consumptionPerPersonPerDay!.water, 0.0000000467);
  refreshPopulationDemand(luna);
  assert.equal(luna.consumptionPerDay.food, 0.058375);
  assert.equal(luna.consumptionPerDay.water, 0.058375);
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
test("colony expansion demand follows a plain market fact: food and water at or above target", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  // Step 19: Luna now produces food and water of its own, 0.00375 and
  // 0.005125 units a day, which would dominate the supportable
  // population here. This test is about the market fact, so production
  // is zeroed to keep supportable stock driven, as it was at 120 people.
  luna.productionPerDay.food = 0;
  luna.productionPerDay.water = 0;
  luna.inventory.food = 0;
  luna.targetStock.food = 100;
  luna.consumptionPerDay.food = 0;
  luna.marketCapacity.food = 1000;
  refreshMarketNeedProfiles(luna, state.simTick);
  assert.equal(luna.marketNeeds.food!.expansionDemandT, 0);
  // Step 15: the controller growth flag is gone. Expansion demand is a
  // plain market fact now: food and water both at or above target, and
  // population pressing on its population cap, at or above 90 percent.
  // Step 18: Infrastructure is binned, so the cap here is the
  // supportable population from food and water, which is stock driven.
  // A small stock and target put 135 people at about 95 percent of a
  // 143 person supportable population, so the colony wants expansion:
  // 12 percent of its 0.0002 target, 0.000024 units.
  luna.population = 135;
  luna.inventory.food = 0.0002;
  luna.inventory.water = 0.0002;
  luna.targetStock.food = 0.0002;
  luna.targetStock.water = 0.0002;
  refreshMarketNeedProfiles(luna, state.simTick);
  assert.ok(Math.abs(luna.marketNeeds.food!.expansionDemandT - 0.000024) < 0.000000001,
    `expansion demand is 12 percent of the 0.0002 target (got ${luna.marketNeeds.food!.expansionDemandT})`);
  luna.inventory.water = 0.0001;
  refreshMarketNeedProfiles(luna, state.simTick);
  assert.equal(luna.marketNeeds.food!.expansionDemandT, 0,
    "short of water, the colony wants no expansion, with no controller deciding");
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

test("colony founding: a surveyed Mars is founded by ship, a generated world uses the same path, and a founded colony dies out to one person and is rescued by ship", () => {
  // Seed: Mars has a profile, is surveyed, and has no location, no colony
  // and no market. Mars is a Planet, size 4, environmental class 3.
  const seedState = createInitialState();
  const marsProfile = seedState.worlds.find((world) => world.id === "mars")!;
  assert.equal(marsProfile.surveyed, true, "robotic Mars survey missions are underway in the seed, so Mars is surveyed");
  assert.equal(marsProfile.archetypeId, "planet");
  assert.equal(marsProfile.populationSizeClass, 4);
  assert.equal(marsProfile.intrinsicEnvironmentalClass, 3);
  assert.equal(seedState.locations.some((location) => location.worldProfileId === "mars"), false, "Mars has no economic location at the start");
  assert.equal(getPopulationCeilingForProfile(marsProfile), 2_250_000_000, "Mars is a Planet size 4 at 2,250,000,000");
  assert.equal(canFoundWorld(seedState, marsProfile).foundable, true);
  assert.equal(FOUNDING_PLAYER_FIRST_SHARE, 0.6, "the player is offered 60 percent of founding contracts first");

  // The stage registry is the modular extension point. Built in stages run
  // in order, survey, first wave, colony, market. A later step registers
  // its own stage after them, for example a development or terraforming
  // stage, without rewriting founding.
  assert.deepEqual(listColonyStageIds(), ["survey", "first-wave", "colony", "market"]);
  registerColonyStage({ id: "test-development", label: "Test development", description: "Test only.", isComplete: () => true });
  assert.deepEqual(listColonyStageIds(), ["survey", "first-wave", "colony", "market", "test-development"]);
  assert.throws(() => registerColonyStage({ id: "survey", label: "Duplicate", description: "Test only.", isComplete: () => true }), /already registered/);
  assert.throws(() => unregisterColonyStage("survey"), /cannot be unregistered/);
  unregisterColonyStage("test-development");
  assert.deepEqual(listColonyStageIds(), ["survey", "first-wave", "colony", "market"]);

  // The 60/40 split: a random value below 0.6 offers the contract to the
  // player first, at or above 0.6 it goes straight to an AI.
  const splitPlayer = postFoundingOpportunity(createInitialState(), "mars", { randomValue: 0.5 });
  assert.equal(splitPlayer.foundingOpportunities[0].offeredTo, "player");
  const splitAi = postFoundingOpportunity(createInitialState(), "mars", { randomValue: 0.8 });
  assert.equal(splitAi.foundingOpportunities[0].offeredTo, "ai");

  // No founding without a survey, and a gas giant surface cannot be
  // founded as a colony, only as a rotational work site.
  const unsurveyedProfile: WorldProfile = { ...marsProfile, id: "unsurveyed-world", name: "Unsurveyed World", surveyed: false };
  const noSurveyState = createInitialState();
  noSurveyState.worlds = [...noSurveyState.worlds, unsurveyedProfile];
  assert.throws(() => postFoundingOpportunity(noSurveyState, "unsurveyed-world"), /not been surveyed/);
  const gasGiantProfile: WorldProfile = { ...marsProfile, id: "gas-giant-test", name: "Test Giant", archetypeId: "gas-giant", populationSizeClass: 0, intrinsicEnvironmentalClass: 1, radiusKm: 69911, surveyed: true };
  const gasGiantState = createInitialState();
  gasGiantState.worlds = [...gasGiantState.worlds, gasGiantProfile];
  assert.equal(canFoundWorld(gasGiantState, gasGiantProfile).foundable, false);
  assert.throws(() => postFoundingOpportunity(gasGiantState, "gas-giant-test"), /ceiling of 0/);

  // The starter: Earth to Mars by heavy chemical ship is 66.34375 days,
  // so supplies are double the travel time, 134 days, with a 30 day
  // minimum. 20 first settlers at 0.002 units of food and water per person
  // per day need 5.36 units each, and 0.089333 units of medicine.
  assert.equal(estimateFoundingTravelDays(createInitialState(), marsProfile), 66.34375);
  assert.equal(computeFoundingSupplyDays(10), 30, "a trip within 30 days gets 30 days");
  assert.equal(computeFoundingSupplyDays(30), 30, "a 30 day trip gets 30 days, fixed 4 Dec 2026 at Callum's request");
  assert.equal(computeFoundingSupplyDays(60), 120, "a 2 month trip gets 4 months");
  assert.equal(computeFoundingSupplyDays(120), 240, "a 4 month trip gets 8 months");
  assert.deepEqual(computeFoundingStarter(66.34375, 20), {
    firstSettlers: 20,
    supplyDays: 134,
    starterEssentialsT: { food: 5.36, water: 5.36, medicine: 0.089333 },
    starterMachineryT: 2,
    starterHabitationPartsT: 2,
    // Step 9, Option C: a starter stock of 20 units of raw metals, a stock,
    // not a capacity, and no mine. It equals the founding raw metals
    // target stock and exactly one refining batch.
    starterRawMetalsT: 20
  });

  // The player offer times out after one year and goes to an AI at random.
  let timeoutState = postFoundingOpportunity(createInitialState(), "mars", { offeredTo: "player" });
  timeoutState = advanceHours(timeoutState, 24 * 366);
  assert.equal(timeoutState.foundingOpportunities[0].offeredTo, "ai", "after one year the player offer times out and goes to an AI");
  assert.equal(timeoutState.foundingOpportunities[0].status, "offered", "the timed out offer is still open, now for an AI");

  // Post the Mars opportunity, offered to the player first, by the Earth
  // Central Committee. No colony money, no founding grant, no budget.
  let state = createInitialState();
  for (const company of state.companies) company.active = false;
  state = postFoundingOpportunity(state, "mars", { offeredTo: "player" });
  const opportunity = state.foundingOpportunities[0];
  assert.equal(opportunity.id, "FND-001");
  assert.equal(opportunity.issuerName, "Earth Central Committee");
  assert.equal(opportunity.firstSettlers, 20, "20 first settlers, the starting value in the agreed 20 to 50 range");
  assert.equal(opportunity.supplyDays, 134);
  assert.equal(opportunity.starterEssentialsT.food, 5.36);
  assert.equal(opportunity.starterMachineryT, 2, "machinery to start development, not to finish it, a very bottom baseline");
  assert.equal(opportunity.expiresAtHours - opportunity.offeredAtHours, 365 * 24, "one year timeout");

  // No colony without the delivery: 30 days pass with the offer open and
  // no landing site, no colony and no market appear.
  state = advanceHours(state, 24 * 30);
  assert.equal(state.locations.some((location) => location.id === "mars-surface"), false, "no colony appears without the delivery");

  // Accept by delivering the first wave, not by paying a fee. Acceptance
  // creates the landing site, with surveyed deposits and no colony and
  // no market yet, and posts the first settlers people contract.
  state = acceptFoundingOpportunity(state, opportunity.id);
  const acceptedOpportunity = state.foundingOpportunities[0];
  const site = state.locations.find((location) => location.id === "mars-surface")!;
  assert.equal(site.colony, undefined, "acceptance alone founds nothing, the first wave must arrive");
  assert.deepEqual(site.marketNeeds, {}, "no market before the first wave arrives");
  const rawMetalsDeposit = site.deposits.find((deposit) => deposit.commodityId === "raw-metals")!;
  assert.ok(rawMetalsDeposit.remainingReserveT > 100000, "Mars raw metals reserve is real scale, radius squared from the planet base");
  assert.ok(site.deposits.some((deposit) => deposit.commodityId === "water" && deposit.remainingReserveT > 1000000000), "Mars water ice is real scale");
  const foundingContract = state.peopleContracts.find((contract) => contract.id === acceptedOpportunity.peopleContractId)!;
  assert.equal(foundingContract.passengerCount, 20);
  assert.equal(foundingContract.purpose, "passenger", "passengers first, for new residents");
  assert.equal(foundingContract.originId, "earth-surface", "the home world is the source");
  assert.equal(foundingContract.issuerName, "Earth Central Committee");
  assert.equal("rewardCredits" in foundingContract, false, "a founding people contract carries no colony-funded reward");
  assert.equal("escrowedCredits" in foundingContract, false, "a founding people contract carries no escrow");

  // Cargo leg: a second player ship carries the first wave cargo. Shipped
  // amounts are rounded up to whole units, cargo loads in 1 units slots:
  // food 6, water 6, medicine 1, machinery 2, habitation parts 2, which
  // is 17 units of an 18 units hold.
  // Step 9: live Earth medicine stock is 680 units and grows, because
  // the factories make 7.142 units a day against about 4.43 units a day
  // of use at the step 17 ITC rate, so medicine is marketable. Set the
  // stock to 600 units, above the 500 units target, so the first wave
  // can load its 1 units.
  const earthForCargo = state.locations.find((location) => location.id === "earth-surface")!;
  earthForCargo.inventory.medicine = 600;
  const cargoShip = { ...structuredClone(state.ships.find((ship) => ship.id === "SW-001")!), id: "SW-002", name: "Founding Cargo 02", cargo: {} };
  state.ships.push(cargoShip);
  state = loadCargo(state, "SW-002", "food", 6);
  state = loadCargo(state, "SW-002", "water", 6);
  state = loadCargo(state, "SW-002", "medicine", 1);
  state = loadCargo(state, "SW-002", "machinery", 2);
  state = loadCargo(state, "SW-002", "habitation-parts", 2);
  state = launchShip(state, "SW-002", "mars-surface");
  for (let day = 0; day < 120; day += 1) {
    state = advanceHours(state, 24);
    const ship = state.ships.find((item) => item.id === "SW-002")!;
    if (ship.locationId === "mars-surface" && ship.status === "docked") break;
  }
  const dockedCargo = state.ships.find((ship) => ship.id === "SW-002")!;
  assert.equal(dockedCargo.locationId, "mars-surface", "the cargo ship reaches Mars");
  assert.equal(dockedCargo.status, "docked");
  assert.equal(dockedCargo.cargo.food, 6, "cargo is held aboard at a founding site, never sold into a market that does not exist");
  state = unloadFoundingCargo(state, "SW-002");
  const siteAfterUnload = state.locations.find((location) => location.id === "mars-surface")!;
  assert.equal(siteAfterUnload.inventory.food, 6, "the first wave cargo is unloaded into the site");
  assert.equal(siteAfterUnload.inventory.machinery, 2);
  assert.equal(siteAfterUnload.colony, undefined, "cargo alone founds nothing, the settlers must arrive by ship too");

  // People leg: the first settlers travel by ship from the home world.
  // No people appear without a ship.
  let carried = acceptPeopleContract(state, foundingContract.id, "SW-001");
  carried = boardPeopleContract(carried, foundingContract.id);
  assert.equal(carried.ships.find((ship) => ship.id === "SW-001")!.passengersOnboard, 20, "20 passengers board by ship");
  carried = launchShip(carried, "SW-001", "mars-surface");
  for (let day = 0; day < 120; day += 1) {
    carried = advanceHours(carried, 24);
    const ship = carried.ships.find((item) => item.id === "SW-001")!;
    if (ship.locationId === "mars-surface" && ship.status === "docked") break;
  }
  state = carried;
  const mars = state.locations.find((location) => location.id === "mars-surface")!;
  const foundedOpportunity = state.foundingOpportunities[0];
  assert.equal(foundedOpportunity.status, "founded", "the colony is founded when the first settlers, essentials and machinery arrive");
  assert.ok(mars.colony, "a colony appears with the first wave");
  assert.equal(mars.population, 20, "the colony starts with the 20 first settlers");
  assert.equal("capacities" in mars.colony!, false,
    "a founded colony starts with no Infrastructure capacity: step 9 gives the colony a 20 units starter stock of raw metals, and step 18 binned the raw metal deficit fall with Infrastructure");
  assert.ok((mars.inventory["raw-metals"] ?? 0) >= 19.9 && (mars.inventory["raw-metals"] ?? 0) <= 20,
    `the founded colony starts with the 20 units starter stock of raw metals, less a little goods decay (got ${mars.inventory["raw-metals"]})`);
  assert.equal((mars.productiveCapacities ?? []).length, 0, "a founded colony starts with no capacities, and no mine");
  assert.equal(mars.colony!.environmentalClass, 3, "the colony keeps Mars environmental class 3");
  assert.equal(mars.development!.levelPercent, 0, "development starts at the very bottom baseline");
  assert.equal(mars.targetStock.food, 42, "target stock is the ITC stockpile target, 42 units, not the starter stock");
  assert.equal(mars.marketNeeds.food!.reserveTargetT, 42, "a market appears with the stockpile target and market needs");
  assert.equal("credits" in mars.colony!, false, "a founded colony holds no money");
  const completedFoundingContract = state.peopleContracts.find((contract) => contract.id === foundingContract.id)!;
  assert.equal(completedFoundingContract.status, "completed", "the founding people contract completes on delivery");
  const marsRawMetals = mars.deposits.find((deposit) => deposit.commodityId === "raw-metals")!;
  assert.equal(marsRawMetals.baseAnnualExtractionT, 1400,
    "Mars raw metals reference rate is still 1,400 units a year, for richness and ceiling bonus");
  assert.equal(getDepositExtractionRatePerDay(marsRawMetals, mars), 0,
    "Mars extracts nothing with no mine, even though the deposit is huge: step 9, no extraction capacity means no extraction");

  // A generated world, with a different name, uses the same founding path.
  // The delivery is simulated directly here, population and inventory set
  // to the starter amounts, to prove the path is generic, not a Mars script.
  const generatedProfile: WorldProfile = { ...marsProfile, id: "new-terra", name: "New Terra", radiusKm: 5000, surveyed: true };
  state.worlds = [...state.worlds, generatedProfile];
  state = postFoundingOpportunity(state, "new-terra", { offeredTo: "player" });
  const generatedOpportunity = state.foundingOpportunities.find((item) => item.worldProfileId === "new-terra")!;
  state = acceptFoundingOpportunity(state, generatedOpportunity.id);
  const generatedSite = state.locations.find((location) => location.id === "new-terra-surface")!;
  generatedSite.population = generatedOpportunity.firstSettlers;
  generatedSite.inventory.food = generatedOpportunity.starterEssentialsT.food;
  generatedSite.inventory.water = generatedOpportunity.starterEssentialsT.water;
  generatedSite.inventory.medicine = generatedOpportunity.starterEssentialsT.medicine;
  generatedSite.inventory.machinery = generatedOpportunity.starterMachineryT;
  generatedSite.inventory["habitation-parts"] = generatedOpportunity.starterHabitationPartsT;
  state = tryCompleteFounding(state, generatedOpportunity.id);
  const generatedColony = state.locations.find((location) => location.id === "new-terra-surface")!;
  assert.equal("capacities" in generatedColony.colony!, false, "the generated world gets no Infrastructure capacity either");
  assert.equal(generatedColony.population, 20);
  assert.ok((generatedColony.inventory["raw-metals"] ?? 0) >= 19.9 && (generatedColony.inventory["raw-metals"] ?? 0) <= 20,
    "the generated world gets the same 20 units starter stock of raw metals");
  assert.ok(generatedColony.marketNeeds.food!.reserveTargetT > 0, "the generated world gets the same market");
  assert.equal("credits" in generatedColony.colony!, false, "the generated colony holds no money either");

  // If deliveries stop, the founded colony declines to 1 person. Stock is
  // drained, essentials are gone, and population falls by births, deaths
  // and emigration, but never below 1, and the colony is not deleted.
  const foundedMars = state.locations.find((location) => location.id === "mars-surface")!;
  foundedMars.inventory.food = 0;
  foundedMars.inventory.water = 0;
  foundedMars.inventory.medicine = 0;
  let hours = foundedMars.colony!.lastPopulationUpdateHours ?? 0;
  for (let year = 0; year < 200 && foundedMars.population > 1; year += 1) {
    hours += 24 * 365;
    updateColonyPopulation(foundedMars, hours, getPlanetaryCeiling(state, foundedMars));
  }
  assert.equal(foundedMars.population, 1, "a colony dies out to one person, never to zero");
  assert.ok(foundedMars.colony, "the colony stays at 1 person until population recovers");
  refreshPopulationProduction(foundedMars);
  assert.equal(foundedMars.productionPerDay.food, 0, "at population 1, production stops");
  assert.deepEqual(processProductiveCapacityTick(foundedMars, 6, state.simHours).producedT, {}, "at population 1, aggregate capacities produce nothing");

  // Rescue: a ship brings 20 passengers from the home world. Raw metals
  // are topped up first. Step 18: there is no Infrastructure capacity
  // for a raw metal deficit to fall any more, so the top up is just
  // stock for refining while the rescue ship is in flight.
  foundedMars.inventory["raw-metals"] = 100;
  const rescueShip = { ...structuredClone(state.ships.find((ship) => ship.id === "SW-001")!), id: "SW-003", name: "Rescue 03", cargo: {}, locationId: "earth-surface", status: "docked" as const, destinationId: undefined, activePeopleContractId: undefined, activeContractId: undefined, routeOrder: undefined, passengersOnboard: 0 };
  state.ships.push(rescueShip);
  let rescue = offerPeopleFromHomeWorld(state, "mars-surface", "passenger", 20);
  const rescueContract = rescue.peopleContracts.find((contract) => contract.destinationId === "mars-surface" && contract.status === "available" && contract.passengerCount === 20)!;
  rescue = acceptPeopleContract(rescue, rescueContract.id, "SW-003");
  rescue = boardPeopleContract(rescue, rescueContract.id);
  rescue = launchShip(rescue, "SW-003", "mars-surface");
  for (let day = 0; day < 120; day += 1) {
    rescue = advanceHours(rescue, 24);
    const ship = rescue.ships.find((item) => item.id === "SW-003")!;
    if (ship.locationId === "mars-surface" && ship.status === "docked") break;
  }
  const rescuedMars = rescue.locations.find((location) => location.id === "mars-surface")!;
  assert.equal(rescuedMars.population, 21, "the colony is rescued by ship, population rises above 1");
  // Step 13: production needs people and development together. At 0
  // percent development a rescued colony still makes nothing, as in ITC,
  // so give it full development and production resumes.
  rescuedMars.development = { levelPercent: 100, installedMachineryT: 3600, installedRoboticsUnits: 0 };
  refreshPopulationProduction(rescuedMars);
  assert.ok((rescuedMars.productionPerDay.food ?? 0) > 0, "production resumes once population is above 1 and the colony has development");
});

test("development and terraforming: machinery installs gradually and raises development, robotics multiplies production separately, and a founded Mars terraforms through the registered stages", () => {
  // Machinery cap, scaled 2,000 to 4,000 units by size class, decided
  // 4 Dec 2026 after Callum shared ITC screenshots: Luna size 2 is
  // 2,800 units, Mars size 4 is 3,600 units, Earth size 5 is 4,000 units.
  const seedProfiles = createInitialState().worlds;
  assert.equal(getMaxMachineryT(getWorldProfile(seedProfiles, "luna-surface")), 2800);
  assert.equal(getMaxMachineryT(getWorldProfile(seedProfiles, "mars")), 3600);
  assert.equal(getMaxMachineryT(getWorldProfile(seedProfiles, "earth")), 4000);

  // Population need is 10 percent of the world's ceiling, capped at
  // 20,000,000, decided 4 Dec 2026: a fixed 20,000,000 would leave
  // small planetoids and asteroid bases unable to develop ever.
  assert.equal(getDevelopmentPopulationNeedPersons(getWorldProfile(seedProfiles, "luna-surface")), 4_300_000);
  assert.equal(getDevelopmentPopulationNeedPersons(getWorldProfile(seedProfiles, "mars")), 20_000_000);
  assert.equal(getDevelopmentPopulationNeedPersons(getWorldProfile(seedProfiles, "earth")), 20_000_000);
  const asteroidProfile: WorldProfile = {
    ...getWorldProfile(seedProfiles, "mars"), id: "test-asteroid", name: "Test Asteroid",
    archetypeId: "asteroid", populationSizeClass: 2, surveyed: true
  };
  assert.equal(getDevelopmentPopulationNeedPersons(asteroidProfile), 120,
    "an asteroid class 2, cap 1,200, needs only 120 people to provide its services");
  assert.equal(computeDevelopmentPercent(asteroidProfile, 1200, 2800), 100,
    "a small world can reach 100 percent development at its own scale, it is not blocked by a fixed 20,000,000 need");
  assert.ok(Math.abs(computeDevelopmentPercent(getWorldProfile(seedProfiles, "mars"), 520017, 41) - 0.029612) < 0.000001,
    "ITC Mars, 41 of 3,600 units machinery and 520,017 people, gives about 0.03 percent, close to 0.0256 in the screenshots");
  assert.ok(Math.abs(computeDevelopmentPercent(getWorldProfile(seedProfiles, "earth"), 9267636495, 4000) - 100) < 0.01,
    "ITC Earth, full machinery and 9,267,636,495 people, gives about 100 percent");

  // No development without delivered machinery: Luna with a development
  // state and no committed machinery stock installs nothing in 30 days.
  const noDeliveryState = createInitialState();
  const lunaNoDelivery = noDeliveryState.locations.find((location) => location.id === "luna-surface")!;
  lunaNoDelivery.development = { levelPercent: 0, installedMachineryT: 0, installedRoboticsUnits: 0 };
  assert.equal(advanceDevelopment(lunaNoDelivery, getWorldProfile(noDeliveryState.worlds, "luna-surface"), 34, 30), 0,
    "no committed machinery stock means no installation and no development rise");
  assert.equal(lunaNoDelivery.development.levelPercent, 0);

  // Found Mars directly, through the founding stages, not by decree:
  // post, accept, deliver the first wave stock by hand, then complete.
  let state = createInitialState();
  state = postFoundingOpportunity(state, "mars", { offeredTo: "player" });
  const opportunity = state.foundingOpportunities[0];
  state = acceptFoundingOpportunity(state, opportunity.id);
  const site = state.locations.find((location) => location.worldProfileId === "mars")!;
  site.inventory.food = 6;
  site.inventory.water = 6;
  site.inventory.medicine = 1;
  site.inventory.machinery = 2;
  site.inventory["habitation-parts"] = 2;
  site.population = 20;
  state = tryCompleteFounding(state, opportunity.id);
  assert.equal(state.foundingOpportunities[0].status, "founded", "the colony is founded when the first wave arrives");
  const marsSite = state.locations.find((location) => location.worldProfileId === "mars")!;
  assert.ok(marsSite.colony, "Mars has a colony");
  assert.equal(marsSite.development?.levelPercent, 0, "a new colony starts at 0 percent development");
  assert.equal(marsSite.colony!.environmentalClass, 3, "Mars starts at environmental class 3");
  const marsProfile = () => getWorldProfile(state.worlds, "mars");

  // The stage registry: development and terraforming register their own
  // stages after the built in founding stages, in that order.
  assert.deepEqual(listColonyStageIds(), ["survey", "first-wave", "colony", "market"]);
  registerDevelopmentTerraformingStages();
  assert.deepEqual(listColonyStageIds(), ["survey", "first-wave", "colony", "market", "development", "terraforming"]);

  // Terraforming stalls without its stage goods: Mars has no machinery
  // left in stock after founding, so one year of work moves nothing.
  assert.equal(advanceTerraforming(state, marsSite, 20, 365).progressDeltaPercent, 0,
    "terraforming stalls without the stage goods in stock, it does not invent them");
  assert.equal(marsProfile().terraformingProgress.stageI, 0);

  // Development is machinery and population together: with only 20
  // people, Mars needs 20,000,000 to provide its services, so even
  // with machinery installed its development stays near 0.
  marsSite.inventory.machinery = 3600;
  reserveDevelopmentStock(marsSite, "machinery", 3600);
  assert.equal(advanceDevelopment(marsSite, marsProfile(), 20, 180), 360,
    "installation is workforce rate limited, 20 workers at 0.1 t a day for 180 days");
  assert.equal(marsSite.development!.installedMachineryT, 360);
  assert.ok(marsSite.development!.levelPercent < 0.01,
    "20 people cannot develop a planet, development stays near 0 even with machinery installed");
  assert.equal(marsSite.inventory.machinery + marsSite.development!.installedMachineryT, 3600,
    "machinery moves from stock into installed assets without being created or lost");

  // With 20,000,000 people, the population need is met, so development
  // follows the machinery share: 360 t of 3,600 t is 10 percent.
  marsSite.population = 20_000_000;
  assert.equal(advanceDevelopment(marsSite, marsProfile(), 20, 0), 0,
    "no days means no new installation, but development is recalculated from population");
  assert.equal(marsSite.development!.levelPercent, 10, "development rises gradually, to 10 percent, not at once");
  assert.equal(advanceDevelopment(marsSite, marsProfile(), 20, 1620), 3240,
    "the remaining 3,240 t installs over 1,620 more days");
  assert.equal(marsSite.development!.levelPercent, 100, "development reaches 100 percent when machinery is full and the population need is met");
  assert.equal(advanceDevelopment(marsSite, marsProfile(), 20, 100), 0,
    "no machinery is installed past the world maximum");

  // Development does not decay on its own: with the population back
  // to 20, the stored 100 percent stays, it just cannot rise further
  // until the population is there again. Production below is for 20
  // people, as in the earlier steps.
  marsSite.population = 20;
  assert.equal(advanceDevelopment(marsSite, marsProfile(), 20, 0), 0);
  assert.equal(marsSite.development!.levelPercent, 100, "a fall in population does not instantly un-develop a colony");

  // Terraforming through the registered stages: development is complete,
  // so the next registry step runs the terraforming stage for one day.
  // Machinery is topped up to 100 t, one stage I installation, so one
  // day moves stage I by about 0.0055 percent. Slow, very slow.
  marsSite.inventory.machinery = 100;
  assert.equal(advanceColonyStages(state, state.foundingOpportunities[0]), "terraforming",
    "the registered terraforming stage runs after development is complete");
  assert.equal(marsProfile().terraformingProgress.stageI, 0.005479, "one day at one installation moves stage I by 0.005479 percent");
  assert.equal(marsProfile().terraformingProgress.stageII, 0, "stage II cannot start while stage I is incomplete");
  unregisterDevelopmentTerraformingStages();
  assert.deepEqual(listColonyStageIds(), ["survey", "first-wave", "colony", "market"]);

  // Terraforming is slow: 10 more years at one installation moves stage
  // I to about 20 percent, nowhere near complete.
  const tenYears = advanceTerraforming(state, marsSite, 20, 3650);
  assert.ok(tenYears.progressDeltaPercent > 19 && tenYears.progressDeltaPercent < 21, "10 years of work is about 20 percent of one stage");
  assert.ok(marsProfile().terraformingProgress.stageI > 19 && marsProfile().terraformingProgress.stageI < 25, "stage I is still far from complete after 10 years");
  assert.equal(marsProfile().terraformingProgress.stageII, 0, "stage II still waits on stage I");

  // Stage I completes after 50 years at one installation. Habitability
  // improves: food and water multiply by 1.1, needs fall by 5 percent,
  // and medicine does not multiply yet, it waits for stage III.
  const stageOne = advanceTerraforming(state, marsSite, 20, 14600);
  assert.equal(stageOne.completedStage, "stageI", "stage I completes after about 50 years at one installation");
  assert.equal(marsProfile().terraformingProgress.stageI, 100);
  assert.equal(marsProfile().terraformingStagesCompleted, 1);
  assert.equal(marsProfile().terraformingPendingClassRises, 1, "a completed stage waits as a pending class rise, for the player to take or leave");
  assert.equal(marsSite.colony!.terraformingStagesCompleted, 1);
  assert.equal(getTerraformingFoodWaterMultiplier(1), 1.1);
  assert.equal(getTerraformingNeedFactor(1), 0.95);
  refreshPopulationProduction(marsSite);
  assert.equal(marsSite.consumptionPerPersonPerDay?.food, 0.0000000444, "needs fall 5 percent after stage I, food use is 0.0000000444 units per person per day at the step 13 rate");
  assert.ok(Math.abs(getPopulationProductionPerPersonPerDay(marsSite) - 0.0000000378) < 0.0000000001,
    "production is base 0.0000000572 x habit 0.6 x development 1.0 x terraforming 1.1 at step 13 rates");
  const afterStageOne = getPopulationProductionPerDay(marsSite);
  assert.equal(afterStageOne.food, 0.000001, "20 people at that rate make a millionth of a unit of food a day");
  assert.equal(marsSite.productionPerDay.medicine, 0,
    "step 9: people make no medicine, and Mars has no medicine factory, so stage I does not create any");

  // Stage II is water and foods: 50 t of each in stock is one
  // installation, and 50 years completes it. Stage III cannot start on
  // Mars, its potential is stage-i-ii, a hard limit.
  marsSite.inventory.water = 50;
  marsSite.inventory.food = 50;
  const stageTwo = advanceTerraforming(state, marsSite, 20, 18250);
  assert.equal(stageTwo.completedStage, "stageII", "stage II completes after 50 years at one installation");
  assert.equal(marsProfile().terraformingStagesCompleted, 2);
  assert.equal(marsProfile().terraformingPendingClassRises, 2);
  assert.equal(getTerraformingFoodWaterMultiplier(2), 1.25, "stage 2 gives a bigger water and food multiplier");
  assert.equal(getTerraformingNeedFactor(2), 0.9);
  assert.deepEqual(allowedTerraformingStages("stage-i-ii"), ["stageI", "stageII"]);
  assert.equal(advanceTerraforming(state, marsSite, 20, 365).progressDeltaPercent, 0,
    "Mars cannot attempt stage III, its potential is stage-i-ii");
  assert.equal(marsProfile().terraformingProgress.stageIII, 0);

  // A planet 4 can go to 5 or stay 4. Taking the first pending rise
  // moves Mars to class 4 with the ceiling unchanged at 2,250,000,000.
  // Taking the second moves it to class 5, Earthlike, and the ceiling
  // rises to the Planet size 5 row at 12,500,000,000. A third rise is
  // refused, there is nothing pending.
  assert.equal(getTerraformingCeilingForProfile(marsProfile()), 2_250_000_000);
  assert.equal(applyTerraformingClassRise(state, "mars"), true);
  assert.equal(getTerraformingEffectiveEnvironmentalClass(marsProfile()), 4);
  assert.equal(marsSite.colony!.environmentalClass, 4);
  assert.equal(getTerraformingCeilingForProfile(marsProfile()), 2_250_000_000, "class 4 keeps the pre-terra ceiling");
  assert.equal(applyTerraformingClassRise(state, "mars"), true);
  assert.equal(getTerraformingEffectiveEnvironmentalClass(marsProfile()), 5);
  assert.equal(marsSite.colony!.environmentalClass, 5);
  assert.equal(getTerraformingCeilingForProfile(marsProfile()), 12_500_000_000, "class 5 reads the Earthlike ceiling row");
  assert.equal(getPlanetaryCeiling(state, marsSite), 12_500_000_000);
  assert.equal(applyTerraformingClassRise(state, "mars"), false, "no pending rise is left to take");

  // Robotics is separate from development: Luna at 7 percent development
  // produces about 0.0000000016 units per person per day at step 13
  // rates. Installing 1,000 robotics units multiplies that by 1.05,
  // a low multiplier, and development percent does not move. The daily
  // totals are measurable at this scale now: the per person rate rounds
  // to 10 places, 0.0000000016, times 1,250,000 people is 0.002 units
  // a day, and the per person rate still carries the multiplier.
  const roboticsState = createInitialState();
  const luna = roboticsState.locations.find((location) => location.id === "luna-surface")!;
  luna.development = { levelPercent: 7, installedMachineryT: 1, installedRoboticsUnits: 0 };
  refreshPopulationProduction(luna);
  assert.ok(Math.abs(getPopulationProductionPerPersonPerDay(luna) - 0.0000000016) < 0.0000000001);
  assert.equal(luna.productionPerDay.food, 0.002,
    "1,250,000 people at that rate make 0.002 units of food a day");
  assert.equal(advanceRobotics(luna, getWorldProfile(roboticsState.worlds, "luna-surface"), 1000, 10, 100), 1000,
    "10 workers install 1 robotics unit each per day for 100 days");
  assert.equal(luna.development.installedRoboticsUnits, 1000);
  assert.equal(luna.development.levelPercent, 7, "robotics installation does not raise development percent");
  assert.equal(luna.development.installedMachineryT, 1, "robotics installation does not change machinery");
  refreshPopulationProduction(luna);
  assert.ok(Math.abs(getPopulationProductionPerPersonPerDay(luna) - 0.0000000017) < 0.0000000001,
    "robotics multiplies production by 1.05, a low multiplier, not a doubling");
  assert.equal(luna.productionPerDay.food, 0.002125, "robotics multiplies the daily total by 1.05 too");
  assert.equal(advanceRobotics(luna, getWorldProfile(roboticsState.worlds, "luna-surface"), 0, 10, 10), 0,
    "no delivered robotics units means no installation");
  const noDevelopment = structuredClone(luna);
  delete noDevelopment.development;
  assert.equal(advanceRobotics(noDevelopment, getWorldProfile(roboticsState.worlds, "luna-surface"), 100, 10, 10), 0,
    "robotics needs a development state to install into");

  // Stage III, on a generated world with stage-i-iii potential, using
  // the same founding path and the same stage order, with a different
  // name. The colony is at 0 percent development, so food production
  // is 0 through all three stages: the terraforming multiplier applies
  // to a zero base until the colony develops. Needs still fall with
  // each stage, and stage III still unlocks local medicine production.
  let terraState = createInitialState();
  const terraProfile: WorldProfile = {
    ...getWorldProfile(terraState.worlds, "mars"),
    id: "new-terra",
    name: "New Terra",
    surveyed: true,
    terraformingPotential: "stage-i-iii",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 }
  };
  terraState.worlds = [...terraState.worlds, terraProfile];
  terraState = postFoundingOpportunity(terraState, "new-terra", { offeredTo: "player" });
  terraState = acceptFoundingOpportunity(terraState, terraState.foundingOpportunities[0].id);
  const terraSite = terraState.locations.find((location) => location.worldProfileId === "new-terra")!;
  terraSite.inventory.food = 6;
  terraSite.inventory.water = 6;
  terraSite.inventory.medicine = 1;
  terraSite.inventory.machinery = 2;
  terraSite.inventory["habitation-parts"] = 2;
  terraSite.population = 20;
  terraState = tryCompleteFounding(terraState, terraState.foundingOpportunities[0].id);
  assert.equal(terraState.foundingOpportunities[0].status, "founded", "a generated world uses the same founding path");
  const terraSiteFounded = terraState.locations.find((location) => location.worldProfileId === "new-terra")!;
  const terraProfileNow = () => getWorldProfile(terraState.worlds, "new-terra");
  terraSiteFounded.inventory.machinery = 100;
  assert.equal(advanceTerraforming(terraState, terraSiteFounded, 20, 18250).completedStage, "stageI");
  terraSiteFounded.inventory.water = 50;
  terraSiteFounded.inventory.food = 50;
  assert.equal(advanceTerraforming(terraState, terraSiteFounded, 20, 18250).completedStage, "stageII");
  refreshPopulationProduction(terraSiteFounded);
  const afterStageTwo = getPopulationProductionPerDay(terraSiteFounded);
  assert.equal(afterStageTwo.food, 0,
    "after stage II, food production is still 0 at 0 percent development: the multiplier waits for development");
  assert.equal(terraSiteFounded.productionPerDay.medicine, 0,
    "after stage II, there is still no medicine without a factory: stage III multiplies a factory, it does not create one");
  assert.equal(advanceTerraforming(terraState, terraSiteFounded, 20, 18250).completedStage, "stageIII",
    "stage III completes after 50 years at one installation, on a world whose potential allows it");
  assert.equal(terraProfileNow().terraformingStagesCompleted, 3);
  assert.equal(getTerraformingFoodWaterMultiplier(3), 1.5);
  assert.equal(getTerraformingMedicineMultiplier(3), 1.5, "stage III allows medicine to be produced locally");
  assert.equal(getTerraformingNeedFactor(3), 0.85);
  refreshPopulationProduction(terraSiteFounded);
  assert.equal(terraSiteFounded.consumptionPerPersonPerDay?.food, 0.0000000397, "needs fall 15 percent after three stages");
  const afterStageThree = getPopulationProductionPerDay(terraSiteFounded);
  assert.equal(afterStageThree.food, 0,
    "after stage III, food production is still 0 at 0 percent development");
  assert.equal(terraSiteFounded.productionPerDay.medicine, 0,
    "after stage III, medicine still needs a factory: the stage III multiplier applies to a factory rate, not to people");
  assert.equal(getTerraformingEffectiveEnvironmentalClass(terraProfileNow()), 3,
    "New Terra stays at its pre-terra class when no rise is taken");
  assert.equal(getTerraformingCeilingForProfile(terraProfileNow()), 2_250_000_000,
    "a world that stays at its class keeps its pre-terra ceiling");
});

test("step 9 stripped model: people make food and water and no medicine, medicine comes from a factory gated on organic materials", () => {
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;

  // People make food and water only. The population production list has
  // no medicine in it, and a colony with no medicine factory records no
  // medicine production, so its medicine deficit is real.
  assert.deepEqual([...POPULATION_PRODUCTION_COMMODITIES], ["food", "water"]);
  const lunaRates = getPopulationProductionPerDay(luna);
  assert.ok("food" in lunaRates && "water" in lunaRates);
  assert.equal("medicine" in lunaRates, false, "people make no medicine");
  assert.equal(luna.productionPerDay.medicine, 0, "Luna has no medicine factory, so it records no medicine production");
  assert.equal(canProduceMedicine(luna), false, "Luna has no organic materials, so it cannot make medicine");
  assert.equal(getOrganicMaterialsAvailabilityPercent(luna), 0);

  // Earth keeps its medicine factories in the seed, so early solar demand
  // is met. Two medical factories, as in the ITC screenshots, each 3.571 t
  // per day, 7.142 t per day together, at the ITC starting recipe of 0.5 t
  // of food per tonne of medicine. Earth starts with organic materials at
  // 33 percent availability, so the gate is open.
  assert.equal(getOrganicMaterialsAvailabilityPercent(earth), 33, "Earth starts with organic materials at 33 percent");
  assert.equal(canProduceMedicine(earth), true);
  const earthMedicine = (earth.productiveCapacities ?? []).filter((capacity) => capacity.capability === "medicine");
  assert.equal(earthMedicine.length, 2, "Earth has two medical factories");
  assert.equal(earth.productionPerDay.medicine, 7.142, "Earth medicine production is the factory rate, not a population rate");
  for (const factory of earthMedicine) {
    assert.equal(factory.baseOutputPerDay.medicine, 3.571);
    assert.ok(Math.abs((factory.inputPerDay.food ?? 0) - 0.5 * 3.571) < 0.0001,
      "each tonne of medicine costs 0.5 t of food, the ITC starting recipe");
  }

  // A medicine factory with no organic material makes nothing and eats
  // nothing: it is blocked, and the food input stays in stock.
  const noOrganic = structuredClone(luna);
  noOrganic.inventory.food = 100;
  noOrganic.productiveCapacities = [{
    id: "test-medicine-no-organic", capability: "medicine",
    baseOutputPerDay: { medicine: 2 }, effectiveOutputPerDay: { medicine: 2 },
    inputPerDay: { food: 1 }, workforceRequired: 0, installedAtTick: 0
  }];
  const blocked = processProductiveCapacityTick(noOrganic, 6, 0);
  assert.equal(blocked.producedT.medicine, undefined, "no organic material, no medicine");
  assert.ok(blocked.blockedCapacityIds.includes("test-medicine-no-organic"));
  assert.equal(noOrganic.inventory.food, 100, "a blocked factory consumes no food");
  refreshPopulationProduction(noOrganic);
  assert.equal(noOrganic.productionPerDay.medicine, 0);

  // The same factory on a world with organic materials at 33 percent
  // produces medicine and eats food at the recipe rate: 2 t per day of
  // medicine is 0.5 t in six hours, costing 0.25 t of food.
  const withOrganic = structuredClone(noOrganic);
  withOrganic.deposits.push(createDeposit(
    "test-organic", "Test organic material deposits", "organic-materials",
    330000, 1000, 330, 495, "high", true, 33));
  assert.equal(canProduceMedicine(withOrganic), true);
  refreshPopulationProduction(withOrganic);
  assert.equal(withOrganic.productionPerDay.medicine, 2, "the factory rate is the medicine production rate");
  const produced = processProductiveCapacityTick(withOrganic, 6, 0);
  assert.ok(Math.abs((produced.producedT.medicine ?? 0) - 0.5) < 0.000001,
    "a medicine factory produces its rated output in six hours");
  assert.ok(Math.abs((produced.consumedInputsT.food ?? 0) - 0.25) < 0.000001,
    "each unit of medicine costs 0.5 food");

  // Stage III multiplies a factory rate by 1.5, when local medicine
  // production unlocks. It does not create medicine on its own.
  withOrganic.colony!.terraformingStagesCompleted = 3;
  refreshPopulationProduction(withOrganic);
  assert.equal(withOrganic.productionPerDay.medicine, 3, "stage III multiplies the factory rate by 1.5");
});

test("step 9 extraction is driven by mines, and resources show availability and remaining supply", () => {
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const lunaRaw = luna.deposits.find((deposit) => deposit.commodityId === "raw-metals")!;
  const lunaCapacityRate = luna.productiveCapacities!
    .find((capacity) => capacity.capability === "extraction")!
    .effectiveOutputPerDay["raw-metals"]!;

  // Luna extracts 1.007 units per day from its one mine at 66 percent
  // availability and 13.113 percent development. The rate is the mine
  // rate times availability times the development factor, not a fixed
  // annual rate.
  assert.ok(Math.abs(getDepositExtractionRatePerDay(lunaRaw, luna) - 650 / 365 * getExtractionDevelopmentFactor(luna)) < 0.000001);
  assert.equal(getDepositAvailabilityPercent(lunaRaw), 66);

  // No extraction capacity means no extraction, even though the deposit
  // holds 45,500 t. A deposit with 0 percent availability also extracts
  // nothing.
  const noMine = structuredClone(luna);
  noMine.productiveCapacities = [];
  assert.equal(getDepositExtractionRatePerDay(noMine.deposits.find((deposit) => deposit.commodityId === "raw-metals")!, noMine), 0,
    "no mine, no extraction, even with a huge deposit");
  const noAvailability = structuredClone(luna);
  noAvailability.deposits.find((deposit) => deposit.commodityId === "raw-metals")!.availabilityPercent = 0;
  assert.equal(getDepositExtractionRatePerDay(noAvailability.deposits.find((deposit) => deposit.commodityId === "raw-metals")!, noAvailability), 0,
    "0 percent availability extracts nothing");

  // Two mines extract more than one: two capacities at the Luna mine rate
  // give twice the rate, 2 times the mine rate times 66 percent.
  const twoMines = structuredClone(luna);
  twoMines.productiveCapacities = [0, 1].map((index) => ({
    id: `test-luna-mine-${index}`, capability: "extraction" as const,
    baseOutputPerDay: { "raw-metals": lunaCapacityRate },
    effectiveOutputPerDay: { "raw-metals": lunaCapacityRate },
    inputPerDay: {}, workforceRequired: 0, installedAtTick: 0
  }));
  assert.ok(Math.abs(
    getDepositExtractionRatePerDay(twoMines.deposits.find((deposit) => deposit.commodityId === "raw-metals")!, twoMines)
    - 2 * lunaCapacityRate * 0.66 * getExtractionDevelopmentFactor(luna)) < 0.000001, "two mines extract twice as much as one");

  // Display: a finite resource shows both its availability percent of
  // maximum output and its remaining supply in tonnes, and years left at
  // the current rate, so the player can see when it will run out. A
  // renewable resource shows availability and no remaining supply.
  const earthRawDisplay = getDepositDisplay(earth.deposits.find((deposit) => deposit.commodityId === "raw-metals")!, earth);
  assert.equal(earthRawDisplay.availabilityPercent, 50);
  assert.equal(earthRawDisplay.remainingReserveT, 612106);
  assert.equal(earthRawDisplay.renewable, false);
  assert.ok(earthRawDisplay.yearsRemaining !== null && earthRawDisplay.yearsRemaining > 62 && earthRawDisplay.yearsRemaining < 63,
    `Earth raw metals last about 62 years at the current rate (got ${earthRawDisplay.yearsRemaining})`);
  const earthOrganicDisplay = getDepositDisplay(earth.deposits.find((deposit) => deposit.commodityId === "organic-materials")!, earth);
  assert.equal(earthOrganicDisplay.availabilityPercent, 33);
  assert.equal(earthOrganicDisplay.remainingReserveT, 330000);
  assert.equal(earthOrganicDisplay.renewable, false);
  const lunaWaterDisplay = getDepositDisplay(luna.deposits.find((deposit) => deposit.commodityId === "water")!, luna);
  assert.equal(lunaWaterDisplay.availabilityPercent, 6);
  assert.equal(lunaWaterDisplay.renewable, true, "water is renewable, it does not run out");
  assert.equal(lunaWaterDisplay.yearsRemaining, null, "a renewable resource has no remaining supply");
  assert.equal(isRenewableCommodity("water"), true);
  assert.equal(isRenewableCommodity("raw-metals"), false);

  // The display surfaces in the Earth cargo list, where the player
  // already looks at Earth supply. No new UI screen is built here.
  const rows = buildEarthCargoList(earth);
  const rawRow = rows.find((row) => row.commodityId === "raw-metals")!;
  assert.equal(rawRow.deposit?.availabilityPercent, 50);
  assert.equal(rawRow.deposit?.remainingReserveT, 612106);
  const organicRow = rows.find((row) => row.commodityId === "organic-materials")!;
  assert.equal(organicRow.deposit?.availabilityPercent, 33);
  assert.equal(organicRow.deposit?.remainingReserveT, 330000);
  const foodRow = rows.find((row) => row.commodityId === "food")!;
  assert.equal(foodRow.deposit, undefined, "food has no deposit, so it has no deposit display");
  assert.ok(getLocationDepositDisplay(earth).length >= 5, "every Earth deposit has display data");
});

test("step 9 terraforming to Max tier generates organic materials visibly and opens the medicine gate", () => {
  const state = createInitialState();
  const marsProfile = getWorldProfile(state.worlds, "mars");
  marsProfile.terraformingPendingClassRises = 2;
  marsProfile.terraformingClassRisesApplied = 0;
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const marsSite = structuredClone(luna);
  marsSite.id = "mars-test-surface";
  marsSite.worldProfileId = "mars";
  marsSite.name = "Mars Test";
  marsSite.population = 20;
  marsSite.colony!.environmentalClass = 3;
  marsSite.development = { levelPercent: 0, installedMachineryT: 0, installedRoboticsUnits: 0 };
  state.locations.push(marsSite);
  const site = state.locations.find((location) => location.id === "mars-test-surface")!;

  // Mars has no organic materials before terraforming, so a medicine
  // factory could not produce there.
  assert.equal(canProduceMedicine(site), false);
  assert.equal(site.deposits.some((deposit) => deposit.commodityId === "organic-materials"), false);

  // Taking both pending class rises moves Mars to class 5, Max tier. The
  // organic deposit is created with availability 0 and no reserve, so the
  // gate is still closed: a facility cannot be built until generation
  // starts.
  assert.equal(applyTerraformingClassRise(state, "mars"), true);
  assert.equal(applyTerraformingClassRise(state, "mars"), true);
  assert.equal(site.colony!.environmentalClass, 5);
  const deposit = site.deposits.find((item) => item.commodityId === "organic-materials")!;
  assert.ok(deposit, "reaching Max tier creates an organic materials deposit");
  assert.equal(deposit.availabilityPercent, 0);
  assert.equal(deposit.remainingReserveT, 0);
  assert.equal(canProduceMedicine(site), false, "availability 0 still blocks medicine");

  // Generation rises 1 percent per year, visibly, in the development
  // state and in the deposit. After one year the gate is open.
  assert.ok(Math.abs(advanceOrganicMaterialsGeneration(state, site, 365) - 1) < 0.000001,
    "one year of generation raises availability by 1 percent");
  assert.ok(Math.abs((site.development!.organicMaterialsAvailabilityPercent ?? 0) - 1) < 0.000001,
    "the development state records the rising number");
  assert.equal(deposit.availabilityPercent, 1);
  assert.ok(deposit.remainingReserveT > 0, "the reserve grows with availability");
  assert.equal(canProduceMedicine(site), true, "availability above 0 opens the medicine gate");

  // Generation caps at 33 percent, the same as Earth's starting value,
  // and the reserve reaches the body scaled organic base reserve.
  advanceOrganicMaterialsGeneration(state, site, 365 * 32);
  assert.equal(deposit.availabilityPercent, ORGANIC_GENERATION_MAX_PERCENT);
  assert.equal(deposit.availabilityPercent, 33);
  assert.ok(Math.abs(deposit.remainingReserveT - getDepositReserveForBody("planet", "organic-materials", 3389.5)) < 1,
    `a terraformed Mars reaches its scaled organic base reserve at 33 percent (got ${deposit.remainingReserveT})`);
  assert.equal(advanceOrganicMaterialsGeneration(state, site, 365), 0, "generation stops at the cap");
});

test("step 10 medicine is a mortality and growth modifier, not a famine essential: a medicine shortage slows growth but does not starve a colony", () => {
  // The modifiers are starting values, to tune, not final rules: a
  // medicine shortage cuts births by 30 percent and raises deaths by
  // 20 percent, so a colony with medicine grows significantly faster
  // than one without, as in ITC.
  assert.equal(MEDICINE_SHORT_BIRTH_FACTOR, 0.7, "a medicine shortage cuts births by 30 percent");
  assert.equal(MEDICINE_SHORT_DEATH_FACTOR, 1.2, "a medicine shortage raises deaths by 20 percent");

  const countFrom = (events: string[], word: string): number => {
    const found = events.find((event) => event.includes(word));
    return found ? Number(found.split(":")[1].trim().split(" ")[0]) : 0;
  };
  // A high class test colony at the 10,000 person natural growth
  // threshold, 100 percent development, food and water secure, so
  // natural births and deaths run and the medicine modifier is visible.
  // Environmental class 5 is set on the clone so births run at full
  // rate; the point is the medicine split, not the class.
  const makeColony = (medicineStock: number) => {
    const state = createInitialState();
    const colony = state.locations.find((location) => location.id === "luna-surface")!;
    colony.development = { levelPercent: 100, installedMachineryT: 0, installedRoboticsUnits: 0 };
    colony.population = 10000;
    colony.colony!.environmentalClass = 5;
    colony.colony!.populationGroups = {
      residents: 9966, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
      birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
    };
    colony.inventory.food = 100000;
    colony.inventory.water = 100000;
    colony.inventory.medicine = medicineStock;
    colony.colony!.lastPopulationUpdateHours = 0;
    refreshPopulationProduction(colony);
    refreshPopulationDemand(colony);
    return colony;
  };

  // Essentials are split. Food and water secure is survival, medicine
  // secure is a bonus. With medicine in stock, both are secure. With
  // no medicine, food and water are still secure and medicine is not.
  const secureColony = makeColony(100000);
  assert.equal(isHardEssentialsSecure(secureColony), true, "food and water secure is survival");
  assert.equal(isMedicineSecure(secureColony), true, "medicine in stock is secure");
  const shortColony = makeColony(0);
  assert.equal(isHardEssentialsSecure(shortColony), true, "a medicine shortage does not make food and water insecure");
  assert.equal(isMedicineSecure(shortColony), false, "no medicine stock is not medicine secure");

  // Medicine secure grows, medicine short declines slightly, neither
  // collapses. With medicine, births run at the normal rate and deaths
  // at the normal rate. Without it, births fall 30 percent and deaths
  // rise 20 percent. A famine would stop births, run deaths at 2.5
  // times and emigration at 8 times, and take this colony to about
  // 9,770 in a year, so staying above 9,900 proves this is not famine.
  const secureEvents = updateColonyPopulation(secureColony, 24 * 365);
  const shortEvents = updateColonyPopulation(shortColony, 24 * 365);
  assert.ok(secureColony.population > 10000, `a medicine secure colony grows over a year (got ${secureColony.population})`);
  assert.ok(shortColony.population < 10000, `a medicine short colony declines slightly over a year (got ${shortColony.population})`);
  assert.ok(shortColony.population > 9900, `a medicine shortage does not collapse a colony in a year (got ${shortColony.population})`);
  assert.ok(secureColony.population > shortColony.population, "a colony with medicine grows faster than one without");
  assert.ok(countFrom(secureEvents, "births recorded") > countFrom(shortEvents, "births recorded"),
    "medicine secure records more births than medicine short");
  assert.ok(countFrom(secureEvents, "deaths recorded") < countFrom(shortEvents, "deaths recorded"),
    "medicine secure records fewer deaths than medicine short");

  // A surplus needs food and water only. A colony with food and water
  // at target, and no medicine at all, still has a surplus, so its
  // streak runs and it can post a people need. Food below target still
  // means no surplus.
  const surplusColony = makeColony(0);
  surplusColony.inventory.food = 1000;
  surplusColony.inventory.water = 1000;
  surplusColony.inventory.medicine = 0;
  assert.equal(hasEssentialSurplus(surplusColony), true, "food and water at target is a surplus, even with no medicine");
  surplusColony.inventory.food = 0;
  assert.equal(hasEssentialSurplus(surplusColony), false, "food below target is still no surplus");

  // A founded Mars with 20 people, food and water secure, no medicine,
  // survives a year and stays at 20. Step 19: births and deaths run at
  // any population now, but at 20 people the natural rates move less
  // than one person in a year, so the population still reads as 20,
  // with or without medicine. The medicine modifier shows at 10,000
  // people, above, where daily use is measurable.
  const makeMars = (medicineStock: number) => {
    const state = createInitialState();
    const mars = state.locations.find((location) => location.id === "luna-surface")!;
    mars.population = 20;
    mars.colony!.populationGroups = {
      residents: 20, contractWorkers: 0, rotationalWorkers: 0, dependants: 0, visitors: 0,
      birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
    };
    mars.inventory.food = 100000;
    mars.inventory.water = 100000;
    mars.inventory.medicine = medicineStock;
    mars.colony!.lastPopulationUpdateHours = 0;
    refreshPopulationProduction(mars);
    refreshPopulationDemand(mars);
    return mars;
  };
  const marsShort = makeMars(0);
  assert.equal(isHardEssentialsSecure(marsShort), true);
  // Step 17: at 20 people medicine use is 20 times 0.00000000066 units
  // a day, which rounds to 0, so there is no measurable daily use and
  // the colony reads as medicine secure. That is the ITC rate working
  // as intended, a 20 person colony uses effectively no medicine, and
  // at 20 people natural growth moves less than one person in a year
  // anyway, so a medicine shortage cannot kill it. The medicine
  // modifier shows at 10,000 people, above, where daily use is
  // measurable.
  assert.equal(isMedicineSecure(marsShort), true);
  updateColonyPopulation(marsShort, 24 * 365);
  assert.equal(marsShort.population, 20, "a founded colony with no medicine survives a year, it does not die from medicine shortage");
  const marsSecure = makeMars(100000);
  updateColonyPopulation(marsSecure, 24 * 365);
  assert.equal(marsSecure.population, 20, "at 20 people, natural growth moves less than one person in a year, with or without medicine");
});

// ---------------------------------------------------------------------------
// Step 15, 4 Dec 2026: the controller is binned, the market is the main
// objective. A colony is just wants, a company or the Earth Central
// Committee funds a subsidy with its own money, and the colony just
// gets the capacity. No controller, no colony money.
// ---------------------------------------------------------------------------

/** Found a New Terra colony on the generated world path, with starter stock only. */
function foundNewTerra(): { state: GameState; site: Location } {
  let state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const marsProfile = state.worlds.find((world) => world.id === "mars")!;
  const generatedProfile: WorldProfile = { ...marsProfile, id: "new-terra", name: "New Terra", radiusKm: 5000, surveyed: true };
  state.worlds = [...state.worlds, generatedProfile];
  state = postFoundingOpportunity(state, "new-terra", { offeredTo: "player" });
  const opportunity = state.foundingOpportunities.find((item) => item.worldProfileId === "new-terra")!;
  state = acceptFoundingOpportunity(state, opportunity.id);
  const site = state.locations.find((location) => location.id === "new-terra-surface")!;
  site.population = opportunity.firstSettlers;
  site.inventory.food = opportunity.starterEssentialsT.food;
  site.inventory.water = opportunity.starterEssentialsT.water;
  site.inventory.medicine = opportunity.starterEssentialsT.medicine;
  site.inventory.machinery = opportunity.starterMachineryT;
  site.inventory["habitation-parts"] = opportunity.starterHabitationPartsT;
  state = tryCompleteFounding(state, opportunity.id);
  return { state, site: state.locations.find((location) => location.id === "new-terra-surface")! };
}

test("step 15 a founded Mars gets its first mine through a market subsidy, with no controller", () => {
  const { state, site: mars } = foundNewTerra();
  assert.equal(mars.population, 20, "the founded colony starts with 20 settlers");
  assert.equal("capacities" in mars.colony!, false, "and no Infrastructure capacity for 20 settlers");
  assert.equal("controllerState" in mars.colony!, false, "a founded colony carries no controller state");
  assert.equal("credits" in mars.colony!, false, "the colony holds no money");
  const rawDeposit = mars.deposits.find((deposit) => deposit.commodityId === "raw-metals")!;
  assert.equal(rawDeposit.baseAnnualExtractionT, 1400, "the Mars raw deposit rates 1,400 units a year");
  assert.equal(getDepositExtractionRatePerDay(rawDeposit, mars), 0,
    "it extracts nothing with no mine, even though the deposit is huge");
  assert.equal(state.subsidyRequests.length, 0, "no subsidy requests at founding");

  // The market posts the request on its own: a deposit with no mine.
  // Raw metals first, because a colony with no extraction at all cannot
  // build anything once its starter stock is spent.
  const posted = postSubsidyRequests(state, () => 0.8);
  assert.equal(posted.length, 1, "one request a day, the top ranked mine");
  assert.equal(posted[0].id, "SUB-001");
  assert.equal(posted[0].commodityId, "raw-metals");
  assert.equal(posted[0].costCredits, 150000, "raw mine cost from the ITC menu, a starting value");
  assert.equal(posted[0].offeredTo, "ai", "a roll of 0.8 goes straight to the committee");
  assert.equal(posted[0].capacity.id, "new-terra-surface-extraction-raw-metals");
  assert.ok(Math.abs((posted[0].capacity.baseOutputPerDay["raw-metals"] ?? 0) - 1400 / 365 / 0.5) < 0.001,
    "the mine rates 7.671 units a day at full availability, from the 1,400 a year deposit");
  assert.equal(posted[0].status, "offered");
  assert.equal(getSubsidyRequest(state, posted[0].id)?.id, posted[0].id);

  // The same day posts the next mine, never a duplicate of the first.
  const again = postSubsidyRequests(state, () => 0.8);
  assert.equal(again.length, 1, "one more request, for the next mine");
  assert.equal(again[0].commodityId, "volatiles", "volatiles has the next largest stockpile need");
  assert.equal(again.filter((item) => item.commodityId === "raw-metals").length, 0, "no duplicate raw mine request");

  // The Earth Central Committee funds it with its own money, like a company.
  assert.equal(state.centralCommitteeCredits, 500000, "the committee starts with 500,000 credits, a starting value");
  const funded = fundSubsidyRequest(state, posted[0].id, "central-committee");
  assert.equal(funded.status, "funded");
  assert.equal(funded.fundedBy, "central-committee");
  assert.equal(state.centralCommitteeCredits, 350000, "the committee paid 150,000 from its own balance");
  assert.equal(funded.projectId, "sub-SUB-001");
  const project = mars.productiveCapacityProjects!.find((item) => item.id === funded.projectId)!;
  assert.equal(project.subsidyRequestId, posted[0].id, "the project remembers the subsidy that paid for it");
  assert.equal(project.status, "planning");

  // The settlers build it, paid by the subsidy: 20 people, 20 worker days, one day.
  const rawBefore = mars.inventory["raw-metals"];
  const machineryBefore = mars.inventory.machinery;
  const first = advanceProjectCycle(state, mars, 1);
  assert.equal(first.action, "commissioned", "a subsidised mine is built by the settlers in one day");
  assert.equal(project.status, "commissioned");
  assert.ok(mars.productiveCapacities!.some((capacity) => capacity.id === "new-terra-surface-extraction-raw-metals"),
    "the mine appears as an aggregate capacity, not a building");
  assert.equal(mars.inventory["raw-metals"], rawBefore - 5, "the mine cost 5 raw metals from starter stock");
  assert.equal(mars.inventory.machinery, machineryBefore - 2, "and 2 machinery");
  const rate = getDepositExtractionRatePerDay(rawDeposit, mars);
  assert.ok(rate > 1.9 && rate < 1.95, `the mine extracts about 1.92 units a day at 0 percent development (got ${rate})`);
  assert.equal("controllerState" in mars.colony!, false, "still no controller after the mine is built");
});

test("step 15 subsidy funding follows the 60 percent player first, 40 percent committee split, and the committee cannot overspend", () => {
  const { state, site: mars } = foundNewTerra();
  const posted = postSubsidyRequests(state, () => 0.5);
  assert.equal(posted[0].commodityId, "raw-metals");
  assert.equal(posted[0].offeredTo, "player", "a roll of 0.5 offers the mine to the player first");
  assert.throws(() => fundSubsidyRequest(state, posted[0].id, "central-committee"), /player/,
    "the committee cannot fund a request offered to the player first");
  const playerBefore = state.credits;
  fundSubsidyRequest(state, posted[0].id, "player");
  assert.equal(state.credits, playerBefore - 150000, "the player paid from their own balance");

  // A second mine, offered straight to the committee, funded by an AI company.
  const posted2 = postSubsidyRequests(state, () => 0.8);
  assert.equal(posted2[0].commodityId, "volatiles");
  assert.equal(posted2[0].offeredTo, "ai");
  const helios = state.companies.find((company) => company.id === "helios-freight")!;
  const heliosBefore = helios.credits;
  const funded2 = fundSubsidyRequest(state, posted2[0].id, "helios-freight");
  assert.equal(funded2.fundedBy, "helios-freight");
  assert.equal(helios.credits, heliosBefore - 150000, "Helios paid from its own balance, keeping its operating reserve");

  // The committee cannot fund what it cannot afford, and no money is invented.
  state.centralCommitteeCredits = 100000;
  const posted3 = postSubsidyRequests(state, () => 0.9);
  assert.equal(posted3[0].commodityId, "raw-fuels");
  assert.throws(() => fundSubsidyRequest(state, posted3[0].id, "central-committee"), /afford/,
    "the committee cannot fund a 150,000 mine with 100,000 credits");
  assert.equal(posted3[0].status, "offered", "the unfunded request stays offered for another funder");
  assert.equal("capacities" in mars.colony!, false, "nothing about the colony changed while funding was refused");
});

test("step 15 the market drives population for a year with no controller", () => {
  const state = createInitialState();
  state.companies.forEach((company) => { company.active = false; });
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  assert.equal("controllerState" in luna.colony!, false, "no controller state at seed");
  assert.equal("controllerState" in earth.colony!, false);
  assert.equal(state.subsidyRequests.length, 0, "no colony with a mine gap at seed, so the market posts nothing");
  assert.equal(state.centralCommitteeCredits, 500000);

  const after = advanceHours(state, 24 * 365);
  const lunaAfter = after.locations.find((location) => location.id === "luna-surface")!;
  const earthAfter = after.locations.find((location) => location.id === "earth-surface")!;
  assert.equal("controllerState" in lunaAfter.colony!, false, "a year of market ticks creates no controller state");
  assert.equal("controllerState" in earthAfter.colony!, false);
  assert.equal("capacities" in lunaAfter.colony!, false, "a year of market ticks creates no Infrastructure capacity");
  assert.equal("capacities" in earthAfter.colony!, false);
  assert.equal(after.subsidyRequests.length, 0, "Luna and Earth both have their mines, so the market still posts no requests");
  assert.ok(lunaAfter.population > 0, "Luna still has people after a year, from the population formula alone");
  assert.ok(earthAfter.population > 8_000_000_000, "Earth still holds over 8 billion people after a year");
  assert.ok(!after.activities.some((activity) => activity.message.includes("controller")),
    "nothing in the activity history mentions a controller any more");
});

test("step 15 a schema 22 save loads as schema 25 with subsidy requests kept and no controller state", () => {
  const state = createInitialState();
  const raw = JSON.parse(serializeGameState(state)) as Record<string, unknown>;
  raw.schemaVersion = 22;
  const luna = (raw.locations as Array<Record<string, unknown>>).find((item) => item.id === "luna-surface")!;
  (luna.colony as Record<string, unknown>).controllerState = { lastReviewedAtTick: 0, overallStatus: "stable" };
  raw.subsidyRequests = [{
    id: "SUB-001", locationId: "mars-surface", commodityId: "raw-metals", capability: "extraction",
    capacity: { id: "mars-surface-extraction-raw-metals", capability: "extraction", baseOutputPerDay: { "raw-metals": 7.671233 }, effectiveOutputPerDay: { "raw-metals": 7.671233 }, inputPerDay: {}, workforceRequired: 0, installedAtTick: 0 },
    requiredMaterialT: { "raw-metals": 5, machinery: 2 }, constructionWorkerDaysRequired: 20,
    costCredits: 150000, offeredTo: "ai", offeredAtHours: 0, expiresAtHours: 8760, status: "offered", createdAtTick: 0
  }];
  raw.centralCommitteeCredits = 350000;
  const loaded = deserializeGameState(JSON.stringify(raw));
  assert.equal(loaded.schemaVersion, 25);
  assert.equal(loaded.subsidyRequests.length, 1, "a schema 22 save that already carries a subsidy request keeps it");
  assert.equal(loaded.subsidyRequests[0].id, "SUB-001");
  assert.equal(loaded.centralCommitteeCredits, 350000, "the committee balance loads from the save");
  assert.equal("controllerState" in loaded.locations.find((location) => location.id === "luna-surface")!.colony!, false,
    "a legacy controller state is stripped on load");
});

test("step 16 a completed sale pays 5 percent tax to the Earth Central Committee", () => {
  assert.equal(TRADE_TAX_RATE, 0.05, "the trade tax is 5 percent, a starting value");
  // Settlement level: a company to company trade is taxed on the sale side.
  const buyer = { credits: 5000 };
  const seller = { credits: 100 };
  const committee = { credits: 500000 };
  const result = settleCompanyTrade(buyer, seller, 2000, committee);
  assert.equal(result.valueCredits, 2000, "the trade value is unchanged");
  assert.equal(result.taxCredits, 100, "5 percent of 2,000 is 100");
  assert.equal(buyer.credits, 3000, "the buyer pays the full price");
  assert.equal(seller.credits, 2000, "the seller keeps 95 percent of the sale");
  assert.equal(committee.credits, 500100, "the committee takes the 5 percent tax");
  // A rejected trade pays no tax.
  const buyer2 = { credits: 100 };
  const seller2 = { credits: 50 };
  const committee2 = { credits: 500000 };
  assert.throws(() => settleCompanyTrade(buyer2, seller2, 150, committee2), /insufficient credits/);
  assert.equal(committee2.credits, 500000, "a failed trade creates no tax");
  // Engine level: the player sells one unit of food to the Luna market.
  const state = createInitialState();
  const ship = state.ships.find((item) => item.id === "SW-001")!;
  ship.locationId = "luna-surface";
  ship.cargo = { food: 1 };
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const quote = quoteMarketDelivery(luna, "food", 1);
  assert.ok(quote.revenue > 0, "Luna is short of food, so the market pays for a delivery");
  const tax = tradeTaxCredits(quote.revenue);
  const sold = sellCargoToMarket(state, ship.id, "food", 1);
  assert.equal(sold.credits, state.credits + quote.revenue - tax,
    "the player keeps 95 percent of the sale revenue");
  assert.equal(sold.centralCommitteeCredits, 500000 + tax,
    "the committee balance grows by the 5 percent tax");
  assert.equal(sold.centralCommitteeTaxCollectedCredits, tax,
    "tax collected is tracked on the state, for the committee income record");
});

test("step 16 an AI company trades at a 250 credit margin it would have refused at 1,200", () => {
  // Two units of food already aboard, bound for Luna: the forecast
  // round-trip margin sits between the old 1,200 margin and the new
  // 250 margin, so the margin, not the route, decides.
  const refused = createInitialState();
  const refusedHelios = refused.companies.find((company) => company.id === "helios-freight")!;
  refused.companies.find((company) => company.id === "beltline-materials")!.active = false;
  refusedHelios.preferredCommodities = ["food"];
  refusedHelios.minimumMarginCredits = 1200;
  refused.ships.find((item) => item.id === "HF-001")!.cargo = { food: 2 };
  const refusedAfter = advanceHours(refused, 24);
  assert.equal(refusedAfter.ships.find((item) => item.id === "HF-001")!.status, "docked",
    "at a 1,200 margin the small food run is refused, and the ship stays docked");

  const accepted = createInitialState();
  const acceptedHelios = accepted.companies.find((company) => company.id === "helios-freight")!;
  accepted.companies.find((company) => company.id === "beltline-materials")!.active = false;
  acceptedHelios.preferredCommodities = ["food"];
  assert.equal(acceptedHelios.minimumMarginCredits, 250,
    "the seed margin is 250 now, a starting value, not 1,200");
  accepted.ships.find((item) => item.id === "HF-001")!.cargo = { food: 2 };
  const acceptedAfter = advanceHours(accepted, 24);
  const dispatched = acceptedAfter.ships.find((item) => item.id === "HF-001")!;
  assert.equal(dispatched.status, "in_transit", "at a 250 margin the same run is taken");
  assert.equal(dispatched.destinationId, "luna-surface");
  const forecast = acceptedAfter.activities
    .map((activity) => activity.message)
    .find((message) => message.includes("forecast round-trip margin"));
  assert.ok(forecast, "the dispatch records its forecast margin");
  const margin = Number(forecast!.match(/forecast round-trip margin ([\d,]+) cr/)![1].replace(/,/g, ""));
  assert.ok(margin >= 250 && margin < 1200,
    `the forecast margin ${margin} sits between the new 250 margin and the old 1,200 margin`);
});

test("step 16 the player pays a standard 50 credits a day in operating cost", () => {
  const state = createInitialState();
  assert.equal(state.credits, 400000, "the player starts with 400,000 credits");
  assert.equal(state.lastPlayerOperatingCostHours, 0);
  const afterDay = advanceHours(state, 24);
  assert.equal(afterDay.credits, 399950, "one day at 50 credits a day");
  assert.equal(afterDay.lastPlayerOperatingCostHours, 24);
  const afterWeek = advanceHours(state, 24 * 7);
  assert.equal(afterWeek.credits, 399650, "seven days at 50 credits a day");
  assert.equal(afterWeek.lastPlayerOperatingCostHours, 168);
  // The AI companies pay the same standard rate now, not 85 and 55.
  const helios = afterWeek.companies.find((company) => company.id === "helios-freight")!;
  const beltline = afterWeek.companies.find((company) => company.id === "beltline-materials")!;
  assert.equal(helios.dailyOperatingCostCredits, 50, "Helios was 85 a day, now 50, a starting value");
  assert.equal(beltline.dailyOperatingCostCredits, 50, "Beltline was 55 a day, now 50, a starting value");
  assert.equal(helios.minimumMarginCredits, 250, "Helios was 1,200, now 250, a starting value");
  assert.equal(beltline.minimumMarginCredits, 250, "Beltline was 900, now 250, a starting value");
});

test("step 17 medicine stripped to ITC levels, with a marginal development need factor", () => {
  // Step 17, 5 Dec 2026, agreed with Callum: medicine demand was
  // impossible, so it is stripped to the ITC level, an artificial silly
  // number. ITC Earth uses 38.62 units a week for 9,268,090,419 people,
  // 0.0004167 units per 100,000 people per week, which is 0.0000000005953
  // units per person per day. The base here is 0.0000000006, a starting
  // value, 0.00042 per 100,000 per week, close to ITC.
  assert.equal(POPULATION_CONSUMPTION_PER_PERSON_PER_DAY.medicine, 0.0000000006,
    "the medicine base rate is the ITC rate, not the old 0.0000333333");
  // Development makes medicine need marginally lower when developed and
  // marginally higher when not: 1.1 at 0 percent, 1.0 at 50 percent,
  // 0.9 at 100 percent.
  assert.equal(getMedicineDevelopmentNeedFactor(0), 1.1);
  assert.equal(getMedicineDevelopmentNeedFactor(50), 1);
  assert.equal(getMedicineDevelopmentNeedFactor(100), 0.9);
  const state = createInitialState();
  const earth = state.locations.find((location) => location.id === "earth-surface")!;
  // Earth is 100 percent developed, so its per person rate is the base
  // times 0.9, 0.00000000054 units a day, and its daily use is about
  // 4.43 units a day for 8.2 billion people, not 273,333.
  assert.equal(earth.consumptionPerPersonPerDay?.medicine, 0.00000000054);
  assert.ok(Math.abs((earth.consumptionPerDay.medicine ?? 0) - 4.428) < 0.001,
    `Earth medicine use is about 4.43 units a day (got ${earth.consumptionPerDay.medicine})`);
  // Two factories at 25 a week each make 7.142 a day, so Earth makes
  // more medicine than it uses, about 50 a week against about 31 a week,
  // and it is medicine secure, as in ITC. Crisis events, where medicine
  // would bite, are not in this step.
  assert.equal(earth.productionPerDay.medicine, 7.142);
  assert.equal(isMedicineSecure(earth), true, "Earth is medicine secure at ITC rates");
  // With medicine secure, Earth grows, about 1.8 per thousand a year,
  // instead of declining under the old medicine shortage.
  const afterYear = advanceHours(state, 24 * 365);
  const earthYear = afterYear.locations.find((location) => location.id === "earth-surface")!;
  assert.equal(isMedicineSecure(earthYear), true, "Earth stays medicine secure after a year");
  assert.ok(earthYear.population > 8_200_000_180,
    `Earth population grows over a year with medicine secure (got ${earthYear.population})`);
  assert.ok(earthYear.population < 12_500_000_000, "Earth population stays below its planetary ceiling");
});
