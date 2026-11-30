import type { CommodityDefinition, CommodityId, CommodityStock, GameState, Location, ShipDesign } from "./types";
import { createDeposit, FACILITY_DEFINITIONS, INDUSTRY_RECIPES } from "./economy";
import { migrateFacilitiesToProductiveCapacities } from "./productiveCapacity";
import { assertWorldCatalogueValid, WORLD_PROFILES } from "./worlds";
import { assertCelestialCatalogueValid } from "./celestialBodies";
import { refreshCargoContractBoard, refreshPeopleContractBoard } from "./contracts";

export const COMMODITIES: CommodityDefinition[] = [
  { id: "food", name: "Food provisions", shortName: "Food", category: "life-support", basePrice: 920, unit: "t", essential: true, description: "Packaged food and nutritional supplies." },
  { id: "water", name: "Usable water", shortName: "Water", category: "life-support", basePrice: 640, unit: "t", essential: true, description: "Purified water for people, agriculture and industry." },
  { id: "medicine", name: "Medical supplies", shortName: "Medicine", category: "life-support", basePrice: 2500, unit: "t", essential: true, description: "Pharmaceuticals and medical consumables." },
  { id: "raw-metals", name: "Standard Metal Feedstock", shortName: "Raw Metals", category: "raw", basePrice: 650, unit: "t", description: "Standardised usable metal-bearing output from extraction." },
  { id: "rare-metals", name: "Rare Metal Feedstock", shortName: "Rare Metals", category: "raw", basePrice: 4200, unit: "t", description: "Scarce metal feedstock for specialist manufacturing." },
  { id: "volatiles", name: "Volatile Resources", shortName: "Volatiles", category: "raw", basePrice: 520, unit: "t", description: "Water-bearing and other useful volatile feedstocks." },
  { id: "raw-fuels", name: "Raw Fuels", shortName: "Raw Fuels", category: "raw", basePrice: 340, unit: "t", description: "Unprocessed fuel-bearing resources." },
  { id: "metals", name: "Refined Metals", shortName: "Refined Metals", category: "industrial", basePrice: 1850, unit: "t", description: "Refined structural and manufacturing metals." },
  { id: "machinery", name: "Machine Parts", shortName: "Machine Parts", category: "industrial", basePrice: 5400, unit: "t", description: "Mechanical components and replacement parts." },
  { id: "habitation-parts", name: "Habitation Parts", shortName: "Habitation Parts", category: "industrial", basePrice: 6200, unit: "t", description: "Structural, pressure and life-support modules." },
  { id: "ship-parts", name: "Ship Parts", shortName: "Ship Parts", category: "industrial", basePrice: 8200, unit: "t", description: "Spacecraft structural and propulsion components." },
  { id: "refined-fuels", name: "Refined Fuels", shortName: "Refined Fuels", category: "industrial", basePrice: 1150, unit: "t", description: "Processed fuels suitable for compatible equipment." },
  { id: "luxury-1", name: "Luxury Goods I", shortName: "Luxury I", category: "consumer", basePrice: 2800, unit: "t", description: "Basic consumer comforts and manufactured goods." },
  { id: "luxury-2", name: "Luxury Goods II", shortName: "Luxury II", category: "consumer", basePrice: 7500, unit: "t", description: "Higher-value consumer and specialist goods." },
  { id: "luxury-3", name: "Luxury Goods III", shortName: "Luxury III", category: "consumer", basePrice: 18000, unit: "t", description: "Premium and advanced consumer goods." }
];

export const COMMODITY_IDS = COMMODITIES.map((commodity) => commodity.id);

export function blankStock(defaultValue = 0): CommodityStock {
  return Object.fromEntries(COMMODITY_IDS.map((id) => [id, defaultValue])) as CommodityStock;
}

