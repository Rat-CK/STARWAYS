import { addTicks, durationHoursToTicks } from "./time";
import { getPopulationCap, getSupportablePopulation } from "./populationSupport";
import { getEffectivePlanetaryCeiling } from "./resourceGeneration";
import type { GameState, Location, PeopleTransportContract, PeopleTransportPurpose } from "./types";

/**
 * Surplus to people loop, rebuild step 6, 4 Dec 2026.
 *
 * Population grows as a need, through transport of people, goods and
 * surplus. Surplus creates a need for new people. New people create more
 * needs and more goods made, based on the richness of ores and deposits.
 *
 * Option B for how people arrive: a surplus posts a transport job, and
 * people only arrive by ship, as passenger or workforce contracts from
 * the home world. No people appear without a ship, and no automatic
 * arrivals. Option C for how many a world can hold: deposit richness,
 * with the planetary cap and the supportable population, sets the size
 * of that job. Step 18: Infrastructure is binned, it is no longer one
 * of the numbers that sets the size.
 * No colony money anywhere in this loop: the contracts carry no reward
 * and no escrow, only companies hold money.
 *
 * The Interstellar Transport Company bug is not copied: a famine and
 * surplus cycle must never add about 1 billion people per cycle. The
 * need is capped by the smallest of spare ceiling room and supportable
 * population, and each posted contract is capped at one ship load, so
 * growth is bounded by transport, not by a cycle.
 */

/** A surplus must hold for this many consecutive days before it posts a people need. A starting value, to tune. */
export const SURPLUS_DAYS_REQUIRED = 7;
/** A colony may run this far over its cap, and that margin is where overcrowding bites. */
export const OVERCROWDING_MARGIN = 0.1;
/** Inside the overcrowding margin, demand per person rises by this factor. */
export const OVERCROWDING_DEMAND_MULTIPLIER = 1.2;
/** One posted people contract never exceeds one ship load: 24 berths, the largest ship design in the seed. */
export const MAX_PEOPLE_PER_CONTRACT = 24;

const ESSENTIALS = ["food", "water"] as const;

/**
 * A colony has a surplus when food and water are both at or above
 * their target stock. Step 10, Option C, 4 Dec 2026: medicine is a
 * mortality and growth modifier, not a famine essential, so a medicine
 * shortage does not reset the streak and does not block a people need.
 * A colony with medicine secure still grows faster than one without,
 * through the birth and death modifiers in updateColonyPopulation,
 * not through a bigger surplus need here. A need size bonus for
 * medicine secure colonies is a next tuning step, not added here.
 * One hard essential below target means no surplus, and the streak resets.
 */
export function hasEssentialSurplus(location: Location): boolean {
  return ESSENTIALS.every((id) => (location.inventory[id] ?? 0) >= (location.targetStock[id] ?? 0));
}

/**
 * Demand factor inside the overcrowding margin: 1.2 when population is
 * above the population cap, 1.0 otherwise. The cap is the smallest of
 * planetary ceiling and supportable population.
 */
export function getOvercrowdingDemandFactor(location: Location, planetaryCeiling?: number): number {
  if (!location.colony) return 1;
  const cap = getPopulationCap(location, getEffectivePlanetaryCeiling(planetaryCeiling, location));
  return location.population > cap ? OVERCROWDING_DEMAND_MULTIPLIER : 1;
}

/**
 * The size of a surplus people need, in people. Step 18: the need is
 * the smallest of two numbers: spare planetary ceiling room plus the
 * 10 percent overcrowding margin, and supportable population room from
 * food, water and deposits. A surplus with depleted deposits posts a
 * smaller need, because the deposit ceiling bonus falls to 0 and the
 * effective ceiling falls with it. Returns null when the need is zero
 * or negative. The returned need is for one posting; the caller chooses
 * passengers or workforce, and caps the contract at one ship load.
 */
export function computeSurplusPeopleNeed(
  location: Location,
  planetaryCeiling?: number
): { totalPersons: number } | null {
  if (!location.colony) return null;
  const effectiveCeiling = getEffectivePlanetaryCeiling(planetaryCeiling, location);
  const ceilingRoom = effectiveCeiling === undefined
    ? Infinity
    : Math.floor(effectiveCeiling * (1 + OVERCROWDING_MARGIN)) - location.population;
  const supportable = getSupportablePopulation(location);
  const supportableRoom = Number.isFinite(supportable)
    ? Math.floor(supportable) - location.population
    : Infinity;
  const total = Math.floor(Math.min(ceilingRoom, supportableRoom));
  if (total <= 0) return null;
  return { totalPersons: total };
}

/** Passengers first for new residents, then workforce for contract workers, alternating from the last posting. */
export function nextPeopleNeedPurpose(location: Location): PeopleTransportPurpose {
  return location.colony?.lastPeopleNeedPurpose === "passenger" ? "workforce" : "passenger";
}

/**
 * Post one people transport contract from the home world to a colony,
 * mutating the state in place. This is the shared posting path: the
 * explicit offer helper in engine.ts clones the state and calls this,
 * and the daily review calls this on the live state. The contract
 * carries no money: no reward, no escrow, no colony payment. The home
 * world is the source, by flag, never by name. Throws when there is no
 * home world, when the count is not positive, when the home world has
 * too few people, or when the destination has too little room under its
 * planetary ceiling, plus the 10 percent overcrowding margin. Step 18:
 * the room guard is the ceiling, not the supportable population.
 * Supportable population is a snapshot of current stock, and people
 * arrive by ship with their own supplies, so a starved colony with no
 * stock must still be rescuable. When no ceiling row exists for the
 * destination, Mars has none, there is no ceiling limit to enforce, and
 * the guard passes. The need calculation still bounds surplus postings
 * by supportable room. The caller records the activity message.
 */
