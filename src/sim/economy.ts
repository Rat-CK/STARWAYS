import type { FacilityDefinition, ResourceDeposit } from "./types";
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
  extractionDifficulty: ResourceDeposit["extractionDifficulty"] = "moderate"
): ResourceDeposit {
  return {
    id, name, commodityId, initialReserveT, remainingReserveT: initialReserveT,
    baseAnnualExtractionT, baseLifeYears, advancedTechLifeYears,
    discovered: true, extractionDifficulty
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
    energyMwhPerWeek: -50,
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
    energyMwhPerWeek: 15,
    outputPerWeek: { "raw-metals": 0.1 },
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
    energyMwhPerWeek: 8,
    outputPerWeek: { water: 0.1 },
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
    energyMwhPerWeek: 10,
    outputPerWeek: { food: 0.1 },
    workforce: 0.2,
    notes: ["Approximately 0.1 tonnes of food per week at full operation.", "Five-to-six-week crop establishment period.", "Commissioning food remains colony stock; commissioning water fills the farm system.", "Water is recycled; only process losses require replacement."]
  },
  {
    id: "habitation-pod-small",
    name: "Small Habitation Pod",
    category: "construction",
    description: "Pressurised residential module with environmental controls for five residents.",
    constructionVacuum: { machinery: 1, metals: 3 },
    commissioning: { water: 1 },
    energyMwhPerWeek: 10,
    workforce: 0,
    notes: ["Capacity: five residents.", "Construction provides housing capacity, not population.", "Initial water is allocated to life-support systems."]
  },
  {
    id: "metal-refinery-small",
    name: "Small Metal Refinery",
    category: "processing",
    description: "Crushing, separation and thermal or chemical refining of standardised metal feedstock.",
    constructionVacuum: {},
    commissioning: {},
    energyMwhPerWeek: 0,
    workforce: 0,
    notes: ["Throughput: 20 tonnes of Standard Metal Feedstock per seven-day cycle.", "Early recovery is provisionally 80–90%; advanced processes can approach 95%.", "A completed batch produces whole-tonne Refined Metals. Refinery construction and power requirements remain to be balanced."]
  },
  {
    id: "machine-parts-factory-small",
    name: "Small Machine Parts Factory",
    category: "manufacturing",
    description: "Dedicated engineering and precision-machining production line.",
    constructionVacuum: {},
    commissioning: {},
    energyMwhPerWeek: 0,
    workforce: 0,
    notes: ["Specialised facility; cannot manufacture habitation or ship parts.", "Production recipe, construction cost and power requirement remain provisional."]
  },
  {
    id: "habitation-parts-factory-small",
    name: "Small Habitation Parts Factory",
    category: "manufacturing",
    description: "Dedicated fabrication line for structural and environmental habitat components.",
    constructionVacuum: {},
    commissioning: {},
    energyMwhPerWeek: 0,
    workforce: 0,
    notes: ["Separate from Machine Parts and Ship Parts manufacturing.", "Production recipe, construction cost and power requirement remain provisional."]
  },
  {
    id: "ship-parts-factory-small",
    name: "Small Ship Parts Factory",
    category: "manufacturing",
    description: "Dedicated aerospace component and spacecraft structural fabrication line.",
    constructionVacuum: {},
    commissioning: {},
    energyMwhPerWeek: 0,
    workforce: 0,
    notes: ["Separate specialised production line for ship components.", "Production recipe, construction cost and power requirement remain provisional."]
  },
  {
    id: "pharmaceutical-works-small",
    name: "Small Pharmaceutical Works",
    category: "manufacturing",
    description: "Specialist, limited-capacity medicine production under controlled conditions.",
    constructionVacuum: {},
    commissioning: {},
    energyMwhPerWeek: 0,
    workforce: 0,
    notes: ["Large-scale production remains concentrated in the inner system.", "Outer-system manufacture is possible but expensive and limited."]
  }
];
