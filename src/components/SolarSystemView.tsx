import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { ArrowUpRight, Rocket } from "lucide-react";
import { COMMODITIES } from "../sim/seed";
import { formatDuration, formatGameDate, getDesign } from "../sim/engine";
import type { GameState } from "../sim/types";

type Props = {
  ships: GameState["ships"];
  locations: GameState["locations"];
  simHours: number;
  speed: number;
  paused: boolean;
  selectedShipId: string;
  hoveredShipId: string;
  selectedLocationId: string;
  onSelectLocation: (id: string) => void;
  onSelectShip: (id: string) => void;
  onHoverShip: (id: string) => void;
  onOpenShip: (id: string) => void;
};

type SurfaceKind = "earth" | "moon" | "mars";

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

const AU_DISPLAY_SCALE = 10.8;
const MOON_VISUAL_SCALE = 525; // Deliberately exaggerated for legibility at Solar-System scale.
const GAME_EPOCH_DAYS_FROM_J2000 = 29219.5;

const PLANET_ELEMENTS: Record<"mercury" | "venus" | "earth" | "mars", PlanetOrbit> = {
  // JPL approximate-position long-range elements: J2000 values and secular rates.
  // L is mean longitude; varpi is longitude of perihelion; M = L - varpi.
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

type SystemPositions = {
  mercury: THREE.Vector3;
  venus: THREE.Vector3;
  earth: THREE.Vector3;
  moon: THREE.Vector3;
  mars: THREE.Vector3;
};

function radians(degrees: number): number {
  return degrees * Math.PI / 180;
}

function daysSinceJ2000(simHours: number): number {
  return GAME_EPOCH_DAYS_FROM_J2000 + simHours / 24;
}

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

  // Preserve each planet's 2080 starting position and advance its physical mean anomaly.
  // The display's mirrored Y projection below converts this prograde progression to clockwise on screen.
  // Keep the published orbital periods and secular shape/orientation changes intact.
  const meanAnomalyAtGameStart =
    (elements.meanLongitudeDeg - elements.perihelionLongitudeDeg)
    + (elements.meanLongitudeRate - elements.perihelionRate) * epochCenturies;
  const meanAnomaly = meanAnomalyAtGameStart
    + (elements.meanLongitudeRate - elements.perihelionRate) * elapsedCenturies;

  return {
    orbit: {
      semiMajorAxisAU: elements.semiMajorAxisAU + elements.semiMajorAxisRate * centuries,
      eccentricity: elements.eccentricity + elements.eccentricityRate * centuries,
      inclinationDeg: elements.inclinationDeg + elements.inclinationRate * centuries,
      ascendingNodeDeg: elements.ascendingNodeDeg + elements.ascendingNodeRate * centuries,
      perihelionLongitudeDeg: perihelion
    },
    meanAnomaly: radians(meanAnomaly)
  };
}

function moonSnapshot(days: number): { orbit: OrbitSnapshot; meanAnomaly: number } {
  const node = MOON_ELEMENTS.ascendingNodeAtJ2000Deg + MOON_ELEMENTS.ascendingNodeRateDegPerDay * days;
  const argument = MOON_ELEMENTS.argumentOfPerigeeAtJ2000Deg + MOON_ELEMENTS.argumentOfPerigeeRateDegPerDay * days;
  const moonMeanAnomalyAtGameStart =
    MOON_ELEMENTS.meanAnomalyAtJ2000Deg
    + MOON_ELEMENTS.meanAnomalyRateDegPerDay * GAME_EPOCH_DAYS_FROM_J2000;
  const elapsedSinceGameStart = days - GAME_EPOCH_DAYS_FROM_J2000;
  // Keep the 2080 lunar position and advance the Moon's orbital phase normally.
  // The shared mirrored-Y display projection makes its visible path clockwise as well.
  const displayMeanAnomaly = moonMeanAnomalyAtGameStart
    + MOON_ELEMENTS.meanAnomalyRateDegPerDay * elapsedSinceGameStart;
  return {
    orbit: {
      semiMajorAxisAU: MOON_ELEMENTS.semiMajorAxisAU,
      eccentricity: MOON_ELEMENTS.eccentricity,
      inclinationDeg: MOON_ELEMENTS.inclinationDeg,
      ascendingNodeDeg: node,
      perihelionLongitudeDeg: node + argument
    },
    meanAnomaly: radians(displayMeanAnomaly)
  };
}

function orbitalPoint(orbit: OrbitSnapshot, meanAnomaly: number, displayScale: number): THREE.Vector3 {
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
  const z = radius * Math.sin(argument) * Math.sin(inclination);
  // STARWAYS 2.5D display convention: mirror the rendered orbital-plane Y axis.
  // This makes prograde planetary travel read clockwise on the strategic system map,
  // while +Z remains the northern side and the underlying JPL timing remains unchanged.
  return new THREE.Vector3(x, -y, z).multiplyScalar(displayScale);
}

function positionAtTime(elements: PlanetOrbit, simHours: number): THREE.Vector3 {
  const days = daysSinceJ2000(simHours);
  const state = planetSnapshot(elements, days);
  return orbitalPoint(state.orbit, state.meanAnomaly, AU_DISPLAY_SCALE);
}

function getSystemPositions(simHours: number): SystemPositions {
  const days = daysSinceJ2000(simHours);
  const earth = positionAtTime(PLANET_ELEMENTS.earth, simHours);
  const lunar = moonSnapshot(days);
  const lunarOffset = orbitalPoint(lunar.orbit, lunar.meanAnomaly, MOON_VISUAL_SCALE);
  return {
    mercury: positionAtTime(PLANET_ELEMENTS.mercury, simHours),
    venus: positionAtTime(PLANET_ELEMENTS.venus, simHours),
    earth,
    moon: earth.clone().add(lunarOffset),
    mars: positionAtTime(PLANET_ELEMENTS.mars, simHours)
  };
}

