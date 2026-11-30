import type { ColonyIndicators, CommodityId, ColonyProcurementPriority, ProductiveCapacity, ProductiveCapacityProjectStatus, SettlementDevelopment } from "../types";

export interface ColonyAIObservation {
  locationId: string;
  locationName: string;
  simHours: number;
  cdl: number;
  environmentalClass: number;
  population: number;
  populationGroups: {
    residents: number;
    contractWorkers: number;
    rotationalWorkers: number;
    dependants: number;
    visitors: number;
  };
  capacities: {
    housingPersons: number;
    lifeSupportPersons: number;
    servicesPersons: number;
    employmentSlots: number;
  };
  finances: {
    operatingFunds: number;
    committedFunds: number;
    availableCapital: number;
    annualOperatingCosts: number;
    expectedAnnualRevenue: number;
  };
  indicators?: ColonyIndicators;
  energy?: {
    generationMwhPerWeek: number;
    consumptionMwhPerWeek: number;
    storageMwh: number;
    storageCapacityMwh: number;
  };
  productiveCapacities: ProductiveCapacity[];
  capacityProjects: Array<{
    id: string;
    capacityId: string;
    capability: ProductiveCapacity["capability"];
    status: ProductiveCapacityProjectStatus;
    requiredCapitalCredits: number;
    fundedCapitalCredits: number;
    requiredMaterialT: Partial<Record<CommodityId, number>>;
    reservedMaterialT: Partial<Record<CommodityId, number>>;
    constructionWorkerDaysRequired: number;
    constructionWorkerDaysCompleted: number;
  }>;
  development?: SettlementDevelopment;
  commodities: Array<{
    id: CommodityId;
    stockT: number;
    dailyConsumptionT: number;
    targetStockT: number;
    storageCapacityT: number;
  }>;
  deposits: Array<{
    id: string;
    name: string;
    commodityId: CommodityId;
    discovered: boolean;
    remainingReserveT: number;
    annualExtractionT: number;
  }>;
  inboundShipments: Array<{
    shipId: string;
    commodityId: CommodityId;
    quantityT: number;
    arrivalInHours: number;
  }>;
  procurementOrders: Array<{
    commodityId: CommodityId;
    remainingT: number;
    priority: ColonyProcurementPriority;
    expiresInHours: number;
  }>;
}

export type ColonyRiskSeverity = "critical" | "warning" | "information";

export interface ColonyRisk {
  id: string;
  severity: ColonyRiskSeverity;
  subject: string;
  detail: string;
}

export interface ColonyForecast {
  operatingCashRunwayDays: number | null;
  netAnnualOperatingResult: number;
  commodities: Array<{
    commodityId: CommodityId;
    currentCoverageDays: number | null;
    coverageWithInboundDays: number | null;
    daysUntilTarget: number | null;
    stockGapT: number;
  }>;
  deposits: Array<{
    depositId: string;
    commodityId: CommodityId;
    remainingYears: number | null;
  }>;
  capacityConstraints: Array<{ capacityId: string; capability: ProductiveCapacity["capability"]; outputCoveragePercent: number; workforceRequired: number }>;
  energyCoveragePercent: number | null;
}

export interface ColonyAssessment {
  locationId: string;
  assessedAtHours: number;
  risks: ColonyRisk[];
  opportunities: Array<{ id: string; subject: string; detail: string }>;
  overallStatus: "critical" | "strained" | "stable";
}
