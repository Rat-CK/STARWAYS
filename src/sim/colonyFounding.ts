import { createDeposit } from "./economy";
import { getPopulationCeilingForProfile } from "./bodyArchetypes";
import { calculateColonyIndicators } from "./colonies";
import { refreshMarketNeedProfiles } from "./procurement";
import { POPULATION_CONSUMPTION_PER_PERSON_PER_DAY, refreshPopulationProduction } from "./populationProduction";
import { getDepositReserveForBody } from "./resourceGeneration";
import { blankStock, SHIP_DESIGNS } from "./seed";
import { postSurplusPeopleContract } from "./surplusPeople";
import { calculateShipTravel } from "./travel";
import type {
  CommodityId,
  FoundingOpportunity,
  GameState,
  Location,
  LocationKind,
  ResourceDeposit,
  WorldProfile
} from "./types";

/**
 * Colony founding, rebuild step 7, 4 Dec 2026.
 *
 * Founding is a generic opportunity and stage system, not a Mars script.
 * The player is a cargo company, not a ruler and not a government. A
 * government posts a founding opportunity for a surveyed world, a company
 * accepts it by delivering the first wave by ship, and the colony is
 * founded when the first settlers, essentials and machinery arrive.
 * No colony money, no founding grant, no budget. Only companies hold money.
 *
 * Stages are pluggable. The built in stages are survey, first wave
 * delivery, colony creation and market creation. A later step registers its
 * own stage, for example a development stage or a terraforming stage, with
 * its own completion check and its own work, without rewriting founding.
 * Each stage only reads the opportunity and the state, and never reaches
 * into another stage's internal state.
 */

// First settlers, agreed 4 Dec 2026. 20 to 50 people, as passengers.
// 20 is the starting value used in the test. Step 18: the scaled
// founding sizes, 1 colonist unit is 15,000 people, are design only
// for now, founding itself is not changed in this step.
// Machinery enough to start development, not to finish it, a very bottom
// baseline level. 2 units is the starter machinery stock.
export const FOUNDING_FIRST_SETTLERS_DEFAULT = 20;
export const FOUNDING_FIRST_SETTLERS_MIN = 20;
export const FOUNDING_FIRST_SETTLERS_MAX = 50;
export const FOUNDING_STARTER_MACHINERY_T = 2;
export const FOUNDING_STARTER_HABITATION_PARTS_T = 2;
// Starter stock of raw metals, Option C, step 9, 4 Dec 2026. A founded
// colony is shipped off with everything it needs to start, then pushed
// to become sustainable. The stock is 20 units, equal to the founding raw
// metals target stock, and exactly one refining batch, 20 units of raw
// metals makes 16 units of metals, enough for the first subsidised mine's
// 5 units of metals once a refinery is subsidised, with 11 units left
// over. Working: step 18 binned the raw metal deficit Infrastructure
// fall, so there is no Infrastructure for a raw metal deficit to fall
// any more. Nothing consumes raw metals at founding, there are no
// capacities yet, so 20 units holds the colony through the founding
// window until it starts refining or a mine is subsidised. A starting
// value, not a final rule.
export const FOUNDING_STARTER_RAW_METALS_T = 20;
// Essentials days scale with travel time: a trip of 30 days or less gets
// 30 days, a longer trip gets double the travel time. A planet within 30
// days gets 30 days, a 2 month trip gets 4 months, a 4 month trip gets
// 8 months. Fixed 4 Dec 2026 at Callum's request, from strict doubling.
export const FOUNDING_MIN_SUPPLY_DAYS = 30;
/**
 * Step 13: the founding starter is a stockpile, not a burn calculation.
 * The starter essentials are provisioned at the step 12 per person rates,
 * food 0.002, water 0.002, medicine 0.0000333333 units per person per day
 * of supply, so a 20 settler Mars still gets 5.36 units of food and water
 * and 0.089333 units of medicine for 134 days of supply, and the first
 * wave is still 17 units of an 18 unit heavy hold. Those rates are now a
 * provisioning rate, kept so the shipment stays a whole number of units,
 * and they are not the burn rate: at the step 13 ITC burn rate a 20 person
 * colony eats about 0.000001 units of food a day, so the stockpile is a
 * buffer, not 134 days of food. The buffer is what the colony aims to
 * hold, and the burn is what drains it, two different numbers, as in ITC.
 */
