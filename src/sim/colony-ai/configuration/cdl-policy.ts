/**
 * Colony Development Level policy inputs.
 *
 * The workbook agrees the six indicators, minimum-gate approach and
 * scale-relative civic assessment. Numerical weights and progression gates
 * remain provisional balancing parameters and live here rather than in the
 * calculation implementation. Tune this data against the workbook scenarios.
 */
export interface ColonyCdlPolicy {
  status: "provisional";
  indicatorWeights: {
    populationCapability: number;
    housingCapability: number;
    workforceCoverage: number;
    housingOverCapacityPenalty: number;
    capacityPerformance: number;
    functioningShare: number;
    energyReserveTargetDays: number;
    energyGenerationWeight: number;
    energyReserveWeight: number;
    noConsumptionReserveDays: number;
    depositRunwayTargetYears: number;
    essentialResilience: number;
    resourceLongevity: number;
    projectExecution: number;
    researchCapabilityPoints: number;
  };
  projectExecutionScores: {
    commissioned: number;
    readyToCommission: number;
    materialsReady: number;
    planning: number;
    constructingBase: number;
    constructingProgressWeight: number;
  };
  levelRequirements: Record<number, {
    minimumIndicator: number;
    workforceCoverage: number;
  }>;
}

/** Editable starting policy only; these values are not final game balance. */
export const DEFAULT_COLONY_CDL_POLICY: ColonyCdlPolicy = {
  status: "provisional",
  indicatorWeights: {
    populationCapability: 0.35,
    housingCapability: 0.25,
    workforceCoverage: 0.4,
    housingOverCapacityPenalty: 150,
    capacityPerformance: 0.65,
    functioningShare: 0.15,
    energyReserveTargetDays: 3,
    energyGenerationWeight: 0.75,
    energyReserveWeight: 0.25,
    noConsumptionReserveDays: 365,
    depositRunwayTargetYears: 5,
    essentialResilience: 0.65,
    resourceLongevity: 0.35,
    projectExecution: 0.55,
    researchCapabilityPoints: 35
  },
  projectExecutionScores: {
    commissioned: 100,
    readyToCommission: 90,
    materialsReady: 45,
    planning: 10,
    constructingBase: 40,
    constructingProgressWeight: 0.5
  },
  levelRequirements: {
    1: { minimumIndicator: 15, workforceCoverage: 0.25 },
    2: { minimumIndicator: 30, workforceCoverage: 0.4 },
    3: { minimumIndicator: 45, workforceCoverage: 0.55 },
    4: { minimumIndicator: 60, workforceCoverage: 0.65 },
    5: { minimumIndicator: 75, workforceCoverage: 0.75 }
  }
};
