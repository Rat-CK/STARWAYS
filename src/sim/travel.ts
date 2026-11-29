import type { Location, OrbitVectorAU, Ship, ShipDesign, ShipJourneyPlan } from "./types";
import { distanceAU, getLocationPositionAU, interpolateOrbitPosition } from "./orbits";

const AU_METRES = 149_597_870_700;
const SECONDS_PER_HOUR = 3600;
const PASSENGER_MASS_T = 0.075;
const APPROACH_HOURS = 2;
const DOCKING_HOURS = 1;

export interface TravelCalculationInput {
  origin: Location;
  destination: Location;
  design: ShipDesign;
  departureHours: number;
  cargoMassT?: number;
  passengers?: number;
  /** Solar sail angle from the direct transfer line; positive/negative values steer either side. */
  sailOrientationDeg?: number;
}

export interface TravelCalculationResult {
  feasible: boolean;
  failureReason?: string;
  plan: ShipJourneyPlan;
}

function calculateKinematics(distanceM: number, accelerationMps2: number, maximumVelocityMps: number) {
  const safeDistance = Math.max(0, distanceM);
  if (!(accelerationMps2 > 0) || !(maximumVelocityMps > 0)) {
    throw new Error("A vessel requires positive acceleration and maximum velocity.");
  }
  const maximumAccelerationDistance = maximumVelocityMps * maximumVelocityMps / accelerationMps2;
  if (safeDistance <= maximumAccelerationDistance) {
    const accelerationSeconds = Math.sqrt(safeDistance / accelerationMps2);
    return {
      accelerationSeconds,
      coastingSeconds: 0,
      brakingSeconds: accelerationSeconds,
      peakVelocityMps: accelerationMps2 * accelerationSeconds
    };
  }
  const accelerationSeconds = maximumVelocityMps / accelerationMps2;
  const coastingSeconds = (safeDistance - maximumAccelerationDistance) / maximumVelocityMps;
  return {
    accelerationSeconds,
    coastingSeconds,
    brakingSeconds: accelerationSeconds,
    peakVelocityMps: maximumVelocityMps
  };
}

function massAdjustedAcceleration(design: ShipDesign, massT: number): number {
  return design.accelerationMps2 * design.referenceMassT / Math.max(design.dryMassT, massT);
}

function calculateAtDistance(input: TravelCalculationInput, distance: number, massT: number, departureMultiplier: number) {
  const sailOrientationDeg = input.design.propulsion === "Solar sail"
    ? Math.max(-80, Math.min(80, input.sailOrientationDeg ?? 0)) : 0;
  const sailOrientationFactor = input.design.propulsion === "Solar sail"
    ? Math.max(0.15, Math.cos(Math.abs(sailOrientationDeg) * Math.PI / 180)) : 1;
  const acceleration = massAdjustedAcceleration(input.design, massT) * sailOrientationFactor;
  const motion = input.design.propulsion === "Ion"
    ? (() => {
        // Ion propulsion remains under low thrust for the full transfer: it
        // accelerates through the first half, flips thrust, then brakes.
        const accelerationSeconds = Math.sqrt(Math.max(0, distance * AU_METRES) / acceleration);
        return { accelerationSeconds, coastingSeconds: 0, brakingSeconds: accelerationSeconds,
          peakVelocityMps: acceleration * accelerationSeconds };
      })()
    : calculateKinematics(distance * AU_METRES, acceleration, input.design.maximumVelocityMps);
  const accelerationHours = motion.accelerationSeconds / SECONDS_PER_HOUR;
  const coastingHours = motion.coastingSeconds / SECONDS_PER_HOUR;
  const brakingHours = motion.brakingSeconds / SECONDS_PER_HOUR;
  const approachHours = input.design.propulsion === "Chemical" ? APPROACH_HOURS : APPROACH_HOURS * 1.5;
  const dockingHours = DOCKING_HOURS;
  const totalHours = accelerationHours + coastingHours + brakingHours + approachHours + dockingHours;
  const massFactor = massT / input.design.referenceMassT;
  const plannedPropellantT = input.design.propulsion === "Solar sail"
    ? 0
    : Math.max(0, (input.design.propellantBaseT + input.design.propellantPerAUT * distance)
      * massFactor * departureMultiplier);
  return {
    acceleration,
    sailOrientationDeg,
    accelerationHours,
    coastingHours,
    brakingHours,
    approachHours,
    dockingHours,
    totalHours,
    peakVelocityMps: motion.peakVelocityMps,
    plannedPropellantT
  };
}

/**
 * Shared deterministic journey calculator. It iterates travel time against
 * future orbital positions until the destination interception estimate settles.
 * A two-body analytical orbit model is used; gravity assists and n-body
 * perturbations are deliberately excluded from this iteration.
 */
