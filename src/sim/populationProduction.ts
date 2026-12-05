import type { Location } from "./types";
import { canProduceMedicine, getRoboticsProductionMultiplier } from "./resourceGeneration";
import {
  getTerraformingFoodWaterMultiplier,
  getTerraformingMedicineMultiplier,
  getTerraformingNeedFactor
} from "./developmentTerraforming";

/**
 * Population driven production, the same rule for every colony, including a
 * home world. No location is special here: a home world is unique in its
 * starting state, not in its mechanics. Earth is only a name in the seed.
 *
 * Step 13, 4 Dec 2026: the rates are aligned to how Interstellar Transport
 * Company plays out, not to real world human tonnes. ITC production is
 * population times habitability times development times robotics, and
 * consumption is population times a tiny rate, independent of development.
 * A low development colony makes almost nothing, eats a little, and slowly
 * drains its stockpile. A high development colony makes far more than it
 * eats, its stockpile grows, and the surplus is free to ship.
 *
 * Food, per person per day, starting values to tune, not researched ITC
 * numbers: consumption 0.0000000467 units, production base 0.0000000572
 * units before habitability, development, robotics and terraforming.
 * Water, per person per day, starting values: consumption 0.0000000467
 * units, the same use as food, production base 0.0000000782 units, so
 * water outproduces food on a high development world, as in ITC.
 * Habitability is environmental class / 5, so class 5 is 1.0, class 3 is
 * 0.6, class 2 is 0.4, class 0 is 0. Development is level percent / 100,
 * so 100 percent is 1.0 and 0 percent is 0, no development means no
 * population production at all, as in ITC. There is no Infrastructure
 * factor and no machine factor any more: development is the factor.
 * Robotics factor: 1.0 with no robotics installed, up to 1.05 with 1000
 * units installed, a low multiplier, close to 1, not a doubling or
 * tripling, agreed 4 Dec 2026. Earth and Luna start with no robotics,
 * so their rates are unchanged by it.
 * Terraforming factor: food and water multiply by 1.1 after stage I,
 * 1.25 after stage II, 1.5 after stage III. Needs fall by 5 percent per
 * completed stage, so consumption per person is 0.0000000467 units at
 * stage 0, 0.0000000444 units after stage I, 0.0000000420 units after
 * stage II and 0.0000000397 units after stage III. Worlds with no
 * terraforming stages completed read exactly the base rates.
 *
 * Worked play-out, measured in the step 13 focused test:
 * Earth, 8,200,000,180 people, class 5, 100 percent development:
 * food production about 469 units a day, use about 383, net about plus
 * 86 a day, about plus 603 a week, against ITC Earth at about plus 598.
 * Water production about 641 units a day, use about 383, net about plus
 * 258 a day, about plus 1,808 a week, against ITC Earth at about plus
 * 1,807. Mars, 520,018 people, class 3, 0.0256 percent development:
 * food production about 0 a day, use about 0.024 a day, net about minus
 * 0.17 a week, against ITC Mars at about minus 0.17. Luna, 8,310,024
 * people, class 2, 6.7362 percent development: food net about minus
 * 2.6 units a week, water net about minus 2.6, in deficit, needs imports.
 *
 * Medicine consumption per person per day, step 17, 5 Dec 2026, agreed
 * with Callum: stripped to the ITC level, an artificial silly number.
 * ITC Earth uses 38.62 units a week for 9,268,090,419 people, 0.0004167
 * units per 100,000 people per week, which is 0.0000000005953 units per
 * person per day. The base here is 0.0000000006, a starting value,
 * 0.00042 per 100,000 per week, close to ITC. The old rate,
 * 0.0000333333, made Earth use about 273,333 units a day against
 * 7.142 units a day of factory output, which is why Earth fell apart.
 * At the ITC rate Earth uses about 4.43 units a day and its two
 * factories make 7.142 a day, so it is medicine secure, as in ITC.
 * Medicine only bites in a crisis event, and crisis events are not
 * in this step. Medicine production still comes only from a medicine
 * factory, at the ITC starting recipe of 0.5 units of food per unit
 * of medicine, gated on organic materials availability above 0.
 * See getMedicineFactoryProductionPerDay.
 */

export const POPULATION_CONSUMPTION_PER_PERSON_PER_DAY: Record<"food" | "water" | "medicine", number> = {
  food: 0.0000000467,
  water: 0.0000000467,
  medicine: 0.0000000006
};

/**
 * Step 17, 5 Dec 2026, agreed with Callum: medicine need is marginally
 * lower when a colony is developed and marginally higher when it is not.
 * 1.1 at 0 percent development, 1.0 at 50 percent, 0.9 at 100 percent.
 * Marginal, as agreed, not a doubling. It applies to medicine only,
 * food and water keep their own terraforming need factor.
 */