export const FOUNDING_PROVISION_PER_PERSON_PER_DAY: Record<"food" | "water" | "medicine", number> = {
  food: 0.002,
  water: 0.002,
  medicine: 0.0000333333
};
/**
 * Step 13: a founded colony aims for a 42 unit stockpile of food and
 * water, the ITC Mars stockpile need, as a starting value, not a
 * researched ITC number. Its starter stock is 5.36 units, so its need
 * after founding is 36.64 units, about two heavy ship loads, and ships
 * fill that stockpile, not the weekly burn.
 */
export const FOUNDING_STOCKPILE_TARGET_T = 42;
// Founding contracts: the player is offered 60 percent first, with a one
// year timeout, then the contract goes to an AI at random. 40 percent go
// straight to an AI. The home world government is Earth, a central
// committee, and its offers carry no reward and no escrow.
export const FOUNDING_PLAYER_FIRST_SHARE = 0.6;
export const FOUNDING_PLAYER_OFFER_TIMEOUT_DAYS = 365;
export const FOUNDING_AI_AUTO_ACCEPT_DAYS = 30;

const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

/** Base annual extraction rates for a founded world's deposits, by archetype. Rate, not reserve, is the balance. */
const FOUNDING_BASE_ANNUAL_EXTRACTION_T: Record<string, Partial<Record<ResourceDeposit["commodityId"], number>>> = {
  moon: { "raw-metals": 650, "rare-metals": 80, volatiles: 300, "raw-fuels": 300, water: 800 },
  planet: { "raw-metals": 1400, "rare-metals": 150, volatiles: 400, "raw-fuels": 400, water: 800 },
  planetoid: { "raw-metals": 700, "rare-metals": 100, volatiles: 250, "raw-fuels": 250, water: 800 },
  asteroid: { "raw-metals": 120, "rare-metals": 60, volatiles: 80, "raw-fuels": 60, water: 120 }
};

/** New colony target stock for goods outside the starter essentials, from the Luna template. */
const FOUNDING_TARGET_STOCK_T: Partial<Record<CommodityId, number>> = {
  "raw-metals": 20,
  "rare-metals": 3,
  volatiles: 20,
  "raw-fuels": 8,
  metals: 45,
  machinery: 22,
  "habitation-parts": 10,
  "ship-parts": 8,
  "refined-fuels": 15,
  "luxury-1": 5,
  "luxury-2": 2,
  "luxury-3": 1
};

function getWorldProfile(state: GameState, worldProfileId: string): WorldProfile {
  const profile = state.worlds.find((item) => item.id === worldProfileId);
  if (!profile) throw new Error(`No world profile ${worldProfileId}, so no founding opportunity can be posted for it.`);
  return profile;
}

function getHomeWorld(state: GameState): Location {
  const home = state.locations.find((item) => item.homeWorld === true);
  if (!home) throw new Error("No home world is set, so no founding opportunity can be posted.");
  return home;
}

function locationKindForProfile(profile: WorldProfile): LocationKind {
  if (profile.archetypeId === "moon") return "moon";
  if (profile.archetypeId === "asteroid" || profile.archetypeId === "asteroid-ring") return "asteroid";
  return "planet";
}

function getFoundingDestinationLocationId(profile: WorldProfile): string {
  return `${profile.id}-surface`;
}

/**
 * Can this world be founded as a colony at all? A world with a permanent
 * population ceiling of 0 cannot, so a gas giant surface, an asteroid class
 * 0 to 1, and an asteroid ring can only ever be rotational work sites. A
 * world with no ceiling row in the cap table cannot either, and the missing
 * row is reported, never invented.
 */
export function canFoundWorld(state: GameState, profile: WorldProfile): { foundable: boolean; reason: string } {
  let ceiling: number;
  try {
    ceiling = getPopulationCeilingForProfile(profile);
  } catch (error) {
    return { foundable: false, reason: error instanceof Error ? error.message : "No population ceiling for this world." };
  }
  if (ceiling <= 0) {
    return { foundable: false, reason: `${profile.name} has a permanent population ceiling of 0, so it can only be a rotational work site, never a colony.` };
  }
  if (state.locations.some((item) => item.worldProfileId === profile.id)) {
    return { foundable: false, reason: `${profile.name} already has an economic location, so it cannot be founded again.` };
  }
  return { foundable: true, reason: `${profile.name} can be founded, with a permanent population ceiling of ${ceiling}.` };
}

