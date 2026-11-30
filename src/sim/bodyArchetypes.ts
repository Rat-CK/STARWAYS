import type { BodyArchetypeDefinition, BodyClass, CelestialBody, ProductiveCapability, WorldProfile } from "./types";

/**
 * Bump this when the deterministic archetype/class selection algorithm or its
 * interpretation changes. Saves will record it during the persistence stage.
 */
export const BODY_GENERATOR_CONFIG_VERSION = 1;

/**
 * Class groupings are transcribed from Workbook v1.0. Their numeric physical,
 * development and resource parameters remain OPEN; weights of 1 are neutral,
 * provisional defaults rather than a claimed Solar System frequency model.
 */
export const BODY_ARCHETYPES: readonly BodyArchetypeDefinition[] = [
  {
    id: "asteroid",
    family: "asteroid",
    displayName: "Asteroid",
    physicalTypes: ["metallic-asteroid", "carbonaceous-asteroid"],
    validCelestialKinds: ["asteroid"],
    validParentKinds: ["star", "planet"],
    environmentalClasses: [0, 1, 2],
    capabilityEligibility: ["water", "extraction", "refining", "manufacturing", "research"],
    generationWeight: 1,
    generationWeightStatus: "provisional",
    parameterStatus: "open",
    classBands: [
      { id: "asteroid-i-iv", minimumClass: 1, maximumClass: 4, generationWeight: 1 },
      { id: "asteroid-v-vii", minimumClass: 5, maximumClass: 7, generationWeight: 1 }
    ]
  },
  {
    id: "moon",
    family: "moon",
    displayName: "Moon",
    physicalTypes: ["rocky-moon", "icy-body"],
    validCelestialKinds: ["moon"],
    validParentKinds: ["planet"],
    environmentalClasses: [0, 1, 2],
    capabilityEligibility: ["agriculture", "water", "extraction", "refining", "manufacturing", "medicine", "research"],
    generationWeight: 1,
    generationWeightStatus: "provisional",
    parameterStatus: "open",
    classBands: [
      { id: "moon-i-iv", minimumClass: 1, maximumClass: 4, generationWeight: 1 },
      { id: "moon-v-vi", minimumClass: 5, maximumClass: 6, generationWeight: 1 }
    ]
  },
  {
    id: "planetoid",
    family: "planetoid",
    displayName: "Planetoid",
    physicalTypes: ["terrestrial"],
    validCelestialKinds: ["planet"],
    validParentKinds: ["star"],
    environmentalClasses: [0, 1, 2, 3, 4, 5],
    capabilityEligibility: ["agriculture", "water", "extraction", "refining", "manufacturing", "medicine", "research"],
    generationWeight: 1,
    generationWeightStatus: "provisional",
    parameterStatus: "open",
    classBands: [
      { id: "planetoid-i-iii", minimumClass: 1, maximumClass: 3, generationWeight: 1 },
      { id: "planetoid-iv-vii", minimumClass: 4, maximumClass: 7, generationWeight: 1 },
      { id: "planetoid-viii-x", minimumClass: 8, maximumClass: 10, generationWeight: 1 }
    ]
  },
  {
    id: "planet",
    family: "planet",
    displayName: "Planet",
    physicalTypes: ["terrestrial"],
    validCelestialKinds: ["planet"],
    validParentKinds: ["star"],
    environmentalClasses: [0, 1, 2, 3, 4, 5],
    capabilityEligibility: ["agriculture", "water", "extraction", "refining", "manufacturing", "medicine", "research"],
    generationWeight: 1,
    generationWeightStatus: "provisional",
    parameterStatus: "open",
    classBands: [
      { id: "planet-iv-vii", minimumClass: 4, maximumClass: 7, generationWeight: 1 },
      { id: "planet-viii-x", minimumClass: 8, maximumClass: 10, generationWeight: 1 }
    ]
  },
  {
    id: "gas-giant",
    family: "gas-giant",
    displayName: "Gas Giant",
    physicalTypes: ["gas-giant"],
    validCelestialKinds: ["planet"],
    validParentKinds: ["star"],
    environmentalClasses: [0, 1],
    capabilityEligibility: ["extraction", "research"],
    generationWeight: 1,
    generationWeightStatus: "provisional",
    parameterStatus: "open",
    classBands: [
      { id: "gas-giant-i-iii", minimumClass: 1, maximumClass: 3, generationWeight: 1 }
    ]
  },
  {
    id: "asteroid-ring",
    family: "asteroid-ring",
    displayName: "Asteroid Ring",
    physicalTypes: ["asteroid-ring"],
    validCelestialKinds: ["asteroid"],
    validParentKinds: ["star", "planet"],
    environmentalClasses: [0],
    capabilityEligibility: ["extraction", "refining", "research"],
    generationWeight: 1,
    generationWeightStatus: "provisional",
    parameterStatus: "open",
    classBands: [
      { id: "asteroid-ring-i-iii", minimumClass: 1, maximumClass: 3, generationWeight: 1 }
    ]
  }
] as const;

