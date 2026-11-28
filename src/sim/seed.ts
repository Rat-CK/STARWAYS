import type { CommodityDefinition, GameState, ShipDesign } from "./types";

export const COMMODITIES: CommodityDefinition[] = [
  { id: "food", name: "Food provisions", shortName: "Food", category: "life-support", basePrice: 920, unit: "t", description: "Packaged food and nutritional supplies for settlements." },
  { id: "water", name: "Water", shortName: "Water", category: "life-support", basePrice: 640, unit: "t", description: "Fresh water for life support, processing and reserve stocks." },
  { id: "metals", name: "Refined metals", shortName: "Metals", category: "industrial", basePrice: 1850, unit: "t", description: "Refined structural metals used in construction and manufacturing." },
  { id: "machinery", name: "Industrial machinery", shortName: "Machinery", category: "industrial", basePrice: 5400, unit: "t", description: "Equipment, tools and replacement machinery for remote operations." }
];

export const SHIP_DESIGNS: ShipDesign[] = [
  {
    id: "small-solar",
    name: "Small Solar Vessel",
    family: "Light transport",
    propulsion: "Solar sail",
    capacityT: 6,
    slotSizeT: 1,
    compatible: ["food", "water"],
    travelHours: 72,
    fuelCostPerTrip: 900,
    price: 148000,
    productionHours: 240,
    metalRequirementT: 8,
    machineryRequirementT: 2,
    crewed: false,
    description: "A compact, economical inter-orbital carrier built around six one-tonne cargo positions.",
    limitation: "Light goods only. Passenger accommodation can occupy three of its six positions when refitted."
  },
  {
    id: "heavy-chemical",
    name: "Heavy Chemical Thrust",
    family: "Heavy freight",
    propulsion: "Chemical",
    capacityT: 18,
    slotSizeT: 1,
    compatible: ["food", "water", "metals", "machinery"],
    travelHours: 54,
    fuelCostPerTrip: 4600,
    price: 385000,
    productionHours: 480,
    metalRequirementT: 28,
    machineryRequirementT: 9,
    crewed: false,
    description: "A robust chemical-thrust freighter for mixed industrial and life-support cargo.",
    limitation: "Higher operating costs and a larger fuel bill than light solar transport."
  }
];

export function createInitialState(): GameState {
  return {
    simHours: 0,
    credits: 620000,
    locations: [
      {
        id: "earth-surface",
        name: "Earth",
        subtitle: "Surface logistics & commercial market",
        kind: "planet",
        inventory: { food: 2400, water: 4200, metals: 1100, machinery: 420 },
        companyInventory: { food: 0, water: 0, metals: 0, machinery: 0 },
        targetStock: { food: 1800, water: 3000, metals: 900, machinery: 350 },
        productionPerDay: { food: 180, water: 320, metals: 12, machinery: 4 },
        consumptionPerDay: { food: 145, water: 275, metals: 7, machinery: 2.5 },
        population: 8_200_000_000
      },
      {
        id: "earth-orbit",
        name: "Earth Orbit",
        subtitle: "Low Earth orbit transfer infrastructure",
        kind: "orbit",
        inventory: { food: 38, water: 62, metals: 48, machinery: 24 },
        companyInventory: { food: 0, water: 0, metals: 0, machinery: 0 },
        targetStock: { food: 70, water: 100, metals: 70, machinery: 40 },
        productionPerDay: {},
        consumptionPerDay: { food: 0.18, water: 0.22, metals: 0.015, machinery: 0.008 },
        population: 180
      },
      {
        id: "luna-surface",
        name: "Luna",
        subtitle: "Research and early extraction outpost",
        kind: "moon",
        inventory: { food: 24, water: 36, metals: 22, machinery: 8 },
        companyInventory: { food: 0, water: 0, metals: 0, machinery: 0 },
        targetStock: { food: 55, water: 80, metals: 45, machinery: 22 },
        productionPerDay: { metals: 0.08 },
        consumptionPerDay: { food: 0.18, water: 0.24, metals: 0.012, machinery: 0.006 },
        population: 120
      }
    ],
    ships: [],
    shipyardStock: { "small-solar": 12, "heavy-chemical": 6 },
    shipyardMaterials: { metals: 260, machinery: 92 },
    productionOrders: [],
    activities: [
      { id: "welcome", simHours: 0, message: "Your company has received its initial operating capital. The commercial frontier is open.", kind: "system" },
      { id: "luna", simHours: 0, message: "Luna is a small research and extraction outpost, supplied primarily from Earth.", kind: "economy" }
    ],
    nextShipNumber: 1,
    nextOrderNumber: 1
  };
}