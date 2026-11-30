import type { Location, OrbitVectorAU } from "./types";

const GAME_EPOCH_DAYS_FROM_J2000 = 29219.5;
const DEG = Math.PI / 180;

type PlanetElements = {
  a: number; aRate: number; e: number; eRate: number;
  inclination: number; inclinationRate: number;
  node: number; nodeRate: number; perihelion: number; perihelionRate: number;
  meanLongitude: number; meanLongitudeRate: number;
};

const PLANETS: Record<"mercury" | "venus" | "earth" | "mars", PlanetElements> = {
  mercury: { a: .38709843, aRate: 0, e: .20563661, eRate: .00002123, inclination: 7.00559432, inclinationRate: -.00590158, node: 48.33961819, nodeRate: -.12214182, perihelion: 77.45771895, perihelionRate: .15940013, meanLongitude: 252.25166724, meanLongitudeRate: 149472.67486623 },
  venus: { a: .72332102, aRate: -.00000026, e: .00676399, eRate: -.00005107, inclination: 3.39777545, inclinationRate: .00043494, node: 76.67261496, nodeRate: -.27274174, perihelion: 131.76755713, perihelionRate: .05679648, meanLongitude: 181.97970850, meanLongitudeRate: 58517.81560260 },
  earth: { a: 1.00000018, aRate: -.00000003, e: .01673163, eRate: -.00003661, inclination: -.00054346, inclinationRate: -.01337178, node: -5.11260389, nodeRate: -.24123856, perihelion: 102.93005885, perihelionRate: .31795260, meanLongitude: 100.46691572, meanLongitudeRate: 35999.37306329 },
  mars: { a: 1.52371243, aRate: .00000097, e: .09336511, eRate: .00009149, inclination: 1.85181869, inclinationRate: -.00724757, node: 49.71320984, nodeRate: -.26852431, perihelion: -23.91744784, perihelionRate: .45223625, meanLongitude: -4.56813164, meanLongitudeRate: 19140.29934243 }
};

const MOON = {
  a: .00256955529, e: .0549, inclination: 5.145,
  node: 125.08, nodeRate: -.0529538,
  argument: 318.15, argumentRate: .1643573,
  meanAnomaly: 115.3654, meanAnomalyRate: 13.0649929
};

const ASTEROID_PHASES: Record<string, number> = {
  "belt-prospect-01": 28,
  "belt-prospect-02": 112,
  "belt-prospect-03": 208,
  "belt-prospect-04": 296
};

function daysSinceJ2000(simHours: number): number {
  return GAME_EPOCH_DAYS_FROM_J2000 + simHours / 24;
}

function solveKepler(meanAnomaly: number, eccentricity: number): number {
  let eccentricAnomaly = meanAnomaly;
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const delta = (eccentricAnomaly - eccentricity * Math.sin(eccentricAnomaly) - meanAnomaly)
      / (1 - eccentricity * Math.cos(eccentricAnomaly));
    eccentricAnomaly -= delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return eccentricAnomaly;
}

function orbitalPoint(a: number, eccentricity: number, inclinationDeg: number, nodeDeg: number, perihelionDeg: number, meanAnomaly: number): OrbitVectorAU {
  const eccentricAnomaly = solveKepler(meanAnomaly, eccentricity);
  const xOrbit = a * (Math.cos(eccentricAnomaly) - eccentricity);
  const yOrbit = a * Math.sqrt(1 - eccentricity * eccentricity) * Math.sin(eccentricAnomaly);
  const trueAnomaly = Math.atan2(yOrbit, xOrbit);
  const radius = Math.hypot(xOrbit, yOrbit);
  const inclination = inclinationDeg * DEG;
  const node = nodeDeg * DEG;
  const argument = trueAnomaly + (perihelionDeg - nodeDeg) * DEG;
  const x = radius * (Math.cos(node) * Math.cos(argument) - Math.sin(node) * Math.sin(argument) * Math.cos(inclination));
  const y = radius * (Math.sin(node) * Math.cos(argument) + Math.cos(node) * Math.sin(argument) * Math.cos(inclination));
  const z = radius * Math.sin(argument) * Math.sin(inclination);
  return { x, y, z };
}