export function postSurplusPeopleContract(
  state: GameState,
  destination: Location,
  purpose: PeopleTransportPurpose,
  passengerCount: number,
  options: { departureDeadlineDays?: number; arrivalDeadlineDays?: number; planetaryCeiling?: number } = {}
): PeopleTransportContract {
  const home = state.locations.find((item) => item.homeWorld === true);
  if (!home) throw new Error("No home world is set, so no home world people offer can be made.");
  if (purpose !== "passenger" && purpose !== "workforce") throw new Error("People transport purpose must be passenger or workforce.");
  const count = Math.floor(passengerCount);
  if (!Number.isFinite(count) || count <= 0) throw new Error("A people offer must carry at least one person.");
  if (home.population + 0.0001 < count) throw new Error("The home world no longer has enough people available to fulfil this offer.");
  if (destination.colony) {
    const effectiveCeiling = getEffectivePlanetaryCeiling(options.planetaryCeiling, destination);
    if (effectiveCeiling !== undefined) {
      const ceilingRoom = Math.floor(effectiveCeiling * (1 + OVERCROWDING_MARGIN)) - destination.population;
      if (ceilingRoom + 0.0001 < count) throw new Error("The destination has insufficient room under its population cap.");
    }
  }
  // A surplus people need departs within 30 days and arrives within 60.
  // A founding first wave is two legs, cargo then people, so a founding
  // contract carries a longer window, the one year offer timeout plus
  // travel time, passed in by the caller.
  const departureDeadlineDays = options.departureDeadlineDays ?? 30;
  const arrivalDeadlineDays = options.arrivalDeadlineDays ?? 60;
  if (!Number.isFinite(departureDeadlineDays) || departureDeadlineDays <= 0) throw new Error("A people offer departure deadline must be a positive number of days.");
  if (!Number.isFinite(arrivalDeadlineDays) || arrivalDeadlineDays <= departureDeadlineDays) throw new Error("A people offer arrival deadline must be after its departure deadline.");
  const contract: PeopleTransportContract = {
    id: `PPL-${state.nextPeopleContractNumber}`,
    issuerName: `${home.name} Central Committee`,
    issuerLocationId: home.id,
    originId: home.id,
    destinationId: destination.id,
    purpose,
    passengerCount: count,
    createdAtHours: state.simHours,
    createdAtTick: state.simTick,
    departureDeadlineHours: state.simHours + departureDeadlineDays * 24,
    arrivalDeadlineHours: state.simHours + arrivalDeadlineDays * 24,
    departureDeadlineTick: addTicks(state.simTick, durationHoursToTicks(departureDeadlineDays * 24)),
    arrivalDeadlineTick: addTicks(state.simTick, durationHoursToTicks(arrivalDeadlineDays * 24)),
    ...(purpose === "workforce" ? { employmentTermHours: 18 * 30 * 24 } : {}),
    status: "available"
  };
  state.nextPeopleContractNumber += 1;
  state.peopleContracts.push(contract);
  return contract;
}

/**
 * Refresh one colony's surplus people need, called once a day by the
 * daily review. The surplus streak rises by one on each day food and
 * water are both at or above target, and resets to 0 on any day one
 * of them falls below target. Step 10: medicine does not reset the
 * streak and does not block a need. Below 7 consecutive days, no need is
 * posted. At 7 days, with a positive need and no outstanding people
 * contract to this destination, one contract is posted, passengers
 * first, then workforce, capped at one ship load of 24 people, and the
 * posting purpose is recorded on the colony. Returns the posted
 * contract, or null when nothing was posted. The home world itself is
 * never a destination: it is the source. A location with no colony
 * posts nothing. When deliveries stop and stock falls below target,
 * the streak resets, the need stops, and no new contract is posted,
 * so the loop runs backwards on its own. Step 18: the need is no
 * longer capped by Infrastructure capacity, only by ceiling room and
 * supportable population room.
 */
export function refreshSurplusPeopleNeed(
  state: GameState,
  location: Location,
  planetaryCeiling?: number
): PeopleTransportContract | null {
  const colony = location.colony;
  if (!colony || location.homeWorld === true) return null;
  if (!hasEssentialSurplus(location)) {
    colony.surplusStreakDays = 0;
    return null;
  }
  colony.surplusStreakDays = (colony.surplusStreakDays ?? 0) + 1;
  if (colony.surplusStreakDays < SURPLUS_DAYS_REQUIRED) return null;
  const outstanding = state.peopleContracts.some((contract) =>
    contract.destinationId === location.id
    && (contract.status === "available" || contract.status === "accepted"
      || contract.status === "aboard" || contract.status === "working"));
  if (outstanding) return null;
  const need = computeSurplusPeopleNeed(location, planetaryCeiling);
  if (!need) return null;
  const purpose = nextPeopleNeedPurpose(location);
  const count = Math.min(need.totalPersons, MAX_PEOPLE_PER_CONTRACT);
  let contract: PeopleTransportContract;
  try {
    contract = postSurplusPeopleContract(state, location, purpose, count, { planetaryCeiling });
  } catch {
    return null;
  }
  colony.lastPeopleNeedPurpose = purpose;
  return contract;
}