export function isWorldSurveyed(profile: WorldProfile): boolean {
  return profile.surveyed === true;
}

/** Days of essentials in the starter need: 30 days for a trip of 30 days or less, double the travel time above that. */
export function computeFoundingSupplyDays(travelDays: number): number {
  if (!Number.isFinite(travelDays) || travelDays < 0) throw new Error("Travel days must be finite and not negative.");
  const wholeDays = Math.ceil(travelDays);
  return wholeDays <= FOUNDING_MIN_SUPPLY_DAYS ? FOUNDING_MIN_SUPPLY_DAYS : wholeDays * 2;
}

/** Travel days from the home world to this world, by the standard heavy chemical ship. */
export function estimateFoundingTravelDays(state: GameState, profile: WorldProfile): number {
  const home = getHomeWorld(state);
  const design = SHIP_DESIGNS.find((item) => item.id === "heavy-chemical");
  if (!design) throw new Error("No heavy chemical ship design, so founding travel time cannot be estimated.");
  const provisional: Location = {
    id: getFoundingDestinationLocationId(profile),
    name: profile.name,
    subtitle: "",
    kind: locationKindForProfile(profile),
    inventory: blankStock(),
    targetStock: blankStock(),
    marketCapacity: blankStock(),
    productionPerDay: {},
    consumptionPerDay: {},
    marketNeeds: {},
    population: 0,
    deposits: [],
    facilities: [],
    worldProfileId: profile.id
  };
  const result = calculateShipTravel(home, provisional, design, { cargo: {}, passengersOnboard: 0 }, state.simHours);
  if (!result.feasible) throw new Error(`No feasible founding voyage to ${profile.name}.`);
  return result.plan.totalHours / 24;
}

export interface FoundingStarter {
  firstSettlers: number;
  supplyDays: number;
  starterEssentialsT: { food: number; water: number; medicine: number };
  starterMachineryT: number;
  starterHabitationPartsT: number;
  /** Starter stock of raw metals, Option C, step 9. A stock, not a capacity, and no mine. */
  starterRawMetalsT: number;
}

/** The starter need for a founding opportunity, from the agreed starter rules. */
export function computeFoundingStarter(travelDays: number, firstSettlers: number): FoundingStarter {
  if (!Number.isInteger(firstSettlers) || firstSettlers < FOUNDING_FIRST_SETTLERS_MIN || firstSettlers > FOUNDING_FIRST_SETTLERS_MAX) {
    throw new Error(`First settlers must be between ${FOUNDING_FIRST_SETTLERS_MIN} and ${FOUNDING_FIRST_SETTLERS_MAX} people.`);
  }
  const supplyDays = computeFoundingSupplyDays(travelDays);
  const foodRate = FOUNDING_PROVISION_PER_PERSON_PER_DAY.food;
  const waterRate = FOUNDING_PROVISION_PER_PERSON_PER_DAY.water;
  const medicineRate = FOUNDING_PROVISION_PER_PERSON_PER_DAY.medicine;
  return {
    firstSettlers,
    supplyDays,
    starterEssentialsT: {
      food: round6(firstSettlers * foodRate * supplyDays),
      water: round6(firstSettlers * waterRate * supplyDays),
      medicine: round6(firstSettlers * medicineRate * supplyDays)
    },
    starterMachineryT: FOUNDING_STARTER_MACHINERY_T,
    starterHabitationPartsT: FOUNDING_STARTER_HABITATION_PARTS_T,
    starterRawMetalsT: FOUNDING_STARTER_RAW_METALS_T
  };
}

