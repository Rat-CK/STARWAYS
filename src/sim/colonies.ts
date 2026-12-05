import type { ColonyIndicators, Location, PopulationGroups } from "./types";
import { getPopulationCap } from "./populationSupport";
import { getEffectivePlanetaryCeiling } from "./resourceGeneration";
import { getOvercrowdingDemandFactor } from "./surplusPeople";
import {
  isConsumerGoodsSecure,
  isHardEssentialsSecure,
  isMedicineSecure,
  MEDICINE_SHORT_BIRTH_FACTOR,
  MEDICINE_SHORT_DEATH_FACTOR
} from "./populationProduction";
import { DEFAULT_COLONY_INDICATOR_POLICY, type ColonyIndicatorPolicy } from "./indicatorPolicy";

const clamp = (value: number, minimum = 0, maximum = 100) =>
  Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : 0));
const round3 = (value: number) => Math.round(value * 1000) / 1000;
// Step 13, 4 Dec 2026: immigration runs 1.5 times faster when consumer
// goods are available, the ITC rule that consumer goods make a planet
// more attractive to colonists and current inhabitants. A starting value,
// not a final rule. The trade off is real: installing robotics drains
// luxury-1 stock, which can turn this bonus off until the factory refills it.
const CONSUMER_GOODS_IMMIGRATION_FACTOR = 1.5;
// Step 13, 4 Dec 2026: demand inside the overcrowding margin is scaled
// to 6 places, the same precision as refreshPopulationDemand. At ITC
// rates a day of food is about 0.000007 units, and 3 place rounding
// erases the 20 percent overcrowding rise to 0.
const round6 = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

function totalPopulation(groups: PopulationGroups): number {
  return Math.max(0, groups.residents + groups.contractWorkers + groups.rotationalWorkers + groups.dependants + groups.visitors);
}

function safeRatio(numerator: number, denominator: number): number {
  return denominator > 0 ? Math.max(0, numerator / denominator) : 1;
}

