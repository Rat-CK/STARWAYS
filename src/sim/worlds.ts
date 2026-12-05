import type { WorldProfile } from "./types";
import { assertBodyArchetypeCatalogueValid, validateBodyArchetypeAssignment } from "./bodyArchetypes";

export const WORLD_PROFILES: WorldProfile[] = [
  {
    id: "earth",
    name: "Earth",
    archetypeId: "planet",
    bodyClass: 10,
    populationSizeClass: 5,
    bodyType: "terrestrial",
    intrinsicEnvironmentalClass: 5,
    radiusKm: 6371,
    gravityG: 1,
    surfacePressureKPa: 101.3,
    atmosphere: [
      { species: "Nitrogen", fraction: 0.7808 },
      { species: "Oxygen", fraction: 0.2095 },
      { species: "Argon", fraction: 0.0093 },
      { species: "Carbon dioxide", fraction: 0.0004 }
    ],
    meanSurfaceTemperatureK: 288,
    temperatureRangeK: [184, 330],
    radiationBand: "low",
    accessibleLiquidWater: "abundant",
    subsurfaceWater: "abundant",
    solarFluxRelativeEarth: 1,
    geologicalActivity: "moderate",
    volatileAvailability: "abundant",
    terraformingPotential: "none",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 },
    environmentalConstraints: [],
    terrainAndSites: ["Established surface infrastructure", "Orbital station network", "Extensive industrial and agricultural sites"]
  },
  {
    id: "luna-surface",
    name: "Luna",
    archetypeId: "moon",
    populationSizeClass: 2,
    bodyType: "rocky-moon",
    intrinsicEnvironmentalClass: 2,
    radiusKm: 1737,
    gravityG: 0.165,
    surfacePressureKPa: 0,
    atmosphere: [],
    meanSurfaceTemperatureK: 250,
    temperatureRangeK: [90, 390],
    radiationBand: "high",
    accessibleLiquidWater: "none",
    subsurfaceWater: "local",
    solarFluxRelativeEarth: 1,
    geologicalActivity: "low",
    volatileAvailability: "local",
    terraformingPotential: "none",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 },
    environmentalConstraints: ["No breathable atmosphere", "High radiation exposure", "Extreme thermal cycling", "Low gravity", "Permanent dependence on enclosed life support"],
    terrainAndSites: ["Polar ice extraction sites", "Mare-region metal deposits", "Vacuum industrial sites", "Subsurface habitat opportunities"]
  },
  {
    id: "mars",
    name: "Mars",
    archetypeId: "planet",
    bodyClass: 8,
    populationSizeClass: 4,
    bodyType: "terrestrial",
    intrinsicEnvironmentalClass: 3,
    radiusKm: 3389.5,
    gravityG: 0.379,
    surfacePressureKPa: 0.6,
    atmosphere: [
      { species: "Carbon dioxide", fraction: 0.953 },
      { species: "Nitrogen", fraction: 0.027 },
      { species: "Argon", fraction: 0.016 },
      { species: "Oxygen", fraction: 0.0013 }
    ],
    meanSurfaceTemperatureK: 210,
    temperatureRangeK: [130, 300],
    radiationBand: "high",
    accessibleLiquidWater: "none",
    subsurfaceWater: "abundant",
    solarFluxRelativeEarth: 0.43,
    geologicalActivity: "low",
    volatileAvailability: "abundant",
    /** Robotic Mars survey missions are underway in the seed, so Mars is surveyed and foundable. */
    surveyed: true,
    terraformingPotential: "stage-i-ii",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 },
    environmentalConstraints: ["Thin carbon-dioxide atmosphere", "Low atmospheric pressure", "High radiation exposure", "Low gravity", "Large temperature variation", "No stable surface liquid-water cycle"],
    terrainAndSites: ["Subsurface ice regions", "Ancient sedimentary basins", "Robotic science and survey zones", "Potential enclosed settlement regions"]
  },
  {
    id: "belt-prospect-01",
    name: "Belt Prospect 01",
    archetypeId: "asteroid",
    bodyType: "metallic-asteroid",
    intrinsicEnvironmentalClass: 1,
    radiusKm: 18,
    gravityG: 0.00001,
    surfacePressureKPa: 0,
    atmosphere: [],
    meanSurfaceTemperatureK: 180,
    temperatureRangeK: [120, 240],
    radiationBand: "high",
    accessibleLiquidWater: "none",
    subsurfaceWater: "none",
    solarFluxRelativeEarth: 1 / (1.68 * 1.68),
    geologicalActivity: "inactive",
    volatileAvailability: "trace",
    terraformingPotential: "none",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 },
    environmentalConstraints: ["Microgravity", "Vacuum", "High radiation exposure", "No accessible water reserve"],
    terrainAndSites: ["Metal-bearing extraction zones", "Anchored robotic industrial pads"]
  },
  {
    id: "belt-prospect-02",
    name: "Belt Prospect 02",
    archetypeId: "asteroid",
    bodyType: "carbonaceous-asteroid",
    intrinsicEnvironmentalClass: 1,
    radiusKm: 14,
    gravityG: 0.000008,
    surfacePressureKPa: 0,
    atmosphere: [],
    meanSurfaceTemperatureK: 180,
    temperatureRangeK: [120, 240],
    radiationBand: "high",
    accessibleLiquidWater: "none",
    subsurfaceWater: "local",
    solarFluxRelativeEarth: 1 / (1.68 * 1.68),
    geologicalActivity: "inactive",
    volatileAvailability: "abundant",
    terraformingPotential: "none",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 },
    environmentalConstraints: ["Microgravity", "Vacuum", "High radiation exposure", "No naturally sustainable open surface habitat"],
    terrainAndSites: ["Volatile-rich extraction zone", "Anchored robotic industrial pads"]
  },
  {
    id: "belt-prospect-03",
    name: "Belt Prospect 03",
    archetypeId: "asteroid",
    bodyType: "metallic-asteroid",
    intrinsicEnvironmentalClass: 1,
    radiusKm: 22,
    gravityG: 0.000015,
    surfacePressureKPa: 0,
    atmosphere: [],
    meanSurfaceTemperatureK: 180,
    temperatureRangeK: [120, 240],
    radiationBand: "high",
    accessibleLiquidWater: "none",
    subsurfaceWater: "none",
    solarFluxRelativeEarth: 1 / (1.68 * 1.68),
    geologicalActivity: "inactive",
    volatileAvailability: "trace",
    terraformingPotential: "none",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 },
    environmentalConstraints: ["Microgravity", "Vacuum", "High radiation exposure", "No accessible water reserve"],
    terrainAndSites: ["Rare-metal extraction zone", "Anchored robotic industrial pads"]
  },
  {
    id: "belt-prospect-04",
    name: "Belt Prospect 04",
    archetypeId: "asteroid",
    bodyType: "metallic-asteroid",
    intrinsicEnvironmentalClass: 1,
    radiusKm: 26,
    gravityG: 0.00002,
    surfacePressureKPa: 0,
    atmosphere: [],
    meanSurfaceTemperatureK: 180,
    temperatureRangeK: [120, 240],
    radiationBand: "high",
    accessibleLiquidWater: "none",
    subsurfaceWater: "none",
    solarFluxRelativeEarth: 1 / (1.68 * 1.68),
    geologicalActivity: "inactive",
    volatileAvailability: "trace",
    terraformingPotential: "none",
    terraformingProgress: { stageI: 0, stageII: 0, stageIII: 0 },
    environmentalConstraints: ["Microgravity", "Vacuum", "High radiation exposure", "No accessible water reserve"],
    terrainAndSites: ["Metal-bearing extraction zones", "Anchored robotic industrial pads"]
  }
];

