import { getBodyArchetype, getBodyArchetypeIdForProfile, getPopulationCeilingForProfile } from "./bodyArchetypes";
import { installCommittedMachinery, installDeliveredRobotics } from "./development";
import { createDeposit } from "./economy";
import { getDepositReserveForBody } from "./resourceGeneration";
import type { DevelopmentParameters } from "./types";
import { getStockBuckets } from "./inventory";
import { getWorldProfile } from "./worlds";
import { registerColonyStage, unregisterColonyStage } from "./colonyFounding";
import type { ColonyStageDefinition } from "./colonyFounding";
import type { FoundingOpportunity, GameState, Location, WorldProfile } from "./types";

/**
 * Development and terraforming, rebuild step 8, 4 Dec 2026.
 *
 * Development is a percent, 0 to 100, raised only by delivered machinery
 * installed gradually, up to a finite maximum for that world, never
 * instantly, and never by the colony creating machinery. Robotics is a
 * separate production multiplier from installed stock, low, 1.0 to 1.05,
 * not the development input. Terraforming moves a world up the
 * environmental class and cap tables in three stages, slowly, modelled on
 * Aurora 4x, where a single installation adds 0.001 atm per year and Mars
 * was estimated at more than 200 years to make breathable. No colony
 * money, no CDL, no readiness, no energy, no Infrastructure condition.
 * No money, just deliveries.
 *
 * Starting values in this module are flagged as starting values in the
 * step 8 note, not final rules: the machinery cap, the installation rate,
 * the terraforming years per stage, and the stage goods thresholds.
 */

const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

/** ITC machinery cap, 4,000, scaled by population size class. Decided 4 Dec 2026, after Callum shared ITC screenshots: a scale from 2,000 units for the smallest worlds to 4,000 units for the largest, so a small world is not asked for an Earth sized cap. */
export const DEVELOPMENT_BASE_MACHINERY_T = 4000;
export const DEVELOPMENT_MACHINERY_MIN_T = 2000;
export const DEVELOPMENT_MACHINERY_MAX_T = 4000;

/** Population needed to provide the services for full development: 10 percent of the world's population ceiling, capped at 20,000,000. Decided 4 Dec 2026: a fixed 20,000,000 would leave small planetoids and asteroid bases unable to develop ever, so the need scales with the world. */
export const DEVELOPMENT_POPULATION_NEED_FRACTION = 0.1;
export const DEVELOPMENT_POPULATION_NEED_MAX_PERSONS = 20_000_000;

/** Machinery installed per worker per day. A starting value, not a final rule. */
export const MACHINERY_INSTALLATION_T_PER_WORKER_DAY = 0.1;

/** Robotics units at which the low production multiplier saturates at 1.05. */
export const ROBOTICS_MAXIMUM_UNITS = 1000;

/** Robotics units installed per worker per day. A starting value, not a final rule. */
export const ROBOTICS_INSTALLATION_UNITS_PER_WORKER_DAY = 1;

/** Consumer goods, luxury-1, consumed per robotics unit installed. Step 13, 4 Dec 2026: the ITC loop, consumer goods are used for robotics. A starting value, not a final rule. */
export const ROBOTICS_CONSUMER_GOODS_PER_UNIT = 1;

/** Years of work at one terraforming installation to complete one stage. A starting value, not a final rule. */
export const TERRAFORMING_YEARS_PER_STAGE = 50;

/**
 * Organic materials generation on a world terraformed to Max tier,
 * environmental class 5. Step 9, 4 Dec 2026, agreed: terraforming to Max
 * tier generates organic materials, visibly, and a medicine or exo-biology
 * facility cannot be built until it does. Starting values, not final
 * rules: availability rises 1 percent per year, capped at 33 percent, the
 * same as Earth's starting availability, so a terraformed world can reach
 * Earth's level, not exceed it. The reserve grows with availability, at
 * the body's organic base reserve divided by 33, so a planet reaches
 * 330,000 units at 33 percent and a planetoid reaches 93,400 units.
 */
