import type { ColonyIndicators, Location, PopulationGroups } from "./types";

const clamp = (value: number, minimum = 0, maximum = 100) =>
  Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : 0));
const round3 = (value: number) => Math.round(value * 1000) / 1000;

export interface ColonyIndicatorReport {
  indicators: ColonyIndicators;
  minimumIndicator: number;
  averageIndicator: number;
  nextCdlReadiness: number;
  nextCdlEligible: boolean;
  unmetRequirements: string[];
}

// Provisional minimum-indicator and workforce gates. Population is assessed
// relative to the settlement's own support capacity below; never use universal
// headcount thresholds, which would make specialised small colonies unviable.
const CDL_REQUIREMENTS: Record<number, { minimum: number; workforce: number }> = {
  1: { minimum: 15, workforce: 0.25 },
  2: { minimum: 30, workforce: 0.4 },
  3: { minimum: 45, workforce: 0.55 },
  4: { minimum: 60, workforce: 0.65 },
  5: { minimum: 75, workforce: 0.75 }
};

function totalPopulation(groups: PopulationGroups): number {
  return Math.max(0, groups.residents + groups.contractWorkers + groups.rotationalWorkers + groups.dependants + groups.visitors);
}

function safeRatio(numerator: number, denominator: number): number {
  return denominator > 0 ? Math.max(0, numerator / denominator) : 1;
}

