import type {
  FacilityDefinition,
  FacilityInstance,
  IndustryRecipe,
  ProductiveCapacity,
  ProductiveCapability,
  CommodityId
} from "./types";

const MODE_FACTOR: Record<FacilityInstance["operatingMode"], number> = {
  automated: 0.1,
  maintained: 0.4,
  staffed: 1
};

function capabilityFor(
  definition: FacilityDefinition,
  outputs: Partial<Record<CommodityId, number>>
): ProductiveCapability | undefined {
  if (outputs.water !== undefined) return "water";
  if (definition.category === "extraction") return "extraction";
  if (definition.category === "processing") return "refining";
  if (definition.category === "manufacturing") {
    return outputs.medicine !== undefined ? "medicine" : "manufacturing";
  }
  if (definition.category === "life-support") {
    if (outputs.food !== undefined) return "agriculture";
    if (outputs.water !== undefined) return "water";
  }
  // Power and construction are infrastructure/project concerns, not production.
  return undefined;
}

/**
 * One-time compatibility conversion for existing saves and authored seeds.
 * It aggregates equivalent legacy installations into capability rates; it is
 * not used by the runtime production engine.
 */
export function migrateFacilitiesToProductiveCapacities(
  facilities: FacilityInstance[],
  definitions: FacilityDefinition[],
  recipes: IndustryRecipe[]
): ProductiveCapacity[] {
  const grouped = new Map<string, ProductiveCapacity>();

  for (const facility of facilities) {
    const definition = definitions.find((item) => item.id === facility.definitionId);
    if (!definition) continue;

    const recipe = definition.recipeId
      ? recipes.find((item) => item.id === definition.recipeId)
      : undefined;
    const outputs: Partial<Record<CommodityId, number>> = recipe
      ? Object.fromEntries(Object.entries(recipe.outputs).map(([id, amount]) => [id, (amount ?? 0) * 24 / recipe.batchHours])) as Partial<Record<CommodityId, number>>
      : Object.fromEntries(Object.entries(definition.outputPerWeek ?? {}).map(([id, amount]) => [id, (amount ?? 0) / 7])) as Partial<Record<CommodityId, number>>;
    const capability = capabilityFor(definition, outputs);
    if (!capability || Object.keys(outputs).length === 0) continue;

    const key = recipe ? `${capability}:${recipe.id}` : `${capability}:${Object.keys(outputs).sort().join("+")}`;
    const capacity = grouped.get(key) ?? {
      id: key,
      capability,
      baseOutputPerDay: {},
      effectiveOutputPerDay: {},
      inputPerDay: {},
      energyMwhPerWeek: 0,
      workforceRequired: 0,
      installedAtTick: Math.max(0, Math.ceil(facility.commissionedAtHours * 4 - 1e-9)),
      ...(definition.id === "hydroponic-farm-small" ? { maturationDays: 42 } : {}),
      ...(recipe ? { recipeId: recipe.id } : {})
    };

    const modeFactor = MODE_FACTOR[facility.operatingMode];
    const staffingFactor = facility.operatingMode === "staffed" && definition.workforce > 0
      ? Math.min(1, Math.max(0, facility.staffedWorkers / definition.workforce))
      : 1;
    const conditionFactor = facility.productionEnabled && facility.condition > 0
      && facility.failureStartedAtHours === undefined
      ? Math.min(1, facility.condition) * modeFactor * staffingFactor
      : 0;

    for (const [id, rate] of Object.entries(outputs)) {
      const commodity = id as CommodityId;
      capacity.baseOutputPerDay[commodity] = (capacity.baseOutputPerDay[commodity] ?? 0) + (rate ?? 0);
      capacity.effectiveOutputPerDay[commodity] = (capacity.effectiveOutputPerDay[commodity] ?? 0) + (rate ?? 0) * conditionFactor;
    }
    if (recipe) {
      for (const [id, amount] of Object.entries(recipe.inputs)) {
        const commodity = id as CommodityId;
        capacity.inputPerDay[commodity] = (capacity.inputPerDay[commodity] ?? 0)
          + (amount ?? 0) * 24 / recipe.batchHours;
      }
      capacity.energyMwhPerWeek += recipe.energyMwhPerWeek;
      capacity.workforceRequired += facility.operatingMode === "staffed"
        ? Math.min(recipe.workforce, Math.max(0, facility.staffedWorkers))
        : 0;
    } else {
      capacity.energyMwhPerWeek += definition.energyMwhPerWeek;
      capacity.workforceRequired += facility.operatingMode === "staffed"
        ? Math.min(definition.workforce, Math.max(0, facility.staffedWorkers))
        : 0;
    }
    capacity.installedAtTick = Math.min(
      capacity.installedAtTick,
      Math.max(0, Math.ceil(facility.commissionedAtHours * 4 - 1e-9))
    );
    grouped.set(key, capacity);
  }

  return [...grouped.values()].sort((a, b) => a.id.localeCompare(b.id));
}
