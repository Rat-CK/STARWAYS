import type { ColonyAIObservation } from "./types";
import type { ColonyGoal, ColonyGoalEvaluation } from "./goalEvaluation";

export type ColonyPlanStatus = "ready" | "conditional" | "blocked";
export type ColonyPlanStepKind =
  | "monitor-inbound"
  | "verify-supply"
  | "secure-funding"
  | "arrange-transport"
  | "review-capacity"
  | "assess-power"
  | "assess-capacity"
  | "assess-resource-options"
  | "review-discretionary-costs"
  | "evaluate-development-project";

export interface ColonyPlanStep {
  id: string;
  kind: ColonyPlanStepKind;
  description: string;
  prerequisites: string[];
  status: "ready" | "conditional" | "blocked";
}

export interface ColonyGoalPlan {
  goalId: string;
  priority: ColonyGoal["priority"];
  subject: string;
  status: ColonyPlanStatus;
  rationale: string[];
  steps: ColonyPlanStep[];
}

export interface ColonyPlanningResult {
  locationId: string;
  plannedAtHours: number;
  plans: ColonyGoalPlan[];
  primaryPlanId: string | null;
  /** Planning is advisory only; no simulation state is changed. */
  executionEnabled: false;
}

function makeStep(
  id: string,
  kind: ColonyPlanStepKind,
  description: string,
  prerequisites: string[],
  status: ColonyPlanStep["status"] = "conditional"
): ColonyPlanStep {
  return { id, kind, description, prerequisites, status };
}

