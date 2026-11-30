export type CommodityId =
  | "food" | "water" | "medicine" | "raw-metals" | "rare-metals" | "volatiles"
  | "raw-fuels" | "metals" | "machinery" | "habitation-parts" | "ship-parts"
  | "refined-fuels" | "luxury-1" | "luxury-2" | "luxury-3";

export type CommodityCategory = "life-support" | "raw" | "industrial" | "consumer";
export type LocationKind = "planet" | "orbit" | "moon" | "asteroid";
export type OperatingMode = "automated" | "maintained" | "staffed";
export type CommodityStock = Record<CommodityId, number>;

export interface CommodityDefinition {
  id: CommodityId;
  name: string;
  shortName: string;
  category: CommodityCategory;
  basePrice: number;
  unit: "t";
  description: string;
  essential?: boolean;
}
export interface MarketNeedProfile {
  emergencyDemandT: number;
  expansionDemandT: number;
  operationalDemandT: number;
  reserveTargetT: number;
  storageCapacityT: number;
}
export interface MarketLogistics {
  cargoHandlingLimitT: number;
  departureFuelMultiplier: number;
  perk?: { name: string; description: string };
}
export interface ResourceDeposit {
  id: string;
  name: string;
  commodityId: CommodityId;
  initialReserveT: number;
  remainingReserveT: number;
  baseAnnualExtractionT: number;
  baseLifeYears: number;
  advancedTechLifeYears: number;
  discovered: boolean;
  extractionDifficulty: "low" | "moderate" | "high" | "extreme";
}
export interface FacilityBatch {
  recipeId: string;
  remainingHours: number;
  totalHours: number;
  reservedInputs: Partial<Record<CommodityId, number>>;
}
export type FacilityBlockedReason =
  | "disabled" | "failed" | "condition" | "no-power" | "understaffed"
  | "missing-input" | "storage-full" | "repairing";

export interface FacilityInstance {
  id: string;
  definitionId: string;
  name: string;
  commissionedAtHours: number;
  condition: number;
  operatingMode: OperatingMode;
  staffedWorkers: number;
  failureStartedAtHours?: number;
  replacementPartsRequiredT?: number;
  productionEnabled: boolean;
  activeBatch?: FacilityBatch;
  lastServicedAtHours?: number;
  lastBlockedReason?: FacilityBlockedReason;
  repairStartedAtHours?: number;
  repairCompletesAtHours?: number;
  /** Authoritative repair completion deadline. */
  repairCompletesAtTick?: number;
  repairPartsReservedT?: number;
}
export interface WorldAtmosphereComponent {
  species: string;
  fraction: number;
}
export type BodyFamily = "asteroid" | "moon" | "planetoid" | "planet" | "gas-giant" | "asteroid-ring";
export type BodyClass = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type WorldPhysicalType = "terrestrial" | "rocky-moon" | "metallic-asteroid" | "carbonaceous-asteroid" | "icy-body" | "gas-giant" | "asteroid-ring";

export interface BodyClassBand {
  id: string;
  minimumClass: BodyClass;
  maximumClass: BodyClass;
  generationWeight: number;
}

/** Reusable, data-only classification rules; numerical body parameters remain configuration work. */
export interface DevelopmentParameters {
  /** Absolute settlement development potential, independent of realised percentage. */
  potentialScaleUnits: number;
  machineryRequirementT: number;
  populationRequirementPersons: number;
  serviceCapacityRequirementPersons: number;
  workforceRequirementPersons: number;
  infrastructureRequirementUnits: number;
  /** Delivered and funded development work required for one percentage point. */
  investmentWorkUnitsPerPercent: number;
  machineryInstallationTPerWorkerDay: number;
  roboticsMaximumUnits: number;
  roboticsInstallationUnitsPerWorkerDay: number;
}

/** Settlement-level state; installed machinery and robotics are distinct assets. */
export interface SettlementDevelopment {
  levelPercent: number;
  installedMachineryT: number;
  installedRoboticsUnits: number;
}

