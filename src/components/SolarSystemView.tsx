import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, LocateFixed, Lock, Minus, Plus, RotateCcw, Rocket, Unlock } from "lucide-react";
import { COMMODITIES } from "../sim/seed";
import { formatDuration, formatGameDate, getDesign } from "../sim/engine";
import type { CelestialBody, GameState } from "../sim/types";
import { getBodyPositionAU, getLocationPositionAU } from "../sim/orbits";
import { getJourneyPosition as getCalculatedJourneyPosition } from "../sim/travel";
import { getRenderInterpolationHours } from "../sim/time";
import { centerMapOnPoint, zoomMapAtPoint } from "./mapNavigation";

type Props = {
  ships: GameState["ships"];
  locations: GameState["locations"];
  bodies: readonly CelestialBody[];
  simHours: number;
  speed: number;
  paused: boolean;
  selectedShipId: string;
  hoveredShipId: string;
  selectedBodyId: string;
  onSelectBody: (id: string) => void;
  onSelectShip: (id: string) => void;
  onHoverShip: (id: string) => void;
  onOpenShip: (id: string) => void;
};

type PlanetOrbit = {
  semiMajorAxisAU: number;
  semiMajorAxisRate: number;
  eccentricity: number;
  eccentricityRate: number;
  inclinationDeg: number;
  inclinationRate: number;
  ascendingNodeDeg: number;
  ascendingNodeRate: number;
  perihelionLongitudeDeg: number;
  perihelionRate: number;
  meanLongitudeDeg: number;
  meanLongitudeRate: number;
  siderealRotationDays: number;
  axialTiltDeg: number;
  siderealOrbitDays: number;
};

type OrbitSnapshot = {
  semiMajorAxisAU: number;
  eccentricity: number;
  inclinationDeg: number;
  ascendingNodeDeg: number;
  perihelionLongitudeDeg: number;
};

type Point = { x: number; y: number };
type SystemPositions = {
  mercury: Point;
  venus: Point;
  earth: Point;
  moon: Point;
  mars: Point;
  asteroids: Record<string, Point>;
};

type HitTarget = { kind: "body" | "ship"; id: string; x: number; y: number; radius: number };

const GAME_EPOCH_DAYS_FROM_J2000 = 29219.5;

const PLANET_ELEMENTS: Record<"mercury" | "venus" | "earth" | "mars", PlanetOrbit> = {
  mercury: {
    semiMajorAxisAU: .38709843, semiMajorAxisRate: 0,
    eccentricity: .20563661, eccentricityRate: .00002123,
    inclinationDeg: 7.00559432, inclinationRate: -.00590158,
    ascendingNodeDeg: 48.33961819, ascendingNodeRate: -.12214182,
    perihelionLongitudeDeg: 77.45771895, perihelionRate: .15940013,
    meanLongitudeDeg: 252.25166724, meanLongitudeRate: 149472.67486623,
    siderealRotationDays: 58.6462, axialTiltDeg: .034, siderealOrbitDays: 87.9691
  },
  venus: {
    semiMajorAxisAU: .72332102, semiMajorAxisRate: -.00000026,
    eccentricity: .00676399, eccentricityRate: -.00005107,
    inclinationDeg: 3.39777545, inclinationRate: .00043494,
    ascendingNodeDeg: 76.67261496, ascendingNodeRate: -.27274174,
    perihelionLongitudeDeg: 131.76755713, perihelionRate: .05679648,
    meanLongitudeDeg: 181.97970850, meanLongitudeRate: 58517.81560260,
    siderealRotationDays: 243.018, axialTiltDeg: 177.36, siderealOrbitDays: 224.701
  },
  earth: {
    semiMajorAxisAU: 1.00000018, semiMajorAxisRate: -.00000003,
    eccentricity: .01673163, eccentricityRate: -.00003661,
    inclinationDeg: -.00054346, inclinationRate: -.01337178,
    ascendingNodeDeg: -5.11260389, ascendingNodeRate: -.24123856,
    perihelionLongitudeDeg: 102.93005885, perihelionRate: .31795260,
    meanLongitudeDeg: 100.46691572, meanLongitudeRate: 35999.37306329,
    siderealRotationDays: .99726968, axialTiltDeg: 23.44, siderealOrbitDays: 365.25636
  },
  mars: {
    semiMajorAxisAU: 1.52371243, semiMajorAxisRate: .00000097,
    eccentricity: .09336511, eccentricityRate: .00009149,
    inclinationDeg: 1.85181869, inclinationRate: -.00724757,
    ascendingNodeDeg: 49.71320984, ascendingNodeRate: -.26852431,
    perihelionLongitudeDeg: -23.91744784, perihelionRate: .45223625,
    meanLongitudeDeg: -4.56813164, meanLongitudeRate: 19140.29934243,
    siderealRotationDays: 1.02595676, axialTiltDeg: 25.19, siderealOrbitDays: 686.98
  }
};

