import type {
  CommodityId,
  GameState,
  Location,
  ProductiveCapacity,
  ProductiveCapacityProject,
  ProductiveCapacityProjectStatus
} from "./types";
import { getBodyArchetypeIdForProfile, isCapabilityEligible } from "./bodyArchetypes";
import {
  consumeDevelopmentStock,
  getStockBuckets,
  releaseDevelopmentStock,
  reserveDevelopmentStock
} from "./inventory";

const EPSILON = 1e-6;
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1_000) / 1_000;
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

function nonNegative(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be finite and non-negative.`);
  }
  return value;
}

function getProject(location: Location, projectId: string): ProductiveCapacityProject {
  const project = location.productiveCapacityProjects?.find((item) => item.id === projectId);
  if (!project) throw new Error(`Unknown productive-capacity project ${projectId} at ${location.name}.`);
  return project;
}

function assertProjectOpen(project: ProductiveCapacityProject): void {
  if (project.status === "commissioned" || project.status === "cancelled") {
    throw new Error(`Productive-capacity project ${project.id} is already ${project.status}.`);
  }
}

function assertCapacityBlueprint(capacity: ProductiveCapacity): void {
  if (!capacity.id.trim()) throw new Error("Productive-capacity id cannot be empty.");
  nonNegative(capacity.energyMwhPerWeek, "Capacity energy requirement");
  nonNegative(capacity.workforceRequired, "Capacity workforce requirement");
  if (!Number.isSafeInteger(capacity.installedAtTick) || capacity.installedAtTick < 0) {
    throw new Error("Capacity commissioning tick must be a non-negative safe integer.");
  }

  const validateRates = (
    rates: Partial<Record<CommodityId, number>>,
    label: string
  ): number => {
    let total = 0;
    for (const [id, value] of Object.entries(rates)) {
      total += nonNegative(value ?? 0, `${label} ${id}`);
    }
    return total;
  };
  const outputTotal = validateRates(capacity.baseOutputPerDay, "Base output rate");
  validateRates(capacity.effectiveOutputPerDay, "Effective output rate");
  validateRates(capacity.inputPerDay, "Input rate");

  if (capacity.capability !== "research" && outputTotal <= 0) {
    throw new Error("A productive capacity must have a positive rated output.");
  }
  if (capacity.installedMaterialMassT !== undefined) {
    nonNegative(capacity.installedMaterialMassT, "Installed capacity material mass");
  }
  if (capacity.installedCapitalCredits !== undefined) {
    nonNegative(capacity.installedCapitalCredits, "Installed capacity capital value");
  }
}

function totalMaterials(materials: Partial<Record<CommodityId, number>>): number {
  return Object.values(materials).reduce((sum, value) => sum + (value ?? 0), 0);
}

function assertRequiredMaterials(materials: Partial<Record<CommodityId, number>>): void {
  for (const [id, amount] of Object.entries(materials)) {
    nonNegative(amount ?? 0, `Required ${id} material`);
  }
  if (totalMaterials(materials) <= 0) {
    throw new Error("A capacity investment project must require physical construction materials.");
  }
}

export interface CreateProductiveCapacityProjectInput {
  id: string;
  capacity: ProductiveCapacity;
  fundingAccount: "player" | "colony";
  requiredCapitalCredits: number;
  requiredMaterialT: Partial<Record<CommodityId, number>>;
  constructionWorkerDaysRequired: number;
}

/**
 * Creates a project proposal only. It creates no capacity, reserves no goods
 * and moves no money until the corresponding project actions are invoked.
 */
export function createProductiveCapacityProject(
  state: GameState,
  location: Location,
  input: CreateProductiveCapacityProjectInput
): ProductiveCapacityProject {
  if (!input.id.trim()) throw new Error("Productive-capacity project id cannot be empty.");
  if (!location.worldProfileId) {
    throw new Error(`${location.name} has no linked celestial-body profile for capability eligibility.`);
  }
  const profile = state.worlds.find((world) => world.id === location.worldProfileId);
  if (!profile) throw new Error(`${location.name} references an unknown world profile.`);
  const archetypeId = getBodyArchetypeIdForProfile(profile);
  if (!isCapabilityEligible(archetypeId, input.capacity.capability)) {
    throw new Error(`${input.capacity.capability} capacity is not eligible for the ${archetypeId} archetype.`);
  }

  assertCapacityBlueprint(input.capacity);
  const requiredCapitalCredits = round2(nonNegative(input.requiredCapitalCredits, "Required project capital"));
  if (requiredCapitalCredits <= 0) throw new Error("A capacity investment project must require positive capital.");
  const requiredMaterialT: Partial<Record<CommodityId, number>> = {};
  for (const [id, amount] of Object.entries(input.requiredMaterialT) as Array<[CommodityId, number]>) {
    const rounded = round3(nonNegative(amount ?? 0, `Required ${id} material`));
    if (rounded > 0) requiredMaterialT[id] = rounded;
  }
  assertRequiredMaterials(requiredMaterialT);
  const constructionWorkerDaysRequired = round3(nonNegative(
    input.constructionWorkerDaysRequired, "Required construction worker-days"
  ));
  if (constructionWorkerDaysRequired <= 0) {
    throw new Error("A capacity investment project must require construction worker-days.");
  }
  if (!Number.isSafeInteger(state.simTick) || state.simTick < 0) {
    throw new Error("Capacity project creation requires a non-negative safe simulation tick.");
  }
  if (input.fundingAccount === "colony" && !location.colony) {
    throw new Error(`${location.name} has no colony finance account.`);
  }

  location.productiveCapacities ??= [];
  location.productiveCapacityProjects ??= [];
  if (location.productiveCapacities.some((capacity) => capacity.id === input.capacity.id)) {
    throw new Error(`Productive capacity ${input.capacity.id} is already installed at ${location.name}.`);
  }
  if (location.productiveCapacityProjects.some((project) => project.id === input.id)) {
    throw new Error(`Productive-capacity project ${input.id} already exists at ${location.name}.`);
  }
  if (location.productiveCapacityProjects.some((project) =>
    project.capacity.id === input.capacity.id && project.status !== "cancelled"
  )) {
    throw new Error(`Productive capacity ${input.capacity.id} is already reserved by another project.`);
  }

  const project: ProductiveCapacityProject = {
    id: input.id,
    capacity: { ...input.capacity, installedMaterialMassT: 0, installedCapitalCredits: 0 },
    fundingAccount: input.fundingAccount,
    requiredCapitalCredits: round2(requiredCapitalCredits),
    fundedCapitalCredits: 0,
    requiredMaterialT,
    reservedMaterialT: {},
    constructionWorkerDaysRequired: round3(constructionWorkerDaysRequired),
    constructionWorkerDaysCompleted: 0,
    createdAtTick: state.simTick,
    status: "planning"
  };
  location.productiveCapacityProjects.push(project);
  return project;
}

/** Deducts real capital from the selected account; partial funding is allowed. */
export function fundProductiveCapacityProject(
  state: GameState,
  location: Location,
  projectId: string,
  amountCredits: number
): number {
  const project = getProject(location, projectId);
  assertProjectOpen(project);
  const amount = round2(nonNegative(amountCredits, "Project funding"));
  if (amount <= 0) throw new Error("Project funding must be greater than zero.");
  if (project.status !== "planning" && project.status !== "funded") {
    throw new Error("Project capital can only be committed before materials are reserved.");
  }
  const remaining = round2(project.requiredCapitalCredits - project.fundedCapitalCredits);
  if (amount > remaining + EPSILON) throw new Error("Project funding exceeds the remaining capital requirement.");

  if (project.fundingAccount === "player") {
    if (state.credits + EPSILON < amount) throw new Error("The player does not have enough available credits.");
    state.credits = round2(state.credits - amount);
  } else {
    const finances = location.colony?.finances;
    if (!finances) throw new Error(`${location.name} no longer has a colony finance account.`);
    if (finances.availableCapital + EPSILON < amount) {
      throw new Error(`${location.name} does not have enough available colony capital.`);
    }
    finances.availableCapital = round2(finances.availableCapital - amount);
    finances.committedFunds = round2(finances.committedFunds + amount);
  }

  project.fundedCapitalCredits = round2(project.fundedCapitalCredits + amount);
  if (project.fundedCapitalCredits >= project.requiredCapitalCredits - EPSILON) {
    project.status = "funded";
  }
  return amount;
}

/**
 * Reserves all required materials atomically from this location's unreserved
 * physical surplus. Freight is intentionally outside this function: the player
 * or logistics system must deliver stock to the destination first.
 */
export function reserveProductiveCapacityProjectMaterials(
  location: Location,
  projectId: string
): void {
  const project = getProject(location, projectId);
  assertProjectOpen(project);
  if (project.status !== "funded") throw new Error("A project must be fully funded before reserving materials.");

  const missingByCommodity = new Map<CommodityId, number>();
  for (const [id, required] of Object.entries(project.requiredMaterialT) as Array<[CommodityId, number]>) {
    const remaining = Math.max(0, (required ?? 0) - (project.reservedMaterialT[id] ?? 0));
    if (remaining <= EPSILON) continue;
    const available = getStockBuckets(location, id).surplusT;
    if (available + EPSILON < remaining) {
      throw new Error(`${location.name} does not have enough unreserved ${id} to supply project ${project.id}.`);
    }
    missingByCommodity.set(id, round3(remaining));
  }

  // Preflight above guarantees each reservation succeeds without a partial project reservation.
  for (const [commodityId, amount] of missingByCommodity) {
    reserveDevelopmentStock(location, commodityId, amount);
    project.reservedMaterialT[commodityId] = round3((project.reservedMaterialT[commodityId] ?? 0) + amount);
  }
  project.status = "materials-ready";
}

/** Construction advances only through explicitly assigned worker-days. */
export function advanceProductiveCapacityProjectConstruction(
  location: Location,
  projectId: string,
  availableWorkerDays: number
): number {
  const project = getProject(location, projectId);
  assertProjectOpen(project);
  if (project.status !== "materials-ready" && project.status !== "constructing") {
    throw new Error("A project requires fully reserved materials before construction can advance.");
  }
  const workerDays = nonNegative(availableWorkerDays, "Available construction worker-days");
  if (workerDays <= 0) return 0;

  const remaining = Math.max(0, project.constructionWorkerDaysRequired - project.constructionWorkerDaysCompleted);
  const completed = round3(Math.min(remaining, workerDays));
  project.constructionWorkerDaysCompleted = round3(project.constructionWorkerDaysCompleted + completed);
  project.status = project.constructionWorkerDaysCompleted >= project.constructionWorkerDaysRequired - EPSILON
    ? "ready-to-commission"
    : "constructing";
  return completed;
}

/** Converts project reservations into installed material mass and a capacity record. */
export function commissionProductiveCapacityProject(
  state: GameState,
  location: Location,
  projectId: string
): ProductiveCapacity {
  const project = getProject(location, projectId);
  assertProjectOpen(project);
  if (project.status !== "ready-to-commission") {
    throw new Error("A capacity project must complete its funded construction work before commissioning.");
  }

  const profile = state.worlds.find((world) => world.id === location.worldProfileId);
  if (!profile || !isCapabilityEligible(getBodyArchetypeIdForProfile(profile), project.capacity.capability)) {
    throw new Error("The destination body is no longer eligible for this productive capability.");
  }
  const existing = location.productiveCapacities ?? [];
  if (existing.some((capacity) => capacity.id === project.capacity.id)) {
    throw new Error(`Productive capacity ${project.capacity.id} is already installed.`);
  }

  for (const [id, required] of Object.entries(project.requiredMaterialT) as Array<[CommodityId, number]>) {
    const amount = required ?? 0;
    const reservedForProject = project.reservedMaterialT[id] ?? 0;
    if (reservedForProject + EPSILON < amount) {
      throw new Error(`Project ${project.id} no longer holds enough reserved ${id}.`);
    }
    if (getStockBuckets(location, id).developmentCommittedT + EPSILON < amount) {
      throw new Error(`Project ${project.id} no longer has enough physical committed ${id} at ${location.name}.`);
    }
  }
  if (project.fundedCapitalCredits + EPSILON < project.requiredCapitalCredits) {
    throw new Error("Project capital is no longer fully funded.");
  }
  if (project.fundingAccount === "colony") {
    const committedFunds = location.colony?.finances.committedFunds ?? 0;
    if (committedFunds + EPSILON < project.fundedCapitalCredits) {
      throw new Error("The colony no longer holds the project's committed capital.");
    }
  }

  const installedMaterialMassT = round3(totalMaterials(project.requiredMaterialT));
  const capacity: ProductiveCapacity = {
    ...project.capacity,
    installedAtTick: state.simTick,
    installedMaterialMassT,
    installedCapitalCredits: project.fundedCapitalCredits
  };

  for (const [id, required] of Object.entries(project.requiredMaterialT) as Array<[CommodityId, number]>) {
    if ((required ?? 0) > 0) consumeDevelopmentStock(location, id, required ?? 0);
  }
  location.productiveCapacities ??= [];
  location.productiveCapacities.push(capacity);

  if (project.fundingAccount === "colony" && location.colony) {
    location.colony.finances.committedFunds = round2(
      Math.max(0, location.colony.finances.committedFunds - project.fundedCapitalCredits)
    );
  }
  project.status = "commissioned";
  project.commissionedAtTick = state.simTick;
  return capacity;
}

/** Cancels an uncommissioned project, releasing local stock and refunding capital. */
export function cancelProductiveCapacityProject(
  state: GameState,
  location: Location,
  projectId: string
): void {
  const project = getProject(location, projectId);
  assertProjectOpen(project);

  if (project.fundedCapitalCredits > 0 && project.fundingAccount === "colony") {
    const committedFunds = location.colony?.finances.committedFunds ?? 0;
    if (committedFunds + EPSILON < project.fundedCapitalCredits) {
      throw new Error("The colony no longer holds the project's committed capital.");
    }
  }

  for (const [id, amount] of Object.entries(project.reservedMaterialT) as Array<[CommodityId, number]>) {
    if ((amount ?? 0) > 0) releaseDevelopmentStock(location, id, amount ?? 0);
  }
  if (project.fundedCapitalCredits > 0) {
    if (project.fundingAccount === "player") {
      state.credits = round2(state.credits + project.fundedCapitalCredits);
    } else {
      const finances = location.colony?.finances;
      if (!finances) throw new Error(`${location.name} no longer has a colony finance account.`);
      finances.committedFunds = round2(finances.committedFunds - project.fundedCapitalCredits);
      finances.availableCapital = round2(finances.availableCapital + project.fundedCapitalCredits);
    }
  }
  project.fundedCapitalCredits = 0;
  project.reservedMaterialT = {};
  project.status = "cancelled";
}

export function isProductiveCapacityProjectTerminal(status: ProductiveCapacityProjectStatus): boolean {
  return status === "commissioned" || status === "cancelled";
}