export function calculateColonyIndicators(
  location: Location,
  simHours: number,
  policy: ColonyIndicatorPolicy = DEFAULT_COLONY_INDICATOR_POLICY
): ColonyIndicators {
  const colony = location.colony;
  if (!colony) {
    return {
      populationAndCivic: 0,
      productionReliability: 0,
      essentialSupplySecurity: 0,
      resilienceAndLogistics: 0,
      administrationAndResearch: 0,
      updatedAtHours: simHours
    };
  }

  const groups = colony.populationGroups ?? {
    residents: Math.max(0, location.population - colony.contractWorkers),
    contractWorkers: colony.contractWorkers,
    rotationalWorkers: 0,
    dependants: 0,
    visitors: 0
  };
  const people = totalPopulation(groups);
  // Step 18: Infrastructure is binned. Population and civic scale are
  // evaluated against the population cap, the smallest of the planetary
  // ceiling and the supportable population from food and water, not a
  // universal population tier and not housing, life support or services,
  // which are binned. This function has no world profile to hand, so the
  // cap here is the supportable population alone.
  const effectiveCapacity = Math.max(1, getPopulationCap(location));
  const populationCapability = clamp(safeRatio(people, effectiveCapacity) * 100);
  const occupancy = safeRatio(people, effectiveCapacity);
  const populationCapHeadroom = occupancy <= 1 ? 100 : clamp(100 - (occupancy - 1) * policy.indicatorWeights.overCapacityPenalty);
  // Indicators evaluate aggregate installed capability, not legacy facility counts.
  const productiveCapacities = location.productiveCapacities ?? [];
  const requiredWorkforce = productiveCapacities.reduce(
    (sum, capacity) => sum + Math.max(0, capacity.workforceRequired), 0
  );
  const workforceAvailable = groups.contractWorkers + groups.rotationalWorkers;
  const workforceCoverage = requiredWorkforce > 0
    ? clamp(safeRatio(workforceAvailable, requiredWorkforce) * 100)
    : 100;
  const populationAndCivic = clamp(
    populationCapability * policy.indicatorWeights.populationCapability
      + populationCapHeadroom * policy.indicatorWeights.populationCapHeadroom
      + workforceCoverage * policy.indicatorWeights.workforceCoverage
  );

  const ratedOutput = productiveCapacities.reduce(
    (sum, capacity) => sum + Object.values(capacity.baseOutputPerDay)
      .reduce((subtotal, rate) => subtotal + Math.max(0, rate ?? 0), 0),
    0
  );
  const effectiveOutput = productiveCapacities.reduce(
    (sum, capacity) => sum + Object.values(capacity.effectiveOutputPerDay)
      .reduce((subtotal, rate) => subtotal + Math.max(0, rate ?? 0), 0),
    0
  );
  const capacityPerformance = ratedOutput > 0
    ? clamp(effectiveOutput / ratedOutput * 100)
    : productiveCapacities.some((capacity) => capacity.capability === "research") ? 100 : 0;
  const functioningShare = productiveCapacities.length > 0
    ? productiveCapacities.filter((capacity) =>
      Object.values(capacity.effectiveOutputPerDay).some((rate) => (rate ?? 0) > 0)
      || capacity.capability === "research"
    ).length / productiveCapacities.length * 100
    : 0;
  const productionReliability = clamp(
    capacityPerformance * policy.indicatorWeights.capacityPerformance
      + functioningShare * policy.indicatorWeights.functioningShare
  );

  const essentials = ["food", "water", "medicine"] as const;
  const essentialCoverage = essentials.map((id) => {
    const use = location.consumptionPerDay[id] ?? 0;
    const target = location.targetStock[id] ?? 0;
    const stock = location.inventory[id] ?? 0;
    const daysOfStock = use > 0 ? stock / use : policy.indicatorWeights.noConsumptionReserveDays;
    const targetDays = use > 0 ? target / use : policy.indicatorWeights.noConsumptionReserveDays;
    return targetDays > 0 ? clamp(daysOfStock / targetDays * 100) : 100;
  });
  const essentialSupplySecurity = Math.min(...essentialCoverage);
  const essentialResilience = essentialSupplySecurity;
  const depositYears = location.deposits
    .filter((deposit) => deposit.remainingReserveT > 0 && deposit.baseAnnualExtractionT > 0)
    .map((deposit) => deposit.remainingReserveT / deposit.baseAnnualExtractionT);
  const resourceLongevity = depositYears.length ? clamp(Math.min(...depositYears) / policy.indicatorWeights.depositRunwayTargetYears * 100) : 100;
  const logisticsResilience = productiveCapacities.length > 0
    ? clamp((essentialResilience * policy.indicatorWeights.essentialResilience)
      + (resourceLongevity * policy.indicatorWeights.resourceLongevity))
    : essentialResilience;
  const resilienceAndLogistics = logisticsResilience;

  const projectExecutionScores = (location.productiveCapacityProjects ?? [])
    .filter((project) => project.status !== "cancelled")
    .map((project) => {
      if (project.status === "commissioned") return policy.projectExecutionScores.commissioned;
      if (project.status === "ready-to-commission") return policy.projectExecutionScores.readyToCommission;
      if (project.status === "materials-ready") return policy.projectExecutionScores.materialsReady;
      if (project.status === "planning") return policy.projectExecutionScores.planning;
      const progress = project.constructionWorkerDaysRequired > 0
        ? clamp(project.constructionWorkerDaysCompleted / project.constructionWorkerDaysRequired * 100)
        : 0;
      return policy.projectExecutionScores.constructingBase
        + progress * policy.projectExecutionScores.constructingProgressWeight;
    });
  const projectExecution = projectExecutionScores.length > 0
    ? projectExecutionScores.reduce((sum, score) => sum + score, 0) / projectExecutionScores.length
    : 0;
  const researchCapability = productiveCapacities.some((capacity) => capacity.capability === "research");
  // Institutional maturity is assessed from observable research and project delivery,
  // never a level value that this indicator helps qualify.
  const administrationAndResearch = clamp(
    projectExecution * policy.indicatorWeights.projectExecution
      + (researchCapability ? policy.indicatorWeights.researchCapabilityPoints : 0)
  );

  return {
    populationAndCivic: round3(populationAndCivic),
    productionReliability: round3(productionReliability),
    essentialSupplySecurity: round3(essentialSupplySecurity),
    resilienceAndLogistics: round3(resilienceAndLogistics),
    administrationAndResearch: round3(administrationAndResearch),
    updatedAtHours: simHours
  };
}