/** Surveyed deposits for a founded world, with real scale reserves from step 5 and rate limited extraction. */
export function makeFoundingDeposits(profile: WorldProfile): ResourceDeposit[] {
  const archetypeId = profile.archetypeId ?? "planet";
  const rates = FOUNDING_BASE_ANNUAL_EXTRACTION_T[archetypeId];
  if (!rates) return [];
  const deposits: ResourceDeposit[] = [];
  const names: Partial<Record<ResourceDeposit["commodityId"], string>> = {
    "raw-metals": "Standard metal deposits",
    "rare-metals": "Rare metal deposits",
    volatiles: "Volatile deposits",
    "raw-fuels": "Raw fuel deposits",
    water: "Water ice deposits"
  };
  const difficulties: Partial<Record<ResourceDeposit["commodityId"], ResourceDeposit["extractionDifficulty"]>> = {
    "raw-metals": "moderate",
    "rare-metals": "high",
    volatiles: "moderate",
    "raw-fuels": "low",
    water: "high"
  };
  for (const [commodityId, annualRate] of Object.entries(rates) as Array<[ResourceDeposit["commodityId"], number]>) {
    const reserve = getDepositReserveForBody(archetypeId, commodityId, profile.radiusKm);
    const lifeYears = Math.max(1, Math.round(reserve / annualRate));
    deposits.push(createDeposit(
      `${profile.id}-${commodityId}`,
      `${profile.name} ${names[commodityId] ?? commodityId}`,
      commodityId,
      round6(reserve),
      annualRate,
      lifeYears,
      lifeYears,
      difficulties[commodityId] ?? "moderate",
      true
    ));
  }
  return deposits;
}

// ---------------------------------------------------------------------------
// Colony stage registry. The extension point for Development, Terraforming
// and future implementations. A stage is a small module with a clear input
// (the state and the opportunity), a clear completion check, and an optional
// completion action. Register a stage to add it after the built in stages.
// No stage reaches into another stage's internal state.
// ---------------------------------------------------------------------------

export interface ColonyStageDefinition {
  id: string;
  label: string;
  description: string;
  /** True when this stage's work is done for this opportunity. Pure check, no mutation. */
  isComplete: (state: GameState, opportunity: FoundingOpportunity) => boolean;
  /** Work this stage performs when its prerequisites are met. Omitted for stages that wait on an outside delivery. */
  complete?: (state: GameState, opportunity: FoundingOpportunity) => void;
}

const stageRegistry = new Map<string, ColonyStageDefinition>();
const stageOrder: string[] = [];

function registerBuiltInStage(definition: ColonyStageDefinition): void {
  stageRegistry.set(definition.id, definition);
  stageOrder.push(definition.id);
}

/** Register a stage for Development, Terraforming or a future implementation. It runs after the built in stages. */
export function registerColonyStage(definition: ColonyStageDefinition): void {
  if (stageRegistry.has(definition.id)) throw new Error(`A colony stage with id ${definition.id} is already registered.`);
  stageRegistry.set(definition.id, definition);
  stageOrder.push(definition.id);
}

/** Remove a registered stage. Built in stages cannot be removed. */
export function unregisterColonyStage(stageId: string): void {
  const builtIn = ["survey", "first-wave", "colony", "market"];
  if (builtIn.includes(stageId)) throw new Error(`Built in colony stage ${stageId} cannot be unregistered.`);
  stageRegistry.delete(stageId);
  const index = stageOrder.indexOf(stageId);
  if (index >= 0) stageOrder.splice(index, 1);
}

export function getColonyStage(stageId: string): ColonyStageDefinition | undefined {
  return stageRegistry.get(stageId);
}

/** Stage ids in run order: built in stages first, then registered stages in registration order. */
export function listColonyStageIds(): string[] {
  return [...stageOrder];
}

function getFoundingSite(state: GameState, opportunity: FoundingOpportunity): Location | undefined {
  return state.locations.find((item) => item.id === opportunity.destinationLocationId);
}

/**
 * The completion floor for the first wave: the 30 day minimum of essentials,
 * plus most of the starter machinery and habitation parts. The full starter
 * need is what the opportunity asks for; the floor is the 30 day minimum
 * for essentials, and 90 percent of the starter machinery and habitation
 * parts, so a little goods decay in transit does not block founding.
 */
