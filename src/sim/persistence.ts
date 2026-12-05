import type {
  CargoTransportContract, ColonyProfile, CommodityId, FacilityInstance, FoundingOpportunity, GameState, Location, ProductiveCapacity, ProductiveCapacityProject, SettlementDevelopment, ResourceSurveyMission, MarketOrder, MarketTrade, PeopleTransportContract
} from "./types";
import { COMMODITIES, createInitialState, SHIP_DESIGNS } from "./seed";
import { normaliseStockAllocations } from "./inventory";
import { FACILITY_DEFINITIONS, INDUSTRY_RECIPES } from "./economy";
import { migrateFacilitiesToProductiveCapacities } from "./productiveCapacity";
import { assertValidSimTick, hoursToTicks, tickToHours } from "./time";

export const SAVE_KEY = "starways-save-v1";
const CURRENT_SCHEMA_VERSION = 25;
const COMMODITY_IDS = new Set<string>(COMMODITIES.map((commodity) => commodity.id));
const CONTRACT_STATUSES = new Set([
  "available", "accepted", "picked_up", "completed", "expired", "breached"
]);
const PEOPLE_CONTRACT_STATUSES = new Set([
  "available", "accepted", "aboard", "working", "return_due", "returning", "completed", "expired", "breached"
]);

type PlainRecord = Record<string, unknown>;

function getShipFuelCapacityForPersistence(designId: string): number {
  return SHIP_DESIGNS.find((design) => design.id === designId)?.fuelCapacityT ?? 0;
}

function isRecord(value: unknown): value is PlainRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function mergeRecord<T extends object>(base: T | undefined, value: unknown): T | undefined {
  if (!isRecord(value)) return base;
  return { ...(base ?? {}), ...value } as T;
}

// Step 12, 4 Dec 2026, schema 22: plain units. One plain unit is 4,000
// cargo units, the same size as the old tonne, so a heavy ship holds 18
// units and a small ship holds 6. A schema 21 save holds cargo units, so
// every mass field is multiplied by 4,000 and every per unit price is
// divided by 4,000, because one plain unit is 4,000 times smaller than one
// cargo unit, so it costs 4,000 times less. Totals in credits are
// unchanged. This runs on the raw parsed save, before the overlay, so fresh
// seed defaults, which are already in plain units, are never multiplied.
// A schema 20 or earlier save already holds plain units, the old tonnes,
// so it needs no conversion at all and loads unchanged.
// Shipyard stock is a count of completed ships, not a mass, so it is never
// scaled. Step 11 scaled it by mistake when it divided a schema 20 save,
// which would have turned 12 completed ships into 0.003 ships.
const MASS_SCALE = 4000;

function multiplyCommodityMap(record: PlainRecord, key: string): void {
  const map = record[key];
  if (!isRecord(map)) return;
  for (const [id, value] of Object.entries(map)) {
    if (isFiniteNumber(value)) map[id] = value * MASS_SCALE;
  }
}

function multiplyField(record: PlainRecord, key: string): void {
  if (isFiniteNumber(record[key])) record[key] = (record[key] as number) * MASS_SCALE;
}

function divideField(record: PlainRecord, key: string): void {
  if (isFiniteNumber(record[key])) record[key] = (record[key] as number) / MASS_SCALE;
}

