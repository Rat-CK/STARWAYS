export type CommodityId = "food" | "water" | "metals" | "machinery";

export interface CommodityDefinition {
  id: CommodityId;
  name: string;
  shortName: string;
  category: "life-support" | "industrial";
  basePrice: number;
  unit: "t";
  description: string;
}

export interface MarketLogistics {
  cargoHandlingLimitT: number;
  departureFuelMultiplier: number;
  perk?: { name: string; description: string };
}

export interface Location {
  id: string;
  name: string;
  subtitle: string;
  kind: "planet" | "orbit" | "moon";
  logistics?: MarketLogistics;
  inventory: Record<CommodityId, number>;
  companyInventory: Record<CommodityId, number>;
  targetStock: Record<CommodityId, number>;
  productionPerDay: Partial<Record<CommodityId, number>>;
  consumptionPerDay: Partial<Record<CommodityId, number>>;
  population: number;
}

export interface ShipDesign {
  id: string;
  name: string;
  family: string;
  propulsion: "Solar sail" | "Chemical";
  capacityT: number;
  slotSizeT: number;
  compatible: CommodityId[];
  travelHours: number;
  fuelCostPerTrip: number;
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
  manifest: Partial<Record<CommodityId, number>>;
  repeat: boolean;
  phase: "outbound" | "returning";
}

export interface Ship {
  id: string;
  name: string;
  designId: string;
  locationId: string;
  status: "docked" | "in_transit" | "maintenance";
  destinationId?: string;
  cargo: Partial<Record<CommodityId, number>>;
  journeyRemainingHours: number;
  journeyTotalHours: number;
  routeOrder?: ShipRouteOrder;
}

export interface ProductionOrder {
  id: string;
  designId: string;
  remainingHours: number;
  totalHours: number;
}

export interface Activity {
  id: string;
  simHours: number;
  message: string;
  kind: "trade" | "ship" | "arrival" | "economy" | "system";
}

export interface GameState {
  simHours: number;
  credits: number;
  locations: Location[];
  ships: Ship[];
  shipyardStock: Record<string, number>;
  shipyardMaterials: { metals: number; machinery: number };
  productionOrders: ProductionOrder[];
  activities: Activity[];
  nextShipNumber: number;
  nextOrderNumber: number;
}