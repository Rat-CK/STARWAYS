import type { DevelopmentParameters, Location, SettlementDevelopment } from "./types";
import { consumeDevelopmentStock, getStockBuckets } from "./inventory";

const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1_000) / 1_000;
const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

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
    ["Workforce requirement", parameters.workforceRequirementPersons],
    ["Machinery installation rate", parameters.machineryInstallationTPerWorkerDay],
    ["Robotics maximum", parameters.roboticsMaximumUnits],
    ["Robotics installation rate", parameters.roboticsInstallationUnitsPerWorkerDay]
  ];
  for (const [label, value] of nonNegativeFields) assertFiniteNonNegative(value, label);
}

export interface DevelopmentGateInputs {
  populationPersons: number;
  workforcePersons: number;
  /** Habitability support, 0 to 1, from environmental class and water availability. */
  environmentalSupportFactor: number;
}

export interface LocationDevelopmentSupport {
  /** Only workers actually made available to development, not the whole population. */
  workforcePersons: number;
  environmentalSupportFactor: number;
}

export interface DevelopmentGates {
  /** Development percent, 0 to 100, the maturity measure. */
  developmentPercent: number;
  populationPersons: number;
  workforcePersons: number;
  habitabilityFactor: number;
  /** Machinery installed, in units, the development input. */
  installedMachineryT: number;
  /** True when population, workforce and habitability all meet the configured requirements. */
  fullySupported: boolean;
  limitingFactors: string[];
}

/**
 * Development gates, not a readiness score. There is no readiness score, no
 * service capacity, and no separate energy factor. Step 18: Infrastructure
 * is binned, so there is no Infrastructure capacity gate any more.
 * A world advances when it has enough people, enough habitability,
 * and delivered machinery installed gradually.
 */
export function calculateDevelopmentGates(
  parameters: DevelopmentParameters,
  development: SettlementDevelopment,
  inputs: DevelopmentGateInputs
): DevelopmentGates {
  assertDevelopmentParameters(parameters);
  assertDevelopmentState(development);
  if (!Number.isFinite(inputs.environmentalSupportFactor)
    || inputs.environmentalSupportFactor < 0 || inputs.environmentalSupportFactor > 1) {
    throw new Error("Environmental support factor must be between 0 and 1.");
  }
  const limitingFactors: string[] = [];
  if (inputs.populationPersons < parameters.populationRequirementPersons) limitingFactors.push("population");
  if (inputs.workforcePersons < parameters.workforceRequirementPersons) limitingFactors.push("workforce");
  if (inputs.environmentalSupportFactor < 1) limitingFactors.push("habitability");
  if (development.installedMachineryT < parameters.machineryRequirementT) limitingFactors.push("machinery");
  return {
    developmentPercent: development.levelPercent,
    populationPersons: inputs.populationPersons,
    workforcePersons: inputs.workforcePersons,
    habitabilityFactor: inputs.environmentalSupportFactor,
    installedMachineryT: development.installedMachineryT,
    fullySupported: limitingFactors.length === 0,
    limitingFactors
  };
}

/**
 * Resolve population from the live economic location. Workforce and
 * habitability remain explicit inputs to avoid assuming every resident
 * is unassigned labour or that habitability exists.
 */
export function calculateLocationDevelopmentGates(
  location: Location,
  parameters: DevelopmentParameters,
  support: LocationDevelopmentSupport
): DevelopmentGates {
  if (!location.development) throw new Error(`${location.name} has no settlement development state.`);
  return calculateDevelopmentGates(parameters, location.development, {
    populationPersons: location.population,
    workforcePersons: support.workforcePersons,
    environmentalSupportFactor: support.environmentalSupportFactor
  });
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