export const ORGANIC_GENERATION_PERCENT_PER_YEAR = 1;
export const ORGANIC_GENERATION_MAX_PERCENT = 33;

/** Machinery in stock for one stage I terraforming installation. A starting value, not a final rule. */
export const TERRAFORMING_STAGE_I_MACHINERY_T_PER_INSTALLATION = 100;

/** Water in stock for one stage II terraforming installation. A starting value, not a final rule. */
export const TERRAFORMING_STAGE_II_WATER_T_PER_INSTALLATION = 50;

/** Food in stock for one stage II terraforming installation. A starting value, not a final rule. */
export const TERRAFORMING_STAGE_II_FOOD_T_PER_INSTALLATION = 50;

/** Food and water production multiplier per completed terraforming stage. Stage 2 is bigger than stage 1. */
export const TERRAFORMING_FOOD_WATER_MULTIPLIERS = [1, 1.1, 1.25, 1.5] as const;

/** Medicine production multiplier per completed terraforming stage. Local medicine production unlocks only at stage III. */
export const TERRAFORMING_MEDICINE_MULTIPLIERS = [1, 1, 1, 1.5] as const;

/** Per person needs factor per completed terraforming stage. Needs go down as habitability improves. */
export const TERRAFORMING_NEED_FACTORS = [1, 0.95, 0.9, 0.85] as const;

export type TerraformingStageKey = "stageI" | "stageII" | "stageIII";

/**
 * Finite machinery maximum for one world, scaled by population size class,
 * from 2,000 units to 4,000 units, like the ITC 4,000 cap scaled to planet size.
 * Size 0 is 2,000 units, size 1 is 2,400 units, size 2 is 2,800 units, size 3 is
 * 3,200 units, size 4 is 3,600 units, size 5 is 4,000 units. Luna, size 2, is 2,800 units.
 * Mars, size 4, is 3,600 units. Earth, size 5, is 4,000 units, matching the home
 * world development state. Decided 4 Dec 2026, after Callum shared ITC
 * screenshots: machinery is a static 4,000 per planet in ITC, which is
 * not fair for smaller worlds, so Starways scales it 2,000 to 4,000.
 */
export function getMaxMachineryT(profile: WorldProfile): number {
  if (profile.populationSizeClass === undefined) return 0;
  const size = Math.min(5, Math.max(0, profile.populationSizeClass));
  return DEVELOPMENT_MACHINERY_MIN_T
    + (DEVELOPMENT_MACHINERY_MAX_T - DEVELOPMENT_MACHINERY_MIN_T) * size / 5;
}

/** Population needed to provide the services for full development: 10 percent of the world's population ceiling, capped at 20,000,000. A world with a ceiling of 0 needs no population, because it cannot be a colony. */
export function getDevelopmentPopulationNeedPersons(profile: WorldProfile): number {
  const ceiling = getTerraformingCeilingForProfile(profile);
  if (ceiling <= 0) return 0;
  return Math.min(DEVELOPMENT_POPULATION_NEED_MAX_PERSONS, ceiling * DEVELOPMENT_POPULATION_NEED_FRACTION);
}

/**
 * Development percent from installed machinery and population, both
 * together, as in ITC: machinery must be at its maximum, and there must
 * be enough population to provide all the services the planet will need.
 * Development is the machinery share times the population share, where
 * the population share is population divided by the population need,
 * capped at 1. At or above the need, population no longer gates it, so
 * 100 percent is reachable, and a small world can reach it at its own
 * scale. Below the need, development is held back in proportion. A
 * 20 person Mars, need 20,000,000, has a population share of about
 * 0.000001, so its development stays near 0 even with machinery
 * installed. It takes time to develop an entire celestial sphere.
 */
