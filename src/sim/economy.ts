import type { FacilityDefinition, IndustryRecipe, ResourceDeposit } from "./types";
import type { CommodityId } from "./types";

export const RESOURCE_LIFESPAN_PROFILES = {
  asteroid: { basicMinYears: 3, basicMaxYears: 12, advancedTargetYears: 18 },
  minorMoon: { basicMinYears: 45, basicMaxYears: 65, advancedTargetYears: 85 },
  majorMoon: { basicMinYears: 60, basicMaxYears: 80, advancedTargetYears: 100 },
  planet: { basicMinYears: 60, basicMaxYears: 80, advancedTargetYears: 100 }
} as const;

export function createDeposit(
  id: string,
  name: string,
  commodityId: CommodityId,
  initialReserveT: number,
  baseAnnualExtractionT: number,
  baseLifeYears: number,
  advancedTechLifeYears: number,
  extractionDifficulty: ResourceDeposit["extractionDifficulty"] = "moderate",
  discovered = true,
  availabilityPercent?: number
): ResourceDeposit {
  return {
    id, name, commodityId, initialReserveT, remainingReserveT: initialReserveT,
    baseAnnualExtractionT, baseLifeYears, advancedTechLifeYears,
    discovered, extractionDifficulty, availabilityPercent
  };
}

export function getDepositLifeYears(deposit: ResourceDeposit, annualExtractionT = deposit.baseAnnualExtractionT): number {
  if (annualExtractionT <= 0) return Infinity;
  return deposit.remainingReserveT / annualExtractionT;
}

export const FACILITY_DEFINITIONS: FacilityDefinition[] = [
  {
    id: "solar-farm-small",
    name: "Small Solar Farm",
    category: "power",
    description: "Modular photovoltaic field with local power conditioning and distribution.",
    constructionVacuum: { machinery: 20, metals: 5 },
    constructionAtmosphere: { machinery: 24, metals: 6 },
    commissioning: {},
    workforce: 0,
    notes: ["Generates 50 MWh per seven-day reference cycle under reference illumination.", "Actual output varies with solar distance, orientation, dust, shading and panel condition.", "Atmospheric installation carries a 20% construction premium."]
  },
  {
    id: "small-mine",
    name: "Small Mining Unit",
    category: "extraction",
    description: "Small robotic excavation and collection unit for a single accessible deposit.",
    constructionVacuum: { machinery: 2, metals: 1.5 },
    commissioning: {},
    outputPerWeek: { "raw-metals": 1 },
    workforce: 2,
    notes: ["Basic automation: 10% of rated output.", "Maintained automation: up to 40% of rated output.", "Fully staffed: up to 100% of rated output and 10 MWh/week.", "Two to three workers; actual yield is calculated at the mine and standardised before shipment."]
  },
  {
    id: "water-station-small",
    name: "Small Water Extraction Station",
    category: "extraction",
    description: "Compact ice or subsurface-water extraction, melting and purification installation.",
    constructionVacuum: { machinery: 1.5, metals: 1.5 },
    commissioning: {},
    outputPerWeek: { water: 1 },
    workforce: 1,
    notes: ["Requires a real accessible water-bearing deposit.", "One worker at full operation.", "Water output is usable stock, not raw ice."]
  },
  {
    id: "hydroponic-farm-small",
    name: "Small Hydroponic Farm",
    category: "life-support",
    description: "Enclosed controlled-environment food production for small habitats.",
    constructionVacuum: { machinery: 1, "habitation-parts": 1 },
    commissioning: { food: 0.5, water: 1 },
    outputPerWeek: { food: 0.1 },
    workforce: 0.2,
    notes: ["Approximately 0.1 units of food per week at full operation.", "Five-to-six-week crop establishment period.", "Commissioning food remains colony stock; commissioning water fills the farm system.", "Water is recycled; only process losses require replacement."]
  },
  {
    id: "habitation-pod-small",
    name: "Small Habitation Pod",
    category: "construction",
    description: "Pressurised residential module with environmental controls for five residents.",
    constructionVacuum: { machinery: 1, metals: 3 },
    commissioning: { water: 1 },
    workforce: 0,
    notes: ["Capacity: five residents.", "Construction provides housing capacity, not population.", "Initial water is allocated to life-support systems."]
  },
  {
    id: "metal-refinery-small",
    name: "Small Metal Refinery",
    category: "processing",
    description: "Batch processor for standardised metal feedstock.",
    constructionVacuum: {},
    commissioning: {},
    recipeId: "refine-standard-metals",
    workforce: 2,
    notes: [
      "One complete 20 units feedstock batch is required before a run begins.",
      "Initial Alpha recovery: 80% (16 units Refined Metals from 20 units feedstock).",
      "The seven-day batch pauses when power, workers or equipment condition prevent operation.",
      "Energy and workforce values are initial balance assumptions."
    ]
  },
  {
    id: "machine-parts-factory-small",
    name: "Small Machine Parts Factory",
    category: "manufacturing",
    description: "Dedicated engineering and precision-machining production line.",
    constructionVacuum: {},
    commissioning: {},
    recipeId: "fabricate-machine-parts",
    workforce: 2,
    notes: ["Specialist line only manufactures Machine Parts.", "Initial Alpha recipe and operating costs are provisional."]
  },
  {
    id: "consumer-goods-factory-small",
    name: "Small Consumer Goods Factory",
    category: "manufacturing",
    description: "Dedicated fabrication line for basic consumer comforts and manufactured goods.",
    constructionVacuum: {},
    commissioning: {},
    recipeId: "fabricate-consumer-goods",
    workforce: 2,
    notes: ["Step 13, 4 Dec 2026: the ITC starting recipe, 160 units of raw materials make 160 units of consumer goods a week. Consumer goods are used for people and robotics."]
  },
  {
    id: "habitation-parts-factory-small",
    name: "Small Habitation Parts Factory",
    category: "manufacturing",
    description: "Dedicated fabrication line for structural and environmental habitat components.",
    constructionVacuum: {},
    commissioning: {},
    recipeId: "fabricate-habitation-parts",
    workforce: 2,
    notes: ["Separate specialist line for Habitation Parts.", "Initial Alpha recipe and operating costs are provisional."]
  },
  {
    id: "ship-parts-factory-small",
    name: "Small Ship Parts Factory",
    category: "manufacturing",
    description: "Dedicated aerospace component and spacecraft structural fabrication line.",
    constructionVacuum: {},
    commissioning: {},
    recipeId: "fabricate-ship-parts",
    workforce: 3,
    notes: ["Separate specialist line for Ship Parts.", "Initial Alpha recipe and operating costs are provisional."]
  },
  {
    id: "pharmaceutical-works-small",
    name: "Small Pharmaceutical Works",
    category: "manufacturing",
    description: "Specialist, limited-capacity medicine production under controlled conditions.",
    constructionVacuum: {},
    commissioning: {},
    workforce: 0,
    notes: ["Large-scale production remains concentrated in the inner system.", "Outer-system manufacture is possible but expensive and limited."]
  }
];