export function calculateTravel(input: TravelCalculationInput): TravelCalculationResult {
  const { origin, destination, design, departureHours } = input;
  if (origin.id === destination.id) throw new Error("Choose a different destination.");
  const cargoMassT = Math.max(0, input.cargoMassT ?? 0);
  const passengers = Math.max(0, Math.floor(input.passengers ?? 0));
  const massT = design.dryMassT + cargoMassT + passengers * PASSENGER_MASS_T;
  const departureMultiplier = origin.logistics?.departureFuelMultiplier ?? 1;
  const originPositionAU = getLocationPositionAU(origin, departureHours);
  let estimate = 96;
  let distance = distanceAU(originPositionAU, getLocationPositionAU(destination, departureHours));
  let result = calculateAtDistance(input, distance, massT, departureMultiplier);
  estimate = result.totalHours;

  for (let iteration = 0; iteration < 32; iteration += 1) {
    const predictedOrigin = getLocationPositionAU(origin, departureHours + estimate);
    const predictedDestination = getLocationPositionAU(destination, departureHours + estimate);
    distance = distanceAU(predictedOrigin, predictedDestination);
    result = calculateAtDistance(input, distance, massT, departureMultiplier);
    const nextEstimate = result.totalHours;
    if (Math.abs(nextEstimate - estimate) < 1 / 60) {
      estimate = nextEstimate;
      break;
    }
    estimate = estimate * 0.45 + nextEstimate * 0.55;
  }

  let predictedOriginPositionAU = getLocationPositionAU(origin, departureHours + estimate);
  let predictedDestinationPositionAU = getLocationPositionAU(destination, departureHours + estimate);
  distance = distanceAU(predictedOriginPositionAU, predictedDestinationPositionAU);
  let finalMotion = calculateAtDistance(input, distance, massT, departureMultiplier);
  let totalHours = Math.ceil(finalMotion.totalHours * 60 - 1e-9) / 60;

  // Quantise to the minute resolution used by the simulation, then resolve
  // the interception one last time against the exact scheduled arrival time.
  for (let iteration = 0; iteration < 8; iteration += 1) {
    predictedOriginPositionAU = getLocationPositionAU(origin, departureHours + totalHours);
    predictedDestinationPositionAU = getLocationPositionAU(destination, departureHours + totalHours);
    distance = distanceAU(predictedOriginPositionAU, predictedDestinationPositionAU);
    finalMotion = calculateAtDistance(input, distance, massT, departureMultiplier);
    const nextTotalHours = Math.ceil(finalMotion.totalHours * 60 - 1e-9) / 60;
    if (nextTotalHours === totalHours) break;
    totalHours = nextTotalHours;
  }

  // Ensure all stored intercept coordinates correspond to the timestamp we
  // actually schedule, rather than the previous fixed-point estimate.
  predictedOriginPositionAU = getLocationPositionAU(origin, departureHours + totalHours);
  predictedDestinationPositionAU = getLocationPositionAU(destination, departureHours + totalHours);
  distance = distanceAU(predictedOriginPositionAU, predictedDestinationPositionAU);
  finalMotion = calculateAtDistance(input, distance, massT, departureMultiplier);
  const plan: ShipJourneyPlan = {
    departureHours,
    arrivalHours: departureHours + totalHours,
    totalHours,
    distanceAU: distance,
    massT,
    effectiveAccelerationMps2: finalMotion.acceleration,
    peakVelocityMps: finalMotion.peakVelocityMps,
    accelerationHours: finalMotion.accelerationHours,
    coastingHours: finalMotion.coastingHours,
    brakingHours: finalMotion.brakingHours,
    approachHours: finalMotion.approachHours,
    dockingHours: finalMotion.dockingHours + (totalHours - finalMotion.totalHours),
    plannedPropellantT: finalMotion.plannedPropellantT,
    sailOrientationDeg: finalMotion.sailOrientationDeg,
    originPositionAU,
    predictedOriginPositionAU,
    predictedDestinationPositionAU
  };
  const feasible = design.propulsion === "Solar sail" || plan.plannedPropellantT <= design.fuelCapacityT + 0.0001;
  return {
    feasible,
    failureReason: feasible ? undefined : "The planned journey requires "
      + plan.plannedPropellantT.toFixed(2) + " t of propellant, exceeding the vessel's "
      + design.fuelCapacityT.toFixed(2) + " t tank capacity.",
    plan
  };
}

export function getJourneyPhase(plan: ShipJourneyPlan, elapsedHours: number): Ship["journeyPhase"] {
  const elapsed = Math.max(0, elapsedHours);
  if (elapsed < plan.accelerationHours - 1e-8) return "acceleration";
  if (elapsed < plan.accelerationHours + plan.coastingHours - 1e-8) return "coasting";
  if (elapsed < plan.accelerationHours + plan.coastingHours + plan.brakingHours - 1e-8) return "braking";
  if (elapsed < plan.totalHours - plan.dockingHours - 1e-8) return "approach";
  if (elapsed < plan.totalHours - 1e-8) return "docking";
  return undefined;
}

/** Cumulative hours under thrust, excluding coast, approach and docking. */
export function getPropulsionElapsedHours(plan: ShipJourneyPlan, elapsedHours: number): number {
  const elapsed = Math.max(0, Math.min(plan.totalHours, elapsedHours));
  const acceleration = Math.min(elapsed, plan.accelerationHours);
  const brakingStart = plan.accelerationHours + plan.coastingHours;
  const braking = Math.max(0, Math.min(plan.brakingHours, elapsed - brakingStart));
  return acceleration + braking;
}