export function computeDevelopmentPercent(
  profile: WorldProfile,
  populationPersons: number,
  installedMachineryT: number
): number {
  const maxMachineryT = getMaxMachineryT(profile);
  if (maxMachineryT <= 0) return 0;
  const need = getDevelopmentPopulationNeedPersons(profile);
  const populationShare = need <= 0 ? 1 : Math.min(1, Math.max(0, populationPersons) / need);
  return round6(Math.min(100, installedMachineryT / maxMachineryT * 100 * populationShare));
}

/** Development parameters for one world, from its machinery cap and population need. */
export function getDevelopmentParametersForProfile(profile: WorldProfile): DevelopmentParameters {
  const maxMachineryT = getMaxMachineryT(profile);
  return {
    potentialScaleUnits: Math.max(1, maxMachineryT),
    machineryRequirementT: maxMachineryT,
    populationRequirementPersons: getDevelopmentPopulationNeedPersons(profile),
    workforceRequirementPersons: 0,
    investmentWorkUnitsPerPercent: 10,
    machineryInstallationTPerWorkerDay: MACHINERY_INSTALLATION_T_PER_WORKER_DAY,
    roboticsMaximumUnits: ROBOTICS_MAXIMUM_UNITS,
    roboticsInstallationUnitsPerWorkerDay: ROBOTICS_INSTALLATION_UNITS_PER_WORKER_DAY
  };
}

/**
 * Install delivered machinery gradually and set development percent from
 * installed machinery and population together, through
 * computeDevelopmentPercent. Returns units installed. No committed
 * machinery stock means no installation and no rise, and a colony with
 * no development state gains one only when stock is committed.
 */
export function advanceDevelopment(
  location: Location,
  profile: WorldProfile,
  workforcePersons: number,
  elapsedDays: number
): number {
  if (!location.colony) return 0;
  const maxMachineryT = getMaxMachineryT(profile);
  if (maxMachineryT <= 0) return 0;
  if (!location.development) {
    if (getStockBuckets(location, "machinery").developmentCommittedT <= 0) return 0;
    location.development = { levelPercent: 0, installedMachineryT: 0, installedRoboticsUnits: 0 };
  }
  const installed = installCommittedMachinery(
    location, getDevelopmentParametersForProfile(profile), workforcePersons, elapsedDays
  );
  const computed = computeDevelopmentPercent(
    profile, location.population, location.development.installedMachineryT
  );
  // Development does not decay on its own: it can stall when population
  // or machinery are short, but a fall in population does not instantly
  // un-develop a colony that already reached a higher percent.
  location.development.levelPercent = Math.max(location.development.levelPercent, computed);
  return installed;
}

/**
 * Install delivered robotics gradually, up to the world maximum. Returns
 * units installed. Robotics never changes development percent and never
 * changes installed machinery; it only feeds the low production multiplier.
 */
export function advanceRobotics(
  location: Location,
  profile: WorldProfile,
  deliveredUnits: number,
  workforcePersons: number,
  elapsedDays: number
): number {
  if (!location.development) return 0;
  return installDeliveredRobotics(
    location.development, getDevelopmentParametersForProfile(profile),
    deliveredUnits, workforcePersons, elapsedDays
  );
}

/**
 * Install robotics from consumer goods stock, step 13, 4 Dec 2026.
 * Robotics are built from consumer goods, luxury-1, above the colony's
 * target stockpile, 1 unit per robotics unit, a starting value, not a
 * final rule. The colony keeps its target stock, so the immigration bonus
 * for consumer goods stays on while robotics grow from the surplus, and
 * installing robotics drains the surplus that would otherwise sit in
 * storage. Workforce is the population, as in the development hook, a
 * starting value. Returns units installed. No development state means no
 * installation, and no stock above target means no installation.
 */