export const SHIP_DESIGNS: ShipDesign[] = [
  {
    id: "small-solar",
    name: "Small Solar Vessel",
    family: "Light transport",
    propulsion: "Solar",
    solarSail: true,
    capacityT: 6,
    passengerCapacity: 4,
    slotSizeT: 1,
    compatible: ["food", "water", "medicine"],
    dryMassT: 5,
    referenceMassT: 7,
    accelerationMps2: 0.003,
    maximumVelocityMps: 12000,
    propellantPerAUT: 0,
    propellantBaseT: 0,
    fuelCapacityT: 0,
    price: 148000,
    productionHours: 240,
    metalRequirementT: 8,
    machineryRequirementT: 2,
    crewed: false,
    description: "A compact inter-orbital carrier for provisions and other light cargo.",
    limitation: "Six-tonne cargo capacity. Industrial compatibility requires a refit."
  },
  {
    id: "heavy-chemical",
    name: "Heavy Chemical Thrust",
    family: "Heavy freight",
    propulsion: "Chemical",
    solarSail: false,
    capacityT: 18,
    passengerCapacity: 24,
    slotSizeT: 1,
    compatible: COMMODITY_IDS.filter((id) => id !== "luxury-3"),
    dryMassT: 32,
    referenceMassT: 40,
    accelerationMps2: 0.025,
    maximumVelocityMps: 40000,
    propellantPerAUT: 3.4,
    propellantBaseT: 0.9,
    fuelCapacityT: 12,
    price: 385000,
    productionHours: 480,
    metalRequirementT: 28,
    machineryRequirementT: 9,
    crewed: false,
    description: "A robust chemical-thrust freighter for mixed industrial and life-support cargo.",
    limitation: "Higher departure and operating costs than light solar transport."
  },
  {
    id: "medium-nuclear",
    name: "Nuclear Thermal Freighter",
    family: "Long-range freight",
    propulsion: "Nuclear",
    solarSail: false,
    capacityT: 16,
    passengerCapacity: 12,
    slotSizeT: 1,
    compatible: COMMODITY_IDS.filter((id) => id !== "luxury-3"),
    dryMassT: 28,
    referenceMassT: 36,
    accelerationMps2: 0.012,
    maximumVelocityMps: 70000,
    propellantPerAUT: 1.7,
    propellantBaseT: 0.55,
    fuelCapacityT: 16,
    price: 520000,
    productionHours: 600,
    metalRequirementT: 34,
    machineryRequirementT: 14,
    crewed: false,
    description: "A nuclear-thermal long-range freighter balancing sustained high-speed transfers with lower propellant use than chemical propulsion.",
    limitation: "High construction cost and specialist maintenance requirements."
  }
];

function makeMarketNeeds(stockTarget: CommodityStock, capacityMultiplier = 1.75) {
  return Object.fromEntries(COMMODITY_IDS.map((id) => [id, {
    emergencyDemandT: 0,
    expansionDemandT: 0,
    operationalDemandT: Math.max(0, stockTarget[id] * 0.2),
    reserveTargetT: stockTarget[id],
    storageCapacityT: Math.max(stockTarget[id] * capacityMultiplier, stockTarget[id] + 5)
  }]));
}



function makeAsteroidSite(
  id: string, name: string, commodityId: CommodityId, reserveT: number,
  annualExtractionT: number, lifeYears: number,
  difficulty: "low" | "moderate" | "high" | "extreme", phase: number
): Location {
  const inventory = blankStock();
  inventory[commodityId] = Math.max(2, annualExtractionT * 0.12);
  const targetStock = blankStock();
  targetStock[commodityId] = Math.max(12, annualExtractionT * 0.35);
  const marketCapacity = blankStock();
  marketCapacity[commodityId] = Math.max(30, annualExtractionT * 0.8);
  const needs = makeMarketNeeds(targetStock, 1.5);
  needs[commodityId] = {
    emergencyDemandT: 0, expansionDemandT: 0, operationalDemandT: 0,
    reserveTargetT: targetStock[commodityId], storageCapacityT: marketCapacity[commodityId]
  };
  return {
    id, worldProfileId: id, name, subtitle: "Asteroid belt · automated extraction and export depot",
    kind: "asteroid", orbitalRadiusAU: 1.68, orbitalPhaseDeg: phase,
    logistics: { cargoHandlingLimitT: 4, departureFuelMultiplier: 1.35 },
    inventory, targetStock, marketCapacity,
    productionPerDay: { [commodityId]: annualExtractionT / 365 },
    consumptionPerDay: {}, marketNeeds: needs, population: 0,
    deposits: [
      createDeposit(`${id}-deposit-01`, `${name} resource deposit`, commodityId, reserveT, annualExtractionT, lifeYears, 18, difficulty),
      ...(id === "belt-prospect-01"
        ? [createDeposit("belt-prospect-01-deposit-02", "Unclassified metal-bearing zone", "raw-metals", 120, 20, 6, 18, "moderate", false)]
        : [])
    ],
    legacyFacilitiesForMigration: [
      { id: `${id}-mine-01`, definitionId: "small-mine", name: "Automated Extraction Unit 01", commissionedAtHours: 0, condition: 0.96, operatingMode: "maintained", staffedWorkers: 0, productionEnabled: true },
      { id: `${id}-mine-02`, definitionId: "small-mine", name: "Automated Extraction Unit 02", commissionedAtHours: 0, condition: 0.93, operatingMode: "maintained", staffedWorkers: 0, productionEnabled: true },
      { id: `${id}-mine-03`, definitionId: "small-mine", name: "Automated Extraction Unit 03", commissionedAtHours: 0, condition: 0.91, operatingMode: "maintained", staffedWorkers: 0, productionEnabled: true },
    ],
    energy: { generationMwhPerWeek: 45, consumptionMwhPerWeek: 0, storageMwh: 12, storageCapacityMwh: 40 }
  };
}
const ASTEROID_SITES: Location[] = [
  makeAsteroidSite("belt-prospect-01", "Belt Prospect 01", "raw-metals", 360, 60, 6, "low", 28),
  makeAsteroidSite("belt-prospect-02", "Belt Prospect 02", "volatiles", 260, 52, 5, "moderate", 112),
  makeAsteroidSite("belt-prospect-03", "Belt Prospect 03", "rare-metals", 160, 32, 5, "high", 208),
  makeAsteroidSite("belt-prospect-04", "Belt Prospect 04", "raw-metals", 480, 80, 6, "moderate", 296)
];