function migrateSchema21CargoUnitsToPlainUnits(saved: PlainRecord): void {
  if (Array.isArray(saved.locations)) {
    for (const item of saved.locations) {
      if (!isRecord(item)) continue;
      for (const key of ["inventory", "targetStock", "marketCapacity", "productionPerDay", "consumptionPerDay", "consumptionPerPersonPerDay", "companyInventory"]) {
        multiplyCommodityMap(item, key);
      }
      if (isRecord(item.marketNeeds)) {
        for (const profile of Object.values(item.marketNeeds)) {
          if (!isRecord(profile)) continue;
          for (const key of ["emergencyDemandT", "expansionDemandT", "operationalDemandT", "reserveTargetT", "storageCapacityT"]) multiplyField(profile, key);
        }
      }
      if (Array.isArray(item.deposits)) {
        for (const deposit of item.deposits) {
          if (!isRecord(deposit)) continue;
          for (const key of ["remainingReserveT", "initialReserveT", "baseAnnualExtractionT"]) multiplyField(deposit, key);
        }
      }
      if (Array.isArray(item.productiveCapacities)) {
        for (const capacity of item.productiveCapacities) {
          if (!isRecord(capacity)) continue;
          for (const key of ["baseOutputPerDay", "effectiveOutputPerDay", "inputPerDay"]) multiplyCommodityMap(capacity, key);
        }
      }
      if (Array.isArray(item.facilities)) {
        for (const facility of item.facilities) {
          if (!isRecord(facility) || !isRecord(facility.activeBatch)) continue;
          multiplyCommodityMap(facility.activeBatch, "reservedInputs");
        }
      }
      if (Array.isArray(item.productiveCapacityProjects)) {
        for (const project of item.productiveCapacityProjects) {
          if (!isRecord(project)) continue;
          for (const key of ["requiredMaterialT", "reservedMaterialT"]) multiplyCommodityMap(project, key);
        }
      }
      if (isRecord(item.stockAllocations)) {
        for (const allocation of Object.values(item.stockAllocations)) {
          if (!isRecord(allocation)) continue;
          for (const key of ["marketReservedT", "freightReservedT", "developmentCommittedT"]) multiplyField(allocation, key);
        }
      }
      if (isRecord(item.development)) multiplyField(item.development, "installedMachineryT");
    }
  }
  if (Array.isArray(saved.ships)) {
    for (const ship of saved.ships) {
      if (!isRecord(ship)) continue;
      multiplyCommodityMap(ship, "cargo");
      multiplyField(ship, "fuelT");
    }
  }
  if (Array.isArray(saved.contracts)) {
    for (const contract of saved.contracts) {
      if (!isRecord(contract)) continue;
      multiplyField(contract, "quantityT");
    }
  }
  if (Array.isArray(saved.marketOrders)) {
    for (const order of saved.marketOrders) {
      if (!isRecord(order)) continue;
      multiplyField(order, "quantityT");
      multiplyField(order, "remainingT");
      divideField(order, "limitPriceCreditsPerT");
    }
  }
  if (Array.isArray(saved.marketTrades)) {
    for (const trade of saved.marketTrades) {
      if (!isRecord(trade)) continue;
      multiplyField(trade, "quantityT");
      divideField(trade, "priceCreditsPerT");
    }
  }
  if (isRecord(saved.marketPriceHistory)) {
    for (const points of Object.values(saved.marketPriceHistory)) {
      if (!Array.isArray(points)) continue;
      for (const point of points) {
        if (!isRecord(point)) continue;
        multiplyField(point, "stockT");
        divideField(point, "referencePrice");
        divideField(point, "marginalBuyPrice");
        divideField(point, "marginalSellPrice");
      }
    }
  }
  if (Array.isArray(saved.foundingOpportunities)) {
    for (const opportunity of saved.foundingOpportunities) {
      if (!isRecord(opportunity)) continue;
      multiplyCommodityMap(opportunity, "starterEssentialsT");
      multiplyField(opportunity, "starterMachineryT");
      multiplyField(opportunity, "starterHabitationPartsT");
      multiplyField(opportunity, "starterRawMetalsT");
    }
  }
  multiplyCommodityMap(saved, "shipyardMaterials");
  if (Array.isArray(saved.companies)) {
    for (const company of saved.companies) {
      if (!isRecord(company) || !isRecord(company.warehouseInventory)) continue;
      for (const stock of Object.values(company.warehouseInventory)) {
        if (!isRecord(stock)) continue;
        for (const [id, value] of Object.entries(stock)) {
          if (isFiniteNumber(value)) stock[id] = value * MASS_SCALE;
        }
      }
    }
  }
}


const PRODUCTIVE_CAPABILITIES = new Set([
  "agriculture", "water", "extraction", "refining", "manufacturing", "medicine", "research"
]);
const PROJECT_STATUSES = new Set([
  "planning", "materials-ready", "constructing", "ready-to-commission", "commissioned", "cancelled"
]);
function isNonNegativeNumberRecord(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.values(value).every((item) => isFiniteNumber(item) && item >= 0);
}
function isProductiveCapacity(value: unknown): value is ProductiveCapacity {
  return isRecord(value) && typeof value.id === "string"
    && typeof value.capability === "string" && PRODUCTIVE_CAPABILITIES.has(value.capability)
    && isNonNegativeNumberRecord(value.baseOutputPerDay)
    && isNonNegativeNumberRecord(value.effectiveOutputPerDay)
    && isNonNegativeNumberRecord(value.inputPerDay)
    && isFiniteNumber(value.workforceRequired) && value.workforceRequired >= 0
    && Number.isSafeInteger(value.installedAtTick) && Number(value.installedAtTick) >= 0;
}
function isProductiveCapacityProject(value: unknown): value is ProductiveCapacityProject {
  return isRecord(value) && typeof value.id === "string" && isProductiveCapacity(value.capacity)
    && isNonNegativeNumberRecord(value.requiredMaterialT)
    && isNonNegativeNumberRecord(value.reservedMaterialT)
    && isFiniteNumber(value.constructionWorkerDaysRequired) && value.constructionWorkerDaysRequired >= 0
    && isFiniteNumber(value.constructionWorkerDaysCompleted) && value.constructionWorkerDaysCompleted >= 0
    && Number.isSafeInteger(value.createdAtTick) && Number(value.createdAtTick) >= 0
    && typeof value.status === "string" && PROJECT_STATUSES.has(value.status);
}
function isSettlementDevelopment(value: unknown): value is SettlementDevelopment {
  return isRecord(value) && isFiniteNumber(value.levelPercent) && value.levelPercent >= 0 && value.levelPercent <= 100
    && isFiniteNumber(value.installedMachineryT) && value.installedMachineryT >= 0
    && isFiniteNumber(value.installedRoboticsUnits) && value.installedRoboticsUnits >= 0;
}
function isLegacyFacilityInstance(value: unknown): value is FacilityInstance {
  return isRecord(value) && typeof value.id === "string" && typeof value.definitionId === "string"
    && typeof value.name === "string" && isFiniteNumber(value.commissionedAtHours)
    && isFiniteNumber(value.condition)
    && ["automated", "maintained", "staffed"].includes(String(value.operatingMode))
    && isFiniteNumber(value.staffedWorkers) && typeof value.productionEnabled === "boolean";
}
function restoreLegacyBatchInputs(facilities: FacilityInstance[], inventory: Location["inventory"]): void {
  for (const facility of facilities) {
    const reserved = facility.activeBatch?.reservedInputs;
    if (!reserved) continue;
    for (const [id, amount] of Object.entries(reserved)) {
      if (!COMMODITY_IDS.has(id) || !isFiniteNumber(amount) || amount <= 0) continue;
      const commodityId = id as CommodityId;
      inventory[commodityId] = Math.round(((inventory[commodityId] ?? 0) + amount) * 1_000_000) / 1_000_000;
    }
  }
}
function restoreProductiveCapacities(old: PlainRecord, inventory: Location["inventory"]): ProductiveCapacity[] {
  const savedCapacities = Array.isArray(old.productiveCapacities)
    ? old.productiveCapacities.filter(isProductiveCapacity).map((capacity) => {
      const { installedCapitalCredits: _legacyCapitalValue, energyMwhPerWeek: _legacyEnergy, ...physicalCapacity } =
        capacity as ProductiveCapacity & { installedCapitalCredits?: number; energyMwhPerWeek?: number };
      return physicalCapacity;
    })
    : [];
  if (savedCapacities.length > 0) return savedCapacities;
  const facilities = Array.isArray(old.facilities) ? old.facilities.filter(isLegacyFacilityInstance) : [];
  if (facilities.length === 0) return savedCapacities;
  // Abandon partial batch progress and return the reserved physical inputs once.
  restoreLegacyBatchInputs(facilities, inventory);
  return migrateFacilitiesToProductiveCapacities(facilities, FACILITY_DEFINITIONS, INDUSTRY_RECIPES);
}