function firstWaveDelivered(state: GameState, opportunity: FoundingOpportunity): boolean {
  const site = getFoundingSite(state, opportunity);
  if (!site) return false;
  if (site.population < opportunity.firstSettlers) return false;
  const minFood = opportunity.firstSettlers * FOUNDING_PROVISION_PER_PERSON_PER_DAY.food * FOUNDING_MIN_SUPPLY_DAYS;
  const minWater = opportunity.firstSettlers * FOUNDING_PROVISION_PER_PERSON_PER_DAY.water * FOUNDING_MIN_SUPPLY_DAYS;
  const minMedicine = opportunity.firstSettlers * FOUNDING_PROVISION_PER_PERSON_PER_DAY.medicine * FOUNDING_MIN_SUPPLY_DAYS;
  return (site.inventory.food ?? 0) >= minFood
    && (site.inventory.water ?? 0) >= minWater
    && (site.inventory.medicine ?? 0) >= minMedicine
    && (site.inventory.machinery ?? 0) >= opportunity.starterMachineryT * 0.9
    && (site.inventory["habitation-parts"] ?? 0) >= opportunity.starterHabitationPartsT * 0.9;
}

/** Create the colony on the founding site, from the opportunity's starter numbers. No colony money. */
export function createFoundingColony(state: GameState, opportunity: FoundingOpportunity): void {
  const site = getFoundingSite(state, opportunity);
  if (!site) throw new Error(`No founding site ${opportunity.destinationLocationId}, so no colony can be created.`);
  if (site.colony) return;
  const profile = getWorldProfile(state, opportunity.worldProfileId);
  const home = getHomeWorld(state);
  site.colony = {
    environmentalClass: profile.intrinsicEnvironmentalClass,
    reservePolicyMonths: 4,
    contractWorkers: 0,
    contractTermMonths: 18,
    originLocationId: home.id,
    lastStrategicReviewHours: state.simHours,
    expansionCooldownUntilHours: 0,
    populationGroups: {
      residents: site.population,
      contractWorkers: 0,
      rotationalWorkers: 0,
      dependants: 0,
      visitors: 0,
      birthRemainder: 0,
      deathRemainder: 0,
      immigrationRemainder: 0,
      emigrationRemainder: 0
    },
    naturalBirthsPerThousandAnnual: 8,
    naturalDeathsPerThousandAnnual: 6,
    immigrationPerThousandAnnual: 2,
    emigrationPerThousandAnnual: 1,
    lastPopulationUpdateHours: state.simHours,
    consumptionPerPersonPerDay: {
      food: POPULATION_CONSUMPTION_PER_PERSON_PER_DAY.food,
      water: POPULATION_CONSUMPTION_PER_PERSON_PER_DAY.water,
      medicine: POPULATION_CONSUMPTION_PER_PERSON_PER_DAY.medicine
    }
  };
  site.development = { levelPercent: 0, installedMachineryT: 0, installedRoboticsUnits: 0 };
  site.subtitle = "New colony, founded by the Central Committee";
  // Step 9, Option C: the colony starts with a starter stock of raw
  // metals, a stock, not a capacity, and no mine. It is exactly one
  // refining batch once a refinery is subsidised.
  site.inventory["raw-metals"] = round6((site.inventory["raw-metals"] ?? 0)
    + (opportunity.starterRawMetalsT ?? FOUNDING_STARTER_RAW_METALS_T));
  refreshPopulationProduction(site);
  site.colony.indicators = calculateColonyIndicators(site, state.simHours);
}

/** Create the market on the founding site, from the starter essentials and the Luna target template. No market before the first wave arrives. */
export function createFoundingMarket(state: GameState, opportunity: FoundingOpportunity): void {
  const site = getFoundingSite(state, opportunity);
  if (!site) throw new Error(`No founding site ${opportunity.destinationLocationId}, so no market can be created.`);
  if (!site.colony) throw new Error(`No colony at ${opportunity.destinationLocationId} yet, so no market can be created.`);
  const targetStock = blankStock();
  // Step 13: a founded colony aims for a 42 unit stockpile of food and
  // water, the ITC Mars stockpile need, so its need after founding is
  // 36.64 units against its 5.36 unit starter stock. Medicine target
  // stays at the starter amount, because medicine is a soft essential
  // and its stockpile is set by the factory supply, not by founding.
  targetStock.food = FOUNDING_STOCKPILE_TARGET_T;
  targetStock.water = FOUNDING_STOCKPILE_TARGET_T;
  targetStock.medicine = opportunity.starterEssentialsT.medicine;
  for (const [id, target] of Object.entries(FOUNDING_TARGET_STOCK_T)) {
    targetStock[id as CommodityId] = target;
  }
  site.targetStock = targetStock;
  for (const [id, target] of Object.entries(site.targetStock)) {
    site.marketCapacity[id as CommodityId] = Math.max(target * 1.75, target + 5);
  }
  refreshMarketNeedProfiles(site, state.simTick);
}