function locationPoint(locationId: string, positions: SystemPositions): THREE.Vector3 {
  if (locationId === "luna-surface") return positions.moon.clone();
  if (locationId === "earth-orbit") return positions.earth.clone().add(new THREE.Vector3(.95, .62, .24));
  return positions.earth.clone();
}

function makeOrbitPath(orbit: OrbitSnapshot, displayScale: number, opacity: number, segments = 240): THREE.Line {
  const points: THREE.Vector3[] = [];
  for (let index = 0; index <= segments; index += 1) {
    points.push(orbitalPoint(orbit, index / segments * Math.PI * 2, displayScale));
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  return new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({ color: 0x7994b2, transparent: true, opacity })
  );
}

function updateOrbitPath(line: THREE.Line, orbit: OrbitSnapshot, displayScale: number, segments = 240): void {
  const attribute = line.geometry.getAttribute("position") as THREE.BufferAttribute;
  for (let index = 0; index <= segments; index += 1) {
    const point = orbitalPoint(orbit, index / segments * Math.PI * 2, displayScale);
    attribute.setXYZ(index, point.x, point.y, point.z);
  }
  attribute.needsUpdate = true;
  line.geometry.computeBoundingSphere();
}

function makeFlightCurve(start: THREE.Vector3, end: THREE.Vector3): THREE.QuadraticBezierCurve3 {
  const distance = start.distanceTo(end);
  const control = new THREE.Vector3(
    (start.x + end.x) / 2,
    (start.y + end.y) / 2 + Math.max(1.3, distance * .28),
    (start.z + end.z) / 2 + Math.max(1.2, distance * .12)
  );
  return new THREE.QuadraticBezierCurve3(start.clone(), control, end.clone());
}

function makeSurfaceTexture(kind: SurfaceKind): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  if (kind === "earth") {
    const ocean = ctx.createLinearGradient(0, 0, 0, 512);
    ocean.addColorStop(0, "#17496a");
    ocean.addColorStop(0.45, "#236c91");
    ocean.addColorStop(1, "#102f54");
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 1024, 512);
    const land = [
      [[70,90],[145,58],[218,76],[250,118],[216,156],[230,194],[186,238],[164,290],[128,257],[112,203],[75,177]],
      [[220,278],[265,301],[282,366],[258,431],[229,393],[208,330]],
      [[440,72],[501,55],[550,84],[578,128],[543,161],[575,202],[540,252],[492,225],[464,178],[423,148]],
      [[532,255],[589,277],[625,327],[601,396],[568,429],[544,365]],
      [[682,93],[755,75],[814,103],[850,147],[816,179],[784,162],[744,204],[698,176]],
      [[855,275],[914,260],[957,294],[937,338],[900,353],[865,327]]
    ];
    land.forEach((points, i) => {
      ctx.beginPath();
      points.forEach(([x,y], p) => p === 0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y));
      ctx.closePath();
      ctx.fillStyle = i % 2 ? "#72986d" : "#87a879";
      ctx.fill();
      ctx.strokeStyle = "rgba(196,205,144,.32)";
      ctx.lineWidth = 5;
      ctx.stroke();
    });
    ctx.globalAlpha = 0.15;
    ctx.strokeStyle = "#e4f3fb";
    ctx.lineWidth = 12;
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.ellipse(120 + i * 112, 68 + (i % 3) * 104, 76, 8 + (i % 2) * 5, -0.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (kind === "moon") {
    const lunar = ctx.createLinearGradient(0, 0, 1024, 512);
    lunar.addColorStop(0, "#707a85");
    lunar.addColorStop(0.5, "#adb4ba");
    lunar.addColorStop(1, "#555f6b");
    ctx.fillStyle = lunar;
    ctx.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 95; i++) {
      const x = (i * 167 + 37) % 1024;
      const y = (i * 83 + 19) % 512;
      const r = 5 + (i * 13) % 24;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 ? "rgba(35,43,54,.19)" : "rgba(235,239,240,.17)";
      ctx.fill();
      ctx.beginPath(); ctx.arc(x-r*.13, y-r*.14, r*.72, 0, Math.PI*2);
      ctx.strokeStyle = "rgba(35,43,54,.14)"; ctx.lineWidth = 3; ctx.stroke();
    }
  } else {
    const red = ctx.createLinearGradient(0, 0, 0, 512);
    red.addColorStop(0, "#6f3834"); red.addColorStop(.5, "#b66048"); red.addColorStop(1, "#5a302e");
    ctx.fillStyle = red; ctx.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 70; i++) {
      const x = (i * 181 + 51) % 1024; const y = (i * 101 + 27) % 512; const r = 7 + (i * 11) % 31;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 ? "rgba(43,35,35,.23)" : "rgba(232,159,119,.13)"; ctx.fill();
    }
    ctx.strokeStyle = "rgba(55,35,32,.25)"; ctx.lineWidth = 13;
    for (let i = 0; i < 13; i++) {
      ctx.beginPath(); ctx.moveTo(0, i * 42 + 12);
      ctx.bezierCurveTo(260, i * 42 - 18, 610, i * 42 + 35, 1024, i * 42 - 5); ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeLabel(text: string, color = "#c7d9ed"): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "rgba(7,15,27,.72)";
    ctx.beginPath(); ctx.roundRect(10, 12, 492, 72, 18); ctx.fill();
    ctx.strokeStyle = "rgba(118,158,196,.32)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = "600 34px monospace"; ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text.toUpperCase(), 256, 49);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(3.7, .72, 1);
  return sprite;
}

function setWorldLabel(sprite:THREE.Sprite,anchor:THREE.Vector3,offset:THREE.Vector3):void{
  sprite.userData.worldLabel=true;
  sprite.userData.baseScale=sprite.scale.clone();
  sprite.userData.anchor=anchor.clone();
  sprite.userData.offset=offset.clone();
  sprite.position.copy(anchor).add(offset);
}