function restoreProductiveCapacityProjects(value: unknown): ProductiveCapacityProject[] {
  if (!Array.isArray(value)) return [];
  const restored: ProductiveCapacityProject[] = [];
  for (const item of value) {
    if (!isRecord(item) || !isRecord(item.capacity)) continue;
    const { fundingAccount: _legacyFunding, requiredCapitalCredits: _legacyRequiredCapital,
      fundedCapitalCredits: _legacyFundedCapital, ...physicalProject } = item;
    const { installedCapitalCredits: _legacyInstalledCapital, energyMwhPerWeek: _legacyEnergy, ...physicalCapacity } = item.capacity as unknown as ProductiveCapacity & { installedCapitalCredits?: number; energyMwhPerWeek?: number };
    const legacyStatus = item.status === "funded" ? "planning" : item.status;
    const candidate = { ...physicalProject, capacity: physicalCapacity, status: legacyStatus };
    if (isProductiveCapacityProject(candidate)) restored.push(candidate);
  }
  return restored;
}

function mergeColonyProfile(seed: ColonyProfile | undefined, value: unknown): ColonyProfile | undefined {
  if (!isRecord(value)) return seed;
  const old = value;
  const base = seed ?? ({} as ColonyProfile);
  // Step 18: Infrastructure is binned, so a legacy save carrying an
  // Infrastructure capacity, an old support capacity, or Infrastructure
  // projects loads with those fields stripped and no effect, like the
  // CDL and controller state before it.
  const {
    finances: _legacyFinances,
    cdl: _legacyCdl,
    foundingGrantReceived: _legacyFoundingGrant,
    indicators: _legacyFinancialIndicators,
    controllerState: _legacyControllerState,
    capacities: _legacyCapacities,
    infrastructureProjects: _legacyInfrastructureProjects,
    ...physicalColony
  } = old;
  return {
    ...base,
    ...physicalColony,
    indicators: undefined,
    populationGroups: mergeRecord(base.populationGroups, old.populationGroups),
    consumptionPerPersonPerDay: mergeRecord(base.consumptionPerPersonPerDay, old.consumptionPerPersonPerDay),
    lastStrategicReviewTick: Number.isSafeInteger(old.lastStrategicReviewTick) && Number(old.lastStrategicReviewTick) >= 0
      ? Number(old.lastStrategicReviewTick) : Math.max(0, Math.ceil((isFiniteNumber(old.lastStrategicReviewHours) ? old.lastStrategicReviewHours : 0) * 4 - 1e-9)),
    expansionCooldownUntilTick: Number.isSafeInteger(old.expansionCooldownUntilTick) && Number(old.expansionCooldownUntilTick) >= 0
      ? Number(old.expansionCooldownUntilTick)  : Math.max(0, Math.ceil((isFiniteNumber(old.expansionCooldownUntilHours) ? old.expansionCooldownUntilHours : 0) * 4 - 1e-9))
  } as ColonyProfile;
}

