import type { GameState, Location, ProductiveCapacityProject } from "./types";
import { getStockBuckets } from "./inventory";
import { isHardEssentialsSecure } from "./populationProduction";
import {
  advanceProductiveCapacityProjectConstruction,
  commissionProductiveCapacityProject,
  reserveProductiveCapacityProjectMaterials
} from "./productiveCapacityProjects";

export interface ProjectCycleResult {
  projectId?: string;
  previousStatus?: ProductiveCapacityProject["status"];
  status?: ProductiveCapacityProject["status"];
  action: "materials-reserved" | "construction-advanced" | "commissioned" | "waiting" | "none";
  reason: string;
}

/**
 * Step 15, 4 Dec 2026: the colony controller is binned. This file is
 * what is left of it, and it is not a controller. It is a plain project
 * ledger: it advances projects that already exist, it never proposes
 * one, never scores a goal, never decides anything. A project is
 * proposed by the market, through a subsidy request in subsidies.ts,
 * or by a human supplied blueprint in a test. The ledger only checks
 * physical facts: are the materials in local surplus, is there
 * workforce to build, is food and water secure enough to build at
 * all. Survival first is a physical rule, not a decision: no new
 * capacity work starts while food or water are short.
 *
 * Step 18, 5 Dec 2026: Infrastructure is binned, so the aggregate
 * Infrastructure project cycle is gone with it. This ledger only
 * advances productive capacity projects that already exist, proposed
 * by the market through a subsidy request in subsidies.ts, or by a
 * human supplied blueprint in a test.
 */

const EPSILON = 1e-6;

/**
 * Advances one already proposed capacity project through the
 * authoritative project ledger. It never invents a blueprint, stock,
 * worker or transport. Local unreserved materials and available
 * workforce must cover the physical requirements before construction
 * starts. No new project starts while food or water are short.
 *
 * Construction uses only workforce not already required by installed
 * productive capacities. For a subsidised project, the subsidy pays
 * the settlers to build it, so the whole population counts as
 * construction workforce, not only hired contract labour: a founded
 * colony has 0 contract workers, and its 20 settlers are the crew.
 * That is a market rule, not a controller decision, and it is a
 * starting value. The project lifecycle is advanced at the daily
 * review boundary and is deterministic across save/load.
 */
export function advanceProjectCycle(
  state: GameState,
  location: Location,
  elapsedDays: number
): ProjectCycleResult {
  const noAction = (reason: string): ProjectCycleResult => ({ action: "none", reason });
  if (!location.colony || !Number.isFinite(elapsedDays) || elapsedDays <= 0) {
    return noAction("No colony or valid elapsed construction interval.");
  }
  const projects = location.productiveCapacityProjects ?? [];
  const active = projects
    .filter((project) => project.status !== "cancelled" && project.status !== "commissioned")
    .sort((a, b) => a.createdAtTick - b.createdAtTick || a.id.localeCompare(b.id));
  if (active.length === 0) {
    return noAction("No open colony capacity project.");
  }

  const project = active.find((item) => item.status !== "planning") ?? active[0]!;
  const previousStatus = project.status;

  if (project.status === "planning") {
    if (!isHardEssentialsSecure(location)) {
      return { projectId: project.id, previousStatus, status: project.status, action: "waiting",
        reason: "No new capacity work starts while food or water are short; survival comes first." };
    }
    for (const [commodityId, required] of Object.entries(project.requiredMaterialT)) {
      if ((getStockBuckets(location, commodityId as keyof typeof location.inventory).surplusT + EPSILON) < (required ?? 0)) {
        return { projectId: project.id, previousStatus, status: project.status, action: "waiting",
          reason: "The full physical material requirement is not available as local unreserved surplus. No material or money is created." };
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
  // A subsidised project is built by the settlers, paid by the subsidy.
  // An unsubsidised project is built only by hired contract labour.
  const availableConstructionWorkers = project.subsidyRequestId
    ? Math.max(0, location.population - installedWorkforce)
    : Math.max(0, workerPool - installedWorkforce);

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
      ? "The project consumed its reserved local materials and commissioned the aggregate productive capacity."
      : project.status === "materials-ready" || project.status === "constructing"
        ? "The project is progressing using workforce not required by existing productive capacities."
        : "The project remains open until its physical materials and workforce prerequisites are met."
  };
}
