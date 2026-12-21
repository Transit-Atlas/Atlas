import { PERIOD_KEYS, SPARKLINE_HOURS, periodKeyForHour, type PeriodKey } from '../../../shared/config';
import { sortModes } from '../../../shared/modes';
import { studioGroups, type StudioDay, type StudioVehicleGroup, type StudioVehiclesFile } from '../../../shared/studioVehicles';

/**
 * CIV-4421 (Ryan, 2026-12-07, on Fleet's table: "for agencies w more than just buses should we split this up to each mode do u
 * think or what"; he picked 1: one row per mode, each with its own in-service and scheduled counts, and no combined total,
 * since the units differ, a train being several cars). Fleet's scheduled vehicles split by mode.
 */

/** Each mode's scheduled vehicles at a time of day, in the shared mode order (shared/modes.ts). */
export interface ModeCount { mode: number; scheduled: number }

/**
 * The modes the file's groups run at a time of day with each one's scheduled vehicles, or null where the counts can't be
 * split: no group that time of day, a group without its modes (a file from before CIV-2002), or a group running more than
 * one mode (its vehicles would be counted twice or guessed). A single mode gives one entry; Fleet splits only from two.
 */
function fleetByModeFigure(vehicles: StudioVehiclesFile, period: PeriodKey, figure: (g: StudioVehicleGroup) => number | undefined, day: StudioDay): ModeCount[] | null {
  // CIV-6391: the day's own groups (Saturday and Sunday where the file has them; none in a file from before CIV-5234).
  const groups = studioGroups(vehicles, day, period);
  if (!groups?.length || groups.some(g => g.modes?.length !== 1 || figure(g) == null)) return null;
  const by = new Map<number, number>();
  for (const g of groups) by.set(g.modes![0], (by.get(g.modes![0]) ?? 0) + figure(g)!);
  return sortModes(by.entries(), ([mode]) => mode).map(([mode, scheduled]) => ({ mode, scheduled }));
}

export function fleetByMode(vehicles: StudioVehiclesFile, period: PeriodKey, day: StudioDay = 'Weekday'): ModeCount[] | null {
  return fleetByModeFigure(vehicles, period, g => g.scheduled, day);
}

/**
 * Each mode's scheduled vehicles at half past a clock hour (0 to 23) of a period (shared/studioVehicles.ts
 * `scheduledByHour`), in the shared mode order; null under the same conditions as fleetByMode, and where any
 * group has no figure for that hour (a file built before the hourly figures), so a reader keeps the period count.
 */
export function fleetByModeAtHour(vehicles: StudioVehiclesFile, period: PeriodKey, clockHour: number, day: StudioDay = 'Weekday'): ModeCount[] | null {
  const hour = ((Math.floor(clockHour) % 24) + 24) % 24;
  return fleetByModeFigure(vehicles, period, g => g.scheduledByHour?.[hour], day);
}

/**
 * The modes Fleet gives a row each, across every time of day the file has (so a row stays put when the top bar's time of
 * day changes), in the shared order; empty where the agency runs one mode or the counts can't be split at some time of day.
 */
export function fleetModes(vehicles: StudioVehiclesFile): number[] {
  const seen = new Set<number>();
  for (const p of PERIOD_KEYS) {
    if (!vehicles.periods[p]?.length) continue;
    const split = fleetByMode(vehicles, p);
    if (!split) return [];
    for (const m of split) seen.add(m.mode);
  }
  return seen.size > 1 ? sortModes(seen, m => m) : [];
}

/** One mode's scheduled vehicles in each time of day (null where it runs none then), for the chart. */
export function modeScheduledByPeriod(vehicles: StudioVehiclesFile, mode: number, day: StudioDay = 'Weekday'): Record<PeriodKey, number | null> {
  return Object.fromEntries(PERIOD_KEYS.map(p => {
    const split = fleetByMode(vehicles, p, day);
    return [p, split?.find(m => m.mode === mode)?.scheduled ?? null];
  })) as Record<PeriodKey, number | null>;
}

/** One mode's scheduled vehicles at each hour of the chart's day (null where the file has no hourly figure for that hour), for the chart. */
export function modeScheduledByHour(vehicles: StudioVehiclesFile, mode: number, day: StudioDay = 'Weekday'): Record<number, number | null> {
  return Object.fromEntries(SPARKLINE_HOURS.map(h => {
    const period = periodKeyForHour(h);
    const split = period ? fleetByModeAtHour(vehicles, period, h % 24, day) : null;
    return [h, split?.find(m => m.mode === mode)?.scheduled ?? null];
  }));
}