function makeCityLightsTexture(): THREE.CanvasTexture {
  const canvas=document.createElement("canvas");
  canvas.width=1024;canvas.height=512;
  const ctx=canvas.getContext("2d");
  if(!ctx)return new THREE.CanvasTexture(canvas);
  const clusters=[
    [155,140,34],[205,175,30],[237,330,18],[480,125,32],[520,185,28],
    [578,310,27],[735,137,34],[790,160,23],[900,305,18],[115,220,18]
  ];
  ctx.fillStyle="#fff0b0";
  clusters.forEach(([cx,cy,radius],index)=>{
    for(let i=0;i<110;i++){
      const angle=(i*2.399+index)*2.4;
      const distance=Math.sqrt((i+1)/110)*radius;
      const x=cx+Math.cos(angle)*distance*1.55;
      const y=cy+Math.sin(angle)*distance;
      const size=.45+(i%4)*.32;
      ctx.globalAlpha=.18+(i%5)*.12;
      ctx.beginPath();ctx.arc(x,y,size,0,Math.PI*2);ctx.fill();
    }
  });
  ctx.globalAlpha=1;
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function makeNebulaBackground(): THREE.CanvasTexture {
  const canvas=document.createElement("canvas");
  canvas.width=2048;canvas.height=1024;
  const ctx=canvas.getContext("2d");
  if(!ctx)return new THREE.CanvasTexture(canvas);
  const base=ctx.createLinearGradient(0,0,2048,1024);
  base.addColorStop(0,"#030714");base.addColorStop(.48,"#080d20");base.addColorStop(1,"#020611");
  ctx.fillStyle=base;ctx.fillRect(0,0,2048,1024);
  const clouds=[
    [350,520,520,260,"rgba(28,55,113,.28)"],
    [850,630,520,300,"rgba(81,43,119,.22)"],
    [1330,420,580,270,"rgba(26,73,131,.23)"],
    [1710,680,430,260,"rgba(64,43,110,.19)"],
    [1030,290,390,180,"rgba(35,102,142,.13)"]
  ];
  clouds.forEach(([x,y,rx,ry,color])=>{
    ctx.save();ctx.translate(Number(x),Number(y));ctx.scale(Number(rx)/Number(ry),1);
    const gradient=ctx.createRadialGradient(0,0,5,0,0,Number(ry));
    const rgbaMatch=String(color).match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*[\d.]+\s*\)$/);
    const softColor=rgbaMatch?`rgba(${rgbaMatch[1]},${rgbaMatch[2]},${rgbaMatch[3]},0.09)`:String(color);
    gradient.addColorStop(0,String(color));gradient.addColorStop(.42,softColor);gradient.addColorStop(1,"rgba(3,7,18,0)");
    ctx.fillStyle=gradient;ctx.beginPath();ctx.arc(0,0,Number(ry),0,Math.PI*2);ctx.fill();ctx.restore();
  });
  // Broad, irregular dust veils provide depth without repetitive banding.
  const wisps=[
    [500,520,430,170,"rgba(45,86,157,.09)",-.32],
    [1120,610,520,210,"rgba(109,55,145,.075)",.18],
    [1570,350,390,170,"rgba(36,105,151,.075)",-.12],
    [880,260,310,135,"rgba(72,92,160,.055)",.4]
  ];
  wisps.forEach(([x,y,rx,ry,color,angle])=>{
    ctx.save();
    ctx.translate(Number(x),Number(y));
    ctx.rotate(Number(angle));
    ctx.scale(Number(rx)/Number(ry),1);
    const gradient=ctx.createRadialGradient(0,0,8,0,0,Number(ry));
    gradient.addColorStop(0,String(color));
    gradient.addColorStop(.55,"rgba(8,17,39,.025)");
    gradient.addColorStop(1,"rgba(3,7,18,0)");
    ctx.fillStyle=gradient;
    ctx.beginPath();ctx.arc(0,0,Number(ry),0,Math.PI*2);ctx.fill();
    ctx.restore();
  });
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function addPlanet(scene: THREE.Scene, name: string, pos: THREE.Vector3, radius: number, kind: SurfaceKind, axialTiltDeg: number): THREE.Group {
  const root = new THREE.Group();
  root.name = name;
  root.position.copy(pos);
  const axialAxis = new THREE.Group();
  axialAxis.rotation.x = Math.PI / 2 - radians(axialTiltDeg);
  const spinGroup = new THREE.Group();
  axialAxis.add(spinGroup);
  root.add(axialAxis);
  root.userData.spinGroup = spinGroup;

  const material = new THREE.MeshStandardMaterial({
    map: makeSurfaceTexture(kind),
    roughness: kind === "earth" ? .86 : 1,
    metalness: .015,
    ...(kind === "earth" ? {
      emissiveMap: makeCityLightsTexture(),
      emissive: new THREE.Color(0xffc77b),
      emissiveIntensity: .42
    } : {})
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), material);
  sphere.name = name + " surface";
  sphere.rotation.z = kind === "earth" ? -.32 : .12;
  sphere.castShadow = true;
  sphere.receiveShadow = true;
  spinGroup.add(sphere);

  if (kind === "earth") {
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.12, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x5fbaff, transparent: true, opacity: .12, side: THREE.BackSide })
    );
    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.018, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0xd7ecf5, transparent: true, opacity: .075, wireframe: true })
    );
    spinGroup.add(atmosphere, clouds);
  }
  scene.add(root);
  return root;
}

function addSimplePlanet(scene: THREE.Scene, name: string, pos: THREE.Vector3, radius: number, color: number, axialTiltDeg: number): THREE.Group {
  const root = new THREE.Group();
  root.name = name;
  root.position.copy(pos);
  const axialAxis = new THREE.Group();
  axialAxis.rotation.x = Math.PI / 2 - radians(axialTiltDeg);
  const spinGroup = new THREE.Group();
  axialAxis.add(spinGroup);
  root.add(axialAxis);
  root.userData.spinGroup = spinGroup;
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 36),
    new THREE.MeshStandardMaterial({ color, roughness: .92 })
  );
  sphere.name = name + " surface";
  sphere.castShadow = true;
  sphere.receiveShadow = true;
  spinGroup.add(sphere);
  scene.add(root);
  return root;
}