/** Development percent for a location, 0 when no development state is recorded. */
export function getDevelopmentPercent(location: Location): number {
  const percent = location.development ? location.development.levelPercent : 0;
  if (!Number.isFinite(percent)) return 0;
  return Math.min(100, Math.max(0, percent));
}

/**
 * Birth factor from development percent, smooth, no level steps.
 * Step 19, 5 Dec 2026: the old factor was 0.02 at 0 percent to 0.85
 * at 100 percent, 0.02 plus 0.83 times percent over 100. Multiplied
 * by the old class factor, 0.18 for a Moon at class 2, it gave Luna
 * a maximum birth rate of 1.224 per thousand a year, against 6 deaths
 * per thousand, so a Moon could never grow naturally at any
 * development. The new factor is a modest modifier, 0.75 at 0 percent
 * to 1.0 at 100 percent. Formula: 0.75 plus 0.25 times percent over
 * 100. Development still helps births, it no longer nearly stops them.
 */
export function developmentBirthFactor(levelPercent: number): number {
  const percent = Number.isFinite(levelPercent) ? Math.min(100, Math.max(0, levelPercent)) : 0;
  return Math.round((0.75 + 0.25 * (percent / 100)) * 1000) / 1000;
}

/**
 * Birth factor from environmental class, smooth, no level steps.
 * Step 19, 5 Dec 2026: the old class factor was 0 for class 0 and 1,
 * 0.18 for class 2, 0.55 for class 3, 0.8 for class 4 and 1 for class
 * 5. A class 2 world lost 82 percent of its births to habitability
 * alone, before development took its share. The new factor is a
 * modest modifier, 0.7 at class 0 to 1.0 at class 5. Formula: 0.7 plus
 * 0.3 times class over 5. Habitability still matters, it no longer
 * nearly stops births. Class does not gate births at all any more:
 * a colony that exists, with food and water secure, has births and
 * deaths at any class, including asteroids.
 */
export function habitabilityBirthFactor(environmentalClass: number): number {
  const value = Number.isFinite(environmentalClass) ? Math.min(5, Math.max(0, environmentalClass)) : 0;
  return Math.round((0.7 + 0.3 * (value / 5)) * 1000) / 1000;
}

export function refreshPopulationDemand(location: Location): void {
  const rates = location.consumptionPerPersonPerDay
    ?? location.colony?.consumptionPerPersonPerDay;
  if (!rates) return;
  const population = Number.isFinite(location.population) ? Math.max(0, location.population) : 0;
  for (const [id, rate] of Object.entries(rates)) {
    if (rate === undefined) continue;
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error(`Population consumption rate for ${id} must be finite and non-negative.`);
    }
    location.consumptionPerDay[id as keyof typeof location.consumptionPerDay] =
      Math.round(population * rate * 1_000_000) / 1_000_000;
  }
}

/**
 * Apply the overcrowding demand rise to one location, in place. Inside
 * the 10 percent overcrowding margin, demand per person rises by 20
 * percent for food, water and medicine. Consumption is always reset to
 * the per person rate before this is applied, by refreshPopulationDemand
 * or by the daily review, so the factor never stacks on itself.
 */
export function applyOvercrowdingDemand(location: Location, planetaryCeiling?: number): void {
  const factor = getOvercrowdingDemandFactor(location, planetaryCeiling);
  if (factor <= 1) return;
  for (const id of ["food", "water", "medicine"] as const) {
    const use = location.consumptionPerDay[id] ?? 0;
    if (use > 0) location.consumptionPerDay[id] = round6(use * factor);
  }
}