export function createInitialState(): GameState {
  assertWorldCatalogueValid();
  assertCelestialCatalogueValid();
  const earthInventory = blankStock();
  Object.assign(earthInventory, {
    food: 2438, water: 4262, medicine: 680,
    "raw-metals": 35, "rare-metals": 8, volatiles: 90, "raw-fuels": 520,
    metals: 1148, machinery: 444, "habitation-parts": 74, "ship-parts": 90,
    "refined-fuels": 720, "luxury-1": 260, "luxury-2": 85, "luxury-3": 24
  });
  const earthTargets = blankStock();
  Object.assign(earthTargets, {
    food: 1870, water: 3100, medicine: 500,
    "raw-metals": 120, "rare-metals": 40, volatiles: 150, "raw-fuels": 500,
    metals: 1450, machinery: 620, "habitation-parts": 140, "ship-parts": 180,
    "refined-fuels": 650, "luxury-1": 180, "luxury-2": 80, "luxury-3": 30
  });
  const earthProduction: Partial<Record<CommodityId, number>> = {
    food: 180, water: 320, medicine: 0.45, "raw-metals": 0.18, "rare-metals": 0.01,
    volatiles: 0.04, "raw-fuels": 1.2, metals: 5, machinery: 2, "habitation-parts": 0.4,
    "ship-parts": 0.25, "refined-fuels": 1.1, "luxury-1": 0.3, "luxury-2": 0.08, "luxury-3": 0.02
  };
  const earthConsumption: Partial<Record<CommodityId, number>> = {
    food: 145.18, water: 275.22, medicine: 0.32, "raw-metals": 0.28, "rare-metals": 0.035,
    volatiles: 0.08, "raw-fuels": 1.0, metals: 7.015, machinery: 2.508, "habitation-parts": 0.55,
    "ship-parts": 0.42, "refined-fuels": 0.85, "luxury-1": 0.22, "luxury-2": 0.09, "luxury-3": 0.035
  };

  const lunaInventory = blankStock();
  Object.assign(lunaInventory, {
    food: 24, water: 36, medicine: 2,
    "raw-metals": 8, "rare-metals": 0.5, volatiles: 4, "raw-fuels": 1,
    metals: 22, machinery: 8, "habitation-parts": 1, "ship-parts": 1,
    "refined-fuels": 4, "luxury-1": 0.5, "luxury-2": 0, "luxury-3": 0
  });
  const lunaTargets = blankStock();
  Object.assign(lunaTargets, {
    food: 55, water: 80, medicine: 8,
    "raw-metals": 20, "rare-metals": 3, volatiles: 20, "raw-fuels": 8,
    metals: 45, machinery: 22, "habitation-parts": 10, "ship-parts": 8,
    "refined-fuels": 15, "luxury-1": 5, "luxury-2": 2, "luxury-3": 1
  });

  const initialState: GameState = {
    schemaVersion: 19,
    simTick: 0,
    simHours: 0,
    credits: 400000,
    worlds: WORLD_PROFILES,
    companies: [
      {
        id: "helios-freight", name: "Helios Freight Cooperative", role: "general-carrier",
        homeLocationId: "earth-surface", credits: 420000, operatingReserveCredits: 90000,
        shipIds: ["HF-001"], preferredCommodities: ["food", "water", "medicine", "machinery", "habitation-parts"],
        minimumMarginCredits: 1200, dailyOperatingCostCredits: 85, lastMarketReviewHours: 0, active: true
      },
      {
        id: "beltline-materials", name: "Beltline Materials", role: "industrial-haulier",
        homeLocationId: "belt-prospect-01", credits: 310000, operatingReserveCredits: 70000,
        shipIds: ["BM-001"], preferredCommodities: ["raw-metals", "rare-metals", "volatiles", "metals", "machinery"],
        minimumMarginCredits: 900, dailyOperatingCostCredits: 55, lastMarketReviewHours: 0, active: true
      }
    ],
    locations: [
      {
        id: "earth-surface",
        worldProfileId: "earth",
        name: "Earth",
        subtitle: "Unified planetary market · orbital station network",
        kind: "planet",
        logistics: {
          cargoHandlingLimitT: 24,
          departureFuelMultiplier: 0.8,
          perk: { name: "Space station network", description: "Orbital cargo handling supports loads up to 24 t and reduces departure fuel charges by 20%." }
        },
        inventory: earthInventory,
        targetStock: earthTargets,
        marketCapacity: Object.fromEntries(COMMODITY_IDS.map((id) => [id, Math.max(earthTargets[id] * 1.75, earthTargets[id] + 10)])) as CommodityStock,
        productionPerDay: earthProduction,
        consumptionPerDay: earthConsumption,
        // Preserve the authored Earth aggregate demand exactly while making it
        // respond to future population changes without guessing new rates.
        consumptionPerPersonPerDay: Object.fromEntries(
          Object.entries(earthConsumption).map(([id, amount]) => [id, (amount ?? 0) / 8_200_000_180])
        ) as Partial<Record<CommodityId, number>>,
        marketNeeds: makeMarketNeeds(earthTargets),
        population: 8_200_000_180,
        deposits: [],
        legacyFacilitiesForMigration: [],
        energy: { generationMwhPerWeek: 0, consumptionMwhPerWeek: 0, storageMwh: 0, storageCapacityMwh: 0 }
      },
      {
        id: "luna-surface",
        worldProfileId: "luna-surface",
        name: "Luna",
        subtitle: "Early enclosed research and extraction settlement",
        kind: "moon",
        logistics: { cargoHandlingLimitT: 8, departureFuelMultiplier: 1 },
        inventory: lunaInventory,
        targetStock: lunaTargets,
        marketCapacity: Object.fromEntries(COMMODITY_IDS.map((id) => [id, Math.max(lunaTargets[id] * 1.75, lunaTargets[id] + 5)])) as CommodityStock,
        productionPerDay: { "raw-metals": 0.08, water: 0.08 },
        consumptionPerDay: { food: 0.18, water: 0.24, medicine: 0.004, machinery: 0.006, metals: 0.012 },
        marketNeeds: makeMarketNeeds(lunaTargets, 1.5),
        population: 120,
        colony: {
          environmentalClass: 2,
          cdl: 1,
          reservePolicyMonths: 4,
          foundingGrantReceived: true,
          finances: { operatingFunds: 160000, committedFunds: 45000, availableCapital: 65000, annualOperatingCosts: 54000, expectedAnnualRevenue: 68000 },
          contractWorkers: 34,
          contractTermMonths: 18,
          originLocationId: "earth-surface",
          lastStrategicReviewHours: 0,
          expansionCooldownUntilHours: 0,
          populationGroups: {
            residents: 86, contractWorkers: 34, rotationalWorkers: 0, dependants: 0, visitors: 0,
            birthRemainder: 0, deathRemainder: 0, immigrationRemainder: 0, emigrationRemainder: 0
          },
          capacities: { housingPersons: 150, lifeSupportPersons: 160, servicesPersons: 140, employmentSlots: 42 },
          indicators: {
            populationAndCivic: 24, productionReliability: 38, economicSurplus: 34,
            financialHealth: 56, resilienceAndLogistics: 32, administrationAndResearch: 28,
            updatedAtHours: 0
          },
          naturalBirthsPerThousandAnnual: 8,
          naturalDeathsPerThousandAnnual: 6,
          immigrationPerThousandAnnual: 2,
          emigrationPerThousandAnnual: 1,
          lastPopulationUpdateHours: 0,
          consumptionPerPersonPerDay: { food: 0.0015, water: 0.002, medicine: 0.0000333333 }
        },
        deposits: [
          createDeposit("luna-standard-metals", "Mare-region standard metal deposits", "raw-metals", 2044, 29.2, 70, 100, "moderate"),
          createDeposit("luna-water-ice", "Polar water-ice deposits", "water", 2044, 29.2, 70, 100, "high")
        ],
        legacyFacilitiesForMigration: [
          { id: "luna-solar-01", definitionId: "solar-farm-small", name: "Solar Farm 01", commissionedAtHours: 0, condition: 1, operatingMode: "automated", staffedWorkers: 0, productionEnabled: true },
          { id: "luna-mine-01", definitionId: "small-mine", name: "Mare Mine 01", commissionedAtHours: 0, condition: 0.96, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true },
          { id: "luna-water-01", definitionId: "water-station-small", name: "Polar Water Station 01", commissionedAtHours: 0, condition: 0.94, operatingMode: "staffed", staffedWorkers: 1, productionEnabled: true },
          { id: "luna-hydro-01", definitionId: "hydroponic-farm-small", name: "Hydroponic Unit 01", commissionedAtHours: 0, condition: 0.98, operatingMode: "staffed", staffedWorkers: 1, productionEnabled: true },
          { id: "luna-refinery-01", definitionId: "metal-refinery-small", name: "Lunar Metal Refinery 01", commissionedAtHours: 0, condition: 0.96, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true },
          { id: "luna-machine-factory-01", definitionId: "machine-parts-factory-small", name: "Machine Parts Line 01", commissionedAtHours: 0, condition: 0.94, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true },
          { id: "luna-habitation-factory-01", definitionId: "habitation-parts-factory-small", name: "Habitation Parts Line 01", commissionedAtHours: 0, condition: 0.95, operatingMode: "staffed", staffedWorkers: 2, productionEnabled: true }
        ],
        energy: { generationMwhPerWeek: 50, consumptionMwhPerWeek: 0, storageMwh: 40, storageCapacityMwh: 120, baseGenerationMwhPerWeek: 50, baseConsumptionMwhPerWeek: 0 }
      },
      ...ASTEROID_SITES
    ],
    ships: [
      {
        id: "SW-001", name: "Wayfarer 01", designId: "heavy-chemical", ownerCompanyId: "player",
        locationId: "earth-surface", status: "docked", cargo: {},
        journeyRemainingHours: 0, journeyTotalHours: 0, passengersOnboard: 0, fuelT: 12
      },
      {
        id: "HF-001", name: "Helios Pioneer", designId: "heavy-chemical", ownerCompanyId: "helios-freight",
        locationId: "earth-surface", status: "docked", cargo: {},
        journeyRemainingHours: 0, journeyTotalHours: 0, passengersOnboard: 0, fuelT: 8
      },
      {
        id: "BM-001", name: "Beltline Prospector", designId: "heavy-chemical", ownerCompanyId: "beltline-materials",
        locationId: "belt-prospect-01", status: "docked", cargo: {},
        journeyRemainingHours: 0, journeyTotalHours: 0, passengersOnboard: 0, fuelT: 8
      }
    ],
    shipyardStock: { "small-solar": 12, "heavy-chemical": 6, "medium-nuclear": 0 },
    shipyardMaterials: { metals: 260, machinery: 92 },
    productionOrders: [],
    surveyMissions: [],
    marketOrders: [],
    marketPriceHistory: {},
    marketTrades: [],
    nextMarketTradeNumber: 1,
    nextMarketOrderExpiryTick: -1,
    nextCargoContractDeadlineTick: -1,
    contracts: [],
    peopleContracts: [],
    colonyProcurementOrders: [],
    activities: [
      { id: "welcome", simHours: 0, message: "2080. Your company has received its initial operating capital. The commercial frontier is open.", kind: "system" },
      { id: "luna", simHours: 0, message: "Luna operates as a small enclosed research and extraction settlement. Local industrial deposits are expected to support decades of development.", kind: "economy" },
      { id: "mars", simHours: 0, message: "Robotic Mars survey missions are underway. No permanent commercial market has been established.", kind: "system" }
    ],
    nextShipNumber: 2,
    nextOrderNumber: 1,
    nextContractNumber: 1,
    nextSurveyNumber: 1,
    nextMarketOrderNumber: 1,
    nextPeopleContractNumber: 1,
    nextColonyProcurementOrderNumber: 1,
    randomSeed: 2080
  };
  // Stage 2 compatibility mirror: create aggregate records from authored legacy
  // installations once at seed time. The six-hour engine still runs the legacy
  // facilities until Stage 3 switches production to aggregate capacity, so these
  // mirrored records must not also be executed by the runtime yet.
  for (const location of initialState.locations) {
    location.productiveCapacities = migrateFacilitiesToProductiveCapacities(
      location.legacyFacilitiesForMigration ?? [],
      FACILITY_DEFINITIONS,
      INDUSTRY_RECIPES
    );
    delete location.legacyFacilitiesForMigration;
  }

  refreshCargoContractBoard(initialState, SHIP_DESIGNS);
  refreshPeopleContractBoard(initialState);
  return initialState;
}