export function advanceRoboticsFromConsumerGoods(
  state: GameState,
  location: Location,
  elapsedDays: number
): number {
  if (!location.colony || !location.development || !location.worldProfileId) return 0;
  const profile = state.worlds.find((world) => world.id === location.worldProfileId);
  if (!profile) return 0;
  const stock = location.inventory["luxury-1"] ?? 0;
  const target = location.targetStock["luxury-1"] ?? 0;
  const availableUnits = Math.max(0, Math.floor(stock - target));
  if (availableUnits <= 0) return 0;
  const installed = advanceRobotics(location, profile, availableUnits, location.population, elapsedDays);
  if (installed > 0) {
    location.inventory["luxury-1"] = round6(Math.max(0, stock - installed * ROBOTICS_CONSUMER_GOODS_PER_UNIT));
  }
  return installed;
}
export function allowedTerraformingStages(
  potential: WorldProfile["terraformingPotential"]
): TerraformingStageKey[] {
  if (potential === "stage-i-iii") return ["stageI", "stageII", "stageIII"];
  if (potential === "stage-i-ii") return ["stageI", "stageII"];
  if (potential === "stage-i" || potential === "limited") return ["stageI"];
  return [];
}

/** Food and water production multiplier from completed terraforming stages. */
export function getTerraformingFoodWaterMultiplier(stagesCompleted: number): number {
  const index = Math.min(3, Math.max(0, Math.floor(stagesCompleted)));
  return TERRAFORMING_FOOD_WATER_MULTIPLIERS[index];
}

/** Medicine production multiplier from completed terraforming stages. Stage III allows medicine locally. */
export function getTerraformingMedicineMultiplier(stagesCompleted: number): number {
  const index = Math.min(3, Math.max(0, Math.floor(stagesCompleted)));
  return TERRAFORMING_MEDICINE_MULTIPLIERS[index];
}

/** Per person needs factor from completed terraforming stages. Needs go down as habitability improves. */
export function getTerraformingNeedFactor(stagesCompleted: number): number {
  const index = Math.min(3, Math.max(0, Math.floor(stagesCompleted)));
  return TERRAFORMING_NEED_FACTORS[index];
}

/** Effective environmental class: intrinsic class plus class rises already taken. Never above 5. */
export function getTerraformingEffectiveEnvironmentalClass(profile: WorldProfile): number {
  return Math.min(5, profile.intrinsicEnvironmentalClass + (profile.terraformingClassRisesApplied ?? 0));
}

/**
 * Population ceiling for a world, with terraforming applied. Below class 5
 * the ceiling is the size class row, as before. At class 5, Earthlike, the
 * ceiling is the size 5 row for the archetype, when that row exists and is
 * higher, so a terraformed Mars, Planet size 4 at 2,250,000,000, rises to
 * the Planet size 5 row at 12,500,000,000. Callum estimated a terraformed
 * Mars at 5 billion; the cap table has no 5 billion row, so the Earthlike
 * row is used and the gap is an open question, not a silent fudge.
 */
export function getTerraformingCeilingForProfile(profile: WorldProfile): number {
  const baseCeiling = getPopulationCeilingForProfile(profile);
  if (getTerraformingEffectiveEnvironmentalClass(profile) < 5) return baseCeiling;
  const archetype = getBodyArchetype(getBodyArchetypeIdForProfile(profile));
  const earthlikeRow = archetype.populationCeilingBySizeClass?.[5];
  if (!earthlikeRow) return baseCeiling;
  return Math.max(baseCeiling, earthlikeRow.permanentPersons);
}

/**
 * Terraforming installations working on one stage, from goods in stock.
 * Stage I is machinery style: one installation per 100 units of machinery.
 * Stage II is water and foods: one installation per 50 units of water and
 * 50 units of food. Stage III goods are not decided by Callum yet, so stage
 * III runs on workforce time alone, one installation, as a placeholder,
 * and no stage III goods are invented as a final rule here.
 */