export interface BodyArchetypeDefinition {
  id: string;
  family: BodyFamily;
  displayName: string;
  physicalTypes: readonly WorldPhysicalType[];
  validCelestialKinds: readonly CelestialBodyKind[];
  validParentKinds: readonly CelestialBodyKind[];
  environmentalClasses: readonly (0 | 1 | 2 | 3 | 4 | 5)[];
  capabilityEligibility: readonly ProductiveCapability[];
  generationWeight: number;
  generationWeightStatus: "provisional" | "agreed";
  parameterStatus: "open" | "configured";
  classBands: readonly BodyClassBand[];
  /** Optional class-level development parameters; unset until workbook OPEN values are calibrated. */
  developmentByClass?: Partial<Record<BodyClass, DevelopmentParameters>>;
}

export interface WorldProfile {
  id: string;
  name: string;
  /** Omitted only for legacy saves; inferred from bodyType during compatibility reads. */
  archetypeId?: string;
  /** Physical I–X class. Optional while the authored scenario assignment remains open. */
  bodyClass?: BodyClass;
  bodyType: WorldPhysicalType;
  intrinsicEnvironmentalClass: 0 | 1 | 2 | 3 | 4 | 5;
  radiusKm: number;
  gravityG: number;
  surfacePressureKPa: number;
  atmosphere: WorldAtmosphereComponent[];
  meanSurfaceTemperatureK: number;
  temperatureRangeK: [number, number];
  radiationBand: "low" | "moderate" | "high" | "extreme";
  accessibleLiquidWater: "none" | "trace" | "local" | "abundant";
  subsurfaceWater: "none" | "trace" | "local" | "abundant";
  solarFluxRelativeEarth: number;
  geologicalActivity: "inactive" | "low" | "moderate" | "high";
  volatileAvailability: "none" | "trace" | "local" | "abundant";
  terraformingPotential: "none" | "limited" | "stage-i" | "stage-i-ii" | "stage-i-iii";
  terraformingProgress: { stageI: number; stageII: number; stageIII: number };
  environmentalConstraints: string[];
  terrainAndSites: string[];
}

export type CelestialBodyKind = "star" | "planet" | "moon" | "asteroid" | "orbital-infrastructure";

/**
 * Stable identity for a physical body or system-level infrastructure object.
 * Economic locations are associated separately through worldProfileId.
 */
export interface CelestialBody {
  id: string;
  name: string;
  kind: CelestialBodyKind;
  parentBodyId?: string;
  worldProfileId?: string;
}

export interface PopulationGroups {
  residents: number;
  contractWorkers: number;
  rotationalWorkers: number;
  dependants: number;
  visitors: number;
  birthRemainder?: number;
  deathRemainder?: number;
  immigrationRemainder?: number;
  emigrationRemainder?: number;
}
export interface ColonyCapacities {
  housingPersons: number;
  lifeSupportPersons: number;
  servicesPersons: number;
  employmentSlots: number;
}
export interface ColonyIndicators {
  populationAndCivic: number;
  productionReliability: number;
  economicSurplus: number;
  financialHealth: number;
  resilienceAndLogistics: number;
  administrationAndResearch: number;
  updatedAtHours: number;
}

export type ColonyControllerPriority = "survival" | "future-security" | "growth";
export interface ColonyControllerState {
  lastReviewedAtTick: number;
  lastReviewedAtHours: number;
  overallStatus: "critical" | "strained" | "stable";
  highestPriority: ColonyControllerPriority | null;
  primaryGoalId: string | null;
  goals: Array<{
    id: string;
    priority: ColonyControllerPriority;
    subject: string;
    utilityScore: number;
    reasons: string[];
  }>;
  plans: Array<{
    goalId: string;
    priority: ColonyControllerPriority;
    subject: string;
    status: "ready" | "conditional" | "blocked";
    rationale: string[];
    steps: Array<{
      id: string;
      kind: string;
      description: string;
      prerequisites: string[];
      status: "ready" | "conditional" | "blocked";
    }>;
  }>;
}