function mergeLocation(seed: Location, value: unknown): Location {
  if (!isRecord(value)) return seed;
  const old = value;
  const inventory = { ...seed.inventory, ...(isRecord(old.inventory) ? old.inventory : {}) };
  const merged = {
    ...seed, ...old, inventory,
    stockAllocations: isRecord(old.stockAllocations) ? old.stockAllocations : (seed.stockAllocations ?? {}),
    targetStock: { ...seed.targetStock, ...(isRecord(old.targetStock) ? old.targetStock : {}) },
    marketCapacity: { ...seed.marketCapacity, ...(isRecord(old.marketCapacity) ? old.marketCapacity : {}) },
    productionPerDay: { ...seed.productionPerDay, ...(isRecord(old.productionPerDay) ? old.productionPerDay : {}) },
    consumptionPerDay: { ...seed.consumptionPerDay, ...(isRecord(old.consumptionPerDay) ? old.consumptionPerDay : {}) },
    consumptionPerPersonPerDay: isRecord(old.consumptionPerPersonPerDay)
      ? old.consumptionPerPersonPerDay as Location["consumptionPerPersonPerDay"] : seed.consumptionPerPersonPerDay,
    marketNeeds: { ...seed.marketNeeds, ...(isRecord(old.marketNeeds) ? old.marketNeeds : {}) },
    colony: mergeColonyProfile(seed.colony, old.colony),
    deposits: Array.isArray(old.deposits) ? old.deposits : seed.deposits,
    productiveCapacities: restoreProductiveCapacities(old, inventory),
    productiveCapacityProjects: restoreProductiveCapacityProjects(old.productiveCapacityProjects),
    development: isSettlementDevelopment(old.development) ? { ...old.development } : seed.development,
    facilities: [],
    logistics: mergeRecord(seed.logistics, old.logistics)
  } as Location;

  // Legacy company-owned local stock becomes part of the single planetary stockpile.
  if (isRecord(old.companyInventory)) {
    for (const [id, amount] of Object.entries(old.companyInventory)) {
      if (COMMODITY_IDS.has(id) && isFiniteNumber(amount) && amount > 0) {
        const commodityId = id as CommodityId;
        merged.inventory[commodityId] = (merged.inventory[commodityId] ?? 0) + amount;
      }
    }
  }
  delete (merged as unknown as Record<string, unknown>).companyInventory;
  delete (merged as unknown as Record<string, unknown>).energy;
  normaliseStockAllocations(merged);
  if (!isFiniteNumber(old.population)) merged.population = seed.population;
  if (old.name === undefined) merged.name = seed.name;
  if (old.subtitle === undefined) merged.subtitle = seed.subtitle;
  if (old.kind === undefined) merged.kind = seed.kind;
  return merged;
}

function isCargoContract(value: unknown): value is CargoTransportContract {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.issuerName === "string"
    && typeof value.issuerLocationId === "string"
    && typeof value.originId === "string"
    && typeof value.destinationId === "string"
    && typeof value.commodityId === "string"
    && COMMODITY_IDS.has(value.commodityId)
    && isFiniteNumber(value.quantityT) && value.quantityT > 0
    && isFiniteNumber(value.createdAtHours)
    && isFiniteNumber(value.pickupDeadlineHours)
    && isFiniteNumber(value.deliveryDeadlineHours)
    && typeof value.status === "string" && CONTRACT_STATUSES.has(value.status)
;
}



function isPeopleContract(value: unknown): value is PeopleTransportContract {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.issuerName === "string"
    && typeof value.issuerLocationId === "string"
    && typeof value.originId === "string"
    && typeof value.destinationId === "string"
    && (value.purpose === "passenger" || value.purpose === "workforce")
    && isFiniteNumber(value.passengerCount) && value.passengerCount > 0
    && isFiniteNumber(value.createdAtHours)
    && isFiniteNumber(value.departureDeadlineHours)
    && isFiniteNumber(value.arrivalDeadlineHours)
    && typeof value.status === "string" && PEOPLE_CONTRACT_STATUSES.has(value.status)
    && (value.employmentTermHours === undefined || (isFiniteNumber(value.employmentTermHours) && value.employmentTermHours > 0))
    && (value.workEndsAtHours === undefined || isFiniteNumber(value.workEndsAtHours))
    && (value.lastReturnAttemptHours === undefined || isFiniteNumber(value.lastReturnAttemptHours))
    && (value.lastReturnAttemptTick === undefined || (Number.isSafeInteger(value.lastReturnAttemptTick) && Number(value.lastReturnAttemptTick) >= 0))
    && (value.breachedAtHours === undefined || isFiniteNumber(value.breachedAtHours))
    && (value.boardedAtHours === undefined || isFiniteNumber(value.boardedAtHours))
    && (value.arrivedAtHours === undefined || isFiniteNumber(value.arrivedAtHours))
    && (value.completedAtHours === undefined || isFiniteNumber(value.completedAtHours))
    && (value.sourcePopulation === undefined || isRecord(value.sourcePopulation));
}

function isMarketOrder(value: unknown): value is MarketOrder {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.locationId === "string"
    && typeof value.ownerCompanyId === "string" && value.ownerCompanyId.length > 0
    && (value.side === "buy" || value.side === "sell")
    && typeof value.commodityId === "string" && COMMODITY_IDS.has(value.commodityId)
    && isFiniteNumber(value.quantityT) && value.quantityT > 0
    && isFiniteNumber(value.remainingT) && value.remainingT >= 0 && value.remainingT <= value.quantityT + 0.0001
    && isFiniteNumber(value.limitPriceCreditsPerT) && value.limitPriceCreditsPerT > 0
    && isFiniteNumber(value.createdAtHours)
    && isFiniteNumber(value.expiresAtHours) && value.expiresAtHours > value.createdAtHours
    && typeof value.status === "string" && ["open", "partial", "filled", "cancelled", "expired"].includes(value.status)
    && isFiniteNumber(value.escrowedFundsCredits) && value.escrowedFundsCredits >= 0
    && (value.reservedCostBasisCreditsPerT === undefined || (isFiniteNumber(value.reservedCostBasisCreditsPerT) && value.reservedCostBasisCreditsPerT >= 0));
}

function isResourceSurveyMission(value: unknown): value is ResourceSurveyMission {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && typeof value.locationId === "string" && typeof value.depositId === "string"
    && isFiniteNumber(value.startedAtHours) && isFiniteNumber(value.completesAtHours)
    && isFiniteNumber(value.costCredits) && value.costCredits >= 0
    && typeof value.status === "string" && ["active", "revealed", "failed"].includes(value.status)
    && (value.resolvedAtHours === undefined || isFiniteNumber(value.resolvedAtHours));
}