type MoonElements = {
  semiMajorAxisAU: number;
  eccentricity: number;
  inclinationDeg: number;
  ascendingNodeAtJ2000Deg: number;
  ascendingNodeRateDegPerDay: number;
  argumentOfPerigeeAtJ2000Deg: number;
  argumentOfPerigeeRateDegPerDay: number;
  meanAnomalyAtJ2000Deg: number;
  meanAnomalyRateDegPerDay: number;
  siderealRotationDays: number;
  axialTiltDeg: number;
};

const MOON_ELEMENTS: MoonElements = {
  semiMajorAxisAU: .00256955529,
  eccentricity: .0549,
  inclinationDeg: 5.145,
  ascendingNodeAtJ2000Deg: 125.08,
  ascendingNodeRateDegPerDay: -.0529538,
  argumentOfPerigeeAtJ2000Deg: 318.15,
  argumentOfPerigeeRateDegPerDay: .1643573,
  meanAnomalyAtJ2000Deg: 115.3654,
  meanAnomalyRateDegPerDay: 13.0649929,
  siderealRotationDays: 27.321661,
  axialTiltDeg: 1.542
};

function radians(degrees: number): number { return degrees * Math.PI / 180; }
function daysSinceJ2000(simHours: number): number { return GAME_EPOCH_DAYS_FROM_J2000 + simHours / 24; }

function solveKepler(meanAnomaly: number, eccentricity: number): number {
  let eccentricAnomaly = meanAnomaly;
  for (let iteration = 0; iteration < 10; iteration += 1) {
    const delta = (eccentricAnomaly - eccentricity * Math.sin(eccentricAnomaly) - meanAnomaly)
      / (1 - eccentricity * Math.cos(eccentricAnomaly));
    eccentricAnomaly -= delta;
    if (Math.abs(delta) < 1e-10) break;
  }
  return eccentricAnomaly;
}

function planetSnapshot(elements: PlanetOrbit, days: number): { orbit: OrbitSnapshot; meanAnomaly: number } {
  const centuries = days / 36525;
  const epochCenturies = GAME_EPOCH_DAYS_FROM_J2000 / 36525;
  const elapsedCenturies = (days - GAME_EPOCH_DAYS_FROM_J2000) / 36525;
  const perihelion = elements.perihelionLongitudeDeg + elements.perihelionRate * centuries;
  const meanAnomalyAtGameStart =
    (elements.meanLongitudeDeg - elements.perihelionLongitudeDeg)
    + (elements.meanLongitudeRate - elements.perihelionRate) * epochCenturies;
  return {
    orbit: {
      semiMajorAxisAU: elements.semiMajorAxisAU + elements.semiMajorAxisRate * centuries,
      eccentricity: elements.eccentricity + elements.eccentricityRate * centuries,
      inclinationDeg: elements.inclinationDeg + elements.inclinationRate * centuries,
      ascendingNodeDeg: elements.ascendingNodeDeg + elements.ascendingNodeRate * centuries,
      perihelionLongitudeDeg: perihelion
    },
    meanAnomaly: radians(meanAnomalyAtGameStart + (elements.meanLongitudeRate - elements.perihelionRate) * elapsedCenturies)
  };
}

function moonSnapshot(days: number): { orbit: OrbitSnapshot; meanAnomaly: number } {
  const node = MOON_ELEMENTS.ascendingNodeAtJ2000Deg + MOON_ELEMENTS.ascendingNodeRateDegPerDay * days;
  const argument = MOON_ELEMENTS.argumentOfPerigeeAtJ2000Deg + MOON_ELEMENTS.argumentOfPerigeeRateDegPerDay * days;
  const moonMeanAnomalyAtGameStart =
    MOON_ELEMENTS.meanAnomalyAtJ2000Deg
    + MOON_ELEMENTS.meanAnomalyRateDegPerDay * GAME_EPOCH_DAYS_FROM_J2000;
  const elapsedSinceGameStart = days - GAME_EPOCH_DAYS_FROM_J2000;
  return {
    orbit: {
      semiMajorAxisAU: MOON_ELEMENTS.semiMajorAxisAU,
      eccentricity: MOON_ELEMENTS.eccentricity,
      inclinationDeg: MOON_ELEMENTS.inclinationDeg,
      ascendingNodeDeg: node,
      perihelionLongitudeDeg: node + argument
    },
    meanAnomaly: radians(moonMeanAnomalyAtGameStart + MOON_ELEMENTS.meanAnomalyRateDegPerDay * elapsedSinceGameStart)
  };
}

