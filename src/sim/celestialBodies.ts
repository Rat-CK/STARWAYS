import type { CelestialBody, Location, WorldProfile } from "./types";
import { WORLD_PROFILES } from "./worlds";
import { validateBodyArchetypeForCelestialBody } from "./bodyArchetypes";

/**
 * Canonical identities shown on the Solar System map.
 * This catalogue deliberately contains no market, colony, stock or ship state.
 */
export const CELESTIAL_BODIES: readonly CelestialBody[] = [
  { id: "sol", name: "Sol", kind: "star" },
  { id: "mercury", name: "Mercury", kind: "planet", parentBodyId: "sol" },
  { id: "venus", name: "Venus", kind: "planet", parentBodyId: "sol" },
  { id: "earth", name: "Earth", kind: "planet", parentBodyId: "sol", worldProfileId: "earth" },
  { id: "luna", name: "Luna", kind: "moon", parentBodyId: "earth", worldProfileId: "luna-surface" },
  { id: "mars", name: "Mars", kind: "planet", parentBodyId: "sol", worldProfileId: "mars" },
  { id: "belt-prospect-01", name: "Belt Prospect 01", kind: "asteroid", parentBodyId: "sol", worldProfileId: "belt-prospect-01" },
  { id: "belt-prospect-02", name: "Belt Prospect 02", kind: "asteroid", parentBodyId: "sol", worldProfileId: "belt-prospect-02" },
  { id: "belt-prospect-03", name: "Belt Prospect 03", kind: "asteroid", parentBodyId: "sol", worldProfileId: "belt-prospect-03" },
  { id: "belt-prospect-04", name: "Belt Prospect 04", kind: "asteroid", parentBodyId: "sol", worldProfileId: "belt-prospect-04" },
  { id: "earth-orbit-station", name: "Earth Orbital Station", kind: "orbital-infrastructure", parentBodyId: "earth" }
] as const;

export function getCelestialBody(
  id: string,
  bodies: readonly CelestialBody[] = CELESTIAL_BODIES
): CelestialBody {
  const body = bodies.find((item) => item.id === id);
  if (!body) throw new Error(`Unknown celestial body: ${id}`);
  return body;
}

/** Resolve every economic location associated with this body's physical profile. */
export function getEconomicLocationsForBody(
  body: CelestialBody,
  locations: readonly Location[]
): Location[] {
  if (!body.worldProfileId) return [];
  return locations.filter((location) => location.worldProfileId === body.worldProfileId);
}

/** Validate identities, parent links and the one-to-one link to each authored physical profile. */
export function assertCelestialCatalogueValid(
  bodies: readonly CelestialBody[] = CELESTIAL_BODIES,
  worldProfiles: readonly WorldProfile[] = WORLD_PROFILES
): void {
  const failures: string[] = [];
  const byId = new Map<string, CelestialBody>();
  const profileIds = new Set<string>();

  for (const body of bodies) {
    if (!body.id.trim()) failures.push("Celestial body ids cannot be empty.");
    if (!body.name.trim()) failures.push(`Celestial body ${body.id || "(unnamed)"} has no name.`);
    if (byId.has(body.id)) failures.push(`Duplicate celestial body id: ${body.id}`);
    byId.set(body.id, body);
  }

  for (const body of bodies) {
    if (body.parentBodyId && !byId.has(body.parentBodyId)) {
      failures.push(`${body.name}: unknown parent body ${body.parentBodyId}.`);
    }
    if (body.parentBodyId === body.id) failures.push(`${body.name}: a body cannot parent itself.`);

    if (body.worldProfileId) {
      if (!worldProfiles.some((profile) => profile.id === body.worldProfileId)) {
        failures.push(`${body.name}: unknown world profile ${body.worldProfileId}.`);
      }
      if (profileIds.has(body.worldProfileId)) {
        failures.push(`World profile ${body.worldProfileId} is linked to more than one celestial body.`);
      }
      profileIds.add(body.worldProfileId);
    }
  }

  const profilesById = new Map(worldProfiles.map((profile) => [profile.id, profile]));
  for (const body of bodies) {
    if (body.worldProfileId) {
      const profile = profilesById.get(body.worldProfileId);
      const parent = body.parentBodyId ? byId.get(body.parentBodyId) : undefined;
      if (profile) {
        failures.push(...validateBodyArchetypeForCelestialBody(profile, body, parent));
      }
    }
  }

  for (const body of bodies) {
    const visited = new Set<string>();
    let current: CelestialBody | undefined = body;
    while (current) {
      if (visited.has(current.id)) {
        failures.push(`Celestial parent relationship contains a cycle at ${current.id}.`);
        break;
      }
      visited.add(current.id);
      current = current.parentBodyId ? byId.get(current.parentBodyId) : undefined;
    }
  }

  for (const profile of worldProfiles) {
    if (!profileIds.has(profile.id)) failures.push(`World profile ${profile.id} has no celestial body identity.`);
  }

  if (failures.length) {
    throw new Error(`Invalid STARWAYS celestial catalogue:\\n${[...new Set(failures)].join("\\n")}`);
  }
}