export function updateColonyPopulation(
  location: Location,
  simHours: number,
  planetaryCeiling?: number
): string[] {
  const colony = location.colony;
  if (!colony) return [];
  const groups = colony.populationGroups ?? {
    residents: Math.max(0, location.population - colony.contractWorkers),
    contractWorkers: colony.contractWorkers,
    rotationalWorkers: 0,
    dependants: 0,
    visitors: 0,
    birthRemainder: 0,
    deathRemainder: 0,
    immigrationRemainder: 0,
    emigrationRemainder: 0
  };
  colony.populationGroups = groups;
  const events: string[] = [];
  const elapsedDays = Math.max(0, (simHours - (colony.lastPopulationUpdateHours ?? simHours - 24)) / 24);
  if (elapsedDays <= 0) return events;
  const people = totalPopulation(groups);
  const residentsAndDependants = groups.residents + groups.dependants;
  const worldClass = colony.environmentalClass;
  const classBirthFactor = habitabilityBirthFactor(worldClass);
  const developmentFactor = developmentBirthFactor(getDevelopmentPercent(location));
  const effectiveCapacity = Math.max(0, getPopulationCap(location, getEffectivePlanetaryCeiling(planetaryCeiling, location)));
  // Step 10, Option C, 4 Dec 2026: essentials are split into two
  // tiers. Hard essentials are food and water only, and they gate
  // survival: a colony short of food or water is in famine. Medicine
  // is a soft essential, a mortality and growth modifier, not a famine
  // trigger. A colony short of medicine does not stop births entirely
  // and does not get famine deaths: its births fall by 30 percent and
  // its deaths rise by 20 percent, so it grows slower than a colony
  // with medicine, and a colony with medicine grows significantly
  // faster, as in ITC. The two modifiers are named constants in
  // populationProduction.ts, starting values to tune.
  const essentialsSecure = isHardEssentialsSecure(location);
  const medicineSecure = isMedicineSecure(location);
  const birthsAllowed = people < effectiveCapacity && essentialsSecure;
  // Step 19, 5 Dec 2026: the birth threshold is scrapped, agreed
  // with Callum, let people grow and die freely everywhere. Births
  // and deaths run at any population, for any colony that exists, at
  // any environmental class, including asteroids, as long as food and
  // water are secure. There is no lower of 10,000 people and 2 percent
  // of cap any more, and no high class eligibility gate. Below the old
  // threshold a colony was transport driven only, with no natural
  // births and no natural deaths while essentials were secure, which
  // is why Luna sat at 120 people for a year. A medicine shortage
  // still slows growth, through the medicine modifier on births and
  // deaths, and famine still applies when food or water are not
  // secure. The 0-cap exception needs no new code: a world with a
  // permanent ceiling of 0, asteroid class 0 to 1, gas giant surface
  // and asteroid ring, has a population cap of 0, so births are not
  // allowed, the colony is overcrowded, deaths double and emigration
  // quadruples, and no permanent population grows there. Rotational
  // workers are a separate idea, not in this step.
  const naturalGrowthActive = essentialsSecure;
  const birthRate = naturalGrowthActive && birthsAllowed
    ? (colony.naturalBirthsPerThousandAnnual ?? 8) * classBirthFactor * developmentFactor
      * (medicineSecure ? 1 : MEDICINE_SHORT_BIRTH_FACTOR) : 0;
  const baseDeathRate = colony.naturalDeathsPerThousandAnnual ?? 6;
  // Step 10: the famine multiplier, 2.5, applies only when the hard
  // essentials, food and water, are not secure. A medicine shortage
  // raises deaths by 20 percent instead, it never triggers famine
  // deaths on its own. Step 19: with the threshold gone, natural
  // deaths run whenever food and water are secure, at any population,
  // and famine deaths run whenever they are not.
  const deathRate = naturalGrowthActive
    ? baseDeathRate * (essentialsSecure ? 1 : 2.5)
      * (medicineSecure ? 1 : MEDICINE_SHORT_DEATH_FACTOR)
    : essentialsSecure ? baseDeathRate : baseDeathRate * 2.5;
  const immigrationRate = essentialsSecure
    ? (colony.immigrationPerThousandAnnual ?? 2)
      * (isConsumerGoodsSecure(location) ? CONSUMER_GOODS_IMMIGRATION_FACTOR : 1)
    : 0;
  const capacityAvailable = Math.max(0, effectiveCapacity - people);
  // Overcrowding, agreed 4 Dec 2026: inside the 10 percent margin over
  // the cap, births fall to zero, deaths double, and emigration
  // quadruples. Births are already zero above the cap, because
  // birthsAllowed needs people below the cap. Deaths double on top of
  // the famine multiplier when both apply. Emigration quadruples when
  // essentials are secure; when they are not secure it is already eight
  // times the base rate, which is the stronger pressure.
  const overcrowded = people > effectiveCapacity;
  const adjustedDeathRate = overcrowded ? deathRate * 2 : deathRate;
  const emigrationRate = !essentialsSecure
    ? (colony.emigrationPerThousandAnnual ?? 1) * 8
    : overcrowded
      ? (colony.emigrationPerThousandAnnual ?? 1) * 4
      : colony.emigrationPerThousandAnnual ?? 1;

  const addWhole = (rate: number, population: number, remainderKey: keyof PopulationGroups): number => {
    const field = groups[remainderKey];
    const remainder = typeof field === "number" ? field : 0;
    const expected = population * rate / 1000 / 365 * elapsedDays + remainder;
    const whole = Math.max(0, Math.floor(expected));
    groups[remainderKey] = round3(expected - whole);
    return whole;
  };

  const births = addWhole(birthRate, residentsAndDependants, "birthRemainder");
  const deaths = Math.min(people, addWhole(adjustedDeathRate, people, "deathRemainder"));
  const immigration = Math.min(
    capacityAvailable,
    addWhole(immigrationRate, people, "immigrationRemainder")
  );
  const emigration = Math.min(
    Math.max(0, people + births + immigration - deaths),
    addWhole(emigrationRate, people, "emigrationRemainder")
  );

  groups.dependants = Math.max(0, groups.dependants + births);
  // Deaths and emigration are removed from the resident/dependant population
  // first; hired contract labour remains a distinct physical group.
  // A colony dies out to one person, never to zero. It stays at 1 until
  // population recovers by births if essentials are secure, or by transport
  // if they are not. Outflow is trimmed, emigration first, then deaths, so
  // at least one person remains.
  let deathsFinal = deaths;
  let emigrationFinal = emigration;
  const populationAfterFlow = people + births + immigration - deathsFinal - emigrationFinal;
  if (populationAfterFlow < 1) {
    const shortfall = 1 - populationAfterFlow;
    const emigrationTrim = Math.min(emigrationFinal, shortfall);
    emigrationFinal -= emigrationTrim;
    const deathsTrim = Math.min(deathsFinal, shortfall - emigrationTrim);
    deathsFinal -= deathsTrim;
  }
  let outflow = deathsFinal + emigrationFinal;
  const removeDependants = Math.min(groups.dependants, outflow);
  groups.dependants -= removeDependants;
  outflow -= removeDependants;
  const removeResidents = Math.min(groups.residents, outflow);
  groups.residents -= removeResidents;
  groups.residents += immigration;
  location.population = totalPopulation(groups);
  colony.contractWorkers = groups.contractWorkers;
  colony.lastPopulationUpdateHours = simHours;

  if (births) events.push(`${location.name}: ${births} births recorded.`);
  if (immigration) events.push(`${location.name}: ${immigration} residents immigrated.`);
  if (deaths) events.push(`${location.name}: ${deaths} deaths recorded.`);
  if (emigration) events.push(`${location.name}: ${emigration} residents emigrated.`);
  return events;
}