// The orbital solution uses the standard right-handed astronomical frame:
// prograde motion is anti-clockwise when viewed from the Solar north pole.
// Canvas +Y points down, so invert Y at the final display-projection boundary.
function orbitalPoint(orbit: OrbitSnapshot, meanAnomaly: number): Point {
  const eccentricAnomaly = solveKepler(meanAnomaly, orbit.eccentricity);
  const xOrbit = orbit.semiMajorAxisAU * (Math.cos(eccentricAnomaly) - orbit.eccentricity);
  const yOrbit = orbit.semiMajorAxisAU * Math.sqrt(1 - orbit.eccentricity * orbit.eccentricity) * Math.sin(eccentricAnomaly);
  const trueAnomaly = Math.atan2(yOrbit, xOrbit);
  const radius = Math.hypot(xOrbit, yOrbit);
  const inclination = radians(orbit.inclinationDeg);
  const node = radians(orbit.ascendingNodeDeg);
  const argumentOfPerihelion = radians(orbit.perihelionLongitudeDeg - orbit.ascendingNodeDeg);
  const argument = trueAnomaly + argumentOfPerihelion;
  const x = radius * (Math.cos(node) * Math.cos(argument) - Math.sin(node) * Math.sin(argument) * Math.cos(inclination));
  const y = radius * (Math.sin(node) * Math.cos(argument) + Math.cos(node) * Math.sin(argument) * Math.cos(inclination));
  return { x, y: -y };
}

const MOON_VISUAL_STRETCH = 8; // Strategic-map projection only; simulation coordinates remain physical.

function projectMapPosition(position: { x: number; y: number; z: number }, simHours: number): Point {
  const earth = getBodyPositionAU("earth", simHours);
  const offsetX = position.x - earth.x;
  const offsetY = position.y - earth.y;
  const localDistance = Math.hypot(offsetX, offsetY, position.z - earth.z);
  // The Earth–Luna system is too small to inspect at system-map scale.
  // Stretch this local region consistently for bodies, locations and ships.
  const stretch = localDistance > 1e-8 && localDistance < 0.01 ? MOON_VISUAL_STRETCH : 1;
  return { x: earth.x + offsetX * stretch, y: -(earth.y + offsetY * stretch) };
}

function getSystemPositions(simHours: number): SystemPositions {
  const point = (id: string): Point => projectMapPosition(getBodyPositionAU(id, simHours), simHours);
  return {
    mercury: point("mercury"),
    venus: point("venus"),
    earth: point("earth"),
    moon: point("luna"),
    mars: point("mars"),
    asteroids: Object.fromEntries(["belt-prospect-01", "belt-prospect-02", "belt-prospect-03", "belt-prospect-04"]
      .map((id) => [id, point(id)]))
  };
}

function locationPoint(locationId: string, positions: SystemPositions, locations: GameState["locations"], simHours: number): Point {
  if (locationId === "earth-orbit" || locationId === "earth-orbit-station") {
    return { x: positions.earth.x + .035, y: positions.earth.y - .025 };
  }
  if (locationId === "luna-surface" || locationId === "luna") return positions.moon;
  if (locationId === "mars-surface" || locationId === "mars") return positions.mars;
  if (locationId === "earth-surface" || locationId === "earth") return positions.earth;
  const location = locations.find((item) => item.id === locationId);
  if (location) {
    return projectMapPosition(getLocationPositionAU(location, simHours), simHours);
  }
  if (locationId.startsWith("belt-prospect-")) return positions.asteroids[locationId] ?? positions.earth;
  return positions.earth;
}

function interpolateQuadratic(start: Point, control: Point, end: Point, t: number): Point {
  const oneMinus = 1 - t;
  return {
    x: oneMinus * oneMinus * start.x + 2 * oneMinus * t * control.x + t * t * end.x,
    y: oneMinus * oneMinus * start.y + 2 * oneMinus * t * control.y + t * t * end.y
  };
}

