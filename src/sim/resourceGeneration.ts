import type { CommodityId, Location, ResourceDeposit } from "./types";

/**
 * Resource generation, rebuild step 5, 4 Dec 2026.
 *
 * Production is population, habitability, development, robotics,
 * and deposits, not flat rates. Step 18: Infrastructure is binned,
 * it is no longer a production input. Food, water and medicine
 * use the step 4 population formula, 0.001 x Infra 1.05 x Habit class / 2
 * x Machine 1 plus development / 100, giving Earth 0.00525 units per person
 * per day, Luna about 0.00112 units at 7 percent development. That formula is
 * not changed here, except that robotics is now a low multiplier on it.
 *
 * Deposits are scaled by body size, not by a fixed game balance number.
 * Reserve scales with surface area, radius squared. Extraction rate is
 * the balance, not reserve size. A large reserve does not mean fast supply.
 */

const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

/**
 * Difficulty factor for extraction. Moderate is the reference, factor 1.0,
 * so the old allowance test, which used a moderate Luna deposit, is
 * unchanged. Low ground is easier, high and extreme ground is slower.
 */
export const DIFFICULTY_EXTRACTION_FACTOR: Record<ResourceDeposit["extractionDifficulty"], number> = {
  low: 1.15,
  moderate: 1.0,
  high: 0.85,
  extreme: 0.6
};

export function getDifficultyExtractionFactor(difficulty: ResourceDeposit["extractionDifficulty"]): number {
  return DIFFICULTY_EXTRACTION_FACTOR[difficulty] ?? 1;
}

/**
 * Reserve for one body, from a base reserve at a reference radius.
 * Reserve scales with surface area, radius squared, not with radius.
 * Example: Luna radius 1737 km is the moon reference. Earth radius
 * 6371 km gives a factor of (6371 / 1737) squared, about 13.46, so an
 * Earth deposit holds about 13.46 times the Luna base reserve for the
 * same commodity. Asteroids use their own reference radius, 20 km,
 * because a 20 km rock is not a scaled down planet, it is a small body
 * whose whole deposit is the body itself.
 */
export function scaleDepositReserve(baseReserveT: number, radiusKm: number, referenceRadiusKm: number): number {
  if (!Number.isFinite(baseReserveT) || baseReserveT < 0) throw new Error("Deposit base reserve must be finite and non-negative.");
  if (!Number.isFinite(radiusKm) || radiusKm <= 0) throw new Error("Body radius must be finite and positive.");
  if (!Number.isFinite(referenceRadiusKm) || referenceRadiusKm <= 0) throw new Error("Deposit reference radius must be finite and positive.");
  return Math.round(baseReserveT * (radiusKm / referenceRadiusKm) ** 2);
}

/** Reference radius, in km, for each body archetype, for deposit scaling. */
export const DEPOSIT_REFERENCE_RADIUS_KM: Record<string, number> = {
  asteroid: 20,
  moon: 1737,
  planetoid: 3389.5,
  planet: 6371,
  "gas-giant": 69911,
  "asteroid-ring": 20
};

/** Base reserve, in units, at the archetype reference radius. */
export const DEPOSIT_BASE_RESERVE_T: Record<string, Partial<Record<ResourceDeposit["commodityId"], number>>> = {
  moon: {
    "raw-metals": 45500,
    "rare-metals": 4550,
    volatiles: 22750,
    "raw-fuels": 91000,
    water: 600000000,
    "organic-materials": 24500
  },
  planet: {
    "raw-metals": 612106,
    "rare-metals": 61211,
    volatiles: 306053,
    "raw-fuels": 1224213,
    water: 8071733668,
    "organic-materials": 330000
  },
  planetoid: {
    "raw-metals": 173254,
    "rare-metals": 17325,
    volatiles: 86627,
    "raw-fuels": 346508,
    water: 2284685676,
    "organic-materials": 93400
  },
  asteroid: {
    "raw-metals": 360,
    "rare-metals": 160,
    volatiles: 260,
    "raw-fuels": 200,
    water: 260,
    "organic-materials": 100
  },
  "gas-giant": {
    volatiles: 1000000,
    "raw-fuels": 1000000
  },
  "asteroid-ring": {
    "raw-metals": 360,
    "rare-metals": 160,
    volatiles: 260
  }
};

