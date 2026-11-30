import type { GameState, Location, ProductiveCapacityProject } from "../types";
import { getStockBuckets } from "../inventory";
import {
  advanceProductiveCapacityProjectConstruction,
  commissionProductiveCapacityProject,
  fundProductiveCapacityProject,
  reserveProductiveCapacityProjectMaterials
} from "../productiveCapacityProjects";
import { evaluateColonyGoals } from "./goalEvaluation";
import { observeColonyLocation } from "./observer";

export interface ColonyProjectExecutionResult {
  projectId?: string;
  previousStatus?: ProductiveCapacityProject["status"];
  status?: ProductiveCapacityProject["status"];
  action: "funded" | "materials-reserved" | "construction-advanced" | "commissioned" | "waiting" | "none";
  reason: string;
}

const EPSILON = 1e-6;

/**
 * Executes one already-authored colony investment proposal through the
 * authoritative project ledger. It never invents a blueprint, price, stock,
 * worker or transport. Uncommitted capital and local unreserved materials
 * must cover the entire project before the controller starts it.
 *
 * Construction uses only workforce not already required by installed
 * productive capacities. The project lifecycle is advanced at the daily
 * review boundary and is deterministic across save/load.
 */
export function executeColonyProjectCycle(
  state: GameState,
  location: Location,
  elapsedDays: number
): ColonyProjectExecutionResult {
  const noAction = (reason: string): ColonyProjectExecutionResult => ({ action: "none", reason });
  if (!location.colony || !Number.isFinite(elapsedDays) || elapsedDays <= 0) {
    return noAction("No colony or valid elapsed construction interval.");
  }
  const projects = location.productiveCapacityProjects ?? [];
  const active = projects
    .filter((project) => project.status !== "cancelled" && project.status !== "commissioned"
      && (project.fundingAccount === "colony" || project.status !== "planning"))
    .sort((a, b) => a.createdAtTick - b.createdAtTick || a.id.localeCompare(b.id));
  if (active.length === 0) return noAction("No open colony capacity project.");

  const observation = observeColonyLocation(state, location);
  if (!observation) return noAction("Colony observation is unavailable.");
  const evaluation = evaluateColonyGoals(observation);
  const project = active.find((item) => item.status !== "planning") ?? active[0];
  const previousStatus = project.status;

  // A new project may only be started when its capability addresses the
  // highest-priority current goal, or when the colony has reached growth.
  if (project.status === "planning") {
    const primary = evaluation.goals[0];
    const matchingContinuityGoal = primary?.kind === "capacity-continuity"
      && observation.productiveCapacities.some((capacity) =>
        capacity.id === primary.id.replace("survival-capacity-", "")
        && capacity.capability === project.capacity.capability
      );
    const growthOnly = primary?.kind === "growth-readiness"
      && evaluation.goals.every((goal) => goal.priority === "growth");
    if (!matchingContinuityGoal && !growthOnly) {
      return { projectId: project.id, previousStatus, status: project.status, action: "waiting",
        reason: "The proposal does not address the colony's current highest-priority goal; survival and future security take precedence over investment." };
    }
    const finances = location.colony.finances;
    const remainingCapital = Math.max(0, project.requiredCapitalCredits - project.fundedCapitalCredits);
    if (finances.availableCapital + EPSILON < remainingCapital) {
      return { projectId: project.id, previousStatus, status: project.status, action: "waiting",
        reason: "Available Capital cannot fully fund this project; operating funds and committed funds are not substituted." };
    }
    for (const [commodityId, required] of Object.entries(project.requiredMaterialT)) {
      if ((getStockBuckets(location, commodityId as keyof typeof location.inventory).surplusT + EPSILON) < (required ?? 0)) {
        return { projectId: project.id, previousStatus, status: project.status, action: "waiting",
          reason: "The full physical material requirement is not available as local unreserved surplus." };
      }
    }
    fundProductiveCapacityProject(state, location, project.id, remainingCapital);
  }

  if (project.status === "funded") {
    for (const [commodityId, required] of Object.entries(project.requiredMaterialT)) {
      if ((getStockBuckets(location, commodityId as keyof typeof location.inventory).surplusT + EPSILON) < (required ?? 0)) {
        return { projectId: project.id, previousStatus, status: project.status, action: "waiting",
          reason: "The fully funded project is waiting for its complete physical material requirement to become available locally." };
      }
    }
    reserveProductiveCapacityProjectMaterials(location, project.id);
  }

  const workerPool = Math.max(0,
    (location.colony.populationGroups?.contractWorkers ?? location.colony.contractWorkers)
      + (location.colony.populationGroups?.rotationalWorkers ?? 0)
  );
  const installedWorkforce = (location.productiveCapacities ?? [])
    .reduce((sum, capacity) => sum + Math.max(0, capacity.workforceRequired), 0);
  const availableConstructionWorkers = Math.max(0, workerPool - installedWorkforce);

  if (project.status === "materials-ready" || project.status === "constructing") {
    const workerDays = availableConstructionWorkers * elapsedDays;
    if (workerDays > EPSILON) {
      advanceProductiveCapacityProjectConstruction(location, project.id, workerDays);
    }
  }
  if (project.status === "ready-to-commission") {
    commissionProductiveCapacityProject(state, location, project.id);
  }

  const action = project.status === "commissioned" ? "commissioned"
    : previousStatus === "planning" && project.status === "constructing" ? "construction-advanced"
      : previousStatus === "planning" && project.status === "materials-ready" ? "materials-reserved"
        : project.status === "constructing" ? "construction-advanced"
          : project.status === "materials-ready" ? "materials-reserved"
            : "waiting";
  return {
    projectId: project.id,
    previousStatus,
    status: project.status,
    action,
    reason: project.status === "commissioned"
      ? "The funded project consumed its reserved local materials and commissioned the aggregate productive capacity."
      : project.status === "materials-ready" || project.status === "constructing"
        ? "The project is progressing using unallocated colony workforce only."
        : "The project remains open until its funding, materials or workforce prerequisites are met."
  };
}