const ARCHETYPES_BY_ID = new Map(BODY_ARCHETYPES.map((archetype) => [archetype.id, archetype]));

export function getBodyArchetype(id: string): BodyArchetypeDefinition {
  const archetype = ARCHETYPES_BY_ID.get(id);
  if (!archetype) throw new Error(`Unknown body archetype: ${id}`);
  return archetype;
}

/** Compatibility for pre-archetype saves; named scenario profiles use explicit ids. */
export function inferLegacyBodyArchetypeId(bodyType: WorldProfile["bodyType"]): string {
  switch (bodyType) {
    case "terrestrial": return "planetoid";
    case "rocky-moon":
    case "icy-body": return "moon";
    case "metallic-asteroid":
    case "carbonaceous-asteroid": return "asteroid";
    case "gas-giant": return "gas-giant";
    case "asteroid-ring": return "asteroid-ring";
  }
}

export function getBodyArchetypeIdForProfile(profile: WorldProfile): string {
  return profile.archetypeId ?? inferLegacyBodyArchetypeId(profile.bodyType);
}

export function getBodyClassBand(archetype: BodyArchetypeDefinition, bodyClass: number) {
  return archetype.classBands.find((band) => bodyClass >= band.minimumClass && bodyClass <= band.maximumClass);
}

/** Returns undefined while this family's class parameters remain open. */
export function getDevelopmentParameters(
  archetypeId: string,
  bodyClass: BodyClass
) {
  return getBodyArchetype(archetypeId).developmentByClass?.[bodyClass];
}

export function validateBodyArchetypeAssignment(profile: WorldProfile): string[] {
  const errors: string[] = [];
  const archetypeId = getBodyArchetypeIdForProfile(profile);
  const archetype = ARCHETYPES_BY_ID.get(archetypeId);

  if (!archetype) {
    errors.push(`Unknown body archetype ${archetypeId}.`);
    return errors;
  }

  if (!archetype.physicalTypes.includes(profile.bodyType)) {
    errors.push(`${archetype.displayName} archetype is not compatible with physical type ${profile.bodyType}.`);
  }
  if (!archetype.environmentalClasses.includes(profile.intrinsicEnvironmentalClass)) {
    errors.push(`${archetype.displayName} profiles cannot use environmental class ${profile.intrinsicEnvironmentalClass}.`);
  }
  if (profile.bodyClass !== undefined && !getBodyClassBand(archetype, profile.bodyClass)) {
    errors.push(`Body class ${profile.bodyClass} is outside the configured class bands for ${archetype.displayName}.`);
  }

  return errors;
}


/** Validate an authored physical profile against its selected family and class. */
export function validateBodyArchetypeForCelestialBody(
  profile: WorldProfile,
  body: CelestialBody,
  parent?: CelestialBody
): string[] {
  const errors = validateBodyArchetypeAssignment(profile);
  const archetype = ARCHETYPES_BY_ID.get(getBodyArchetypeIdForProfile(profile));
  if (!archetype) return errors;
  if (!archetype.validCelestialKinds.includes(body.kind)) {
    errors.push(`${body.name}: ${archetype.displayName} cannot use celestial kind ${body.kind}.`);
  }
  if (body.parentBodyId && parent && !archetype.validParentKinds.includes(parent.kind)) {
    errors.push(`${body.name}: ${archetype.displayName} cannot orbit a ${parent.kind}.`);
  }
  return errors;
}

/** Capability eligibility is descriptive configuration, never a planet-name branch. */
export function isCapabilityEligible(archetypeId: string, capability: ProductiveCapability): boolean {
  return getBodyArchetype(archetypeId).capabilityEligibility.includes(capability);
}

