import { startColonyFacilityRepair } from "../engine";
import type { GameState } from "../types";
import { evaluateColonyGoals } from "./goalEvaluation";
import { observeColony } from "./observer";
import { planColonyGoals, type ColonyPlanningResult } from "./planning";

export type ColonyExecutionStatus = "started" | "rejected";
export interface ColonyExecutionResult {
  state: GameState;
  status: ColonyExecutionStatus;
  actionId?: string;
  reason: string;
}

/**
 * Executes one narrowly-scoped survival action. Every input is revalidated
 * against the live state; the advisory planner itself remains read-only.
 */
export function executeColonyPlan(
  state: GameState,
  locationId: string,
  submittedEvaluation: ReturnType<typeof evaluateColonyGoals>,
  submittedPlan: ColonyPlanningResult
): ColonyExecutionResult {
  const reject = (reason: string): ColonyExecutionResult => ({ state, status: "rejected", reason });
  if (submittedEvaluation.locationId !== locationId || submittedPlan.locationId !== locationId) {
    return reject("The submitted evaluation or plan belongs to a different colony.");
  }
  if (submittedEvaluation.evaluatedAtHours !== state.simHours || submittedPlan.plannedAtHours !== state.simHours) {
    return reject("The submitted plan is stale; observe and evaluate the colony again.");
  }

  const observation = observeColony(state, locationId);
  if (!observation) return reject("The selected location has no colony to control.");
  const evaluation = evaluateColonyGoals(observation);
  const plan = planColonyGoals(observation, evaluation);
  if (evaluation.primaryGoalId !== submittedEvaluation.primaryGoalId
    || plan.primaryPlanId !== submittedPlan.primaryPlanId) {
    return reject("Colony priorities changed; the submitted plan must be reviewed again.");
  }

  const goal = evaluation.goals[0];
  if (!goal || goal.priority !== "survival" || goal.kind !== "facility-continuity"
    || submittedPlan.primaryPlanId !== goal.id) {
    return reject("No failed-facility repair is currently the colony's highest-ranked survival action.");
  }
  const facilityId = goal.id.slice("survival-facility-".length);
  const facility = observation.facilities.find((item) => item.id === facilityId);
  const submittedGoalPlan = submittedPlan.plans.find((item) => item.goalId === goal.id);
  if (!facility || facility.condition > 0 || facility.failureStartedAtHours === undefined) {
    return reject("The target facility is not in a confirmed failed state.");
  }
  if (facility.repairCompletesAtHours !== undefined) {
    return reject("A repair is already in progress for this facility.");
  }
  if (!submittedGoalPlan?.steps.some((step) => step.kind === "assess-repair")) {
    return reject("The submitted plan does not contain the matching facility-repair assessment.");
  }

  try {
    const next = startColonyFacilityRepair(state, locationId, facilityId);
    return {
      state: next,
      status: "started",
      actionId: goal.id,
      reason: "The colony started a funded repair using local surplus Machine Parts. Completion is handled by the normal simulation clock."
    };
  } catch (error) {
    return reject(error instanceof Error ? error.message : "The repair could not be started.");
  }
}