/**
 * Reserve for one deposit on one body, from the archetype base reserve
 * scaled by surface area. Luna water ice is anchored to the real lower
 * estimate, 600 million tonnes, from NASA and Chandrayaan-1 data. Other
 * commodities use the game scale bases above, in the same relative order
 * as the old seed, raw metals largest, rare metals smallest. A large
 * reserve does not mean fast supply, extraction rate is set separately.
 */
export function getDepositReserveForBody(
  archetypeId: string,
  commodityId: ResourceDeposit["commodityId"],
  radiusKm: number
): number {
  const reference = DEPOSIT_REFERENCE_RADIUS_KM[archetypeId];
  if (reference === undefined) throw new Error(`No deposit reference radius for archetype ${archetypeId}.`);
  const base = DEPOSIT_BASE_RESERVE_T[archetypeId]?.[commodityId];
  if (base === undefined) throw new Error(`No deposit base reserve for ${archetypeId} ${commodityId}.`);
  return scaleDepositReserve(base, radiusKm, reference);
}

/**
 * Workforce factor for extraction. Available workers are contract and
 * rotational workers, the same pool the capacity engine uses. Required
 * workers are the workforce required by the location's extraction and
 * water capacities. A location with no extraction workforce requirement,
 * an automated planetary industry or an automated asteroid site, extracts
 * at full rate. A location with workers below the requirement extracts
 * slower, in proportion to available over required.
 */
export function getWorkforceExtractionFactor(location: Location): number {
  if (!location.colony) return 1;
  const required = (location.productiveCapacities ?? [])
    .filter((capacity) => capacity.capability === "extraction" || capacity.capability === "water")
    .reduce((sum, capacity) => sum + Math.max(0, capacity.workforceRequired), 0);
  if (required <= 0) return 1;
  const groups = location.colony.populationGroups;
  const available = groups
    ? Math.max(0, groups.contractWorkers + groups.rotationalWorkers)
    : Math.max(0, location.colony.contractWorkers);
  return Math.min(1, Math.max(0, available / required));
}

/**
 * Availability percent for a deposit, when no explicit value is recorded
 * on the deposit. These are starting values, not final rules. Luna raw
 * 66 and rare 52 are from the ITC screenshots Callum shared. Earth
 * organic 33 is the agreed starting value. The rest are round starting
 * values for a deposit that has no recorded availability.
 */
export const DEPOSIT_AVAILABILITY_PERCENT: Partial<Record<CommodityId, number>> = {
  "raw-metals": 50,
  "rare-metals": 25,
  volatiles: 40,
  "raw-fuels": 40,
  water: 50,
  "organic-materials": 25
};

/** Availability percent for one deposit: its recorded value, or the commodity default. */
export function getDepositAvailabilityPercent(deposit: ResourceDeposit): number {
  if (Number.isFinite(deposit.availabilityPercent)) {
    return Math.min(100, Math.max(0, deposit.availabilityPercent ?? 0));
  }
  return DEPOSIT_AVAILABILITY_PERCENT[deposit.commodityId] ?? 0;
}

/**
 * Renewable and finite resources, step 9, 4 Dec 2026, following the ITC
 * system Callum chose. Renewable resources do not run out: availability
 * is a rate, and there is no remaining supply. Food and water are the
 * examples. Finite resources deplete as harvested: raw metals, rare
 * metals, volatiles, raw fuels and organic materials, and any other mined
 * deposit. A finite resource shows both its availability percent of
 * maximum output and its remaining supply in units.
 */
export const RENEWABLE_COMMODITIES: CommodityId[] = ["food", "water"];

export function isRenewableCommodity(commodityId: CommodityId): boolean {
  return RENEWABLE_COMMODITIES.includes(commodityId);
}

export function isFiniteCommodity(commodityId: CommodityId): boolean {
  return !isRenewableCommodity(commodityId);
}