/** JSON representation used by browser storage and automated round-trip tests. */
export function serializeGameState(state: GameState): string {
  return JSON.stringify(state);
}

/**
 * Restore a complete simulation snapshot. Seed data supplies defaults for
 * fields introduced by newer schemas, while saved dynamic state wins for
 * inventories, capacities, deposits, ships, companies and physical transport state.
 */
export function deserializeGameState(raw: string | null): GameState {
  if (!raw) return createInitialState();

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return createInitialState();
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.locations)) return createInitialState();

  const saved = parsed;
  // Schema 22, step 12: a save at schema 21 holds cargo units. Multiply
  // its mass fields into plain units before the overlay runs, so the
  // overlay picks up plain units and fresh seed defaults are untouched.
  // A save at schema 20 or earlier already holds plain units, the old
  // tonnes, so it loads unchanged.
  if (saved.schemaVersion === 21) {
    migrateSchema21CargoUnitsToPlainUnits(saved);
  }
  const fresh = createInitialState();

  const savedLocationsRaw: unknown[] = Array.isArray(saved.locations) ? saved.locations : [];
  const savedLocations = savedLocationsRaw.filter((item: unknown): item is PlainRecord => isRecord(item) && typeof item.id === "string");
  const savedLocationById = new Map<string, unknown>(savedLocations.map((item) => [String(item.id), item] as const));
  const restoredLocations = fresh.locations.map((location) =>
    mergeLocation(location, savedLocationById.get(location.id))
  );
  const restoredIds = new Set(restoredLocations.map((location) => location.id));
  for (const item of savedLocations) {
    const old = item as PlainRecord;
    if (typeof old.id === "string" && !restoredIds.has(old.id) && isRecord(old.inventory)) {
      const inventory = { ...old.inventory } as Location["inventory"];
      const extra = {
        ...old, inventory,
        productiveCapacities: restoreProductiveCapacities(old, inventory),
        productiveCapacityProjects: restoreProductiveCapacityProjects(old.productiveCapacityProjects),
        development: isSettlementDevelopment(old.development) ? { ...old.development } : undefined,
        facilities: []
      } as unknown as Location;
      delete (extra as unknown as Record<string, unknown>).energy;
      normaliseStockAllocations(extra);
      restoredLocations.push(extra);
      restoredIds.add(old.id);
    }
  }
  fresh.locations = restoredLocations;
  fresh.bodyGeneratorConfigVersion =
    Number.isSafeInteger(saved.bodyGeneratorConfigVersion) && Number(saved.bodyGeneratorConfigVersion) > 0
      ? Number(saved.bodyGeneratorConfigVersion)
      : null;

  if (isFiniteNumber(saved.simHours) && saved.simHours >= 0) fresh.simHours = saved.simHours;
  // Older saves retain their exact displayed time; the first new tick advances
  // to the next quarter-hour boundary without inventing elapsed work.
  const restoredTick = Number.isSafeInteger(saved.simTick) && Number(saved.simTick) >= 0
    ? Number(saved.simTick)
    : hoursToTicks(Math.floor(fresh.simHours * 4 + 1e-7) / 4);
  assertValidSimTick(restoredTick);
  fresh.simTick = restoredTick;
  if (Number.isSafeInteger(saved.simTick) && Number(saved.simTick) >= 0) {
    fresh.simHours = tickToHours(restoredTick);
  }
  if (isFiniteNumber(saved.credits)) fresh.credits = saved.credits;

  if (Array.isArray(saved.companies)) {
    const savedById = new Map(saved.companies.filter(isRecord).map((item) => [String(item.id), item]));
    fresh.companies = fresh.companies.map((company) => {
      const old = savedById.get(company.id);
      return old ? { ...company, ...old } as typeof company : company;
    });
    fresh.companies = fresh.companies.map((company) => {
      const legacy = company as typeof company & { warehouseInventory?: Record<string, Partial<Record<CommodityId, number>>> };
      for (const [locationId, stock] of Object.entries(legacy.warehouseInventory ?? {})) {
        const location = fresh.locations.find((item) => item.id === locationId);
        if (!location || !isRecord(stock)) continue;
        for (const [id, amount] of Object.entries(stock)) {
          if (COMMODITY_IDS.has(id) && isFiniteNumber(amount) && amount > 0) {
            const commodityId = id as CommodityId;
            location.inventory[commodityId] = (location.inventory[commodityId] ?? 0) + amount;
          }
        }
      }
      const { warehouseInventory: _warehouseInventory, warehouseCapacityT: _warehouseCapacityT,
        warehouseAverageCostCreditsPerT: _warehouseAverageCostCreditsPerT, ...cleanCompany } = company as typeof company & Record<string, unknown>;
      return cleanCompany as typeof company;
    });
    for (const item of saved.companies) {
      if (!isRecord(item) || typeof item.id !== "string") continue;
      if (!fresh.companies.some((company) => company.id === item.id)) {
        fresh.companies.push(item as unknown as typeof fresh.companies[number]);
      }
    }
    // Also migrate legacy fields for non-seeded firms retained by older saves.
    fresh.companies = fresh.companies.map((company) => {
      const legacy = company as typeof company & { warehouseInventory?: Record<string, Partial<Record<CommodityId, number>>> };
      for (const [locationId, stock] of Object.entries(legacy.warehouseInventory ?? {})) {
        const location = fresh.locations.find((item) => item.id === locationId);
        if (!location || !isRecord(stock)) continue;
        for (const [id, amount] of Object.entries(stock)) {
          if (COMMODITY_IDS.has(id) && isFiniteNumber(amount) && amount > 0) {
            const commodityId = id as CommodityId;
            location.inventory[commodityId] = (location.inventory[commodityId] ?? 0) + amount;
          }
        }
      }
      const { warehouseInventory: _warehouseInventory, warehouseCapacityT: _warehouseCapacityT,
        warehouseAverageCostCreditsPerT: _warehouseAverageCostCreditsPerT, ...cleanCompany } = company as typeof company & Record<string, unknown>;
      return cleanCompany as typeof company;
    });
  }

  if (Array.isArray(saved.ships)) {
    const savedShips: GameState["ships"] = (saved.ships as unknown[])
      .filter(isRecord)
      .map((ship) => ({
        ...ship,
        ownerCompanyId: typeof ship.ownerCompanyId === "string" ? ship.ownerCompanyId : "player",
        passengersOnboard: isFiniteNumber(ship.passengersOnboard) && ship.passengersOnboard >= 0 ? ship.passengersOnboard : 0,
        fuelT: isFiniteNumber(ship.fuelT) && ship.fuelT >= 0
          ? Math.min(getShipFuelCapacityForPersistence(String(ship.designId)), ship.fuelT)
          : getShipFuelCapacityForPersistence(String(ship.designId))
      } as unknown as GameState["ships"][number]));
    const seededRivals = fresh.ships.filter((ship) =>
      ship.ownerCompanyId && ship.ownerCompanyId !== "player"
      && !savedShips.some((savedShip) => savedShip.id === ship.id)
    );
    fresh.ships = [...savedShips, ...seededRivals].map((ship) => ({
       ...ship,
       ...(ship.status === "in_transit" && ship.journeyArrivalTick === undefined
         ? { journeyArrivalTick: Math.max(fresh.simTick, Math.ceil((fresh.simHours + Math.max(0, ship.journeyRemainingHours)) * 4 - 1e-9)) }
         : {})
     })) as typeof fresh.ships;
  }

  if (Array.isArray(saved.worlds)) fresh.worlds = saved.worlds as typeof fresh.worlds;
  if (isRecord(saved.shipyardStock)) fresh.shipyardStock = { ...fresh.shipyardStock, ...(saved.shipyardStock as Record<string, number>) };
  if (isRecord(saved.shipyardMaterials)) fresh.shipyardMaterials = { ...fresh.shipyardMaterials, ...(saved.shipyardMaterials as GameState["shipyardMaterials"]) };
  if (Array.isArray(saved.productionOrders)) {
    fresh.productionOrders = (saved.productionOrders as typeof fresh.productionOrders).map((order) => ({
      ...order,
      completesAtTick: Number.isSafeInteger(order.completesAtTick) && (order.completesAtTick ?? -1) >= 0
        ? order.completesAtTick
        : Math.max(fresh.simTick, Math.ceil((fresh.simHours + Math.max(0, order.remainingHours)) * 4 - 1e-9))
    }));
  }
  if (Array.isArray(saved.surveyMissions)) {
    const unique = new Map<string, ResourceSurveyMission>();
    for (const item of saved.surveyMissions) if (isResourceSurveyMission(item) && !unique.has(item.id)) unique.set(item.id, item);
    fresh.surveyMissions = [...unique.values()].map((mission) => {
      const resolvedAtTick = Number.isSafeInteger(mission.resolvedAtTick) && (mission.resolvedAtTick ?? -1) >= 0
        ? mission.resolvedAtTick
        : mission.resolvedAtHours !== undefined
          ? Math.max(0, Math.ceil(mission.resolvedAtHours * 4 - 1e-9))
          : undefined;
      const restoredMission: ResourceSurveyMission = {
        ...mission,
        completesAtTick: Number.isSafeInteger(mission.completesAtTick) && (mission.completesAtTick ?? -1) >= 0
          ? mission.completesAtTick
          : Math.max(fresh.simTick, Math.ceil(mission.completesAtHours * 4 - 1e-9))
      };
      // Undefined optional fields should remain absent, matching the original
      // active mission shape and avoiding save/load-only state differences.
      if (resolvedAtTick !== undefined) restoredMission.resolvedAtTick = resolvedAtTick;
      else delete restoredMission.resolvedAtTick;
      return restoredMission;
    });
  }
