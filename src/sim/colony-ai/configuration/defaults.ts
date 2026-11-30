/** Thresholds are policy inputs, not physical simulation rules. */
export const DEFAULT_COLONY_AI_THRESHOLDS = {
  criticalEssentialCoverageDays: 3,
  warningEssentialCoverageDays: 14,
  criticalOperatingCashRunwayDays: 14,
  warningOperatingCashRunwayDays: 60,
  criticalDepositRunwayYears: 1,
  warningDepositRunwayYears: 4,
  cdlOpportunityReadinessPercent: 90
} as const;

export type ColonyAIThresholds = { [Key in keyof typeof DEFAULT_COLONY_AI_THRESHOLDS]: number };