registerBuiltInStage({
  id: "survey",
  label: "Survey",
  description: "Robotic survey missions reveal the world's environmental class, water, habitability, deposits and capability eligibility. No survey, no founding.",
  isComplete: (state, opportunity) => isWorldSurveyed(getWorldProfile(state, opportunity.worldProfileId))
});

registerBuiltInStage({
  id: "first-wave",
  label: "First wave delivery",
  description: "The first settlers, essentials and machinery arrive by ship. No people appear without a ship.",
  isComplete: (state, opportunity) => firstWaveDelivered(state, opportunity)
});

registerBuiltInStage({
  id: "colony",
  label: "Colony creation",
  description: "The colony appears with population and development at the very bottom baseline, and no colony money.",
  isComplete: (state, opportunity) => !!getFoundingSite(state, opportunity)?.colony,
  complete: (state, opportunity) => createFoundingColony(state, opportunity)
});

registerBuiltInStage({
  id: "market",
  label: "Market creation",
  description: "The market appears with target stock, market capacity and market needs, as Luna and Earth have.",
  isComplete: (state, opportunity) => {
    const site = getFoundingSite(state, opportunity);
    return !!site?.colony && (site.marketNeeds.food?.reserveTargetT ?? 0) > 0;
  },
  complete: (state, opportunity) => createFoundingMarket(state, opportunity)
});

/**
 * Run the next incomplete stage whose prerequisites are met, and return its
 * id, or null when nothing can advance yet. A stage without a complete
 * action waits on an outside delivery, a survey or a ship, and returns null.
 * Development and Terraforming stages plug in here the same way.
 */
export function advanceColonyStages(state: GameState, opportunity: FoundingOpportunity): string | null {
  for (const stageId of stageOrder) {
    const stage = stageRegistry.get(stageId);
    if (!stage) continue;
    if (stage.isComplete(state, opportunity)) {
      if (!opportunity.completedStageIds.includes(stageId)) opportunity.completedStageIds.push(stageId);
      continue;
    }
    if (!stage.complete) return null;
    stage.complete(state, opportunity);
    if (!opportunity.completedStageIds.includes(stageId)) opportunity.completedStageIds.push(stageId);
    opportunity.stage = stageId;
    return stageId;
  }
  return null;
}

/** True when every registered stage is complete for this opportunity. */
export function isFoundingComplete(state: GameState, opportunity: FoundingOpportunity): boolean {
  return stageOrder.every((stageId) => stageRegistry.get(stageId)?.isComplete(state, opportunity) ?? true);
}

/**
 * Advance an opportunity through its stages until nothing more can advance.
 * When every stage is complete, the opportunity is founded.
 */
export function tryCompleteFounding(state: GameState, opportunityId: string): FoundingOpportunity {
  const opportunity = state.foundingOpportunities.find((item) => item.id === opportunityId);
  if (!opportunity) throw new Error(`No founding opportunity ${opportunityId}.`);
  if (opportunity.status === "founded") return opportunity;
  if (opportunity.status !== "accepted") return opportunity;
  for (let step = 0; step <= stageOrder.length; step++) {
    const advanced = advanceColonyStages(state, opportunity);
    if (!advanced) break;
  }
  if (isFoundingComplete(state, opportunity)) {
    opportunity.status = "founded";
    opportunity.stage = "market";
  }
  return opportunity;
}

// ---------------------------------------------------------------------------
// Opportunities: posting, acceptance, timeout, AI founding.
// ---------------------------------------------------------------------------

export function getFoundingOpportunity(state: GameState, opportunityId: string): FoundingOpportunity | undefined {
  return state.foundingOpportunities.find((item) => item.id === opportunityId);
}

/**
 * Post a founding opportunity for a surveyed, foundable world. The central
 * committee offers 60 percent to the player first, and 40 percent straight
 * to an AI. Pass offeredTo to force one side, for tests and for the
 * committee's own posting rules. randomValue decides the split when
 * offeredTo is not given, and must be between 0 and 1.
 */