// These are intentionally transparent Alpha baselines. The industrial roles and
// mass-accounting rules are established; exact yields, energy and labour rates
// remain tunable balance values and must be validated in multi-year simulation.
export const INDUSTRY_RECIPES: IndustryRecipe[] = [
  {
    id: "refine-standard-metals",
    facilityDefinitionId: "metal-refinery-small",
    batchHours: 168,
    inputs: { "raw-metals": 20 },
    outputs: { metals: 16 },
    workforce: 2
  },
  {
    id: "fabricate-machine-parts",
    facilityDefinitionId: "machine-parts-factory-small",
    batchHours: 168,
    // Step 13, 4 Dec 2026: the ITC starting recipe, not the old Alpha
    // recipe. 32 units of rare metals make 32 units of machinery a week,
    // 1 rare resource each. The old recipe, 14 metals in, 12.6 machinery
    // out a week, is superseded: rare metals make machinery, raw materials
    // make consumer goods, it is all a loop and filter.
    inputs: { "rare-metals": 32 },
    outputs: { machinery: 32 },
    workforce: 2
  },
  {
    id: "fabricate-consumer-goods",
    facilityDefinitionId: "consumer-goods-factory-small",
    batchHours: 168,
    // Step 13, 4 Dec 2026: the ITC starting recipe. 160 units of raw
    // materials make 160 units of consumer goods, luxury-1, a week, 1 raw
    // material each. Consumer goods are used for people and robotics.
    inputs: { "raw-metals": 160 },
    outputs: { "luxury-1": 160 },
    workforce: 2
  },
  {
    id: "fabricate-habitation-parts",
    facilityDefinitionId: "habitation-parts-factory-small",
    batchHours: 168,
    inputs: { metals: 4 },
    outputs: { "habitation-parts": 3.6 },
    workforce: 2
  },
  {
    id: "fabricate-ship-parts",
    facilityDefinitionId: "ship-parts-factory-small",
    batchHours: 168,
    inputs: { metals: 10, machinery: 2 },
    outputs: { "ship-parts": 8 },
    workforce: 3
  }
];