export function assertBodyArchetypeCatalogueValid(
  archetypes: readonly BodyArchetypeDefinition[] = BODY_ARCHETYPES
): void {
  const failures: string[] = [];
  const ids = new Set<string>();

  for (const archetype of archetypes) {
    if (!archetype.id.trim()) failures.push("Body archetype ids cannot be empty.");
    if (ids.has(archetype.id)) failures.push(`Duplicate body archetype id: ${archetype.id}`);
    ids.add(archetype.id);

    if (!Number.isFinite(archetype.generationWeight) || archetype.generationWeight <= 0) {
      failures.push(`${archetype.id}: generation weight must be finite and positive.`);
    }
    if (archetype.classBands.length === 0) failures.push(`${archetype.id}: at least one class band is required.`);

    for (const [classValue, parameters] of Object.entries(archetype.developmentByClass ?? {})) {
      const requiredPositive: Array<[string, number]> = [
        ["potentialScaleUnits", parameters.potentialScaleUnits],
        ["investmentWorkUnitsPerPercent", parameters.investmentWorkUnitsPerPercent]
      ];
      const requiredNonNegative: Array<[string, number]> = [
        ["machineryRequirementT", parameters.machineryRequirementT],
        ["populationRequirementPersons", parameters.populationRequirementPersons],
        ["serviceCapacityRequirementPersons", parameters.serviceCapacityRequirementPersons],
        ["workforceRequirementPersons", parameters.workforceRequirementPersons],
        ["infrastructureRequirementUnits", parameters.infrastructureRequirementUnits],
        ["machineryInstallationTPerWorkerDay", parameters.machineryInstallationTPerWorkerDay],
        ["roboticsMaximumUnits", parameters.roboticsMaximumUnits],
        ["roboticsInstallationUnitsPerWorkerDay", parameters.roboticsInstallationUnitsPerWorkerDay]
      ];
      for (const [field, value] of requiredPositive) {
        if (!Number.isFinite(value) || value <= 0) failures.push(`${archetype.id}/class-${classValue}: ${field} must be finite and positive.`);
      }
      for (const [field, value] of requiredNonNegative) {
        if (!Number.isFinite(value) || value < 0) failures.push(`${archetype.id}/class-${classValue}: ${field} must be finite and non-negative.`);
      }
    }

    const occupiedClasses = new Set<number>();
    const bandIds = new Set<string>();
    for (const band of archetype.classBands) {
      if (!band.id.trim() || bandIds.has(band.id)) failures.push(`${archetype.id}: class-band ids must be non-empty and unique.`);
      bandIds.add(band.id);
      if (!Number.isInteger(band.minimumClass) || !Number.isInteger(band.maximumClass)
        || band.minimumClass < 1 || band.maximumClass > 10 || band.minimumClass > band.maximumClass) {
        failures.push(`${archetype.id}/${band.id}: invalid class range.`);
      }
      if (!Number.isFinite(band.generationWeight) || band.generationWeight <= 0) {
        failures.push(`${archetype.id}/${band.id}: generation weight must be finite and positive.`);
      }
      for (let value = band.minimumClass; value <= band.maximumClass; value += 1) {
        if (occupiedClasses.has(value)) failures.push(`${archetype.id}: class ${value} occurs in overlapping class bands.`);
        occupiedClasses.add(value);
      }
    }
  }

  if (failures.length) throw new Error(`Invalid STARWAYS body archetype catalogue:\\n${failures.join("\\n")}`);
}

function seededUnit(seed: number, salt: number): number {
  let value = ((seed >>> 0) + salt + 0x6d2b79f5) >>> 0;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

function chooseWeighted<T extends { generationWeight: number }>(items: readonly T[], roll: number): T {
  const totalWeight = items.reduce((sum, item) => sum + item.generationWeight, 0);
  let threshold = roll * totalWeight;
  for (const item of items) {
    threshold -= item.generationWeight;
    if (threshold < 0) return item;
  }
  return items[items.length - 1];
}

export interface SeededBodyArchetypeSelection {
  archetypeId: string;
  family: BodyArchetypeDefinition["family"];
  classBandId: string;
  bodyClass: BodyClass;
  generatorConfigVersion: number;
  seed: number;
}

/**
 * Deterministically selects only the family and I-X class. Physical ranges,
 * resource rolls and orbit generation are intentionally deferred until their
 * workbook parameters are specified.
 */
export function selectSeededBodyArchetype(
  seed: number,
  eligibleArchetypeIds: readonly string[] = BODY_ARCHETYPES.map((item) => item.id)
): SeededBodyArchetypeSelection {
  if (!Number.isSafeInteger(seed)) throw new Error("Body generation seed must be a safe integer.");
  if (eligibleArchetypeIds.length === 0) throw new Error("At least one body archetype must be eligible.");

  const uniqueIds = [...new Set(eligibleArchetypeIds)];
  if (uniqueIds.length !== eligibleArchetypeIds.length) throw new Error("Eligible body archetype ids must be unique.");
  const candidates = uniqueIds.map((id) => getBodyArchetype(id));
  const archetype = chooseWeighted(candidates, seededUnit(seed, 0));
  const classBand = chooseWeighted(archetype.classBands, seededUnit(seed, 0x9e3779b9));
  const classCount = classBand.maximumClass - classBand.minimumClass + 1;
  const bodyClass = (classBand.minimumClass + Math.floor(seededUnit(seed, 0x85ebca6b) * classCount)) as BodyClass;

  return {
    archetypeId: archetype.id,
    family: archetype.family,
    classBandId: classBand.id,
    bodyClass,
    generatorConfigVersion: BODY_GENERATOR_CONFIG_VERSION,
    seed
  };
}
