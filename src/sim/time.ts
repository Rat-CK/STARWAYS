/** Authoritative STARWAYS simulation time. One tick is a fixed 15-minute interval. */
export const SIM_TICK_MINUTES = 15;
export const SIM_TICKS_PER_HOUR = 60 / SIM_TICK_MINUTES;
export const SIM_TICKS_PER_SIX_HOURS = 6 * SIM_TICKS_PER_HOUR;
export const SIM_TICKS_PER_DAY = 24 * SIM_TICKS_PER_HOUR;
export const SIM_TICKS_PER_WEEK = 7 * SIM_TICKS_PER_DAY;
export const SIM_TICKS_PER_30_DAYS = 30 * SIM_TICKS_PER_DAY;

/**
 * Fractional game hours used only to smooth the view between authoritative
 * ticks. At 1x, one real second represents one 15-minute simulation tick.
 */
export function getRenderInterpolationHours(elapsedRealSeconds: number, speed: number, paused: boolean): number {
  if (paused || !Number.isFinite(elapsedRealSeconds) || !Number.isFinite(speed) || speed <= 0) return 0;
  const tickHours = SIM_TICK_MINUTES / 60;
  const maximumAdvanceHours = tickHours * speed;
  return Math.min(maximumAdvanceHours, Math.max(0, elapsedRealSeconds) * maximumAdvanceHours);
}

/** Reject invalid clock values rather than allowing silent precision loss. */
export function assertValidSimTick(tick: number): void {
  if (!Number.isSafeInteger(tick) || tick < 0) {
    throw new Error(`Invalid simulation tick: ${tick}`);
  }
}

/** Add a non-negative integer duration without exceeding Number's exact integer range. */
export function addTicks(currentTick: number, durationTicks: number): number {
  assertValidSimTick(currentTick);
  if (!Number.isSafeInteger(durationTicks) || durationTicks < 0) {
    throw new Error(`Invalid simulation tick duration: ${durationTicks}`);
  }
  const dueTick = currentTick + durationTicks;
  assertValidSimTick(dueTick);
  return dueTick;
}

export function tickToHours(tick: number): number {
  assertValidSimTick(tick);
  return tick / SIM_TICKS_PER_HOUR;
}
export function tickToMinutes(tick: number): number {
  assertValidSimTick(tick);
  const minutes = tick * SIM_TICK_MINUTES;
  if (!Number.isSafeInteger(minutes)) throw new Error(`Simulation minute conversion is out of range: ${tick}`);
  return minutes;
}
/** Round scheduled durations upward so an event is never executed early. */
export function durationHoursToTicks(hours: number): number {
  if (!Number.isFinite(hours) || hours < 0) throw new Error(`Invalid simulation duration in hours: ${hours}`);
  if (hours === 0) return 0;
  const ticks = Math.ceil(hours * SIM_TICKS_PER_HOUR - 1e-9);
  if (!Number.isSafeInteger(ticks)) throw new Error(`Simulation duration exceeds the safe tick range: ${hours} hours`);
  return ticks;
}
export function hoursToTicks(hours: number): number {
  if (!Number.isFinite(hours) || hours < 0) throw new Error(`Invalid simulation time in hours: ${hours}`);
  const ticks = Math.round(hours * SIM_TICKS_PER_HOUR);
  if (!Number.isSafeInteger(ticks)) throw new Error(`Simulation time exceeds the safe tick range: ${hours} hours`);
  return ticks;
}
export function gameDateFromTick(tick: number): Date {
  return new Date(Date.UTC(2080, 0, 1) + tickToMinutes(tick) * 60_000);
}
