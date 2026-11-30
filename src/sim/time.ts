/** Authoritative STARWAYS simulation time. One tick is a fixed 15-minute interval. */
export const SIM_TICK_MINUTES = 15;
export const SIM_TICKS_PER_HOUR = 60 / SIM_TICK_MINUTES;
export const SIM_TICKS_PER_DAY = 24 * SIM_TICKS_PER_HOUR;
export const SIM_TICKS_PER_WEEK = 7 * SIM_TICKS_PER_DAY;

export function tickToHours(tick: number): number {
  return Math.max(0, Math.trunc(tick)) / SIM_TICKS_PER_HOUR;
}
export function tickToMinutes(tick: number): number {
  return Math.max(0, Math.trunc(tick)) * SIM_TICK_MINUTES;
}
/** Round scheduled durations upward so an event is never executed early. */
export function durationHoursToTicks(hours: number): number {
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return Math.ceil(hours * SIM_TICKS_PER_HOUR - 1e-9);
}
export function hoursToTicks(hours: number): number {
  return Math.max(0, Math.round(hours * SIM_TICKS_PER_HOUR));
}
export function gameDateFromTick(tick: number): Date {
  return new Date(Date.UTC(2080, 0, 1) + tickToMinutes(tick) * 60_000);
}