export function postFoundingOpportunity(
  state: GameState,
  worldProfileId: string,
  options: { firstSettlers?: number; offeredTo?: "player" | "ai"; randomValue?: number } = {}
): FoundingOpportunity {
  const profile = getWorldProfile(state, worldProfileId);
  const foundable = canFoundWorld(state, profile);
  if (!foundable.foundable) throw new Error(foundable.reason);
  if (!isWorldSurveyed(profile)) {
    throw new Error(`${profile.name} has not been surveyed yet, so no founding opportunity can be posted for it.`);
  }
  const existing = state.foundingOpportunities.find(
    (item) => item.worldProfileId === worldProfileId && (item.status === "offered" || item.status === "accepted")
  );
  if (existing) throw new Error(`A founding opportunity for ${profile.name} is already ${existing.status}.`);
  const home = getHomeWorld(state);
  const firstSettlers = options.firstSettlers ?? FOUNDING_FIRST_SETTLERS_DEFAULT;
  const travelDays = estimateFoundingTravelDays(state, profile);
  const starter = computeFoundingStarter(travelDays, firstSettlers);
  const offeredTo = options.offeredTo
    ?? ((options.randomValue ?? Math.random()) < FOUNDING_PLAYER_FIRST_SHARE ? "player" : "ai");
  const id = `FND-${String(state.nextFoundingOpportunityNumber).padStart(3, "0")}`;
  state.nextFoundingOpportunityNumber += 1;
  const opportunity: FoundingOpportunity = {
    id,
    worldProfileId: profile.id,
    destinationLocationId: getFoundingDestinationLocationId(profile),
    issuerName: `${home.name} Central Committee`,
    firstSettlers: starter.firstSettlers,
    supplyDays: starter.supplyDays,
    starterEssentialsT: starter.starterEssentialsT,
    starterMachineryT: starter.starterMachineryT,
    starterHabitationPartsT: starter.starterHabitationPartsT,
    starterRawMetalsT: starter.starterRawMetalsT,
    offeredTo,
    offeredAtHours: state.simHours,
    expiresAtHours: state.simHours + FOUNDING_PLAYER_OFFER_TIMEOUT_DAYS * 24,
    status: "offered",
    stage: "survey",
    completedStageIds: ["survey"]
  };
  state.foundingOpportunities.push(opportunity);
  return opportunity;
}

/** Create the landing site for a founded world, with surveyed deposits and no colony and no market yet. */
function createFoundingSite(state: GameState, opportunity: FoundingOpportunity): Location {
  const profile = getWorldProfile(state, opportunity.worldProfileId);
  const existing = getFoundingSite(state, opportunity);
  if (existing) return existing;
  const site: Location = {
    id: opportunity.destinationLocationId,
    name: profile.name,
    subtitle: "Surveyed landing site, no colony yet",
    kind: locationKindForProfile(profile),
    inventory: blankStock(),
    targetStock: blankStock(),
    marketCapacity: blankStock(),
    productionPerDay: {},
    consumptionPerDay: {},
    marketNeeds: {},
    population: 0,
    deposits: makeFoundingDeposits(profile),
    facilities: [],
    worldProfileId: profile.id
  };
  state.locations.push(site);
  return site;
}

/**
 * Accept a founding opportunity by delivering the first wave, not by paying
 * a fee. Acceptance creates the landing site and posts the first settlers
 * people contract from the home world, using the surplus people contracts.
 * No people appear without a ship.
 */
export function acceptFoundingOpportunity(
  state: GameState,
  opportunityId: string,
  companyId?: string
): FoundingOpportunity {
  const opportunity = getFoundingOpportunity(state, opportunityId);
  if (!opportunity) throw new Error(`No founding opportunity ${opportunityId}.`);
  if (opportunity.status !== "offered") throw new Error(`Founding opportunity ${opportunityId} is ${opportunity.status}, so it cannot be accepted.`);
  if (opportunity.offeredTo === "player" && companyId !== undefined && companyId !== "player") {
    throw new Error(`Founding opportunity ${opportunityId} was offered to the player first, so an AI company cannot accept it yet.`);
  }
  if (opportunity.offeredTo === "ai" && companyId !== undefined && companyId === "player") {
    throw new Error(`Founding opportunity ${opportunityId} went straight to an AI, so the player cannot accept it.`);
  }
  const acceptedBy = companyId ?? (opportunity.offeredTo === "player" ? "player" : undefined);
  if (!acceptedBy) throw new Error(`Founding opportunity ${opportunityId} went to an AI, so an AI company must accept it.`);
  createFoundingSite(state, opportunity);
  // The first wave is two legs, cargo then people, and the cargo leg alone
  // is 66 days to Mars, so the founding people contract carries the one
  // year offer timeout as its departure window, plus 90 days of travel
  // time for arrival, instead of the 30 and 60 day surplus defaults.
  const contract = postSurplusPeopleContract(state, getFoundingSite(state, opportunity)!, "passenger", opportunity.firstSettlers, {
    departureDeadlineDays: FOUNDING_PLAYER_OFFER_TIMEOUT_DAYS,
    arrivalDeadlineDays: FOUNDING_PLAYER_OFFER_TIMEOUT_DAYS + 90
  });
  opportunity.status = "accepted";
  opportunity.acceptedByCompanyId = acceptedBy;
  opportunity.peopleContractId = contract.id;
  opportunity.stage = "first-wave";
  return opportunity;
}