function planetPosition(body: keyof typeof PLANETS, days: number): OrbitVectorAU {
  const elements = PLANETS[body];
  const centuries = days / 36525;
  const epochCenturies = GAME_EPOCH_DAYS_FROM_J2000 / 36525;
  const elapsedCenturies = (days - GAME_EPOCH_DAYS_FROM_J2000) / 36525;
  const perihelion = elements.perihelion + elements.perihelionRate * centuries;
  const meanAnomalyAtStart = (elements.meanLongitude - elements.perihelion)
    + (elements.meanLongitudeRate - elements.perihelionRate) * epochCenturies;
  const meanAnomaly = (meanAnomalyAtStart
    + (elements.meanLongitudeRate - elements.perihelionRate) * elapsedCenturies) * DEG;
  return orbitalPoint(
    elements.a + elements.aRate * centuries,
    elements.e + elements.eRate * centuries,
    elements.inclination + elements.inclinationRate * centuries,
    elements.node + elements.nodeRate * centuries,
    perihelion,
    meanAnomaly
  );
}

function moonPosition(days: number): OrbitVectorAU {
  const node = MOON.node + MOON.nodeRate * days;
  const argument = MOON.argument + MOON.argumentRate * days;
  const meanAtStart = MOON.meanAnomaly + MOON.meanAnomalyRate * GAME_EPOCH_DAYS_FROM_J2000;
  const elapsed = days - GAME_EPOCH_DAYS_FROM_J2000;
  const relative = orbitalPoint(MOON.a, MOON.e, MOON.inclination, node, node + argument,
    (meanAtStart + MOON.meanAnomalyRate * elapsed) * DEG);
  const earth = planetPosition("earth", days);
  return { x: earth.x + relative.x, y: earth.y + relative.y, z: earth.z + relative.z };
}

function asteroidPosition(id: string, days: number, phase?: number): OrbitVectorAU {
  const startPhase = phase ?? ASTEROID_PHASES[id] ?? 0;
  const angle = (startPhase + days / (365.25 * 3.2) * 360) * DEG;
  return { x: 1.68 * Math.cos(angle), y: 1.68 * Math.sin(angle), z: 0 };
}

export function getBodyPositionAU(bodyId: string, simHours: number): OrbitVectorAU {
  const days = daysSinceJ2000(simHours);
  if (bodyId === "earth") return planetPosition("earth", days);
  if (bodyId === "luna" || bodyId === "moon") return moonPosition(days);
  if (bodyId === "mars") return planetPosition("mars", days);
  if (bodyId === "mercury") return planetPosition("mercury", days);
  if (bodyId === "venus") return planetPosition("venus", days);
  if (bodyId.startsWith("belt-prospect-")) return asteroidPosition(bodyId, days);
  return planetPosition("earth", days);
}

/** Position of an economic location in the same AU frame used by the orbital map. */
export function getLocationPositionAU(location: Location, simHours: number): OrbitVectorAU {
  const profile = location.worldProfileId ?? location.id;
  if (profile === "earth" || location.id === "earth-surface") return getBodyPositionAU("earth", simHours);
  if (profile === "luna-surface" || location.id === "luna-surface") return getBodyPositionAU("luna", simHours);
  if (profile === "mars" || location.id === "mars" || location.id === "mars-surface") return getBodyPositionAU("mars", simHours);
  if (profile.startsWith("belt-prospect-") || location.id.startsWith("belt-prospect-")) {
    const id = profile.startsWith("belt-prospect-") ? profile : location.id;
    return asteroidPosition(id, daysSinceJ2000(simHours), location.orbitalPhaseDeg);
  }
  if (typeof location.orbitalRadiusAU === "number" && Number.isFinite(location.orbitalRadiusAU)) {
    const angle = (location.orbitalPhaseDeg ?? 0) * DEG;
    return { x: location.orbitalRadiusAU * Math.cos(angle), y: location.orbitalRadiusAU * Math.sin(angle), z: 0 };
  }
  // Deterministic Earth-orbit fallback until custom economic sites are assigned
  // an authored celestial identity and orbital elements.
  const hash = [...location.id].reduce((sum, character) => (sum * 31 + character.charCodeAt(0)) >>> 0, 7);
  const angle = (hash % 360) * DEG;
  return { x: Math.cos(angle), y: Math.sin(angle), z: 0 };
}

export function distanceAU(a: OrbitVectorAU, b: OrbitVectorAU): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function interpolateOrbitPosition(start: OrbitVectorAU, end: OrbitVectorAU, fraction: number): OrbitVectorAU {
  const t = Math.max(0, Math.min(1, fraction));
  return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t, z: start.z + (end.z - start.z) * t };
}