export interface ColonyFinances {
  operatingFunds: number;
  committedFunds: number;
  escrowedFunds?: number;
  availableCapital: number;
  annualOperatingCosts: number;
  expectedAnnualRevenue: number;
}
export interface ColonyProfile {
  environmentalClass: 0 | 1 | 2 | 3 | 4 | 5;
  cdl: 0 | 1 | 2 | 3 | 4 | 5;
  reservePolicyMonths: number;
  foundingGrantReceived: boolean;
  finances: ColonyFinances;
  contractWorkers: number;
  contractTermMonths: 12 | 18 | 24;
  originLocationId: string;
  lastStrategicReviewHours: number;
  expansionCooldownUntilHours: number;
  lastStrategicReviewTick?: number;
  expansionCooldownUntilTick?: number;
  populationGroups?: PopulationGroups;
  capacities?: ColonyCapacities;
  indicators?: ColonyIndicators;
  controllerState?: ColonyControllerState;
  naturalBirthsPerThousandAnnual?: number;
  naturalDeathsPerThousandAnnual?: number;
  immigrationPerThousandAnnual?: number;
  emigrationPerThousandAnnual?: number;
  lastPopulationUpdateHours?: number;
  consumptionPerPersonPerDay?: Partial<Record<CommodityId, number>>;
}
export interface EnergyProfile {
  generationMwhPerWeek: number;
  consumptionMwhPerWeek: number;
  storageMwh: number;
  storageCapacityMwh: number;
  baseGenerationMwhPerWeek?: number;
  baseConsumptionMwhPerWeek?: number;
}
export interface StockAllocation {
  developmentCommittedT: number;
  /** Physical stock reserved by active market sell orders; remains in the local stockpile. */
  marketReservedT?: number;
  /** Physical stock reserved by accepted freight contracts; remains in the local stockpile. */
  freightReservedT?: number;
}

export type ProductiveCapability =
  | "agriculture"
  | "water"
  | "extraction"
  | "refining"
  | "manufacturing"
  | "medicine"
  | "research";

/**
 * Aggregate installed capability at an economic location.
 * Rates are physical tonnes per simulation day at reference conditions.
 * This deliberately has no per-facility identity or operating-state list.
 */
export interface ProductiveCapacity {
  id: string;
  capability: ProductiveCapability;
  baseOutputPerDay: Partial<Record<CommodityId, number>>;
  effectiveOutputPerDay: Partial<Record<CommodityId, number>>;
  inputPerDay: Partial<Record<CommodityId, number>>;
  energyMwhPerWeek: number;
  workforceRequired: number;
  installedAtTick: number;
  recipeId?: string;
  /** Optional biological/process maturation delay after commissioning. */
  maturationDays?: number;
  /** Installed physical construction mass, unknown for legacy conversions. */
  installedMaterialMassT?: number;
  /** Capital committed to this installed capability, if known. */
  installedCapitalCredits?: number;
}

export type ProductiveCapacityProjectStatus =
  | "planning"
  | "funded"
  | "materials-ready"
  | "constructing"
  | "ready-to-commission"
  | "commissioned"
  | "cancelled";

export type ProductiveCapacityFundingAccount = "player" | "colony";

/** Aggregate investment project; contains no individual building identities. */
export interface ProductiveCapacityProject {
  id: string;
  capacity: ProductiveCapacity;
  fundingAccount: ProductiveCapacityFundingAccount;
  requiredCapitalCredits: number;
  fundedCapitalCredits: number;
  requiredMaterialT: Partial<Record<CommodityId, number>>;
  reservedMaterialT: Partial<Record<CommodityId, number>>;
  constructionWorkerDaysRequired: number;
  constructionWorkerDaysCompleted: number;
  createdAtTick: number;
  status: ProductiveCapacityProjectStatus;
  commissionedAtTick?: number;
}