/**
 * Daily founding upkeep. A player offer times out after one year and goes
 * to an AI at random. An AI offer is accepted by a random AI company after
 * 30 days. Accepted opportunities advance through their stages.
 */
export function refreshFoundingOpportunities(state: GameState, random: () => number): void {
  const aiCompanies = state.companies.filter((company) => company.active);
  for (const opportunity of state.foundingOpportunities) {
    if (opportunity.status === "offered") {
      if (opportunity.offeredTo === "player" && state.simHours >= opportunity.expiresAtHours) {
        opportunity.offeredTo = "ai";
        opportunity.offeredAtHours = state.simHours;
        opportunity.expiresAtHours = state.simHours + FOUNDING_PLAYER_OFFER_TIMEOUT_DAYS * 24;
      }
      if (opportunity.offeredTo === "ai" && aiCompanies.length > 0
        && state.simHours - opportunity.offeredAtHours >= FOUNDING_AI_AUTO_ACCEPT_DAYS * 24) {
        const picked = aiCompanies[Math.floor(random() * aiCompanies.length) % aiCompanies.length];
        acceptFoundingOpportunity(state, opportunity.id, picked.id);
      }
    }
    if (opportunity.status === "accepted") {
      tryCompleteFounding(state, opportunity.id);
    }
  }
}

/**
 * True when this location is a founding site with an accepted opportunity
 * and no colony yet. Ships arriving here hold their cargo aboard for the
 * founding delivery, instead of selling it on a market that does not exist.
 */
export function isFoundingSiteWithoutColony(state: GameState, locationId: string): boolean {
  return state.foundingOpportunities.some(
    (opportunity) => opportunity.destinationLocationId === locationId
      && opportunity.status === "accepted"
      && !state.locations.find((item) => item.id === locationId)?.colony
  );
}

/**
 * Unload a docked ship's whole cargo into the founding site, for the first
 * wave. The ship must be docked at the founding site, with no active
 * people contract. Cargo moves once, exactly, and the hold is cleared.
 */
export function unloadFoundingCargo(state: GameState, shipId: string): Partial<Record<CommodityId, number>> {
  const ship = state.ships.find((item) => item.id === shipId);
  if (!ship) throw new Error(`No ship ${shipId}.`);
  if (ship.status !== "docked" || !ship.locationId) throw new Error(`Ship ${shipId} is not docked, so its cargo cannot be unloaded.`);
  const site = state.locations.find((item) => item.id === ship.locationId);
  if (!site) throw new Error(`Ship ${shipId} has no location, so its cargo cannot be unloaded.`);
  if (!isFoundingSiteWithoutColony(state, site.id)) {
    throw new Error(`${site.name} is not a founding site waiting for its first wave, so founding cargo cannot be unloaded there.`);
  }
  if (ship.activePeopleContractId) throw new Error(`Ship ${shipId} is carrying people, so it cannot unload founding cargo.`);
  const transferred: Partial<Record<CommodityId, number>> = {};
  for (const [id, quantity] of Object.entries(ship.cargo)) {
    const amount = quantity ?? 0;
    if (amount <= 0) continue;
    site.inventory[id as CommodityId] = round6((site.inventory[id as CommodityId] ?? 0) + amount);
    transferred[id as CommodityId] = round6(amount);
  }
  ship.cargo = {};
  return transferred;
}