export function getTerraformingInstallations(location: Location, stage: TerraformingStageKey): number {
  if (stage === "stageI") {
    return Math.floor((location.inventory.machinery ?? 0) / TERRAFORMING_STAGE_I_MACHINERY_T_PER_INSTALLATION);
  }
  if (stage === "stageII") {
    return Math.min(
      Math.floor((location.inventory.water ?? 0) / TERRAFORMING_STAGE_II_WATER_T_PER_INSTALLATION),
      Math.floor((location.inventory.food ?? 0) / TERRAFORMING_STAGE_II_FOOD_T_PER_INSTALLATION)
    );
  }
  return 1;
}

export interface TerraformingAdvanceResult {
  stage: TerraformingStageKey | null;
  progressDeltaPercent: number;
  completedStage: TerraformingStageKey | null;
}

/**
 * Advance terraforming by elapsed days, one stage at a time, in order.
 * Stage II cannot start while stage I is incomplete, and stage III cannot
 * start while stage II is incomplete. Progress is slow: one installation
 * completes one stage in 50 years, so one day of work moves progress by
 * about 0.0055 percent. Without the stage goods in stock, or without
 * workforce, progress stalls, it does not go backwards at once. When a
 * stage completes, its class rise waits as pending, for the player to
 * take or leave, so a planet 4 may go to 5 or stay 4.
 */
export function advanceTerraforming(
  state: GameState,
  location: Location,
  workforcePersons: number,
  elapsedDays: number
): TerraformingAdvanceResult {
  const noProgress: TerraformingAdvanceResult = { stage: null, progressDeltaPercent: 0, completedStage: null };
  if (!location.colony || !location.worldProfileId) return noProgress;
  const profile = state.worlds.find((world) => world.id === location.worldProfileId);
  if (!profile) return noProgress;
  const allowed = allowedTerraformingStages(profile.terraformingPotential);
  const current = allowed.find((stage) => (profile.terraformingProgress[stage] ?? 0) < 100);
  if (!current) return noProgress;
  if (workforcePersons <= 0 || elapsedDays <= 0) return { stage: current, progressDeltaPercent: 0, completedStage: null };
  const installations = getTerraformingInstallations(location, current);
  if (installations <= 0) return { stage: current, progressDeltaPercent: 0, completedStage: null };
  const before = profile.terraformingProgress[current] ?? 0;
  const delta = installations * elapsedDays * 100 / (TERRAFORMING_YEARS_PER_STAGE * 365);
  const next = Math.min(100, round6(before + delta));
  profile.terraformingProgress[current] = next;
  if (next < 100) return { stage: current, progressDeltaPercent: round6(next - before), completedStage: null };
  profile.terraformingStagesCompleted = (profile.terraformingStagesCompleted ?? 0) + 1;
  profile.terraformingPendingClassRises = (profile.terraformingPendingClassRises ?? 0) + 1;
  if (location.colony) location.colony.terraformingStagesCompleted = profile.terraformingStagesCompleted;
  return { stage: current, progressDeltaPercent: round6(next - before), completedStage: current };
}

/**
 * Take one pending terraforming class rise, or leave it. Raises the
 * effective environmental class by one, to a maximum of 5, and updates
 * every colony on that world. Returns true when a rise was taken, false
 * when there is nothing pending or the world is already class 5. The
 * population ceiling follows only at class 5, through
 * getTerraformingCeilingForProfile, so taking the first rise on Mars
 * moves it to class 4 with the ceiling unchanged at 2,250,000,000, and
 * taking the second moves it to class 5 with the ceiling at
 * 12,500,000,000.
 */