export interface Location {
  id: string;
  name: string;
  subtitle: string;
  kind: LocationKind;
  logistics?: MarketLogistics;
  inventory: CommodityStock;
  /** Reservation/allocation metadata over inventory; never a second physical stock pool. */
  stockAllocations?: Partial<Record<CommodityId, StockAllocation>>;
  targetStock: CommodityStock;
  marketCapacity: CommodityStock;
  productionPerDay: Partial<Record<CommodityId, number>>;
  consumptionPerDay: Partial<Record<CommodityId, number>>;
  /** Explicit population-scaled rates; absent commodities retain their seeded daily rates. */
  consumptionPerPersonPerDay?: Partial<Record<CommodityId, number>>;
  marketNeeds: Partial<Record<CommodityId, MarketNeedProfile>>;
  population: number;
  colony?: ColonyProfile;
  deposits: ResourceDeposit[];
  /** Aggregate productive capability; legacy facilities are migration input only. */
  productiveCapacities?: ProductiveCapacity[];
  /** Aggregate capacity projects; materials are only reserved from this location's physical stock. */
  productiveCapacityProjects?: ProductiveCapacityProject[];
  /** Optional relative development and installed planetary assets. */
  development?: SettlementDevelopment;
  /** Legacy-save migration input only; empty in current runtime state. */
  facilities: FacilityInstance[];
  energy?: EnergyProfile;
  orbitalRadiusAU?: number;
  orbitalPhaseDeg?: number;
  worldProfileId?: string;
}
export interface AICompany {
  id: string;
  name: string;
  role: "general-carrier" | "industrial-haulier";
  homeLocationId: string;
  credits: number;
  operatingReserveCredits: number;
  shipIds: string[];
  preferredCommodities: CommodityId[];
  minimumMarginCredits: number;
  dailyOperatingCostCredits: number;
  lastMarketReviewHours: number;
  active: boolean;
}
export type PropulsionFamily = "Solar" | "Chemical" | "Nuclear" | "Ion";
export type JourneyPhase = "acceleration" | "coasting" | "braking" | "approach" | "docking";
export interface OrbitVectorAU { x: number; y: number; z: number }

/** Immutable calculation snapshot used by the simulation for one dispatched leg. */
export interface ShipJourneyPlan {
  departureHours: number;
  arrivalHours: number;
  totalHours: number;
  distanceAU: number;
  massT: number;
  effectiveAccelerationMps2: number;
  peakVelocityMps: number;
  accelerationHours: number;
  coastingHours: number;
  brakingHours: number;
  approachHours: number;
  dockingHours: number;
  plannedPropellantT: number;
  /** Optional sail steering angle from the transfer line; zero is aligned thrust. */
  sailOrientationDeg?: number;
  originPositionAU: OrbitVectorAU;
  predictedOriginPositionAU: OrbitVectorAU;
  predictedDestinationPositionAU: OrbitVectorAU;
}

