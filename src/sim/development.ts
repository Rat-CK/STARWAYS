import type { DevelopmentParameters, Location, SettlementDevelopment } from "./types";
import { consumeDevelopmentStock, getStockBuckets } from "./inventory";

const EPSILON = 1e-9;
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1_000) / 1_000;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function assertFiniteNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be finite and non-negative.`);
}

function assertDevelopmentState(state: SettlementDevelopment): void {
  if (!Number.isFinite(state.levelPercent) || state.levelPercent < 0 || state.levelPercent > 100) {
    throw new Error("Development level must be between 0 and 100 percent.");
  }
  assertFiniteNonNegative(state.installedMachineryT, "Installed machinery");
  assertFiniteNonNegative(state.installedRoboticsUnits, "Installed robotics");
}

export function assertDevelopmentParameters(parameters: DevelopmentParameters): void {
  if (!Number.isFinite(parameters.potentialScaleUnits) || parameters.potentialScaleUnits <= 0) {
    throw new Error("Development potential scale must be finite and positive.");
  }
  if (!Number.isFinite(parameters.investmentWorkUnitsPerPercent) || parameters.investmentWorkUnitsPerPercent <= 0) {
    throw new Error("Development investment work per percentage point must be finite and positive.");
  }
  const nonNegativeFields: Array<[string, number]> = [
    ["Machinery requirement", parameters.machineryRequirementT],
    ["Population requirement", parameters.populationRequirementPersons],
    ["Service-capacity requirement", parameters.serviceCapacityRequirementPersons],
    ["Workforce requirement", parameters.workforceRequirementPersons],
    ["Infrastructure requirement", parameters.infrastructureRequirementUnits],
    ["Machinery installation rate", parameters.machineryInstallationTPerWorkerDay],
    ["Robotics maximum", parameters.roboticsMaximumUnits],
    ["Robotics installation rate", parameters.roboticsInstallationUnitsPerWorkerDay]
  ];
  for (const [label, value] of nonNegativeFields) assertFiniteNonNegative(value, label);
}

function coverage(available: number, required: number): number {
  assertFiniteNonNegative(available, "Available development support");
  assertFiniteNonNegative(required, "Required development support");
  return required <= 0 ? 1 : clamp01(available / required);
}

export interface DevelopmentReadinessInputs {
  populationPersons: number;
  serviceCapacityPersons: number;
  workforcePersons: number;
  infrastructureCapacityUnits: number;
  /** Effective support after environmental and life-support constraints, 0–1. */
  environmentalSupportFactor: number;
  /** Technology support relative to the configured class requirement, 0–1. */
  technologySupportFactor: number;
  /** Logistics support relative to the configured class requirement, 0–1. */
  logisticsSupportFactor: number;
}

export interface LocationDevelopmentSupport {
  /** Only workers actually made available to development, not the whole population. */
  workforcePersons: number;
  infrastructureCapacityUnits: number;
  environmentalSupportFactor: number;
  technologySupportFactor: number;
  logisticsSupportFactor: number;
}

/**
 * Resolve population and service provision from the live economic location.
 * Workforce and non-colony support remain explicit inputs to avoid assuming
 * every resident is unassigned labour or that missing services exist.
 */
export function calculateLocationDevelopmentReadiness(
  location: Location,
  parameters: DevelopmentParameters,
  support: LocationDevelopmentSupport
): DevelopmentReadinessReport {
  if (!location.development) throw new Error(`${location.name} has no settlement development state.`);
  const capacities = location.colony?.capacities;
  const serviceCapacityPersons = capacities
    ? Math.min(
      capacities.housingPersons,
      capacities.lifeSupportPersons,
      capacities.servicesPersons
    )
    : 0;
  return calculateDevelopmentReadiness(parameters, location.development, {
    populationPersons: location.population,
    serviceCapacityPersons,
    workforcePersons: support.workforcePersons,
    infrastructureCapacityUnits: support.infrastructureCapacityUnits,
    environmentalSupportFactor: support.environmentalSupportFactor,
    technologySupportFactor: support.technologySupportFactor,
    logisticsSupportFactor: support.logisticsSupportFactor
  });
}

export interface DevelopmentReadinessReport {
  machinery: number;
  population: number;
  services: number;
  workforce: number;
  infrastructure: number;
  environment: number;
  technology: number;
  logistics: number;
  /** Diagnostic only; the workbook leaves the progression aggregation policy open. */
  weakestEssentialFactor: number;
  limitingFactors: string[];
  fullySupported: boolean;
}

export function calculateDevelopmentReadiness(
  parameters: DevelopmentParameters,
  development: SettlementDevelopment,
  inputs: DevelopmentReadinessInputs
): DevelopmentReadinessReport {
  assertDevelopmentParameters(parameters);
  assertDevelopmentState(development);
  const factors = {
    machinery: coverage(development.installedMachineryT, parameters.machineryRequirementT),
    population: coverage(inputs.populationPersons, parameters.populationRequirementPersons),
    services: coverage(inputs.serviceCapacityPersons, parameters.serviceCapacityRequirementPersons),
    workforce: coverage(inputs.workforcePersons, parameters.workforceRequirementPersons),
    infrastructure: coverage(inputs.infrastructureCapacityUnits, parameters.infrastructureRequirementUnits),
    environment: clamp01(inputs.environmentalSupportFactor),
    technology: clamp01(inputs.technologySupportFactor),
    logistics: clamp01(inputs.logisticsSupportFactor)
  };
  for (const [label, value] of [
    ["Environmental support", inputs.environmentalSupportFactor],
    ["Technology support", inputs.technologySupportFactor],
    ["Logistics support", inputs.logisticsSupportFactor]
  ] as const) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error(`${label} factor must be between 0 and 1.`);
    }
  }

  const weakestEssentialFactor = Math.min(...Object.values(factors));
  const limitingFactors = Object.entries(factors)
    .filter(([, value]) => Math.abs(value - weakestEssentialFactor) <= EPSILON)
    .map(([key]) => key);

  return {
    ...factors,
    weakestEssentialFactor: round6(weakestEssentialFactor),
    limitingFactors,
    fullySupported: Object.values(factors).every((value) => value >= 1 - EPSILON)
  };
}

export function getRealisedDevelopmentPotentialUnits(
  parameters: DevelopmentParameters,
  development: SettlementDevelopment
): number {
  assertDevelopmentParameters(parameters);
  assertDevelopmentState(development);
  return round6(parameters.potentialScaleUnits * development.levelPercent / 100);
}

export interface DevelopmentProgressResult {
  development: SettlementDevelopment;
  progressPercent: number;
  realisedPotentialUnits: number;
  remainingPotentialUnits: number;
}

/**
 * Apply funded project work, not elapsed time. The caller supplies a factor
 * chosen by the configured development policy after evaluating all constraints.
 * Workbook v1.0 deliberately leaves the aggregation policy open.
 */
export function applyFundedDevelopmentWork(
  development: SettlementDevelopment,
  parameters: DevelopmentParameters,
  fundedWorkUnits: number,
  constraintFactor: number
): DevelopmentProgressResult {
  assertDevelopmentParameters(parameters);
  assertDevelopmentState(development);
  assertFiniteNonNegative(fundedWorkUnits, "Funded development work");
  if (!Number.isFinite(constraintFactor) || constraintFactor < 0 || constraintFactor > 1) {
    throw new Error("Development constraint factor must be between 0 and 1.");
  }

  const remainingPercent = Math.max(0, 100 - development.levelPercent);
  const progressPercent = Math.min(
    remainingPercent,
    fundedWorkUnits / parameters.investmentWorkUnitsPerPercent * constraintFactor
  );
  const nextDevelopment: SettlementDevelopment = {
    ...development,
    levelPercent: round6(development.levelPercent + progressPercent)
  };
  const realisedPotentialUnits = getRealisedDevelopmentPotentialUnits(parameters, nextDevelopment);

  return {
    development: nextDevelopment,
    progressPercent: round6(progressPercent),
    realisedPotentialUnits,
    remainingPotentialUnits: round6(Math.max(0, parameters.potentialScaleUnits - realisedPotentialUnits))
  };
}

/** Labour and committed physical stock both constrain machinery installation. */
export function calculateMachineryInstallationLimit(
  parameters: DevelopmentParameters,
  development: SettlementDevelopment,
  committedMachineryT: number,
  workforcePersons: number,
  elapsedDays: number
): number {
  assertDevelopmentParameters(parameters);
  assertDevelopmentState(development);
  assertFiniteNonNegative(committedMachineryT, "Committed machinery stock");
  assertFiniteNonNegative(workforcePersons, "Available installation workforce");
  assertFiniteNonNegative(elapsedDays, "Elapsed installation days");

  if (parameters.machineryInstallationTPerWorkerDay <= 0) return 0;
  const remainingRequirementT = Math.max(0, parameters.machineryRequirementT - development.installedMachineryT);
  const labourLimitedT = workforcePersons * elapsedDays * parameters.machineryInstallationTPerWorkerDay;
  return round3(Math.min(remainingRequirementT, committedMachineryT, labourLimitedT));
}

/**
 * Transfer already-committed machinery from the physical local stockpile into
 * the settlement's installed-machinery asset account. No machinery is created.
 */
export function installCommittedMachinery(
  location: Location,
  parameters: DevelopmentParameters,
  workforcePersons: number,
  elapsedDays: number
): number {
  if (!location.development) throw new Error(`${location.name} has no settlement development state.`);
  const buckets = getStockBuckets(location, "machinery");
  const installT = calculateMachineryInstallationLimit(
    parameters, location.development, buckets.developmentCommittedT, workforcePersons, elapsedDays
  );
  if (installT <= 0) return 0;

  consumeDevelopmentStock(location, "machinery", installT);
  location.development.installedMachineryT = round6(location.development.installedMachineryT + installT);
  return installT;
}

/**
 * Install robotics only from units already delivered by a completed project.
 * Robotics remains a distinct asset; it is not treated as machinery or a free
 * production multiplier. Its eventual output effects and replacement cycle
 * remain configuration work.
 */
export function installDeliveredRobotics(
  development: SettlementDevelopment,
  parameters: DevelopmentParameters,
  deliveredUnits: number,
  workforcePersons: number,
  elapsedDays: number
): number {
  assertDevelopmentParameters(parameters);
  assertDevelopmentState(development);
  assertFiniteNonNegative(deliveredUnits, "Delivered robotics units");
  assertFiniteNonNegative(workforcePersons, "Available robotics installation workforce");
  assertFiniteNonNegative(elapsedDays, "Elapsed robotics installation days");

  if (parameters.roboticsInstallationUnitsPerWorkerDay <= 0) return 0;
  const remainingCapacity = Math.max(0, parameters.roboticsMaximumUnits - development.installedRoboticsUnits);
  const labourLimited = workforcePersons * elapsedDays * parameters.roboticsInstallationUnitsPerWorkerDay;
  const installed = round6(Math.min(deliveredUnits, remainingCapacity, labourLimited));
  development.installedRoboticsUnits = round6(development.installedRoboticsUnits + installed);
  return installed;
}