function drawPlanet(ctx: CanvasRenderingContext2D, point: Point, radius: number, color: string, label: string, scale: number, selected: boolean, hitTargets: HitTarget[], bodyId: string, centerX = 0, centerY = 0): void {
  ctx.beginPath();
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (selected) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius + 5 / scale, 0, Math.PI * 2);
    ctx.strokeStyle = "#a9f0b0";
    ctx.lineWidth = 1 / scale;
    ctx.stroke();
  }
  ctx.fillStyle = "#63e66e";
  ctx.font = (11 / scale) + "px monospace";
  ctx.textBaseline = "middle";
  ctx.fillText(label, point.x + radius + 7 / scale, point.y - radius - 5 / scale);
  hitTargets.push({ kind: "body", id: bodyId, x: centerX + point.x * scale, y: centerY + point.y * scale, radius: Math.max(radius * scale + 7, 10) });
}

function drawShipMarker(ctx: CanvasRenderingContext2D, point: Point, color: string, scale: number, selected: boolean): void {
  const size = 5 / scale;
  ctx.save();
  ctx.translate(point.x, point.y);
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * .72, -size * .65);
  ctx.lineTo(-size * .72, size * .65);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (selected) {
    ctx.beginPath();
    ctx.arc(0, 0, size * 1.9, 0, Math.PI * 2);
    ctx.strokeStyle = "#d4f5ff";
    ctx.lineWidth = 1 / scale;
    ctx.stroke();
  }
  ctx.restore();
}