function isMarketTrade(value: unknown): value is MarketTrade {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && isFiniteNumber(value.simHours) && value.simHours >= 0
    && typeof value.locationId === "string"
    && typeof value.commodityId === "string" && COMMODITY_IDS.has(value.commodityId)
    && typeof value.buyerCompanyId === "string" && value.buyerCompanyId.length > 0
    && typeof value.sellerCompanyId === "string" && value.sellerCompanyId.length > 0
    && isFiniteNumber(value.quantityT) && value.quantityT > 0
    && isFiniteNumber(value.priceCreditsPerT) && value.priceCreditsPerT > 0
    && isFiniteNumber(value.totalValueCredits) && value.totalValueCredits >= 0;
}

  if (Array.isArray(saved.marketOrders)) {
    const unique = new Map<string, MarketOrder>();
    for (const item of saved.marketOrders) if (isMarketOrder(item) && !unique.has(item.id)) unique.set(item.id, item);
    fresh.marketOrders = [...unique.values()].map((order) => {
      const { reservedCostBasisCreditsPerT: _legacyCostBasis, ...cleanOrder } = order as MarketOrder & { reservedCostBasisCreditsPerT?: number };
      return {
        ...cleanOrder,
        expiresAtTick: Number.isSafeInteger(order.expiresAtTick) && (order.expiresAtTick ?? -1) >= 0
          ? order.expiresAtTick
          : Math.max(fresh.simTick, Math.ceil(order.expiresAtHours * 4 - 1e-9))
      };
    });
  }
  if (Array.isArray(saved.marketTrades)) {
    const unique = new Map<string, MarketTrade>();
    for (const item of saved.marketTrades) {
      if (isMarketTrade(item) && !unique.has(item.id)) unique.set(item.id, item);
    }
    fresh.marketTrades = [...unique.values()].slice(-300);
  }
  if (isFiniteNumber(saved.nextMarketTradeNumber) && saved.nextMarketTradeNumber >= 1) {
    fresh.nextMarketTradeNumber = Math.floor(saved.nextMarketTradeNumber);
  } else {
    fresh.nextMarketTradeNumber = Math.max(1, ...fresh.marketTrades.map((trade) => {
      const suffix = Number(trade.id.split("-").at(-1));
      return Number.isFinite(suffix) ? suffix + 1 : 1;
    }));
  }
  if (isRecord(saved.marketPriceHistory)) {
    const history: GameState["marketPriceHistory"] = {};
    for (const [key, rawPoints] of Object.entries(saved.marketPriceHistory)) {
      if (!Array.isArray(rawPoints)) continue;
      const points = rawPoints.filter((point): point is PlainRecord => isRecord(point)
        && isFiniteNumber(point.simHours) && point.simHours >= 0
        && isFiniteNumber(point.stockT) && point.stockT >= 0
        && isFiniteNumber(point.referencePrice) && point.referencePrice >= 0
        && isFiniteNumber(point.marginalBuyPrice) && point.marginalBuyPrice >= 0
        && isFiniteNumber(point.marginalSellPrice) && point.marginalSellPrice >= 0)
        .map((point) => ({
          simHours: point.simHours as number,
          stockT: point.stockT as number,
          referencePrice: point.referencePrice as number,
          marginalBuyPrice: point.marginalBuyPrice as number,
          marginalSellPrice: point.marginalSellPrice as number
        }));
      history[key] = points.slice(-365);
    }
    fresh.marketPriceHistory = history;
  }
  const activeMarketExpiryTicks = fresh.marketOrders
    .filter((order) => order.status === "open" || order.status === "partial")
    .map((order) => order.expiresAtTick ?? fresh.simTick);
  fresh.nextMarketOrderExpiryTick = activeMarketExpiryTicks.length ? Math.min(...activeMarketExpiryTicks) : -1;
  if (Array.isArray(saved.contracts)) {
    const unique = new Map<string, CargoTransportContract>();
    for (const item of saved.contracts) {
      if (isCargoContract(item) && !unique.has(item.id)) unique.set(item.id, item);
    }
    fresh.contracts = [...unique.values()].map((contract) => {
      const { rewardCredits: _legacyReward, escrowedCredits: _legacyEscrow, ...physicalContract } =
        contract as CargoTransportContract & { rewardCredits?: number; escrowedCredits?: number };
      return {
        ...physicalContract,
        pickupDeadlineTick: Number.isSafeInteger(contract.pickupDeadlineTick) && (contract.pickupDeadlineTick ?? -1) >= 0
          ? contract.pickupDeadlineTick : Math.max(fresh.simTick, Math.ceil(contract.pickupDeadlineHours * 4 - 1e-9)),
        deliveryDeadlineTick: Number.isSafeInteger(contract.deliveryDeadlineTick) && (contract.deliveryDeadlineTick ?? -1) >= 0
          ? contract.deliveryDeadlineTick : Math.max(fresh.simTick, Math.ceil(contract.deliveryDeadlineHours * 4 - 1e-9))
      };
    });
  }
  const activeCargoDeadlineTicks = fresh.contracts.flatMap((contract) => {
    if (contract.status === "available" || contract.status === "accepted") return [contract.pickupDeadlineTick ?? fresh.simTick];
    if (contract.status === "picked_up") return [contract.deliveryDeadlineTick ?? fresh.simTick];
    return [];
  });
  fresh.nextCargoContractDeadlineTick = activeCargoDeadlineTicks.length ? Math.min(...activeCargoDeadlineTicks) : -1;
  // Schema 17 and earlier removed sell-order quantities and accepted freight
  // quantities from the location stockpile. Restore them once into the unified
  // physical inventory, then recreate their reservation metadata in place.
  if (!isFiniteNumber(saved.schemaVersion) || saved.schemaVersion < 18) {
    for (const order of fresh.marketOrders) {
      if ((order.status !== "open" && order.status !== "partial") || order.side !== "sell") continue;
      const location = fresh.locations.find((item) => item.id === order.locationId);
      if (!location || order.remainingT <= 0) continue;
      location.inventory[order.commodityId] = (location.inventory[order.commodityId] ?? 0) + order.remainingT;
      location.stockAllocations ??= {};
      const current = location.stockAllocations[order.commodityId] ?? { developmentCommittedT: 0 };
      current.marketReservedT = (current.marketReservedT ?? 0) + order.remainingT;
      location.stockAllocations[order.commodityId] = current;
    }
    for (const contract of fresh.contracts) {
      if (contract.status !== "accepted") continue;
      const location = fresh.locations.find((item) => item.id === contract.originId);
      if (!location) continue;
      location.stockAllocations ??= {};
      const current = location.stockAllocations[contract.commodityId] ?? { developmentCommittedT: 0 };
      current.freightReservedT = (current.freightReservedT ?? 0) + contract.quantityT;
      location.stockAllocations[contract.commodityId] = current;
    }
  }
  if (Array.isArray(saved.peopleContracts)) {
    const unique = new Map<string, PeopleTransportContract>();
    for (const item of saved.peopleContracts) {
      if (isPeopleContract(item) && !unique.has(item.id)) unique.set(item.id, item);
    }
    fresh.peopleContracts = [...unique.values()].map((contract) => {
      const { rewardCredits: _legacyReward, escrowedCredits: _legacyEscrow, ...physicalContract } =
        contract as PeopleTransportContract & { rewardCredits?: number; escrowedCredits?: number };
      return {
      ...physicalContract,
      createdAtTick: Number.isSafeInteger(contract.createdAtTick) && (contract.createdAtTick ?? -1) >= 0
        ? contract.createdAtTick : Math.max(0, Math.ceil(contract.createdAtHours * 4 - 1e-9)),
      departureDeadlineTick: Number.isSafeInteger(contract.departureDeadlineTick) && (contract.departureDeadlineTick ?? -1) >= 0
        ? contract.departureDeadlineTick : Math.max(fresh.simTick, Math.ceil(contract.departureDeadlineHours * 4 - 1e-9)),
      arrivalDeadlineTick: Number.isSafeInteger(contract.arrivalDeadlineTick) && (contract.arrivalDeadlineTick ?? -1) >= 0
        ? contract.arrivalDeadlineTick : Math.max(fresh.simTick, Math.ceil(contract.arrivalDeadlineHours * 4 - 1e-9)),
      workEndsAtTick: Number.isSafeInteger(contract.workEndsAtTick) && (contract.workEndsAtTick ?? -1) >= 0
        ? contract.workEndsAtTick
        : contract.workEndsAtHours !== undefined ? Math.max(fresh.simTick, Math.ceil(contract.workEndsAtHours * 4 - 1e-9)) : undefined,
      lastReturnAttemptTick: Number.isSafeInteger(contract.lastReturnAttemptTick) && (contract.lastReturnAttemptTick ?? -1) >= 0
        ? contract.lastReturnAttemptTick
        : contract.lastReturnAttemptHours !== undefined ? Math.max(0, Math.ceil(contract.lastReturnAttemptHours * 4 - 1e-9)) : undefined
      };
    });
  }
  if (Array.isArray(saved.activities)) fresh.activities = saved.activities.slice(0, 60) as typeof fresh.activities;

  if (isFiniteNumber(saved.nextShipNumber)) fresh.nextShipNumber = saved.nextShipNumber;
  if (isFiniteNumber(saved.nextOrderNumber)) fresh.nextOrderNumber = saved.nextOrderNumber;
  if (isFiniteNumber(saved.nextContractNumber)) fresh.nextContractNumber = saved.nextContractNumber;
  if (isFiniteNumber(saved.nextSurveyNumber)) fresh.nextSurveyNumber = saved.nextSurveyNumber;
  if (isFiniteNumber(saved.nextMarketOrderNumber)) fresh.nextMarketOrderNumber = saved.nextMarketOrderNumber;
  if (isFiniteNumber(saved.nextPeopleContractNumber)) fresh.nextPeopleContractNumber = saved.nextPeopleContractNumber;
  if (Array.isArray(saved.foundingOpportunities)) {
    fresh.foundingOpportunities = (saved.foundingOpportunities as unknown[])
      .filter((item): item is FoundingOpportunity => isRecord(item) && typeof item.id === "string" && typeof item.worldProfileId === "string")
      .map((opportunity) => ({ ...opportunity }));
  }
  if (isFiniteNumber(saved.nextFoundingOpportunityNumber)) fresh.nextFoundingOpportunityNumber = saved.nextFoundingOpportunityNumber;
  // Step 15: subsidy requests and the committee balance load from the
  // save when they are there. An older save has none, so it keeps the
  // seed defaults, no requests and a full committee balance.
  if (Array.isArray(saved.subsidyRequests)) {
    fresh.subsidyRequests = (saved.subsidyRequests as unknown[])
      .filter((item): item is (typeof fresh.subsidyRequests)[number] =>
        isRecord(item) && typeof item.id === "string" && typeof item.locationId === "string")
      .map((request) => ({ ...request }));
  }
  if (isFiniteNumber(saved.nextSubsidyRequestNumber)) fresh.nextSubsidyRequestNumber = saved.nextSubsidyRequestNumber;
  if (isFiniteNumber(saved.centralCommitteeCredits)) fresh.centralCommitteeCredits = saved.centralCommitteeCredits;
  // Step 16: tax collected and the player operating cost clock load from
  // the save when they are there. An older save has neither, so it keeps
  // the seed defaults, no tax collected and no player cost paid yet.
  if (isFiniteNumber(saved.centralCommitteeTaxCollectedCredits)) fresh.centralCommitteeTaxCollectedCredits = saved.centralCommitteeTaxCollectedCredits;
  if (isFiniteNumber(saved.lastPlayerOperatingCostHours) && saved.lastPlayerOperatingCostHours >= 0) fresh.lastPlayerOperatingCostHours = saved.lastPlayerOperatingCostHours;
  if (isFiniteNumber(saved.randomSeed)) fresh.randomSeed = saved.randomSeed;

  fresh.schemaVersion = CURRENT_SCHEMA_VERSION;
  return fresh;
}