function addStation(scene: THREE.Scene, pos: THREE.Vector3): THREE.Group {
  const station = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xc0cbd4, metalness: .72, roughness: .42 });
  const solar = new THREE.MeshStandardMaterial({ color: 0x1f5b88, metalness: .38, roughness: .48, emissive: 0x071c30 });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .7, 12), metal);
  core.rotation.z = Math.PI / 2;
  station.add(core);
  station.add(new THREE.Mesh(new THREE.SphereGeometry(.16, 16, 12), metal));
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(.08, .08, .72), metal);
    strut.position.z = side * .38;
    station.add(strut);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(.82, .035, .66), solar);
    panel.position.z = side * .88;
    station.add(panel);
  }
  station.scale.setScalar(.68);
  station.position.copy(pos);
  scene.add(station);
  const label = makeLabel("Earth Orbit", "#a9d7f7");
  setWorldLabel(label, pos, new THREE.Vector3(0, 1.35, .2));
  label.userData.locationId = "earth-orbit";
  scene.add(label);
  station.userData.label = label;
  return station;
}

function makeShip(shipId: string, designId: string): THREE.Group {
  const group = new THREE.Group();
  group.userData.shipId = shipId; group.userData.designId = designId;
  const heavy = designId === "heavy-chemical";
  const hull = new THREE.MeshStandardMaterial({ color: heavy ? 0xb9a995 : 0xa8c5d4, metalness: .7, roughness: .38 });
  const accent = new THREE.MeshStandardMaterial({ color: heavy ? 0x9b6747 : 0x376a8d, metalness: .58, roughness: .4 });
  const panels = new THREE.MeshStandardMaterial({ color: 0x174d78, metalness: .42, roughness: .5, emissive: 0x061d32 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(heavy ? .14 : .085, heavy ? .18 : .11, heavy ? 1.05 : .72, 10), hull);
  body.rotation.z = -Math.PI / 2; group.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(heavy ? .15 : .105, heavy ? .38 : .28, 10), accent);
  nose.rotation.z = -Math.PI / 2; nose.position.x = heavy ? .68 : .49; group.add(nose);
  if (!heavy) {
    for (const side of [-1, 1]) {
      const boom = new THREE.Mesh(new THREE.BoxGeometry(.45, .035, .05), hull);
      boom.position.set(-.12, 0, side * .35); group.add(boom);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(.48, .025, .42), panels);
      panel.position.set(-.13, 0, side * .62); group.add(panel);
    }
  } else {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(.52, .32, .42), accent);
    pod.position.x = -.12; group.add(pod);
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(.24, .04, .52), hull);
      fin.position.set(-.4, 0, side * .24); group.add(fin);
    }
  }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(.115, heavy ? .52 : .34, 10), new THREE.MeshBasicMaterial({ color: heavy ? 0xffad69 : 0x8edbff, transparent: true, opacity: .78 }));
  flame.rotation.z = Math.PI / 2; flame.position.x = heavy ? -.83 : -.58; group.add(flame);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(heavy ? .12 : .085, 12, 10), new THREE.MeshBasicMaterial({ color: heavy ? 0xff8d4d : 0x79d6ff, transparent: true, opacity: .8 }));
  glow.position.x = heavy ? -1.02 : -.73; group.add(glow);
  group.scale.setScalar(heavy ? .62 : .78);
  group.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) {
      object.userData.shipId = shipId;
      (object as THREE.Mesh).frustumCulled = false;
    }
  });
  return group;
}

function addStars(scene: THREE.Scene): void {
  const positions = new Float32Array(2600 * 3);
  for (let i = 0; i < 2600; i++) {
    positions[i*3] = (Math.random() - .5) * 110;
    positions[i*3+1] = (Math.random() - .5) * 65;
    positions[i*3+2] = -12 - Math.random() * 35;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  scene.add(new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xb9d2ee, size: .075, transparent: true, opacity: .68, sizeAttenuation: true })));
}