export interface ShipDesign {
  id: string;
  name: string;
  family: string;
  propulsion: PropulsionFamily;
  /** Explicit capability flag: true only for vessels using a deployable solar sail. */
  solarSail: boolean;
  capacityT: number;
  passengerCapacity: number;
  slotSizeT: number;
  compatible: CommodityId[];
  /** Dry vessel mass; cargo and passenger mass are added for each journey. */
  dryMassT: number;
  /** Reference mass at which the design's nominal acceleration is specified. */
  referenceMassT: number;
  /** Effective thrust acceleration at reference mass, in m/s². */
  accelerationMps2: number;
  /** Maximum designed transfer velocity, in m/s. */
  maximumVelocityMps: number;
  /** Propellant allowance per astronomical unit at reference mass. */
  propellantPerAUT: number;
  /** Start/stop propellant allowance at reference mass. */
  propellantBaseT: number;
  fuelCapacityT: number;
  price: number;
  productionHours: number;
  metalRequirementT: number;
  machineryRequirementT: number;
  crewed: boolean;
  description: string;
  limitation: string;
}
export interface ShipRouteOrder {
  originId: string;
  destinationId: string;
  /** Cargo bought at the origin and delivered to the destination. */
  manifest: Partial<Record<CommodityId, number>>;
  /** Cargo bought at the destination and delivered back to the origin. */
  returnManifest?: Partial<Record<CommodityId, number>>;
  repeat: boolean;
  phase: "outbound" | "returning";
  /** Ordered outbound delivery stops, first stop included. */
  waypoints?: string[];
  waypointIndex?: number;
  /** Retained when a route leg cannot execute; the player can resolve and resume it. */
  blockedReason?: string;
}
export interface Ship {
  id: string;
  name: string;
  designId: string;
  ownerCompanyId?: string;
  activeContractId?: string;
  activePeopleContractId?: string;
  passengersOnboard: number;
  /** Physical refined propellant aboard the vessel, in tonnes. */
  fuelT: number;
  locationId: string;
  status: "docked" | "in_transit" | "maintenance";
  destinationId?: string;
  cargo: Partial<Record<CommodityId, number>>;
  journeyRemainingHours: number;
  journeyTotalHours: number;
  journeyArrivalTick?: number;
  journeyElapsedHours?: number;
  journeyPhase?: JourneyPhase;
  journeyPlan?: ShipJourneyPlan;
  journeyPropellantConsumedT?: number;
  journeyVelocityMps?: number;
  journeyPositionAU?: OrbitVectorAU;
  /** The legacy 0.6.3 flight already paid its full propellant cost at departure. */
  journeyLegacyFuelSettled?: boolean;
  /** Solar-sail thrust orientation in degrees relative to the direct transfer line. */
  sailOrientationDeg?: number;
  routeOrder?: ShipRouteOrder;
}
export interface ProductionOrder {
  id: string;
  designId: string;
  remainingHours: number;
  totalHours: number;
  completesAtTick?: number;
}
export interface ResourceSurveyMission {
  id: string;
  locationId: string;
  depositId: string;
  startedAtHours: number;
  completesAtHours: number;
  /** Authoritative survey completion deadline. */
  completesAtTick?: number;
  costCredits: number;
  status: "active" | "revealed" | "failed";
  resolvedAtHours?: number;
  resolvedAtTick?: number;
}
export type CargoTransportContractStatus = "available" | "accepted" | "picked_up" | "completed" | "expired" | "breached";

export interface CargoTransportContract {
  id: string;
  issuerName: string;
  issuerLocationId: string;
  originId: string;
  destinationId: string;
  commodityId: CommodityId;
  quantityT: number;
  rewardCredits: number;
  createdAtHours: number;
  pickupDeadlineHours: number;
  deliveryDeadlineHours: number;
  pickupDeadlineTick?: number;
  deliveryDeadlineTick?: number;
  status: CargoTransportContractStatus;
  assignedShipId?: string;
  pickedUpAtHours?: number;
  completedAtHours?: number;
  escrowedCredits: number;
}

export type PeopleTransportPurpose = "passenger" | "workforce";
export type PeopleTransportContractStatus =
  | "available" | "accepted" | "aboard" | "working" | "return_due" | "returning"
  | "completed" | "expired" | "breached";
export type PeoplePopulationSource =
  | "general" | "residents" | "contractWorkers" | "rotationalWorkers" | "dependants" | "visitors";

export interface PeopleTransportContract {
  id: string;
  issuerName: string;
  issuerLocationId: string;
  originId: string;
  destinationId: string;
  purpose: PeopleTransportPurpose;
  passengerCount: number;
  rewardCredits: number;
  createdAtHours: number;
  createdAtTick?: number;
  departureDeadlineHours: number;
  arrivalDeadlineHours: number;
  departureDeadlineTick?: number;
  arrivalDeadlineTick?: number;
  employmentTermHours?: number;
  workEndsAtHours?: number;
  workEndsAtTick?: number;
  lastReturnAttemptHours?: number;
  lastReturnAttemptTick?: number;
  breachedAtHours?: number;
  sourcePopulation?: Partial<Record<PeoplePopulationSource, number>>;
  status: PeopleTransportContractStatus;
  assignedShipId?: string;
  boardedAtHours?: number;
  arrivedAtHours?: number;
  completedAtHours?: number;
  escrowedCredits: number;
}

export interface MarketTrade {
  id: string;
  simHours: number;
  locationId: string;
  commodityId: CommodityId;
  buyerCompanyId: string;
  sellerCompanyId: string;
  quantityT: number;
  priceCreditsPerT: number;
  totalValueCredits: number;
}