export function applyTerraformingClassRise(state: GameState, worldProfileId: string): boolean {
  const profile = getWorldProfile(state.worlds, worldProfileId);
  if ((profile.terraformingPendingClassRises ?? 0) <= 0) return false;
  if (getTerraformingEffectiveEnvironmentalClass(profile) >= 5) return false;
  profile.terraformingPendingClassRises = (profile.terraformingPendingClassRises ?? 0) - 1;
  profile.terraformingClassRisesApplied = (profile.terraformingClassRisesApplied ?? 0) + 1;
  const effectiveClass = getTerraformingEffectiveEnvironmentalClass(profile);
  for (const location of state.locations) {
    if (location.worldProfileId !== worldProfileId || !location.colony) continue;
    location.colony.environmentalClass = effectiveClass as 0 | 1 | 2 | 3 | 4 | 5;
    // Step 9: reaching Max tier, class 5, through terraforming starts
    // organic materials generation. The deposit is created here, with
    // availability 0 and no reserve, so a medicine facility cannot be
    // built yet. Generation rises it gradually, through
    // advanceOrganicMaterialsGeneration, and the player can see the
    // number go up in the development state. A world that already has an
    // organic deposit, a Life world, keeps its own availability.
    if (effectiveClass === 5) {
      if (!location.development) {
        location.development = { levelPercent: 0, installedMachineryT: 0, installedRoboticsUnits: 0 };
      }
      if (!location.deposits.some((deposit) => deposit.commodityId === "organic-materials")) {
        location.deposits.push(createDeposit(
          `${location.id}-organic-materials`,
          `${location.name} organic material deposits`,
          "organic-materials",
          0, 0, 0, 0, "high", true, 0
        ));
        location.development.organicMaterialsAvailabilityPercent = 0;
      }
    }
  }
  return true;
}

/**
 * Advance organic materials generation by elapsed days, for a colony on a
 * world that reached Max tier, environmental class 5, through
 * terraforming. Availability rises 1 percent per year, capped at 33
 * percent, and the reserve grows with it, so the number goes up visibly.
 * Returns the availability rise in percent. A world that is class 5
 * naturally, Earth, or that never reached class 5, generates nothing
 * here. A Life world keeps its own deposit availability, also untouched
 * here, because it did not reach class 5 by terraforming.
 */
export function advanceOrganicMaterialsGeneration(
  state: GameState,
  location: Location,
  elapsedDays: number
): number {
  if (!location.colony || !location.worldProfileId || elapsedDays <= 0) return 0;
  if (location.colony.environmentalClass !== 5) return 0;
  const profile = state.worlds.find((world) => world.id === location.worldProfileId);
  if (!profile || (profile.terraformingClassRisesApplied ?? 0) <= 0) return 0;
  const deposit = location.deposits.find((item) => item.commodityId === "organic-materials");
  if (!deposit) return 0;
  if (!location.development) return 0;
  const before = Math.min(100, Math.max(0, deposit.availabilityPercent ?? location.development.organicMaterialsAvailabilityPercent ?? 0));
  const next = Math.min(ORGANIC_GENERATION_MAX_PERCENT, before + elapsedDays * ORGANIC_GENERATION_PERCENT_PER_YEAR / 365);
  const delta = round6(next - before);
  if (delta <= 0) return 0;
  const baseReserve = getDepositReserveForBody(profile.archetypeId ?? "planet", "organic-materials", profile.radiusKm);
  deposit.availabilityPercent = round6(next);
  deposit.initialReserveT = round6(next / ORGANIC_GENERATION_MAX_PERCENT * baseReserve);
  deposit.remainingReserveT = round6(next / ORGANIC_GENERATION_MAX_PERCENT * baseReserve);
  location.development.organicMaterialsAvailabilityPercent = round6(next);
  return delta;
}

/**
 * Daily development and terraforming work for one colony, used by the
 * engine daily review. Workforce is the colony population, a starting
 * value. Only colonies that already have a development state are worked,
 * so seed Luna, which has none, is untouched until it gains one. No
 * committed machinery means no development rise, and no stage goods in
 * stock means terraforming stalls.
 */