function planForGoal(goal: ColonyGoal, observation: ColonyAIObservation): ColonyGoalPlan {
  const steps: ColonyPlanStep[] = [];
  const rationale = [...goal.reasons];

  switch (goal.kind) {
    case "essential-supply": {
      const commodityId = goal.id.replace("survival-essential-", "");
      const commodity = observation.commodities.find((item) => item.id === commodityId);
      const inbound = observation.inboundShipments
        .filter((shipment) => shipment.commodityId === commodityId)
        .sort((a, b) => a.arrivalInHours - b.arrivalInHours);
      const coverageHours = commodity && commodity.dailyConsumptionT > 0
        ? commodity.stockT / commodity.dailyConsumptionT * 24
        : 0;
      const firstArrival = inbound[0];
      if (firstArrival && firstArrival.arrivalInHours <= coverageHours) {
        const inboundTotal = inbound.reduce((sum, shipment) => sum + shipment.quantityT, 0);
        steps.push(makeStep(
          "monitor-inbound-" + commodityId,
          "monitor-inbound",
          "Allow the known shipment to arrive, verify receipt, then reassess local reserves.",
          ["Shipment " + firstArrival.shipId + " is due in " + firstArrival.arrivalInHours.toFixed(1) + " hours."],
          "ready"
        ));
        if (commodity && commodity.stockT + inboundTotal < commodity.targetStockT) {
          steps.push(makeStep(
            "verify-supply-" + commodityId,
            "verify-supply",
            "After receipt, check whether additional supply is still required.",
            ["Confirm the delivered quantity and updated consumption rate."]
          ));
        }
        rationale.push("A known physical shipment is scheduled to arrive before the observed stock is exhausted.");
      } else {
        steps.push(makeStep(
          "verify-supply-" + commodityId,
          "verify-supply",
          "Check local offers and alternative suppliers for the remaining essential shortage.",
          ["Confirm physically available quantity and price.", "Check operating funds and protected reserves.", "Confirm a vessel or carrier and calculate the actual journey time."]
        ));
        steps.push(makeStep(
          "secure-funding-" + commodityId,
          "secure-funding",
          "Confirm that the purchase can be funded without compromising higher-priority operating obligations.",
          ["Use current cash, committed funds and available capital from the live finance ledger."]
        ));
        steps.push(makeStep(
          "arrange-transport-" + commodityId,
          "arrange-transport",
          "Arrange a physical delivery and re-evaluate the arrival against the depletion forecast.",
          ["A supplier, price, quantity, carrier, fuel and travel plan must be confirmed."]
        ));
        rationale.push(firstArrival
          ? "Known inbound cargo is due after the current stock-coverage estimate; it does not remove the immediate supply risk."
          : "No known inbound shipment currently covers this shortage.");
      }
      break;
    }
    case "operating-cash":
      steps.push(makeStep(
        "review-discretionary-costs",
        "review-discretionary-costs",
        "Review discretionary spending and outstanding commitments before proposing new expenditure.",
        ["Separate essential operating costs from deferrable projects and commitments."]
      ));
      steps.push(makeStep(
        "secure-operating-funds",
        "secure-funding",
        "Evaluate realistic revenue, financing or cost adjustments using the current finance ledger.",
        ["Do not assume external sponsorship, credit or revenue that has not been secured."]
      ));
      break;
    case "capacity-continuity": {
      const capacityId = goal.id.replace("survival-capacity-", "");
      const capacity = observation.productiveCapacities.find((item) => item.id === capacityId);
      const outputCoverage = capacity
        ? Object.values(capacity.baseOutputPerDay).reduce((sum, value) => sum + Math.max(0, value ?? 0), 0)
          > 0
          ? Object.values(capacity.effectiveOutputPerDay).reduce((sum, value) => sum + Math.max(0, value ?? 0), 0)
            / Object.values(capacity.baseOutputPerDay).reduce((sum, value) => sum + Math.max(0, value ?? 0), 0)
          : 1
        : 0;
      steps.push(makeStep(
        "review-capacity-" + capacityId,
        "review-capacity",
        "Inspect the aggregate capability's input, workforce, energy, resource and storage constraints before proposing an investment.",
        [
          "Confirm current local unreserved input stocks and protected allocations.",
          "Check available workforce against the installed capacity requirement.",
          "Check local energy balance, storage headroom and finite deposit allowances.",
          "Review active capacity projects so a replacement is not proposed twice."
        ],
        outputCoverage >= 1 ? "ready" : "conditional"
      ));
      break;
    }
    case "energy-continuity":
      steps.push(makeStep(
        "assess-energy-options",
        "assess-power",
        "Assess load reduction, storage and additional local generation options.",
        ["Verify aggregate capacity loads, available construction materials, site suitability and commissioning requirements."]
      ));
      break;
    case "capacity-pressure":
      steps.push(makeStep(
        "assess-capacity-options",
        "assess-capacity",
        "Identify the specific aggregate capability or settlement-service constraint before considering expansion.",
        ["Check housing, life-support and services capacity separately.", "Review installed and in-progress aggregate capacity projects.", "Confirm local construction inputs, workforce, capital and ongoing operating costs."]
      ));
      break;
    case "resource-security":
      steps.push(makeStep(
        "assess-resource-options",
        "assess-resource-options",
        "Compare conservation, alternative suppliers, additional known deposits and replacement infrastructure.",
        ["Verify extraction demand, remaining reserve, survey targets, survey cost and available survey capability."]
      ));
      break;
    case "growth-readiness":
      steps.push(makeStep(
        "evaluate-development-project",
        "evaluate-development-project",
        "Evaluate a specific development proposal against demand, payback, workforce, inputs and logistics.",
        ["Identify a real project and expected outputs.", "Verify capital after operating and resilience reserves.", "Confirm resource, energy, storage, housing and transport capacity."]
      ));
      break;
  }

  const status: ColonyPlanStatus = steps.some((step) => step.status === "blocked")
    ? "blocked"
    : steps.every((step) => step.status === "ready") ? "ready" : "conditional";

  return { goalId: goal.id, priority: goal.priority, subject: goal.subject, status, rationale, steps };
}

/**
 * Produces conservative, explainable action sequences from ranked goals.
 * Unknown market, fleet, construction and project data remains an explicit
 * prerequisite rather than being guessed. No action is executed.
 */
export function planColonyGoals(
  observation: ColonyAIObservation,
  evaluation: ColonyGoalEvaluation
): ColonyPlanningResult {
  if (evaluation.locationId !== observation.locationId) {
    throw new Error("Colony goal evaluation does not match the supplied observation.");
  }
  const plans = evaluation.goals.map((goal) => planForGoal(goal, observation));
  return {
    locationId: observation.locationId,
    plannedAtHours: observation.simHours,
    plans,
    primaryPlanId: plans[0]?.goalId ?? null,
    executionEnabled: false
  };
}