export interface MarketOrder {
  id: string;
  locationId: string;
  ownerCompanyId: string;
  side: "buy" | "sell";
  commodityId: CommodityId;
  quantityT: number;
  remainingT: number;
  limitPriceCreditsPerT: number;
  createdAtHours: number;
  expiresAtHours: number;
  /** Authoritative market-order expiry deadline. */
  expiresAtTick?: number;
  status: "open" | "partial" | "filled" | "cancelled" | "expired";
  /** Buy orders reserve credits; sell orders reserve the matching physical tonnes in this record. */
  escrowedFundsCredits: number;
}

export type ColonyProcurementPriority = "emergency" | "operational" | "reserve";
export type ColonyProcurementOrderStatus = "open" | "partial" | "filled" | "cancelled" | "expired";

export interface ColonyProcurementOrder {
  id: string;
  locationId: string;
  commodityId: CommodityId;
  quantityT: number;
  remainingT: number;
  priority: ColonyProcurementPriority;
  limitPriceCreditsPerT: number;
  createdAtHours: number;
  expiresAtHours: number;
  /** Authoritative colony procurement expiry deadline. */
  expiresAtTick?: number;
  status: ColonyProcurementOrderStatus;
  escrowedFundsCredits: number;
}

export interface Activity {
  id: string;
  simHours: number;
  message: string;
  kind: "trade" | "ship" | "arrival" | "economy" | "system";
}
export interface MarketBidQuote {
  requestedT: number;
  acceptedT: number;
  rejectedT: number;
  revenue: number;
  averagePrice: number;
  tiers: Array<{ label: string; quantityT: number; unitPrice: number }>;
}
export interface GameState {
  schemaVersion: 19;
  /** Body-archetype generator configuration version; null means an older campaign's version is unknown. */
  bodyGeneratorConfigVersion: number | null;
  marketPriceHistory: import("./marketHistory").MarketPriceHistory;
  marketTrades: MarketTrade[];
  nextMarketTradeNumber: number;
  /** Cached next market-order expiry tick; negative means no active expiry is scheduled. */
  nextMarketOrderExpiryTick?: number;
  /** Cached next active cargo-contract deadline; negative means none is scheduled. */
  nextCargoContractDeadlineTick?: number;
  /** Authoritative integer simulation clock; one tick equals 15 game minutes. */
  simTick: number;
  /** Derived compatibility/presentation value in game hours. */
  simHours: number;
  credits: number;
  locations: Location[];
  worlds: WorldProfile[];
  companies: AICompany[];
  ships: Ship[];
  shipyardStock: Record<string, number>;
  shipyardMaterials: { metals: number; machinery: number };
  productionOrders: ProductionOrder[];
  surveyMissions: ResourceSurveyMission[];
  marketOrders: MarketOrder[];
  contracts: CargoTransportContract[];
  peopleContracts: PeopleTransportContract[];
  colonyProcurementOrders: ColonyProcurementOrder[];
  activities: Activity[];
  nextShipNumber: number;
  nextOrderNumber: number;
  nextContractNumber: number;
  nextSurveyNumber: number;
  nextMarketOrderNumber: number;
  nextPeopleContractNumber: number;
  nextColonyProcurementOrderNumber: number;
  randomSeed: number;
}
export interface IndustryRecipe {
  id: string;
  facilityDefinitionId: string;
  batchHours: number;
  inputs: Partial<Record<CommodityId, number>>;
  outputs: Partial<Record<CommodityId, number>>;
  energyMwhPerWeek: number;
  workforce: number;
}
export interface FacilityDefinition {
  id: string;
  name: string;
  category: "power" | "extraction" | "processing" | "manufacturing" | "life-support" | "construction";
  description: string;
  constructionVacuum: Partial<Record<CommodityId, number>>;
  constructionAtmosphere?: Partial<Record<CommodityId, number>>;
  commissioning: Partial<Record<CommodityId, number>>;
  energyMwhPerWeek: number;
  outputPerWeek?: Partial<Record<CommodityId, number>>;
  recipeId?: string;
  workforce: number;
  notes: string[];
}
