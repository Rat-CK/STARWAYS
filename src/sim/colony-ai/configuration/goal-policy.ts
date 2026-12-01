/** Editable colony strategy policy. These values influence preference, never simulation physics. */
export interface ColonyGoalPolicy {
  thresholds: {
    essentialCoverageTargetDays: number;
    depositRunwayTargetYears: number;
    capacityPressurePercent: number;
    energyCoveragePercent: number;
    growthReadinessPercent: number;
  };
  weights: {
    essentialSupply: number;
    capacityContinuity: number;
    energyContinuity: number;
    capacityPressure: number;
    resourceSecurity: number;
    growthReadiness: number;
  };
}

export const DEFAULT_COLONY_GOAL_POLICY: ColonyGoalPolicy = {
  thresholds: {
    essentialCoverageTargetDays: 14,
    depositRunwayTargetYears: 4,
    capacityPressurePercent: 90,
    energyCoveragePercent: 100,
    growthReadinessPercent: 90
  },
  weights: {
    essentialSupply: 1,
    capacityContinuity: 0.9,
    energyContinuity: 0.9,
    capacityPressure: 0.7,
    resourceSecurity: 0.9,
    growthReadiness: 0.7
  }
};
