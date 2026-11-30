import type { GameState } from "../types";
import {
  createProductiveCapacityProject,
  type CreateProductiveCapacityProjectInput
} from "../productiveCapacityProjects";
import { evaluateColonyGoals } from "./goalEvaluation";
import { observeColony } from "./observer";
import { planColonyGoals, type ColonyPlanningResult } from "./planning";

export type ColonyExecutionStatus = "proposed" | "rejected";
export interface ColonyExecutionResult {
  state: GameState;
  status: ColonyExecutionStatus;
  actionId?: string;
  projectId?: string;
  reason: string;
}

/**
 * Executes one bounded controller action: record an aggregate-capacity project
 * proposal. It never funds the project, reserves physical stock, dispatches
 * freight or advances construction. Those are explicit later decisions.
 */
export function executeColonyPlan(
  state: GameState,
  locationId: string,
  submittedEvaluation: ReturnType<typeof evaluateColonyGoals>,
  submittedPlan: ColonyPlanningResult,
  projectProposal?: CreateProductiveCapacityProjectInput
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
  if (!goal || submittedPlan.primaryPlanId !== goal.id) {
    return reject("The submitted plan is no longer the colony's highest-ranked goal.");
  }
  if (!projectProposal) {
    return reject("A capacity-project blueprint with explicit capital, local materials and worker-day requirements is required.");
  }

  const submittedGoalPlan = submittedPlan.plans.find((item) => item.goalId === goal.id);
  const canPropose = (
    (goal.kind === "capacity-continuity" && submittedGoalPlan?.steps.some((step) => step.kind === "review-capacity"))
    || (goal.kind === "capacity-pressure" && submittedGoalPlan?.steps.some((step) => step.kind === "assess-capacity"))
    || (goal.kind === "growth-readiness" && submittedGoalPlan?.steps.some((step) => step.kind === "evaluate-development-project"))
  );
  if (!canPropose) {
    return reject("The current highest-priority goal does not justify a productive-capacity investment proposal.");
  }

  try {
    const next = structuredClone(state);
    const location = next.locations.find((item) => item.id === locationId);
    if (!location) return reject("The colony no longer exists in the current simulation state.");
    const project = createProductiveCapacityProject(next, location, projectProposal);
    return {
      state: next,
      status: "proposed",
      actionId: goal.id,
      projectId: project.id,
      reason: "The controller recorded a planning-only aggregate-capacity proposal. No capital was spent, no goods were reserved and no freight or construction was started."
    };
  } catch (error) {
    return reject(error instanceof Error ? error.message : "The capacity proposal could not be recorded.");
  }
}
