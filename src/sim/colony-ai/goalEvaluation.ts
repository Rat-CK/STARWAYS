import { forecastColony } from "./forecasting";
import type { ColonyAIObservation, ColonyForecast } from "./types";
import { DEFAULT_COLONY_GOAL_POLICY, type ColonyGoalPolicy } from "./configuration/goal-policy";

export type ColonyGoalPriority = "survival" | "future-security" | "growth";
export type ColonyGoalKind =
  | "essential-supply"
  | "operating-cash"
  | "capacity-continuity"
  | "energy-continuity"
  | "capacity-pressure"
  | "resource-security"
  | "growth-readiness";

export interface ColonyGoal {
  id: string;
  priority: ColonyGoalPriority;
  kind: ColonyGoalKind;
  subject: string;
  utilityScore: number;
  reasons: string[];
}

export interface ColonyGoalEvaluation {
  locationId: string;
  evaluatedAtHours: number;
  goals: ColonyGoal[];
  highestPriority: ColonyGoalPriority | null;
  primaryGoalId: string | null;
}

const PRIORITY_ORDER: Record<ColonyGoalPriority, number> = {
  survival: 0,
  "future-security": 1,
  growth: 2
};

const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const weightedScore = (urgency: number, weight: number) => Math.round(clamp(urgency * weight) * 100) / 100;

function addGoal(
  goals: ColonyGoal[],
  input: Omit<ColonyGoal, "utilityScore">,
  weight: number,
  urgency: number
): void {
  goals.push({ ...input, utilityScore: weightedScore(urgency, weight) });
}

function capacityPressure(population: number, capacity: number): number {
  return capacity > 0 ? population / capacity * 100 : population > 0 ? 100 : 0;
}

/**
 * Evaluates colony needs in the MDD's strict strategic order:
 * survival and continuity, future security, then growth.
 *
 * Scores rank goals within a priority only. A lower-priority goal can never
 * outrank a higher-priority goal, regardless of configurable weights.
 * This function is read-only and produces recommendations, not actions.
 */