export function getMedicineDevelopmentNeedFactor(developmentPercent: number): number {
  if (!Number.isFinite(developmentPercent)) return 1.1;
  const percent = Math.min(100, Math.max(0, developmentPercent));
  return Math.round((1.1 - 0.2 * (percent / 100)) * 1000) / 1000;
}

/**
 * Step 13, ITC style production bases, per person per day, before
 * habitability, development, robotics and terraforming. Starting values
 * chosen to match ITC play-out, not researched ITC numbers. Food base
 * 0.0000000572, water base 0.0000000782, so water outproduces food.
 */
export const BASE_POPULATION_PRODUCTION_PER_PERSON_PER_DAY: Record<"food" | "water", number> = {
  food: 0.0000000572,
  water: 0.0000000782
};

/**
 * Step 10, Option C, 4 Dec 2026: medicine is a mortality and growth
 * modifier, not a famine essential, as in ITC. A colony short of
 * medicine does not starve: its births fall by 30 percent and its
 * deaths rise by 20 percent, so it grows slower than a colony with
 * medicine, and it does not collapse. With medicine secure, births and
 * deaths run at the normal rates, so growth is significantly faster
 * than without medicine. Both numbers are starting values, to tune,
 * not final rules. They are named constants so Callum can tune them.
 */
export const MEDICINE_SHORT_BIRTH_FACTOR = 0.7;
export const MEDICINE_SHORT_DEATH_FACTOR = 1.2;

/**
 * One essential is secure when a colony holds seven days of stock, or
 * when its daily production covers its daily use. Step 13: at ITC style
 * rates a home world eats hundreds of units a day, not millions, so its
 * stock of thousands of units is many weeks of cover, and the stock test
 * passes on its own. A small colony, whose production is below its use,
 * still needs the stock test.
 */
export function isCommoditySupplySecure(
  location: Location,
  id: "food" | "water" | "medicine"
): boolean {
  const dailyUse = location.consumptionPerDay[id] ?? 0;
  if (dailyUse <= 0) return true;
  const dailyProduction = location.productionPerDay[id] ?? 0;
  return (location.inventory[id] ?? 0) >= dailyUse * 7 || dailyProduction >= dailyUse;
}

/**
 * Hard essentials are food and water only, step 10. They gate survival:
 * a colony short of food or water is in famine, births stop, deaths
 * run at famine rates, and people leave. Medicine is not in this list.
 */
export function isHardEssentialsSecure(location: Location): boolean {
  return isCommoditySupplySecure(location, "food") && isCommoditySupplySecure(location, "water");
}

/** Soft essential is medicine only, step 10. It is a bonus, not a gate. */
export function isMedicineSecure(location: Location): boolean {
  return isCommoditySupplySecure(location, "medicine");
}

/**
 * Consumer goods are available when luxury-1 stock is at or above its
 * target stockpile, step 13, 4 Dec 2026: the ITC rule that having
 * available consumer goods makes a planet more attractive to colonists
 * and current inhabitants. A colony with no target recorded is not
 * secure, it has not set its aim yet. This is a bonus, not a gate: a
 * colony without consumer goods still grows, just slower, and the
 * immigration bonus is separate from the surplus to people loop.
 */
export function isConsumerGoodsSecure(location: Location): boolean {
  const target = location.targetStock["luxury-1"] ?? 0;
  if (target <= 0) return false;
  return (location.inventory["luxury-1"] ?? 0) >= target;
}

export const POPULATION_PRODUCTION_COMMODITIES = ["food", "water"] as const;
export type PopulationProductionCommodity = (typeof POPULATION_PRODUCTION_COMMODITIES)[number];

const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
const round10 = (value: number) => Math.round((value + Number.EPSILON) * 10_000_000_000) / 10_000_000_000;

/**
 * Step 13: habitability fraction from environmental class, 0 to 5.
 * Class 5 is 1.0, class 3 is 0.6, class 2 is 0.4, class 0 is 0.
 * ITC production is population times habitability, and habitability is
 * a fraction, not a multiplier above 1.
 */
export function habitabilityProductionFactor(environmentalClass: number): number {
  if (!Number.isFinite(environmentalClass)) return 0;
  return Math.max(0, Math.min(5, environmentalClass)) / 5;
}

/**
 * Step 13: development factor from development percent, 0 to 100.
 * 100 percent is 1.0, 0 percent is 0. No development means no
 * population production at all, as in ITC. This replaces the old
 * machine factor, 1 plus development / 100, which let a colony at
 * 0 percent development still produce at full base rate.
 */