export default function SolarSystemView(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  const tickRef = useRef({ at: 0 });
  const [renderError, setRenderError] = useState("");
  propsRef.current = props;

  useEffect(() => { tickRef.current.at = performance.now(); }, [props.simHours, props.paused, props.speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch (error) {
      setRenderError(error instanceof Error ? error.message : "WebGL could not be initialised.");
      return;
    }
    try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    const scene = new THREE.Scene();
    scene.background = makeNebulaBackground();
    const camera = new THREE.OrthographicCamera(-21, 21, 10.5, -10.5, .1, 160);
    // The Solar System's orbital plane is XY; its northern axis is +Z.
    // Start directly above the north pole. The camera may tilt away by at most 45 degrees.
    camera.up.set(0, 1, 0);
    const cameraTarget = new THREE.Vector3(0, 0, 0);
    // Start on the northern (+Z) side, 45 degrees away from straight overhead.
    // This is 45 degrees above the orbital plane, matching the 2.5D strategic-map view.
    // 0 degrees is directly overhead; 90 degrees is side-on along the orbital plane.
    let cameraTilt = THREE.MathUtils.degToRad(45);
    const cameraRadius = 48;
    const MAX_CAMERA_TILT = THREE.MathUtils.degToRad(110);
    const updateCameraPose = () => {
      // Fixed camera meridian: position stays on the -Y side of the +Z/North hemisphere.
      // Only pitch changes. The camera never yaws around the Solar System, so the map cannot roll.
      const horizontal = Math.sin(cameraTilt) * cameraRadius;
      camera.position.set(0, -horizontal, Math.cos(cameraTilt) * cameraRadius).add(cameraTarget);

      // Keep celestial north (+Z) projected upwards in screen space at every pitch angle.
      // At the exact North Pole the projection is singular, so use the stable +Y screen-up fallback.
      const viewDirection = camera.position.clone().sub(cameraTarget).normalize();
      const northUp = new THREE.Vector3(0, 0, 1)
        .addScaledVector(viewDirection, -viewDirection.z);
      if (northUp.lengthSq() > 1e-8) camera.up.copy(northUp.normalize());
      else camera.up.set(0, 1, 0);
      camera.lookAt(cameraTarget);
    };
    updateCameraPose();
    const initialPositions = getSystemPositions(0);
    scene.add(new THREE.AmbientLight(0x9cb4ce, 1.15));
    const sunlight = new THREE.PointLight(0xffdda8, 1750, 90, 1.4);
    sunlight.position.set(0, 0, 0);
    scene.add(sunlight);
    const fill = new THREE.DirectionalLight(0x92bff1, .55);
    fill.position.set(3, 12, 24);
    scene.add(fill);
    addStars(scene);

    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(1.45, 48, 40),
      new THREE.MeshBasicMaterial({ color: 0xffc66f })
    );
    scene.add(sun);
    const sunGlow = new THREE.Mesh(
      new THREE.SphereGeometry(2.45, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xffb34d, transparent: true, opacity: .075, side: THREE.BackSide, depthWrite: false })
    );
    scene.add(sunGlow);

    const initialDays = daysSinceJ2000(0);
    const orbitLines = {
      mercury: makeOrbitPath(planetSnapshot(PLANET_ELEMENTS.mercury, initialDays).orbit, AU_DISPLAY_SCALE, .22),
      venus: makeOrbitPath(planetSnapshot(PLANET_ELEMENTS.venus, initialDays).orbit, AU_DISPLAY_SCALE, .2),
      earth: makeOrbitPath(planetSnapshot(PLANET_ELEMENTS.earth, initialDays).orbit, AU_DISPLAY_SCALE, .27),
      mars: makeOrbitPath(planetSnapshot(PLANET_ELEMENTS.mars, initialDays).orbit, AU_DISPLAY_SCALE, .2),
      moon: makeOrbitPath(moonSnapshot(initialDays).orbit, MOON_VISUAL_SCALE, .38, 180)
    };
    Object.entries(orbitLines).forEach(([name, line]) => {
      if (name !== "moon") scene.add(line);
    });
    const moonOrbitGroup = new THREE.Group();
    moonOrbitGroup.position.copy(initialPositions.earth);
    moonOrbitGroup.add(orbitLines.moon);
    scene.add(moonOrbitGroup);

    const mercury = addSimplePlanet(scene, "Mercury", initialPositions.mercury, .27, 0x9a9a91, PLANET_ELEMENTS.mercury.axialTiltDeg);
    const venus = addSimplePlanet(scene, "Venus", initialPositions.venus, .48, 0xc7a06d, PLANET_ELEMENTS.venus.axialTiltDeg);
    const venusClouds = new THREE.Mesh(
      new THREE.SphereGeometry(.51, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xe5c99d, transparent: true, opacity: .12, wireframe: true })
    );
    (venus.userData.spinGroup as THREE.Group).add(venusClouds);

    const earth = addPlanet(scene, "Earth", initialPositions.earth, .98, "earth", PLANET_ELEMENTS.earth.axialTiltDeg);
    const moon = addPlanet(scene, "Luna", initialPositions.moon, .39, "moon", MOON_ELEMENTS.axialTiltDeg);
    const mars = addPlanet(scene, "Mars", initialPositions.mars, .66, "mars", PLANET_ELEMENTS.mars.axialTiltDeg);

    const earthLabel = makeLabel("Earth", "#b9e1ff");
    setWorldLabel(earthLabel, initialPositions.earth, new THREE.Vector3(0, -1.75, .3));
    earthLabel.userData.locationId = "earth-surface";
    scene.add(earthLabel);
    const lunaLabel = makeLabel("Luna", "#d1dae5");
    lunaLabel.scale.set(2.4, .58, 1);
    setWorldLabel(lunaLabel, initialPositions.moon, new THREE.Vector3(0, -1.1, .4));
    lunaLabel.userData.locationId = "luna-surface";
    scene.add(lunaLabel);
    const sunLabel = makeLabel("Sol", "#f2d2a0");
    sunLabel.scale.set(1.8, .46, 1);
    setWorldLabel(sunLabel, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -2.05, 0));
    scene.add(sunLabel);
    const marsLabel = makeLabel("Mars · Survey", "#e7ad9b");
    marsLabel.scale.set(3.2, .58, 1);
    setWorldLabel(marsLabel, initialPositions.mars, new THREE.Vector3(0, -1.25, 0));
    scene.add(marsLabel);
    const mercuryLabel = makeLabel("Mercury", "#c9cbd0");
    mercuryLabel.scale.set(2.45, .52, 1);
    setWorldLabel(mercuryLabel, initialPositions.mercury, new THREE.Vector3(0, -.72, .1));
    scene.add(mercuryLabel);
    const venusLabel = makeLabel("Venus", "#e3c69c");
    venusLabel.scale.set(2.1, .48, 1);
    setWorldLabel(venusLabel, initialPositions.venus, new THREE.Vector3(0, -.92, .1));
    scene.add(venusLabel);

    const stationPosition = locationPoint("earth-orbit", initialPositions);
    const station = addStation(scene, stationPosition);
    station.userData.locationId = "earth-orbit";
    const stationLabel = station.userData.label as THREE.Sprite;
    const selectableLocations: THREE.Object3D[] = [earth, moon, station];
    const selectionRing = (position: THREE.Vector3, radius: number) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, .035, 8, 96),
        new THREE.MeshBasicMaterial({ color: 0x55d9ff, transparent: true, opacity: .82, depthWrite: false })
      );
      ring.position.copy(position);
      ring.visible = false;
      scene.add(ring);
      return ring;
    };
    const selectionRings: Record<string, THREE.Mesh> = {
      "earth-surface": selectionRing(initialPositions.earth, 1.2),
      "luna-surface": selectionRing(initialPositions.moon, .56),
      "earth-orbit": selectionRing(stationPosition, .78)
    };
    let previousFocusId="";
    const focusTarget=new THREE.Vector3();
    let focusAnimating=false;

    const visuals = new Map<string, { group: THREE.Group; routeLine?: THREE.Line; designId: string }>();
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDown: {x:number;y:number;lastX:number;lastY:number;button:number;mode:"pan"|"tilt"}|null=null;
    let dragged=false;
    const removeRoute = (visual: { group: THREE.Group; routeLine?: THREE.Line; designId: string }) => {
      if (!visual.routeLine) return;
      scene.remove(visual.routeLine);
      visual.routeLine.geometry.dispose();
      (visual.routeLine.material as THREE.Material).dispose();
      visual.routeLine = undefined;
    };
    const getVisual = (id: string, designId: string) => {
      let visual = visuals.get(id);
      if (!visual || visual.designId !== designId) {
        if (visual) { scene.remove(visual.group); removeRoute(visual); }
        const group = makeShip(id, designId); scene.add(group);
        visual = { group, designId }; visuals.set(id, visual);
      }
      return visual;
    };
    const raycast = (event: PointerEvent) => {
      const rect=canvas.getBoundingClientRect();
      pointer.x=((event.clientX-rect.left)/Math.max(1,rect.width))*2-1;
      pointer.y=-(((event.clientY-rect.top)/Math.max(1,rect.height))*2-1);
      raycaster.setFromCamera(pointer,camera);
      const objects=[...Array.from(visuals.values()).map((visual)=>visual.group),...selectableLocations];
      const hits=raycaster.intersectObjects(objects,true);
      for(const hit of hits){
        let current:THREE.Object3D|null=hit.object;
        while(current){
          if(typeof current.userData.shipId==="string")return {shipId:current.userData.shipId as string,locationId:""};
          if(typeof current.userData.locationId==="string")return {shipId:"",locationId:current.userData.locationId as string};
          current=current.parent;
        }
      }
      return {shipId:"",locationId:""};
    };
    const handleDown=(event:PointerEvent)=>{
      if(event.button!==0 && event.button!==2)return;
      const mode=event.button===2 || event.shiftKey ? "tilt" : "pan";
      pointerDown={x:event.clientX,y:event.clientY,lastX:event.clientX,lastY:event.clientY,button:event.button,mode};
      dragged=false;
      canvas.setPointerCapture?.(event.pointerId);
    };
    const handleMove=(event:PointerEvent)=>{
      if(pointerDown){
        const dx=event.clientX-pointerDown.lastX;
        const dy=event.clientY-pointerDown.lastY;
        if(Math.hypot(event.clientX-pointerDown.x,event.clientY-pointerDown.y)>5)dragged=true;
        if(dragged){
          if(pointerDown.mode==="pan"){
            // Pan along the camera's actual screen axes so the map follows the pointer
            // consistently at every tilt and azimuth (including the 45-degree default).
            const worldPerPixel=(camera.top-camera.bottom)/(Math.max(1,canvas.clientHeight)*camera.zoom);
            camera.updateMatrixWorld(true);
            const screenRight=new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);
            const screenUp=new THREE.Vector3(0,1,0).applyQuaternion(camera.quaternion);
            cameraTarget.addScaledVector(screenRight,-dx*worldPerPixel);
            cameraTarget.addScaledVector(screenUp,dy*worldPerPixel);
          }else{
            // Right-drag or Shift+left-drag changes pitch only.
            // Horizontal pointer movement is intentionally ignored: yaw caused the scene to roll/invert.
            cameraTilt=THREE.MathUtils.clamp(cameraTilt+dy*.006,0,MAX_CAMERA_TILT);
          }
          updateCameraPose();
        }
        pointerDown.lastX=event.clientX;
        pointerDown.lastY=event.clientY;
        canvas.style.cursor=dragged?"grabbing":"grab";
        if(dragged){propsRef.current.onHoverShip("");return;}
      }
      const target=raycast(event);
      canvas.style.cursor=target.shipId||target.locationId?"pointer":"grab";
      propsRef.current.onHoverShip(target.shipId);
    };
    const handleUp=(event:PointerEvent)=>{
      pointerDown=null;
      try{if(canvas.hasPointerCapture?.(event.pointerId))canvas.releasePointerCapture(event.pointerId);}catch{}
    };
    const handleLeave=()=>{
      pointerDown=null;
      dragged=false;
      canvas.style.cursor="grab";
      propsRef.current.onHoverShip("");
    };
    const handleWheel=(event:WheelEvent)=>{
      event.preventDefault();
      camera.zoom=THREE.MathUtils.clamp(camera.zoom*Math.exp(-event.deltaY*.001),.62,6.5);
      camera.updateProjectionMatrix();
    };
    const handleContextMenu=(event:MouseEvent)=>{
      // Prevent the browser's Save Image / context menu from stealing right-drag camera input.
      event.preventDefault();
      event.stopPropagation();
    };
    const handleContextLost=(event:Event)=>{
      event.preventDefault();
      setRenderError("The browser lost the WebGL graphics context. Close other graphics-heavy tabs and reload STARWAYS.");
      renderer.setAnimationLoop(null);
    };
    canvas.addEventListener("webglcontextlost",handleContextLost,false);
    const handleClick=(event:MouseEvent)=>{
      if(dragged){dragged=false;return;}
      const target=raycast(event as unknown as PointerEvent);
      if(target.shipId){propsRef.current.onSelectShip(target.shipId);}
      else if(target.locationId){propsRef.current.onSelectShip("");propsRef.current.onSelectLocation(target.locationId);}
      else propsRef.current.onSelectShip("");
    };
    canvas.addEventListener("contextmenu",handleContextMenu);
    canvas.addEventListener("pointerdown",handleDown);
    canvas.addEventListener("pointerup",handleUp);
    canvas.addEventListener("pointercancel",handleLeave);
    canvas.addEventListener("pointermove", handleMove);
    canvas.addEventListener("pointerleave", handleLeave);
    canvas.addEventListener("wheel",handleWheel,{passive:false});
    canvas.addEventListener("click", handleClick);
    canvas.style.cursor = "grab";

    const resize = () => {
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      const aspect = width / height;
      const viewHeight = Math.max(20, 33 / aspect);
      camera.left = -viewHeight * aspect / 2; camera.right = viewHeight * aspect / 2;
      camera.top = viewHeight / 2; camera.bottom = -viewHeight / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas); resize();

    const dockPosition = (locationId: string, index: number, positions: SystemPositions) => {
      const anchor = locationPoint(locationId, positions);
      if (index === 0) return anchor.clone().add(new THREE.Vector3(.68, -.42, 1.08));
      const angle = index * 2.399;
      const radius = .78 + Math.floor((index - 1) / 5) * .34;
      return anchor.clone().add(new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 1.08 + (index % 3) * .12));
    };

    renderer.setAnimationLoop(() => {
      try {
        const current = propsRef.current;
        const fraction = current.paused ? 0 : Math.min(current.speed, Math.max(0, (performance.now() - tickRef.current.at) / 1000 * current.speed));
        const gameTime = current.simHours + fraction;
        const days = daysSinceJ2000(gameTime);
        const positions = getSystemPositions(gameTime);
        const ephemerisDays = daysSinceJ2000(gameTime);
        updateOrbitPath(orbitLines.mercury, planetSnapshot(PLANET_ELEMENTS.mercury, ephemerisDays).orbit, AU_DISPLAY_SCALE);
        updateOrbitPath(orbitLines.venus, planetSnapshot(PLANET_ELEMENTS.venus, ephemerisDays).orbit, AU_DISPLAY_SCALE);
        updateOrbitPath(orbitLines.earth, planetSnapshot(PLANET_ELEMENTS.earth, ephemerisDays).orbit, AU_DISPLAY_SCALE);
        updateOrbitPath(orbitLines.mars, planetSnapshot(PLANET_ELEMENTS.mars, ephemerisDays).orbit, AU_DISPLAY_SCALE);
        updateOrbitPath(orbitLines.moon, moonSnapshot(ephemerisDays).orbit, MOON_VISUAL_SCALE, 180);
        const docked = new Map<string, number>();
        const active = new Set<string>();
        const focusedId = current.hoveredShipId || current.selectedShipId;

        mercury.position.copy(positions.mercury);
        venus.position.copy(positions.venus);
        earth.position.copy(positions.earth);
        moon.position.copy(positions.moon);
        mars.position.copy(positions.mars);
        station.position.copy(locationPoint("earth-orbit", positions));
        moonOrbitGroup.position.copy(positions.earth);

        // Axial rotations use signed sidereal periods. Venus is retrograde.
        (mercury.userData.spinGroup as THREE.Group).rotation.y = Math.PI * 2 * days / PLANET_ELEMENTS.mercury.siderealRotationDays;
        (venus.userData.spinGroup as THREE.Group).rotation.y = Math.PI * 2 * days / PLANET_ELEMENTS.venus.siderealRotationDays;
        (earth.userData.spinGroup as THREE.Group).rotation.y = Math.PI * 2 * days / PLANET_ELEMENTS.earth.siderealRotationDays;
        (moon.userData.spinGroup as THREE.Group).rotation.y = Math.PI * 2 * days / MOON_ELEMENTS.siderealRotationDays;
        (mars.userData.spinGroup as THREE.Group).rotation.y = Math.PI * 2 * days / PLANET_ELEMENTS.mars.siderealRotationDays;
        sun.rotation.y = Math.PI * 2 * days / 25.38;

        if (current.selectedLocationId !== previousFocusId) {
          previousFocusId = current.selectedLocationId;
          const focusPoint = current.selectedLocationId ? locationPoint(current.selectedLocationId, positions) : undefined;
          if (focusPoint) {
            focusTarget.copy(focusPoint);
            focusAnimating = true;
          }
        }
        if (focusAnimating) {
          const offset = focusTarget.clone().sub(cameraTarget);
          if (offset.length() > .012) {
            offset.multiplyScalar(.055);
            cameraTarget.add(offset);
          } else {
            cameraTarget.copy(focusTarget);
            focusAnimating = false;
          }
          updateCameraPose();
        }

        selectionRings["earth-surface"].position.copy(positions.earth);
        selectionRings["luna-surface"].position.copy(positions.moon);
        selectionRings["earth-orbit"].position.copy(locationPoint("earth-orbit", positions));
        Object.entries(selectionRings).forEach(([id, ring]) => {
          ring.visible = id === current.selectedLocationId;
          ring.rotation.z += .0015;
        });

        (earthLabel.userData.anchor as THREE.Vector3).copy(positions.earth);
        (lunaLabel.userData.anchor as THREE.Vector3).copy(positions.moon);
        (marsLabel.userData.anchor as THREE.Vector3).copy(positions.mars);
        (mercuryLabel.userData.anchor as THREE.Vector3).copy(positions.mercury);
        (venusLabel.userData.anchor as THREE.Vector3).copy(positions.venus);
        (stationLabel.userData.anchor as THREE.Vector3).copy(locationPoint("earth-orbit", positions));

        scene.traverse((object) => {
          if (!object.userData.worldLabel) return;
          const sprite = object as THREE.Sprite;
          const factor = 1 / Math.max(.62, camera.zoom);
          const baseScale = sprite.userData.baseScale as THREE.Vector3;
          const anchor = sprite.userData.anchor as THREE.Vector3;
          const offset = sprite.userData.offset as THREE.Vector3;
          sprite.scale.copy(baseScale).multiplyScalar(factor);
          sprite.position.copy(anchor).addScaledVector(offset, factor);
          const locationId = sprite.userData.locationId as string | undefined;
          sprite.visible = !(camera.zoom > 2.1 && current.selectedLocationId && locationId && locationId !== current.selectedLocationId);
        });

        for (const ship of current.ships) {
          active.add(ship.id);
          const visual = getVisual(ship.id, ship.designId);
          const group = visual.group;
          const baseScale = ship.designId === "heavy-chemical" ? .62 : .78;
          const selectedScale = focusedId === ship.id ? 1.18 : 1;
          const target = new THREE.Vector3(baseScale * selectedScale, baseScale * selectedScale, baseScale * selectedScale);
          group.scale.lerp(target, .16);

          if (ship.status === "in_transit" && ship.destinationId) {
            const elapsed = ship.journeyTotalHours - ship.journeyRemainingHours;
            const departureTime = current.simHours - elapsed + fraction;
            const arrivalTime = departureTime + ship.journeyTotalHours;
            const start = locationPoint(ship.locationId, getSystemPositions(departureTime));
            const end = locationPoint(ship.destinationId, getSystemPositions(arrivalTime));
            const curve = makeFlightCurve(start, end);
            const progress = THREE.MathUtils.clamp((elapsed + fraction) / Math.max(1, ship.journeyTotalHours), 0, 1);
            const point = curve.getPointAt(progress);
            const tangent = curve.getTangentAt(progress).normalize();
            group.position.copy(point);
            group.position.z += 1.15;
            group.rotation.z = Math.atan2(tangent.y, tangent.x);

            if (!visual.routeLine) {
              const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(72));
              const material = new THREE.LineDashedMaterial({ color: 0x80c9ff, dashSize: .28, gapSize: .4, transparent: true, opacity: .35 });
              visual.routeLine = new THREE.Line(geometry, material);
              scene.add(visual.routeLine);
            } else {
              visual.routeLine.geometry.setFromPoints(curve.getPoints(72));
            }
            visual.routeLine.computeLineDistances();
            const engineGlow = group.children[group.children.length - 1];
            if (engineGlow) engineGlow.scale.setScalar(.85 + Math.sin(gameTime * .9 + ship.id.length) * .13);
          } else {
            removeRoute(visual);
            const index = docked.get(ship.locationId) ?? 0;
            docked.set(ship.locationId, index + 1);
            group.position.copy(dockPosition(ship.locationId, index, positions));
            group.rotation.z = Math.sin(gameTime * .025 + index) * .06;
          }
        }

        for (const [id, visual] of visuals) {
          if (!active.has(id)) {
            scene.remove(visual.group);
            removeRoute(visual);
            visuals.delete(id);
          }
        }

        renderer.render(scene, camera);
      } catch (error) {
        setRenderError(error instanceof Error ? error.message : "An unknown error stopped the 3D renderer.");
        renderer.setAnimationLoop(null);
      }
    });

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      canvas.removeEventListener("contextmenu",handleContextMenu);
      canvas.removeEventListener("pointerdown",handleDown);
      canvas.removeEventListener("pointerup",handleUp);
      canvas.removeEventListener("pointercancel",handleLeave);
      canvas.removeEventListener("pointermove", handleMove);
      canvas.removeEventListener("pointerleave", handleLeave);
      canvas.removeEventListener("wheel",handleWheel);
      canvas.removeEventListener("webglcontextlost",handleContextLost);
      canvas.removeEventListener("click", handleClick);
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = mesh.material;
        if (material) {
          if (Array.isArray(material)) material.forEach((item) => item.dispose());
          else material.dispose();
        }
      });
      renderer.dispose();
    };
    } catch (error) {
      renderer.dispose();
      setRenderError(error instanceof Error ? error.message : "The Solar System scene could not be constructed.");
    }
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
      <div className="realistic-space-stage">
        <canvas ref={canvasRef} className="solar-system-canvas" aria-label="Interactive three-dimensional Solar System with live spacecraft" role="img" />
        {renderError && (
          <div className="world-scene-error">
            <div className="world-scene-error-copy">
              <span className="eyebrow">NAVIGATION DISPLAY ERROR</span>
              <strong>The 3D scene could not start</strong>
              <p>{renderError}</p>
              <button onClick={() => window.location.reload()}>RELOAD DISPLAY</button>
            </div>
            <div className="world-scene-fallback" aria-label="Static Solar System fallback">
              <div className="fallback-sun"/>
              <div className="fallback-orbit orbit-one"/><div className="fallback-orbit orbit-two"/><div className="fallback-orbit orbit-three"/>
              <div className="fallback-planet fallback-earth"><i/></div>
              <div className="fallback-planet fallback-moon"/>
              <div className="fallback-planet fallback-mars"/>
              <div className="fallback-label label-earth">EARTH</div><div className="fallback-label label-moon">LUNA</div><div className="fallback-label label-mars">MARS</div>
            </div>
          </div>
        )}
        <div className="space-scene-corner space-scene-corner-left">2080 · COMMERCIAL FRONTIER</div>
        <div className="space-scene-corner space-scene-corner-right">SYSTEM VIEW · FIXED NORTH MERIDIAN · 45° START · 110° PITCH LIMIT · LEFT-DRAG TO PAN · RIGHT-DRAG / SHIFT-DRAG TO TILT · SCROLL TO ZOOM</div>
        <div className="space-scene-legend">
          <span><i className="scene-dot sun" /> Central star</span>
          <span><i className="scene-dot inhabited" /> Active location</span>
          <span><i className="scene-route" /> Flight path</span>
          <span><i className="scene-ship" /> Company spacecraft</span>
        </div>
      {focusedShip && design ? (
        <div className="map-ship-inspector">
          <div className="map-inspector-top">
            <div className="map-inspector-identity">
              <span className="map-inspector-icon"><Rocket size={16} /></span>
              <div><div className="eyebrow">VESSEL TRACKING · {focusedShip.id}</div><strong>{focusedShip.name}</strong><span>{design.name} · {design.propulsion}</span></div>
            </div>
            <div className={`map-inspector-status ${focusedShip.status}`}>{focusedShip.status === "in_transit" ? "IN TRANSIT" : focusedShip.status.toUpperCase()}</div>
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
        <div className="map-ship-hint"><Rocket size={14} /><span>Ships are tracked live. Select a planet, orbital facility or vessel to inspect it.</span></div>
      )}
      </div>
    </div>
  );
}