export function advanceDevelopmentAndTerraforming(state: GameState, location: Location, elapsedDays: number): void {
  if (!location.colony || !location.development || !location.worldProfileId) return;
  const profile = state.worlds.find((world) => world.id === location.worldProfileId);
  if (!profile) return;
  advanceDevelopment(location, profile, location.population, elapsedDays);
  // Step 13: robotics install from consumer goods above the target
  // stockpile, after development, so the factory output has a sink.
  advanceRoboticsFromConsumerGoods(state, location, elapsedDays);
  advanceTerraforming(state, location, location.population, elapsedDays);
  // Step 9: a world terraformed to Max tier generates organic materials
  // visibly, 1 percent per year, so a medicine facility can be built
  // only after generation has started.
  advanceOrganicMaterialsGeneration(state, location, elapsedDays);
}

// ---------------------------------------------------------------------------
// Colony stage registry. Development and Terraforming register their own
// stages after the built in founding stages, each a small module with a
// clear input, completion check and next stage. No stage reaches into
// another stage's internal state. Registration is explicit, not automatic
// at import, so importing this module never changes the founding stage
// list, and founding is not blocked by stages nobody registered. Note:
// once registered, founding completion waits for these stages, so the
// daily engine hook above, not the registry, is what advances a live
// colony day by day. With both stages registered, the registry runs
// development first, then terraforming, so terraforming through the
// registry starts after development reaches 100 percent. Whether
// terraforming needs 100 percent development first is still an open
// question with Callum; direct advanceTerraforming calls are not gated
// on development.
// ---------------------------------------------------------------------------

function getOpportunitySite(state: GameState, opportunity: FoundingOpportunity): Location | undefined {
  return state.locations.find((location) => location.id === opportunity.destinationLocationId);
}

function getOpportunityProfile(state: GameState, opportunity: FoundingOpportunity): WorldProfile | undefined {
  return state.worlds.find((world) => world.id === opportunity.worldProfileId);
}

export function getDevelopmentColonyStage(): ColonyStageDefinition {
  return {
    id: "development",
    label: "Development",
    description: "Delivered machinery installs gradually and raises development percent toward 100. No machinery, no development.",
    isComplete: (state, opportunity) => {
      const site = getOpportunitySite(state, opportunity);
      if (!site?.colony) return true;
      return (site.development?.levelPercent ?? 0) >= 100;
    },
    complete: (state, opportunity) => {
      const site = getOpportunitySite(state, opportunity);
      const profile = getOpportunityProfile(state, opportunity);
      if (!site || !profile) return;
      advanceDevelopment(site, profile, site.population, 1);
    }
  };
}

export function getTerraformingColonyStage(): ColonyStageDefinition {
  return {
    id: "terraforming",
    label: "Terraforming",
    description: "Terraforming stages progress in order, slowly, from delivered goods and workforce, up to the world's potential.",
    isComplete: (state, opportunity) => {
      const profile = getOpportunityProfile(state, opportunity);
      if (!profile) return true;
      const allowed = allowedTerraformingStages(profile.terraformingPotential);
      if (allowed.length === 0) return true;
      const site = getOpportunitySite(state, opportunity);
      if (!site?.colony) return true;
      return allowed.every((stage) => (profile.terraformingProgress[stage] ?? 0) >= 100);
    },
    complete: (state, opportunity) => {
      const site = getOpportunitySite(state, opportunity);
      if (!site) return;
      advanceTerraforming(state, site, site.population, 1);
    }
  };
}

/** Register the development and terraforming stages, after the built in founding stages. */
export function registerDevelopmentTerraformingStages(): void {
  registerColonyStage(getDevelopmentColonyStage());
  registerColonyStage(getTerraformingColonyStage());
}

/** Remove the development and terraforming stages, restoring the built in founding stage list. */
export function unregisterDevelopmentTerraformingStages(): void {
  unregisterColonyStage("terraforming");
  unregisterColonyStage("development");
}