export function evaluateColonyGoals(
  observation: ColonyAIObservation,
  policy: ColonyGoalPolicy = DEFAULT_COLONY_GOAL_POLICY
): ColonyGoalEvaluation {
  const forecast: ColonyForecast = forecastColony(observation);
  const goals: ColonyGoal[] = [];

  for (const commodity of observation.commodities) {
    if (!["food", "water", "medicine"].includes(commodity.id) || commodity.dailyConsumptionT <= 0) continue;
    const coverage = forecast.commodities.find((item) => item.commodityId === commodity.id)?.currentCoverageDays;
    if (coverage === null || coverage === undefined || coverage >= policy.thresholds.essentialCoverageTargetDays) continue;
    const urgency = policy.thresholds.essentialCoverageTargetDays > 0
      ? (policy.thresholds.essentialCoverageTargetDays - coverage) / policy.thresholds.essentialCoverageTargetDays * 100
      : 100;
    addGoal(goals, {
      id: "survival-essential-" + commodity.id,
      priority: "survival",
      kind: "essential-supply",
      subject: commodity.id + " supply",
      reasons: ["Current local stock covers " + coverage.toFixed(1) + " days of consumption.", "Known inbound cargo is not treated as local stock before arrival."]
    }, policy.weights.essentialSupply, urgency);
  }

  const cashRunway = forecast.operatingCashRunwayDays;
  if (cashRunway !== null && cashRunway < policy.thresholds.operatingCashTargetDays) {
    const urgency = policy.thresholds.operatingCashTargetDays > 0
      ? (policy.thresholds.operatingCashTargetDays - cashRunway) / policy.thresholds.operatingCashTargetDays * 100
      : 100;
    addGoal(goals, {
      id: "survival-operating-cash",
      priority: "survival",
      kind: "operating-cash",
      subject: "Operating cash continuity",
      reasons: ["Current operating funds cover approximately " + cashRunway.toFixed(1) + " days at the observed annual operating cost."]
    }, policy.weights.operatingCash, urgency);
  }

  for (const capacity of forecast.capacityConstraints) {
    if (capacity.outputCoveragePercent >= 100) continue;
    const urgency = 100 - capacity.outputCoveragePercent;
    addGoal(goals, {
      id: "survival-capacity-" + capacity.capacityId,
      priority: "survival",
      kind: "capacity-continuity",
      subject: capacity.capability + " capacity",
      reasons: [
        capacity.outputCoveragePercent <= 0
          ? "The installed productive capability currently has no effective rated output."
          : "The installed productive capability is operating below its configured effective-output rate (" + capacity.outputCoveragePercent.toFixed(1) + "%).",
        "Review physical inputs, available workforce, energy, deposits and storage before proposing a replacement or expansion."
      ]
    }, policy.weights.capacityContinuity, urgency);
  }

  if (observation.energy && observation.energy.consumptionMwhPerWeek > 0) {
    const coverage = forecast.energyCoveragePercent ?? 100;
    if (coverage < policy.thresholds.energyCoveragePercent) {
      const urgency = policy.thresholds.energyCoveragePercent > 0
        ? (policy.thresholds.energyCoveragePercent - coverage) / policy.thresholds.energyCoveragePercent * 100
        : 100;
      addGoal(goals, {
        id: "survival-energy-continuity",
        priority: "survival",
        kind: "energy-continuity",
        subject: "Local power balance",
        reasons: ["Current generation covers " + coverage.toFixed(1) + "% of weekly energy demand."]
      }, policy.weights.energyContinuity, urgency);
    }
  }

  const capacityMeasures: Array<[string, number]> = [
    ["housing", capacityPressure(observation.population, observation.capacities.housingPersons)],
    ["life support", capacityPressure(observation.population, observation.capacities.lifeSupportPersons)],
    ["services", capacityPressure(observation.population, observation.capacities.servicesPersons)]
  ];
  for (const [name, pressure] of capacityMeasures) {
    if (pressure <= policy.thresholds.capacityPressurePercent) continue;
    const urgency = 100 * (pressure - policy.thresholds.capacityPressurePercent)
      / Math.max(1, 100 - policy.thresholds.capacityPressurePercent);
    addGoal(goals, {
      id: "survival-capacity-" + name.replace(/\s+/g, "-"),
      priority: "survival",
      kind: "capacity-pressure",
      subject: name + " capacity",
      reasons: ["Population is using " + pressure.toFixed(1) + "% of recorded " + name + " capacity."]
    }, policy.weights.capacityPressure, urgency);
  }

  for (const deposit of observation.deposits) {
    if (!deposit.discovered || deposit.annualExtractionT <= 0) continue;
    const years = forecast.deposits.find((item) => item.depositId === deposit.id)?.remainingYears;
    if (years === null || years === undefined || years >= policy.thresholds.depositRunwayTargetYears) continue;
    const urgency = policy.thresholds.depositRunwayTargetYears > 0
      ? (policy.thresholds.depositRunwayTargetYears - years) / policy.thresholds.depositRunwayTargetYears * 100
      : 100;
    addGoal(goals, {
      id: "security-deposit-" + deposit.id,
      priority: "future-security",
      kind: "resource-security",
      subject: deposit.name,
      reasons: ["At the current base extraction rate, the discovered reserve has approximately " + years.toFixed(1) + " years remaining."]
    }, policy.weights.resourceSecurity, urgency);
  }

  const indicators = observation.indicators;
  if (indicators
    && indicators.productionReliability >= policy.thresholds.growthReadinessPercent
    && indicators.financialHealth >= policy.thresholds.growthReadinessPercent
    && indicators.resilienceAndLogistics >= policy.thresholds.growthReadinessPercent) {
    addGoal(goals, {
      id: "growth-capability-review",
      priority: "growth",
      kind: "growth-readiness",
      subject: "Review viable colony development",
      reasons: [
        "Production reliability, financial health and resilience indicators meet the configured readiness threshold.",
        "This is a review signal only; no project viability, funding or capacity is assumed."
      ]
    }, policy.weights.growthReadiness, 70);
  }

  goals.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
    || b.utilityScore - a.utilityScore
    || a.id.localeCompare(b.id));

  return {
    locationId: observation.locationId,
    evaluatedAtHours: observation.simHours,
    goals,
    highestPriority: goals[0]?.priority ?? null,
    primaryGoalId: goals[0]?.id ?? null
  };
}
