/**
 * Colony indicator policy inputs.
 *
 * The workbook agrees the five indicators, minimum-gate approach and
 * scale-relative civic assessment. Numerical weights and progression gates
 * remain provisional balancing parameters and live here rather than in the
 * calculation implementation. Tune this data against the workbook scenarios.
 */
export interface ColonyIndicatorPolicy {
  status: "provisional";
  indicatorWeights: {
    populationCapability: number;
    populationCapHeadroom: number;
    workforceCoverage: number;
    overCapacityPenalty: number;
    capacityPerformance: number;
    functioningShare: number;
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
}

/** Editable starting policy only; these values are not final game balance. */
export const DEFAULT_COLONY_INDICATOR_POLICY: ColonyIndicatorPolicy = {
  status: "provisional",
  indicatorWeights: {
    populationCapability: 0.35,
    populationCapHeadroom: 0.25,
    workforceCoverage: 0.4,
    overCapacityPenalty: 150,
    capacityPerformance: 0.65,
    functioningShare: 0.15,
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
};