/**
 * Organic materials availability for a location, in percent. A medicine
 * or exo-biology facility needs this above 0 before it can produce, see
 * canProduceMedicine. It comes from the location's organic materials
 * deposit when there is one, and from the development state when a world
 * was terraformed to Max tier, environmental class 5, and is generating
 * it visibly. A Life world, a profile with organic materials naturally,
 * is supported by the same deposit, with no separate code path.
 */
export function getOrganicMaterialsAvailabilityPercent(location: Location): number {
  const deposit = location.deposits.find((item) => item.commodityId === "organic-materials");
  if (deposit) return getDepositAvailabilityPercent(deposit);
  return Math.min(100, Math.max(0, location.development?.organicMaterialsAvailabilityPercent ?? 0));
}

/** True when a medicine or exo-biology facility may produce here: organic material availability is above 0. */
export function canProduceMedicine(location: Location): boolean {
  return getOrganicMaterialsAvailabilityPercent(location) > 0;
}

/**
 * Development factor for extraction, step 9. A mine at 0 percent
 * development still runs, at half rate, and reaches full rate at 100
 * percent development, as in ITC, where a mine needs 100 percent
 * development to be fully effective. A location with no development
 * state recorded runs at full rate, so seed Luna is unchanged by this
 * factor. A starting value, not a final rule.
 */
export function getExtractionDevelopmentFactor(location: Location): number {
  if (!location.development) return 1;
  return 0.5 + 0.5 * Math.min(100, Math.max(0, location.development.levelPercent)) / 100;
}

/**
 * Extraction per day, in units, for one deposit at one location.
 *
 * Step 9, 4 Dec 2026: extraction is driven by installed extraction
 * capacities, their number and size, not by a fixed annual rate per
 * deposit. The rate is the sum of the effective output per day of the
 * installed extraction capacities for that commodity, times the deposit
 * availability percent, times the development factor, times difficulty
 * and workforce. Step 18: the Infrastructure extraction factor is
 * gone, with Infrastructure. No extraction capacity means no
 * extraction, even if the deposit is huge. A deposit with 0 percent
 * availability extracts nothing. The old base annual rate is kept as a
 * reference rate for deposit richness and ceiling bonus, not as the
 * extraction driver. Water is the exception: it is renewable, so its
 * deposit keeps the old rate based annual rate, a rate cap, not a mine.
 */
export function getDepositExtractionRatePerDay(deposit: ResourceDeposit, location: Location): number {
  if (!deposit.discovered || deposit.remainingReserveT <= 0) return 0;
  if (deposit.commodityId === "water") {
    const rate = Math.max(0, deposit.baseAnnualExtractionT) / 365
      * getDifficultyExtractionFactor(deposit.extractionDifficulty)
      * getWorkforceExtractionFactor(location);
    return round6(rate);
  }
  const availability = getDepositAvailabilityPercent(deposit);
  if (availability <= 0) return 0;
  const capacityRate = (location.productiveCapacities ?? [])
    .filter((capacity) => capacity.capability === "extraction")
    .reduce((sum, capacity) => sum + Math.max(0,
      capacity.effectiveOutputPerDay[deposit.commodityId]
      ?? capacity.baseOutputPerDay[deposit.commodityId] ?? 0), 0);
  if (capacityRate <= 0) return 0;
  const rate = capacityRate * availability / 100
    * getExtractionDevelopmentFactor(location)
    * getDifficultyExtractionFactor(deposit.extractionDifficulty)
    * getWorkforceExtractionFactor(location);
  return round6(rate);
}

/** Deposit allowance for one interval, in units, capped by remaining reserve. */
export function getDepositAllowance(deposit: ResourceDeposit, location: Location, elapsedDays: number): number {
  if (!Number.isFinite(elapsedDays) || elapsedDays <= 0) return 0;
  return round6(Math.min(
    Math.max(0, deposit.remainingReserveT),
    getDepositExtractionRatePerDay(deposit, location) * elapsedDays
  ));
}

/**
 * Display data for one deposit: availability percent of maximum output,
 * remaining reserve in units, and years remaining at the current
 * extraction rate, or null for a renewable resource, which has no
 * remaining supply, and for a deposit that is not extracting. This is the
 * display Callum asked for on 4 Dec 2026: both the percent and the
 * remaining supply, so the player can see when a finite resource will
 * run out, fixing the ITC issue where it never said when.
 */