export function developmentProductionFactor(developmentPercent: number): number {
  if (!Number.isFinite(developmentPercent)) return 0;
  return Math.min(100, Math.max(0, developmentPercent)) / 100;
}

/**
 * Population production per person per day for one location, from its colony
 * environmental class, its development percent and its installed robotics.
 * Step 13, ITC shape: base rate times habitability fraction times
 * development fraction times robotics times terraforming. Food and water
 * have different base rates, so water outproduces food. Rounded to 10
 * places, because the ITC style rates are far below 0.000001 and a
 * 6 place rounding would turn them into 0. A location with no colony
 * produces nothing by this rule. This is the food and water rate;
 * medicine uses the factory rate, through getPopulationProductionPerDay.
 */
export function getPopulationProductionPerPersonPerDay(location: Location): number {
  return getPopulationProductionPerPersonPerDayFor(location, "food");
}

export function getPopulationProductionPerPersonPerDayFor(location: Location, id: PopulationProductionCommodity): number {
  if (!location.colony) return 0;
  return round10(
    BASE_POPULATION_PRODUCTION_PER_PERSON_PER_DAY[id]
      * habitabilityProductionFactor(location.colony.environmentalClass)
      * developmentProductionFactor(location.development?.levelPercent ?? 0)
      * getRoboticsProductionMultiplier(location.development?.installedRoboticsUnits ?? 0)
      * getTerraformingFoodWaterMultiplier(location.colony.terraformingStagesCompleted ?? 0)
  );
}

/** Medicine production per day, in units, from installed medicine factories. Step 9: people make no medicine. The rate is the sum of the effective output per day of the location's medicine capacities, times the terraforming medicine multiplier, 1.5 only at stage III, when local medicine production unlocks, and it is 0 when organic materials availability is 0, because a medicine factory cannot produce without organic material present. At population 1, production stops, as for food and water. */
export function getMedicineFactoryProductionPerDay(location: Location): number {
  if (!location.colony || location.population <= 1) return 0;
  if (!canProduceMedicine(location)) return 0;
  return round6((location.productiveCapacities ?? [])
    .filter((capacity) => capacity.capability === "medicine")
    .reduce((sum, capacity) => sum + Math.max(0,
      capacity.effectiveOutputPerDay.medicine
      ?? capacity.baseOutputPerDay.medicine ?? 0), 0)
    * getTerraformingMedicineMultiplier(location.colony.terraformingStagesCompleted ?? 0));
}

/** Population production per day, in units, for food and water only. Step 9: no medicine from people. Step 13: food and water have different base rates, so each is computed from its own per person rate. */
export function getPopulationProductionPerDay(location: Location): Record<PopulationProductionCommodity, number> {
  const population = Math.max(0, location.population);
  return {
    food: round6(population * getPopulationProductionPerPersonPerDayFor(location, "food")),
    water: round6(population * getPopulationProductionPerPersonPerDayFor(location, "water"))
  };
}

/**
 * Refresh one colony location from its population, using the same rule for
 * every colony. Sets productionPerDay for food and water from population,
 * and for medicine from its medicine factories, and sets
 * consumptionPerPersonPerDay for food, water and medicine. It brings any
 * agriculture or water aggregate capacity in line with the same daily
 * rate, so a capacity record does not silently override the population
 * rule. Medicine capacities keep their factory rate. Other goods, mined
 * and refined, keep their own productionPerDay and capacity records.
 * A location with no colony is untouched.
 */