export default function SolarSystemView(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  const transformRef = useRef({ panX: 0, panY: 0, zoom: 1 });
  const [zoomDisplay, setZoomDisplay] = useState(1);
  const [cameraLocked, setCameraLocked] = useState(false);
  const cameraLockedRef = useRef(false);
  const hitTargetsRef = useRef<HitTarget[]>([]);

  const setMapZoom = (nextZoom: number, anchor?: Point) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    transformRef.current = zoomMapAtPoint(
      transformRef.current,
      { x: anchor?.x ?? width / 2, y: anchor?.y ?? height / 2 },
      { width, height },
      nextZoom
    );
    setZoomDisplay(transformRef.current.zoom);
  };

  const resetMapView = () => {
    transformRef.current = { panX: 0, panY: 0, zoom: 1 };
    setZoomDisplay(1);
  };

  const focusSelectedBody = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const positions = getSystemPositions(propsRef.current.simHours);
    const id = propsRef.current.selectedBodyId;
    let point: Point = { x: 0, y: 0 };
    if (id === "mercury" || id === "venus" || id === "earth" || id === "mars") point = positions[id];
    else if (id === "luna") point = positions.moon;
    else if (id.startsWith("belt-prospect-")) point = positions.asteroids[id] ?? point;
    else if (id === "earth-orbit-station") point = { x: positions.earth.x + .035, y: positions.earth.y - .025 };
    transformRef.current = centerMapOnPoint(
      { ...transformRef.current, zoom: Math.max(transformRef.current.zoom, 160) },
      point,
      { width: rect.width, height: rect.height }
    );
    setZoomDisplay(transformRef.current.zoom);
  };
  const tickRef = useRef({ at: 0 });
  propsRef.current = props;
  cameraLockedRef.current = cameraLocked;

  useEffect(() => { tickRef.current.at = performance.now(); }, [props.simHours, props.paused, props.speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let animationFrame = 0;
    let width = 1;
    let height = 1;
    let dpr = 1;
    let pointerDown: { x: number; y: number; lastX: number; lastY: number } | null = null;
    let didDrag = false;
    let suppressClick = false;
    let hoverTarget: HitTarget | undefined;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const stars = Array.from({ length: 180 }, (_, index) => {
      const a = Math.sin(index * 127.1 + 19.19) * 43758.5453;
      const b = Math.sin(index * 311.7 + 7.23) * 24634.6345;
      return {
        x: (a - Math.floor(a)) * 1,
        y: (b - Math.floor(b)) * 1,
        r: .35 + ((index * 13) % 7) * .11,
        alpha: .16 + ((index * 17) % 7) * .055
      };
    });

    const findHit = (x: number, y: number) => {
      let best: HitTarget | undefined;
      let bestDistance = Infinity;
      for (const target of hitTargetsRef.current) {
        const distance = Math.hypot(x - target.x, y - target.y);
        const shipTieBreak = target.kind === "ship" && best?.kind !== "ship" && distance <= bestDistance + 2;
        if (distance <= target.radius + 3 && (distance < bestDistance - 2 || shipTieBreak)) {
          best = target;
          bestDistance = distance;
        }
      }
      return best;
    };

    const draw = () => {
      const current = propsRef.current;
      const fraction = getRenderInterpolationHours((performance.now() - tickRef.current.at) / 1000, current.speed, current.paused);
      const gameTime = current.simHours + fraction;
      const days = daysSinceJ2000(gameTime);
      const positions = getSystemPositions(gameTime);
      const transform = transformRef.current;
      const baseScale = Math.min(width, height) * .40 / 1.68;
      const scale = baseScale * transform.zoom;
      const centerX = width / 2 + transform.panX;
      const centerY = height / 2 + transform.panY;
      const hitTargets: HitTarget[] = [];

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#020718";
      ctx.fillRect(0, 0, width, height);
      for (const star of stars) {
        ctx.beginPath();
        ctx.arc(star.x * width, star.y * height, star.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(139,165,199," + star.alpha + ")";
        ctx.fill();
      }

      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.scale(scale, scale);

      const planets = [
        { key: "mercury" as const, bodyId: "mercury", name: "Mercury", color: "#a7adb4", radius: 3.0 },
        { key: "venus" as const, bodyId: "venus", name: "Venus", color: "#d8bf91", radius: 3.5 },
        { key: "earth" as const, bodyId: "earth", name: "Earth", color: "#68baf0", radius: 5.2 },
        { key: "mars" as const, bodyId: "mars", name: "Mars", color: "#dc9876", radius: 4.1 }
      ];

      // Thin Keplerian orbit tracks, matching the Aurora-style information map.
      for (const planet of planets) {
        const snapshot = planetSnapshot(PLANET_ELEMENTS[planet.key], days);
        ctx.beginPath();
        for (let i = 0; i <= 240; i += 1) {
          const point = orbitalPoint(snapshot.orbit, i / 240 * Math.PI * 2);
          if (i === 0) ctx.moveTo(point.x, point.y); else ctx.lineTo(point.x, point.y);
        }
        ctx.closePath();
        ctx.strokeStyle = planet.key === "earth" ? "rgba(65,205,91,.88)" : "rgba(52,155,69,.72)";
        ctx.lineWidth = 1 / scale;
        ctx.stroke();
      }

      // The Moon's orbit is deliberately enlarged for a readable strategic map.
      const moon = moonSnapshot(days);
      ctx.beginPath();
      for (let i = 0; i <= 160; i += 1) {
        const offset = orbitalPoint(moon.orbit, i / 160 * Math.PI * 2);
        const point = { x: offset.x * MOON_VISUAL_STRETCH, y: offset.y * MOON_VISUAL_STRETCH };
        if (i === 0) ctx.moveTo(point.x + positions.earth.x, point.y + positions.earth.y);
        else ctx.lineTo(point.x + positions.earth.x, point.y + positions.earth.y);
      }
      ctx.closePath();
      ctx.strokeStyle = "rgba(88,189,105,.62)";
      ctx.lineWidth = 1 / scale;
      ctx.stroke();

      // Central star and planetary markers.
      ctx.beginPath();
      ctx.arc(0, 0, 5.8 / scale, 0, Math.PI * 2);
      ctx.fillStyle = "#ffe16a";
      ctx.fill();
      ctx.fillStyle = "#d7cf92";
      ctx.font = (10 / scale) + "px monospace";
      ctx.fillText("SOL", 10 / scale, 3 / scale);
      if (current.selectedBodyId === "sol") {
        ctx.beginPath();
        ctx.arc(0, 0, 11 / scale, 0, Math.PI * 2);
        ctx.strokeStyle = "#d4f5ff";
        ctx.lineWidth = 1 / scale;
        ctx.stroke();
      }
      hitTargets.push({ kind: "body", id: "sol", x: centerX, y: centerY, radius: 12 });

      for (const planet of planets) {
        const point = positions[planet.key];
        drawPlanet(ctx, point, planet.radius * Math.pow(transform.zoom, .65) / scale, planet.color, planet.name, scale,
          current.selectedBodyId === planet.bodyId, hitTargets, planet.bodyId, centerX, centerY);
      }

      const moonPoint = positions.moon;
      drawPlanet(ctx, moonPoint, 2.5 * Math.pow(transform.zoom, .65) / scale, "#d7dde2", "Luna", scale,
        current.selectedBodyId === "luna", hitTargets, "luna", centerX, centerY);

      // Asteroid identities come from the body catalogue, not the economic-location list.
      for (const body of current.bodies.filter((item) => item.kind === "asteroid")) {
        const point = positions.asteroids[body.id];
        if (!point) continue;
        drawPlanet(ctx, point, 2.0 * Math.pow(transform.zoom, .65) / scale, "#c5a27b", body.name.replace("Belt Prospect ", "Belt "), scale,
          current.selectedBodyId === body.id, hitTargets, body.id, centerX, centerY);
      }

      // Earth orbital station is an infrastructure icon linked to the single Earth market.
      const stationPoint = { x: positions.earth.x + .035, y: positions.earth.y - .025 };
      const stationSize = 4.5 / scale;
      ctx.strokeStyle = "#83cfff";
      ctx.lineWidth = 1.1 / scale;
      ctx.strokeRect(stationPoint.x - stationSize, stationPoint.y - stationSize, stationSize * 2, stationSize * 2);
      ctx.fillStyle = "#83cfff";
      ctx.font = (8 / scale) + "px monospace";
      ctx.fillText("STN", stationPoint.x + stationSize + 4 / scale, stationPoint.y - 3 / scale);
      if (current.selectedBodyId === "earth-orbit-station") {
        ctx.strokeStyle = "#d4f5ff";
        ctx.lineWidth = 1 / scale;
        ctx.strokeRect(stationPoint.x - stationSize - 3 / scale, stationPoint.y - stationSize - 3 / scale, (stationSize + 3 / scale) * 2, (stationSize + 3 / scale) * 2);
      }
      hitTargets.push({ kind: "body", id: "earth-orbit-station", x: centerX + stationPoint.x * scale, y: centerY + stationPoint.y * scale, radius: Math.max(10, stationSize * scale + 3) });

      // Settlement / survey markers and moving company vessels.
      const dockedCounts = new Map<string, number>();
      const shipPositions = new Map<string, Point>();
      for (const ship of current.ships) {
        const selected = ship.id === current.selectedShipId || ship.id === current.hoveredShipId;
        const color = ship.status === "in_transit" ? "#ffe16a" : "#8de6a0";
        let point: Point;
        if (ship.status === "in_transit" && ship.destinationId) {
          const originLocation = current.locations.find((item) => item.id === ship.locationId);
          const plan = ship.journeyPlan;
          const start = plan
            ? { x: plan.originPositionAU.x, y: plan.originPositionAU.y }
            : locationPoint(ship.locationId, positions, current.locations, gameTime);
          const end = plan
            ? { x: plan.predictedDestinationPositionAU.x, y: plan.predictedDestinationPositionAU.y }
            : locationPoint(ship.destinationId, positions, current.locations, gameTime);
          const elapsed = (ship.journeyElapsedHours ?? Math.max(0, ship.journeyTotalHours - ship.journeyRemainingHours)) + fraction;
          if (plan && originLocation) {
            point = (() => {
              return projectMapPosition(getCalculatedJourneyPosition(plan, elapsed, originLocation), plan.departureHours + elapsed);
            })();
            ctx.beginPath();
            for (let sample = 0; sample <= 32; sample += 1) {
              const sampleHours = plan.totalHours * sample / 32;
              const samplePosition = projectMapPosition(getCalculatedJourneyPosition(plan, sampleHours, originLocation), plan.departureHours + sampleHours);
              if (sample === 0) ctx.moveTo(samplePosition.x, samplePosition.y);
              else ctx.lineTo(samplePosition.x, samplePosition.y);
            }
          } else {
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const control = { x: (start.x + end.x) / 2 - dy * .12, y: (start.y + end.y) / 2 + dx * .12 };
            const progress = Math.max(0, Math.min(1, elapsed / Math.max(1, ship.journeyTotalHours)));
            point = interpolateQuadratic(start, control, end, progress);
            ctx.beginPath();
            ctx.moveTo(start.x, start.y);
            ctx.quadraticCurveTo(control.x, control.y, end.x, end.y);
          }
          ctx.setLineDash([.025, .035]);
          ctx.strokeStyle = "rgba(117,190,232,.65)";
          ctx.lineWidth = 1 / scale;
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          const anchor = locationPoint(ship.locationId, positions, current.locations, gameTime);
          const index = dockedCounts.get(ship.locationId) ?? 0;
          dockedCounts.set(ship.locationId, index + 1);
          const angle = index * 2.399;
          // Docked vessels are offset in screen pixels, not astronomical units.
          // A fixed AU offset made Luna-based ships look as if they were orbiting far away
          // and pushed them off-screen when the player entered a planetary close-up.
          const radius = (12 + Math.floor(index / 5) * 8) / scale;
          point = { x: anchor.x + Math.cos(angle) * radius, y: anchor.y + Math.sin(angle) * radius };
        }
        shipPositions.set(ship.id, point);
        drawShipMarker(ctx, point, selected ? "#f7f0ac" : color, scale, selected);
        hitTargets.push({ kind: "ship", id: ship.id, x: centerX + point.x * scale, y: centerY + point.y * scale, radius: Math.max(10, 7 / scale * scale) });
      }

      // A small fixed marker at Mars indicates the initial survey presence.
      const marsPoint = positions.mars;
      ctx.beginPath();
      ctx.arc(marsPoint.x, marsPoint.y, 2.2 / scale, 0, Math.PI * 2);
      ctx.fillStyle = "#e8ac86";
      ctx.fill();

      if (cameraLockedRef.current) {
        const lockBodyId = current.selectedBodyId;
        const lockShipId = current.selectedShipId;
        let lockPoint: Point | undefined;
        if (lockShipId) lockPoint = shipPositions.get(lockShipId);
        if (!lockPoint) {
          if (lockBodyId === "sol") lockPoint = { x: 0, y: 0 };
          else if (lockBodyId === "mercury" || lockBodyId === "venus" || lockBodyId === "earth" || lockBodyId === "mars") lockPoint = positions[lockBodyId];
          else if (lockBodyId === "luna") lockPoint = positions.moon;
          else if (lockBodyId.startsWith("belt-prospect-")) lockPoint = positions.asteroids[lockBodyId];
          else if (lockBodyId === "earth-orbit-station") lockPoint = { x: positions.earth.x + .035, y: positions.earth.y - .025 };
        }
        if (lockPoint) transformRef.current = centerMapOnPoint(transformRef.current, lockPoint, { width, height });
      }

      ctx.restore();
      hitTargetsRef.current = hitTargets;
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      pointerDown = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY };
      didDrag = false;
      suppressClick = false;
      canvas.setPointerCapture?.(event.pointerId);
    };
    const handlePointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (pointerDown) {
        const dx = event.clientX - pointerDown.lastX;
        const dy = event.clientY - pointerDown.lastY;
        if (Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 4) didDrag = true;
        if (didDrag) {
          if (cameraLockedRef.current) setCameraLocked(false);
          transformRef.current.panX += dx;
          transformRef.current.panY += dy;
          pointerDown.lastX = event.clientX;
          pointerDown.lastY = event.clientY;
          canvas.style.cursor = "grabbing";
          return;
        }
      }
      hoverTarget = findHit(x, y);
      canvas.style.cursor = hoverTarget ? "pointer" : pointerDown ? "grabbing" : "grab";
      propsRef.current.onHoverShip(hoverTarget?.kind === "ship" ? hoverTarget.id : "");
    };
    const handlePointerUp = (event: PointerEvent) => {
      suppressClick = didDrag;
      pointerDown = null;
      didDrag = false;
      try { if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId); } catch { /* Pointer capture is best-effort. */ }
    };
    const handlePointerLeave = () => {
      pointerDown = null;
      didDrag = false;
      hoverTarget = undefined;
      canvas.style.cursor = "grab";
      propsRef.current.onHoverShip("");
    };
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const cursorX = event.clientX - rect.left;
      const cursorY = event.clientY - rect.top;
      const newZoom = transformRef.current.zoom * Math.exp(-event.deltaY * .00135);
      transformRef.current = zoomMapAtPoint(
        transformRef.current,
        { x: cursorX, y: cursorY },
        { width, height },
        newZoom
      );
      setZoomDisplay(transformRef.current.zoom);
    };

    const handleClick = (event: MouseEvent) => {
      if (suppressClick) { suppressClick = false; return; }
      const rect = canvas.getBoundingClientRect();
      const target = findHit(event.clientX - rect.left, event.clientY - rect.top);
      if (!target) { propsRef.current.onSelectShip(""); return; }
      if (target.kind === "ship") propsRef.current.onSelectShip(target.id);
      else { propsRef.current.onSelectShip(""); propsRef.current.onSelectBody(target.id); }
    };

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", handlePointerUp);
    canvas.addEventListener("pointercancel", handlePointerLeave);
    canvas.addEventListener("pointerleave", handlePointerLeave);
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    canvas.addEventListener("click", handleClick);
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());

    const animate = () => {
      draw();
      animationFrame = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(animationFrame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerUp);
      canvas.removeEventListener("pointercancel", handlePointerLeave);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      canvas.removeEventListener("wheel", handleWheel);
      canvas.removeEventListener("click", handleClick);
    };
  }, []);

  const focusedShip = props.ships.find((ship) => ship.id === props.hoveredShipId)
    ?? props.ships.find((ship) => ship.id === props.selectedShipId);
  const origin = focusedShip ? props.locations.find((location) => location.id === focusedShip.locationId) : undefined;
  const destination = focusedShip?.destinationId ? props.locations.find((location) => location.id === focusedShip.destinationId) : undefined;
  const design = focusedShip ? getDesign(focusedShip.designId) : undefined;
  const cargo = focusedShip ? COMMODITIES.filter((item) => (focusedShip.cargo[item.id] ?? 0) > 0) : [];
  const eta = focusedShip?.status === "in_transit" ? props.simHours + focusedShip.journeyRemainingHours : undefined;
  const etaClock = eta === undefined ? "" : String(Math.floor(eta % 24)).padStart(2, "0") + ":00";

  return (
    <div className="system-map-wrap realistic-map-wrap">
      <div className="realistic-space-stage aurora-map-stage">
        <canvas ref={canvasRef} className="solar-system-canvas aurora-system-canvas" aria-label="Aurora-style 2D Solar System map with live orbital tracks, planet positions and spacecraft. Drag to pan, scroll to zoom, click to inspect." role="img" />
        <div className="aurora-map-caption">
          <span>SOL SYSTEM · TOP-DOWN PLOT</span>
          <span>DRAG TO PAN · SCROLL TO ZOOM · PROGRADE ORBITS</span>
        </div>
        <div className="map-navigation-controls" role="group" aria-label="Map navigation controls">
          <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => setMapZoom(transformRef.current.zoom * 1.35)}><Plus size={15}/></button>
          <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => setMapZoom(transformRef.current.zoom / 1.35)}><Minus size={15}/></button>
          <span className="map-zoom-readout">{Math.round(zoomDisplay * 100)}%</span>
          <i/>
          <button type="button" aria-label="Focus selected celestial body" title="Focus selected body" onClick={focusSelectedBody}><LocateFixed size={14}/></button>
          <button type="button" aria-label={cameraLocked ? "Unlock camera" : "Lock camera to selection"} aria-pressed={cameraLocked} title={cameraLocked ? "Unlock camera" : "Lock camera to selected body or vessel"} onClick={() => setCameraLocked((locked) => !locked)}>{cameraLocked ? <Lock size={14}/> : <Unlock size={14}/>}</button>
          <button type="button" aria-label="Reset map view" title="Reset map view" onClick={() => { setCameraLocked(false); resetMapView(); }}><RotateCcw size={14}/></button>
        </div>
        <div className="aurora-map-legend">
          <span><i className="aurora-key orbit-key" /> ORBITAL PATH</span>
          <span><i className="aurora-key planet-key" /> PLANET / MARKET</span>
          <span><i className="aurora-key ship-key" /> COMPANY VESSEL</span>
        </div>
        {focusedShip && design ? (
          <div className="map-ship-inspector">
            <div className="map-inspector-top">
              <div className="map-inspector-identity">
                <span className="map-inspector-icon"><Rocket size={16} /></span>
                <div><div className="eyebrow">VESSEL TRACKING · {focusedShip.id}</div><strong>{focusedShip.name}</strong><span>{design.name} · {design.propulsion}</span></div>
              </div>
              <div className={ "map-inspector-status " + focusedShip.status }>{focusedShip.status === "in_transit" ? "IN TRANSIT" : focusedShip.status.toUpperCase()}</div>
            </div>
            <div className="map-inspector-route">
              <div><span>ROUTE</span><strong>{origin?.name ?? "Unknown"} {destination ? "→ " + destination.name : "· Docked"}</strong></div>
              <div><span>{eta === undefined ? "CURRENT LOCATION" : "ARRIVAL ESTIMATE"}</span><strong>{eta === undefined ? (origin?.name ?? "Unknown") : formatGameDate(eta) + " · " + etaClock}</strong></div>
              <div><span>{eta === undefined ? "CAPACITY" : "TIME REMAINING"}</span><strong>{eta === undefined ? design.capacityT + " t" : formatDuration(focusedShip.journeyRemainingHours)}</strong></div>
            </div>
            <div className="map-inspector-bottom">
              <div className="map-inspector-cargo"><span>CARGO MANIFEST</span>
                {cargo.length ? cargo.map((item) => <b key={item.id}>{item.shortName} <i>{(focusedShip.cargo[item.id] ?? 0).toFixed(1)} t</i></b>) : <em>Empty hold · no cargo revenue</em>}
              </div>
              <button className="map-inspector-open" onClick={() => props.onOpenShip(focusedShip.id)}>Vessel record <ArrowUpRight size={13} /></button>
              <button className="map-inspector-close" aria-label="Clear selected vessel" onClick={() => props.onSelectShip("")}>×</button>
            </div>
          </div>
        ) : (
          <div className="map-ship-hint"><Rocket size={14} /><span>Live market and vessel plotting · click a marker to inspect.</span></div>
        )}
      </div>
    </div>
  );
}
