/**
 * Editable colony procurement policy.
 *
 * These are strategy and order-management defaults, not physical simulation
 * constants. They should be balanced against the workbook's local-market,
 * cash-reserve and logistics scenarios.
 */
export const DEFAULT_COLONY_PROCUREMENT_POLICY = {
  status: "provisional",
  daysPerYear: 365,
  minimumOrderQuantityT: 1,
  topUpConsumptionDays: 14,
  topUpTargetFraction: 0.08,
  emergencyCoverageDays: 3,
  operationalCoverageDays: 14,
  limitPriceMultipliers: {
    emergency: 1.85,
    operational: 1.25,
    reserve: 0.97
  },
  minimumLimitPriceCreditsPerT: 1,
  operatingReserveDays: 14,
  orderDurationDays: 14,
  maximumNewOrdersPerDailyReview: 2
} as const;