export function calculateColonyIndicators(location: Location, simHours: number): ColonyIndicators {
  const colony = location.colony;
  if (!colony) {
    return {
      populationAndCivic: 0,
      productionReliability: 0,
      economicSurplus: 0,
      financialHealth: 0,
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
  const capacities = colony.capacities ?? {
    housingPersons: Math.max(1, people),
    lifeSupportPersons: Math.max(1, people),
    servicesPersons: Math.max(1, people),
    employmentSlots: Math.max(1, colony.contractWorkers)
  };
  const effectiveCapacity = Math.max(1, Math.min(
    capacities.housingPersons,
    capacities.lifeSupportPersons,
    capacities.servicesPersons
  ));
  // Population and civic scale are evaluated against this settlement's
  // own housing/life-support/service envelope, not a universal population tier.
  const populationCapability = clamp(safeRatio(people, effectiveCapacity) * 100);
  const occupancy = safeRatio(people, effectiveCapacity);
  const housingCapability = occupancy <= 1 ? 100 : clamp(100 - (occupancy - 1) * 150);
  // CDL evaluates aggregate installed capability, not legacy facility counts.
  const productiveCapacities = location.productiveCapacities ?? [];
  const requiredWorkforce = productiveCapacities.reduce(
    (sum, capacity) => sum + Math.max(0, capacity.workforceRequired), 0
  );
  const workforceAvailable = groups.contractWorkers + groups.rotationalWorkers;
  const workforceCoverage = requiredWorkforce > 0
    ? clamp(safeRatio(workforceAvailable, requiredWorkforce) * 100)
    : 100;
  const populationAndCivic = clamp(
    populationCapability * 0.35 + housingCapability * 0.25 + workforceCoverage * 0.4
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
  const powerCoverage = location.energy && location.energy.consumptionMwhPerWeek > 0
    ? clamp(location.energy.generationMwhPerWeek / location.energy.consumptionMwhPerWeek * 100)
    : 100;
  const productionReliability = clamp(
    capacityPerformance * 0.65 + functioningShare * 0.15 + powerCoverage * 0.2
  );

  const finance = colony.finances;
  const netAnnualSurplus = finance.expectedAnnualRevenue - finance.annualOperatingCosts;
  const surplusMargin = finance.annualOperatingCosts > 0
    ? netAnnualSurplus / finance.annualOperatingCosts
    : netAnnualSurplus > 0 ? 1 : 0;
  const economicSurplus = clamp(50 + surplusMargin * 50);

  const runwayYears = finance.annualOperatingCosts > 0
    ? finance.operatingFunds / finance.annualOperatingCosts
    : 2;
  const committedShare = finance.operatingFunds + finance.committedFunds + finance.availableCapital > 0
    ? finance.availableCapital / (finance.operatingFunds + finance.committedFunds + finance.availableCapital)
    : 0;
  const financialHealth = clamp(runwayYears / 2 * 70 + committedShare * 30);

  const essentials = ["food", "water", "medicine"] as const;
  const essentialCoverage = essentials.map((id) => {
    const use = location.consumptionPerDay[id] ?? 0;
    const target = location.targetStock[id] ?? 0;
    const stock = location.inventory[id] ?? 0;
    const daysOfStock = use > 0 ? stock / use : 365;
    const targetDays = use > 0 ? target / use : 365;
    return targetDays > 0 ? clamp(daysOfStock / targetDays * 100) : 100;
  });
  const essentialResilience = Math.min(...essentialCoverage);
  const depositYears = location.deposits
    .filter((deposit) => deposit.remainingReserveT > 0 && deposit.baseAnnualExtractionT > 0)
    .map((deposit) => deposit.remainingReserveT / deposit.baseAnnualExtractionT);
  const resourceLongevity = depositYears.length ? clamp(Math.min(...depositYears) / 5 * 100) : 100;
  const logisticsResilience = productiveCapacities.length > 0
    ? clamp((essentialResilience * 0.65) + (resourceLongevity * 0.35))
    : essentialResilience;
  const resilienceAndLogistics = logisticsResilience;

  const projectExecutionScores = (location.productiveCapacityProjects ?? [])
    .filter((project) => project.status !== "cancelled")
    .map((project) => {
      if (project.status === "commissioned") return 100;
      if (project.status === "ready-to-commission") return 90;
      if (project.status === "materials-ready") return 45;
      if (project.status === "funded") return 25;
      if (project.status === "planning") return 10;
      const progress = project.constructionWorkerDaysRequired > 0
        ? clamp(project.constructionWorkerDaysCompleted / project.constructionWorkerDaysRequired * 100)
        : 0;
      return 40 + progress * 0.5;
    });
  const projectExecution = projectExecutionScores.length > 0
    ? projectExecutionScores.reduce((sum, score) => sum + score, 0) / projectExecutionScores.length
    : 0;
  const researchCapability = productiveCapacities.some((capacity) => capacity.capability === "research");
  // Institutional maturity is assessed from observable research and project delivery,
  // never the current CDL value that this indicator helps qualify.
  const administrationAndResearch = clamp(
    (colony.foundingGrantReceived ? 10 : 0)
      + projectExecution * 0.55
      + (researchCapability ? 35 : 0)
  );

  return {
    populationAndCivic: round3(populationAndCivic),
    productionReliability: round3(productionReliability),
    economicSurplus: round3(economicSurplus),
    financialHealth: round3(financialHealth),
    resilienceAndLogistics: round3(resilienceAndLogistics),
    administrationAndResearch: round3(administrationAndResearch),
    updatedAtHours: simHours
  };
}

/**
 * CDL is a set of minimum capability gates, not an additive score. Population
 * and workforce thresholds are contextual early-Alpha baselines; no single
 * strong indicator can compensate for an essential system being inadequate.
 */
export function evaluateColonyCdl(location: Location, indicators: ColonyIndicators): ColonyIndicatorReport {
  const colony = location.colony;
  if (!colony) {
    return {
      indicators, minimumIndicator: 0, averageIndicator: 0,
      nextCdlReadiness: 0, nextCdlEligible: false,
      unmetRequirements: ["No colony administration exists at this location."]
    };
  }
  const values = [
    indicators.populationAndCivic,
    indicators.productionReliability,
    indicators.economicSurplus,
    indicators.financialHealth,
    indicators.resilienceAndLogistics,
    indicators.administrationAndResearch
  ];
  const minimumIndicator = Math.min(...values);
  const averageIndicator = values.reduce((sum, value) => sum + value, 0) / values.length;
  const nextCdl = Math.min(5, colony.cdl + 1);
  const requirement = CDL_REQUIREMENTS[nextCdl];
  if (!requirement) {
    return {
      indicators, minimumIndicator, averageIndicator,
      nextCdlReadiness: 100, nextCdlEligible: false,
      unmetRequirements: ["The settlement is already at CDL 5."]
    };
  }

  const unmetRequirements: string[] = [];
  if (minimumIndicator < requirement.minimum) unmetRequirements.push(`All six indicators must reach at least ${requirement.minimum}; weakest is ${minimumIndicator.toFixed(1)}.`);
  const groups = colony.populationGroups ?? {
    residents: Math.max(0, location.population - colony.contractWorkers),
    contractWorkers: colony.contractWorkers,
    rotationalWorkers: 0, dependants: 0, visitors: 0
  };
  // No absolute population gate: the six indicators already assess civic
  // capability relative to the settlement's configured scale and services.
  const requiredWorkforce = (location.productiveCapacities ?? []).reduce(
    (sum, capacity) => sum + Math.max(0, capacity.workforceRequired), 0
  );
  const workforceAvailable = groups.contractWorkers + groups.rotationalWorkers;
  const workerCoverage = requiredWorkforce > 0 ? safeRatio(workforceAvailable, requiredWorkforce) : 1;
  if (workerCoverage < requirement.workforce) {
    unmetRequirements.push(`Available workforce must cover at least ${Math.round(requirement.workforce * 100)}% of installed productive-capacity requirements.`);
  }
  const nextCdlReadiness = clamp(Math.min(
    minimumIndicator / requirement.minimum * 100,
    workerCoverage / requirement.workforce * 100
  ));
  return {
    indicators,
    minimumIndicator: round3(minimumIndicator),
    averageIndicator: round3(averageIndicator),
    nextCdlReadiness: round3(nextCdlReadiness),
    nextCdlEligible: unmetRequirements.length === 0,
    unmetRequirements
  };
}

/**
 * Recalculate only explicitly configured per-person demand rates. Commodities
 * without a configured rate retain their authored daily demand until a rate
 * is agreed; this avoids inventing medicine or consumer-goods consumption.
 */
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

export function updateColonyPopulation(location: Location, simHours: number): string[] {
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
  const classBirthFactor = worldClass <= 1 ? 0 : worldClass === 2 ? 0.18 : worldClass === 3 ? 0.55 : worldClass === 4 ? 0.8 : 1;
  const cdlBirthFactor = colony.cdl <= 1 ? 0.02 : colony.cdl === 2 ? 0.25 : colony.cdl === 3 ? 0.6 : 0.85;
  const effectiveCapacity = Math.min(
    colony.capacities?.housingPersons ?? Infinity,
    colony.capacities?.lifeSupportPersons ?? Infinity,
    colony.capacities?.servicesPersons ?? Infinity
  );
  const essentialsSecure = (["food", "water", "medicine"] as const).every((id) => {
    const dailyUse = location.consumptionPerDay[id] ?? 0;
    return dailyUse <= 0 || (location.inventory[id] ?? 0) >= dailyUse * 7;
  });
  const birthsAllowed = people < effectiveCapacity && essentialsSecure;
  const birthRate = birthsAllowed ? (colony.naturalBirthsPerThousandAnnual ?? 8) * classBirthFactor * cdlBirthFactor : 0;
  const deathRate = (colony.naturalDeathsPerThousandAnnual ?? 6) * (essentialsSecure ? 1 : 2.5);
  const immigrationRate = colony.cdl >= 2 && essentialsSecure
    ? colony.immigrationPerThousandAnnual ?? 2
    : 0;
  const capacityAvailable = Math.max(0, effectiveCapacity - people);
  const emigrationRate = !essentialsSecure || colony.finances.operatingFunds <= 0
    ? (colony.emigrationPerThousandAnnual ?? 1) * 8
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
  const deaths = Math.min(people, addWhole(deathRate, people, "deathRemainder"));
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
  let outflow = deaths + emigration;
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