export interface DepositDisplay {
  commodityId: CommodityId;
  name: string;
  availabilityPercent: number;
  remainingReserveT: number;
  yearsRemaining: number | null;
  renewable: boolean;
}

export function getDepositDisplay(deposit: ResourceDeposit, location: Location): DepositDisplay {
  const renewable = isRenewableCommodity(deposit.commodityId);
  const rate = renewable ? 0 : getDepositExtractionRatePerDay(deposit, location);
  const yearsRemaining = renewable || rate <= 0
    ? null
    : round6(deposit.remainingReserveT / (rate * 365));
  return {
    commodityId: deposit.commodityId,
    name: deposit.name,
    availabilityPercent: getDepositAvailabilityPercent(deposit),
    remainingReserveT: round6(deposit.remainingReserveT),
    yearsRemaining,
    renewable
  };
}

/** Display data for every deposit at a location, in deposit order. */
export function getLocationDepositDisplay(location: Location): DepositDisplay[] {
  return location.deposits.map((deposit) => getDepositDisplay(deposit, location));
}

/**
 * Robotics production multiplier, low, close to 1, not a doubling or
 * tripling, agreed 4 Dec 2026. Installed robotics units are a separate
 * asset from machinery, they do not raise development percent. The
 * multiplier is 1.0 with no robotics installed, and 1.05 with 1000 units
 * installed, rising linearly in between, and capped at 1.05 above that.
 * 1000 units is a starting reference scale, not a real rate.
 */
export const ROBOTICS_REFERENCE_UNITS = 1000;
export const ROBOTICS_MAX_MULTIPLIER = 1.05;

export function getRoboticsProductionMultiplier(installedRoboticsUnits: number): number {
  if (!Number.isFinite(installedRoboticsUnits) || installedRoboticsUnits <= 0) return 1;
  const ratio = Math.min(1, installedRoboticsUnits / ROBOTICS_REFERENCE_UNITS);
  return round6(1 + (ROBOTICS_MAX_MULTIPLIER - 1) * ratio);
}

/**
 * Deposit richness, from reserve life, remaining reserve divided by base
 * annual extraction. Life of 70 years or more is high, 20 years or more
 * is moderate, below that is low. A depleted deposit has no richness.
 * Richness is computed, not stored, so a deposit that depletes loses
 * its richness, and the ceiling bonus with it.
 */
export function getDepositRichness(deposit: ResourceDeposit): "high" | "moderate" | "low" | "none" {
  if (!deposit.discovered || deposit.remainingReserveT <= 0 || deposit.baseAnnualExtractionT <= 0) return "none";
  const lifeYears = deposit.remainingReserveT / deposit.baseAnnualExtractionT;
  if (lifeYears >= 70) return "high";
  if (lifeYears >= 20) return "moderate";
  return "low";
}

export const DEPOSIT_CEILING_BONUS: Record<"high" | "moderate" | "low" | "none", number> = {
  high: 0.25,
  moderate: 0.1,
  low: 0,
  none: 0
};

/**
 * Population ceiling bonus from deposits, as agreed in the cap note:
 * high richness adds 25 percent, moderate adds 10 percent, low adds
 * nothing, depleted deposits remove the bonus they gave. The bonus is
 * the best single deposit at the location, not a sum, so adding more
 * deposits does not stack it. A location with no live deposits gets 0.
 */
export function getDepositCeilingBonus(location: Location): number {
  let bonus = 0;
  for (const deposit of location.deposits ?? []) {
    bonus = Math.max(bonus, DEPOSIT_CEILING_BONUS[getDepositRichness(deposit)]);
  }
  return bonus;
}

/**
 * Effective planetary ceiling, base ceiling times one plus the deposit
 * bonus. The base ceiling table, step 1, is unchanged. A depleted
 * deposit lowers the effective ceiling, because the bonus falls to 0.
 */
export function getEffectivePlanetaryCeiling(baseCeiling: number | undefined, location: Location): number | undefined {
  if (baseCeiling === undefined) return undefined;
  return Math.floor(baseCeiling * (1 + getDepositCeilingBonus(location)));
}