/** Check body-type restrictions without conflating environmental class and size class. */
export function validateWorldProfile(world: WorldProfile): string[] {
  const errors: string[] = validateBodyArchetypeAssignment(world);
  if (world.bodyType === "gas-giant" && world.intrinsicEnvironmentalClass > 1) {
    errors.push("Gas giants cannot be assigned a surface-habitat environmental class above I.");
  }
  if ((world.bodyType === "metallic-asteroid" || world.bodyType === "carbonaceous-asteroid")
    && world.intrinsicEnvironmentalClass > 2) {
    errors.push("Asteroid environmental class is capped at II.");
  }
  if ((world.bodyType === "rocky-moon" || world.bodyType === "icy-body") && world.intrinsicEnvironmentalClass > 2) {
    errors.push("Moon environmental class is capped at II.");
  }
  if (world.bodyType !== "terrestrial" && world.intrinsicEnvironmentalClass > 2) {
    errors.push("Only planetary-class terrestrial bodies may be assigned class III–V.");
  }
  if (world.intrinsicEnvironmentalClass < 5 && world.terraformingPotential === "stage-i-iii") {
    errors.push("Stage III terraforming potential requires Class V potential.");
  }
  if (world.terraformingProgress.stageI < 0 || world.terraformingProgress.stageI > 100
    || world.terraformingProgress.stageII < 0 || world.terraformingProgress.stageII > 100
    || world.terraformingProgress.stageIII < 0 || world.terraformingProgress.stageIII > 100) {
    errors.push("Terraforming progress must stay within 0–100 percent.");
  }
  const total = world.atmosphere.reduce((sum, part) => sum + part.fraction, 0);
  if (total > 1.001) errors.push("Atmospheric component fractions cannot total above 100 percent.");
  if (world.radiusKm <= 0 || world.gravityG < 0 || world.surfacePressureKPa < 0) {
    errors.push("Physical world measurements must be non-negative, with positive radius.");
  }
  return errors;
}

export function getEnvironmentalClassName(value: WorldProfile["intrinsicEnvironmentalClass"]): string {
  return ["Inhospitable", "Inviable Terraformer", "Enclosed Habitat Viable", "Limited Habitat", "Sustainable", "Earthlike Potential"][value];
}

export function assertWorldCatalogueValid(worlds: WorldProfile[] = WORLD_PROFILES): void {
  assertBodyArchetypeCatalogueValid();
  const ids = new Set<string>();
  const failures: string[] = [];
  for (const world of worlds) {
    if (ids.has(world.id)) failures.push(`Duplicate world id: ${world.id}`);
    ids.add(world.id);
    failures.push(...validateWorldProfile(world).map((message) => `${world.name}: ${message}`));
  }
  if (failures.length) throw new Error(`Invalid STARWAYS world catalogue:\\n${failures.join("\\n")}`);
}

export function getWorldProfile(worlds: WorldProfile[], id: string): WorldProfile {
  const world = worlds.find((item) => item.id === id);
  if (!world) throw new Error(`Unknown world profile: ${id}`);
  return world;
}