export function refreshPopulationProduction(location: Location): void {
  if (!location.colony) return;
  // At population 1, production stops until population recovers. A colony
  // dies out to one person, it does not vanish, and the one person left
  // cannot run a living economy alone.
  const rates = location.population <= 1
    ? { food: 0, water: 0 }
    : getPopulationProductionPerDay(location);
  for (const id of POPULATION_PRODUCTION_COMMODITIES) {
    location.productionPerDay[id] = rates[id];
  }
  // Step 9: medicine production per day is the medicine factory rate, not
  // a population rate. A colony with no medicine factory, or with organic
  // materials at 0, records 0 here, so its medicine deficit is visible to
  // the essentials secure check and to the surplus loop.
  location.productionPerDay.medicine = getMedicineFactoryProductionPerDay(location);
  // Needs fall as terraforming stages complete, 5 percent per stage,
  // so a terraformed colony eats and drinks less per person, and needs
  // less medicine per person. With no stages completed the factor is 1
  // and the rates are unchanged. Step 17: medicine also gets the
  // development need factor, 1.1 at 0 percent development down to 0.9
  // at 100 percent, marginal, as agreed. Medicine is rounded to 12
  // places, food and water to 10, so the medicine rate 0.00000000054
  // units survives unchanged when the factors are 1 and 0.9: 10 places
  // would round it to 0.0000000005.
  const consumptionIds = ["food", "water", "medicine"] as const;
  for (const id of consumptionIds) {
    const needFactor = getTerraformingNeedFactor(location.colony.terraformingStagesCompleted ?? 0)
      * (id === "medicine" ? getMedicineDevelopmentNeedFactor(location.development?.levelPercent ?? 0) : 1);
    // Step 17: medicine is rounded to 12 places, food and water to 10,
    // so the medicine rate 0.00000000054 units survives unchanged when
    // the factors are 1 and 0.9: 10 places would round it to 0.0000000005.
    // Food and water keep their 10 place rounding, so the step 13 rates,
    // food 0.0000000444 after stage I, read exactly as before.
    const roundFor = (value: number) => id === "medicine"
      ? Math.round((value + Number.EPSILON) * 1_000_000_000_000) / 1_000_000_000_000
      : Math.round((value + Number.EPSILON) * 10_000_000_000) / 10_000_000_000;
    location.consumptionPerPersonPerDay = {
      ...location.consumptionPerPersonPerDay,
      [id]: roundFor(POPULATION_CONSUMPTION_PER_PERSON_PER_DAY[id] * needFactor)
    };
    location.colony.consumptionPerPersonPerDay = {
      ...location.colony.consumptionPerPersonPerDay,
      [id]: roundFor(POPULATION_CONSUMPTION_PER_PERSON_PER_DAY[id] * needFactor)
    };
  }
  // Agriculture and water capacities follow the population rate, as
  // before. Medicine capacities do not: their rate is the factory rate,
  // set in the seed or by a subsidised factory, and it must not be
  // overwritten by the population rule.
  for (const capacity of location.productiveCapacities ?? []) {
    if (capacity.capability !== "agriculture" && capacity.capability !== "water") continue;
    for (const id of POPULATION_PRODUCTION_COMMODITIES) {
      if (capacity.baseOutputPerDay[id] === undefined && capacity.effectiveOutputPerDay[id] === undefined) continue;
      capacity.baseOutputPerDay[id] = rates[id];
      capacity.effectiveOutputPerDay[id] = rates[id];
    }
  }
}

/**
 * A home world location, by flag, never by name. The flag is set in the seed
 * for Earth, and a generated Earthlike home sets the same flag. Economy rules
 * never read a planet name here. Step 18: Infrastructure is binned, so a
 * home world has no Infrastructure number, only Population, Development,
 * Machinery and Habitability, like ITC.
 */
export function isHomeWorldLocation(location: Location): boolean {
  return location.homeWorld === true;
}

/**
 * The home world colony state for one population, shared by a Sol Earth and
 * by a generated Earthlike home. Same type, same cap, same production and
 * population rules, only the name, population and deposits differ, and those
 * come from the caller. Step 18: there is no Infrastructure capacity any
 * more. The planetary ceiling, 12,500,000,000 for a Planet size 5, is
 * the binding cap at the start, and the population has room to grow.
 */
export function makeHomeWorldColony(populationPersons: number, originLocationId: string): Location["colony"] {
  const population = Math.max(0, Math.floor(populationPersons));
  return {
    environmentalClass: 5,
    reservePolicyMonths: 4,
    contractWorkers: 0,
    contractTermMonths: 18,
    originLocationId,
    lastStrategicReviewHours: 0,
    expansionCooldownUntilHours: 0,
    populationGroups: {
      residents: population,
      contractWorkers: 0,
      rotationalWorkers: 0,
      dependants: 0,
      visitors: 0,
      birthRemainder: 0,
      deathRemainder: 0,
      immigrationRemainder: 0,
      emigrationRemainder: 0
    },
    indicators: {
      populationAndCivic: 80,
      productionReliability: 80,
      essentialSupplySecurity: 90,
      resilienceAndLogistics: 70,
      administrationAndResearch: 85,
      updatedAtHours: 0
    },
    naturalBirthsPerThousandAnnual: 8,
    naturalDeathsPerThousandAnnual: 6,
    immigrationPerThousandAnnual: 2,
    emigrationPerThousandAnnual: 1,
    lastPopulationUpdateHours: 0,
    consumptionPerPersonPerDay: { ...POPULATION_CONSUMPTION_PER_PERSON_PER_DAY }
  };
}

/** Development state for a home world: 100 percent, machinery at its cap, no robotics yet. */
export function makeHomeWorldDevelopment(): NonNullable<Location["development"]> {
  return { levelPercent: 100, installedMachineryT: 4000, installedRoboticsUnits: 0 };
}