export function getJourneyVelocity(plan: ShipJourneyPlan, elapsedHours: number): number {
  const elapsed = Math.max(0, Math.min(plan.totalHours, elapsedHours));
  if (elapsed < plan.accelerationHours) return plan.effectiveAccelerationMps2 * elapsed * SECONDS_PER_HOUR;
  if (elapsed < plan.accelerationHours + plan.coastingHours) return plan.peakVelocityMps;
  const brakingStart = plan.accelerationHours + plan.coastingHours;
  if (elapsed < brakingStart + plan.brakingHours) {
    return Math.max(0, plan.peakVelocityMps - plan.effectiveAccelerationMps2 * (elapsed - brakingStart) * SECONDS_PER_HOUR);
  }
  return 0;
}

export function getJourneyPosition(plan: ShipJourneyPlan, elapsedHours: number, origin: Location): OrbitVectorAU {
  const distanceMetres = plan.distanceAU * AU_METRES;
  const movingOrigin = getLocationPositionAU(origin, plan.departureHours + Math.max(0, elapsedHours));
  if (distanceMetres <= 0) return getLocationPositionAU(origin, plan.arrivalHours);
  const elapsedSeconds = Math.max(0, elapsedHours) * SECONDS_PER_HOUR;
  const accelerationSeconds = plan.accelerationHours * SECONDS_PER_HOUR;
  const coastingSeconds = plan.coastingHours * SECONDS_PER_HOUR;
  const brakingSeconds = plan.brakingHours * SECONDS_PER_HOUR;
  const brakingStartSeconds = accelerationSeconds + coastingSeconds;
  const brakingElapsedSeconds = Math.max(0, Math.min(brakingSeconds, elapsedSeconds - brakingStartSeconds));
  let travelledMetres = 0;
  if (elapsedSeconds <= accelerationSeconds) {
    travelledMetres = 0.5 * plan.effectiveAccelerationMps2 * elapsedSeconds * elapsedSeconds;
  } else if (elapsedSeconds <= brakingStartSeconds) {
    travelledMetres = 0.5 * plan.effectiveAccelerationMps2 * accelerationSeconds * accelerationSeconds
      + plan.peakVelocityMps * (elapsedSeconds - accelerationSeconds);
  } else {
    const accelerationDistance = 0.5 * plan.effectiveAccelerationMps2 * accelerationSeconds * accelerationSeconds;
    const coastDistance = plan.peakVelocityMps * coastingSeconds;
    travelledMetres = accelerationDistance + coastDistance
      + plan.peakVelocityMps * brakingElapsedSeconds
      - 0.5 * plan.effectiveAccelerationMps2 * brakingElapsedSeconds * brakingElapsedSeconds;
  }
  const fraction = Math.max(0, Math.min(1, travelledMetres / distanceMetres));
  const transferX = plan.predictedDestinationPositionAU.x - plan.predictedOriginPositionAU.x;
  const transferY = plan.predictedDestinationPositionAU.y - plan.predictedOriginPositionAU.y;
  const transferZ = plan.predictedDestinationPositionAU.z - plan.predictedOriginPositionAU.z;
  const position = {
    x: movingOrigin.x + transferX * fraction,
    y: movingOrigin.y + transferY * fraction,
    z: movingOrigin.z + transferZ * fraction
  };
  const orientation = (plan.sailOrientationDeg ?? 0) * Math.PI / 180;
  if (Math.abs(orientation) < 1e-8) return position;
  const dx = transferX;
  const dy = transferY;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-9) return position;
  const crossTrack = plan.distanceAU * Math.tan(orientation) * 0.05 * Math.sin(Math.PI * fraction);
  return { ...position, x: position.x - (dy / distance) * crossTrack, y: position.y + (dx / distance) * crossTrack };
}

export function calculateShipTravel(
  origin: Location,
  destination: Location,
  design: ShipDesign,
  ship: Pick<Ship, "cargo" | "passengersOnboard" | "sailOrientationDeg">,
  departureHours: number
): TravelCalculationResult {
  const cargoMassT = Object.values(ship.cargo).reduce((sum, amount) => sum + (amount ?? 0), 0);
  return calculateTravel({
    origin,
    destination,
    design,
    departureHours,
    cargoMassT,
    passengers: ship.passengersOnboard ?? 0,
    sailOrientationDeg: ship.sailOrientationDeg ?? 0
  });
}

export function journeyFuelBurnBetween(plan: ShipJourneyPlan, previousElapsedHours: number, nextElapsedHours: number): number {
  if (plan.plannedPropellantT <= 0) return 0;
  const propulsionHours = plan.accelerationHours + plan.brakingHours;
  if (propulsionHours <= 0) return 0;
  const previous = getPropulsionElapsedHours(plan, previousElapsedHours);
  const next = getPropulsionElapsedHours(plan, nextElapsedHours);
  return plan.plannedPropellantT * Math.max(0, next - previous) / propulsionHours;
}
