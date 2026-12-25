/**
 * CIV-1693: the Studio "buses needed" page's data, one file per agency. Built by `scripts/studio/vehicles-needed.ts` in the
 * cloud rebuild (scripts/studio/studio-builds.ts, CIV-1974), uploaded to the private Live bucket under studio/files/ and read
 * from there by the dev server (STUDIO_VEHICLES_DEV_URL) and the MCP; never in a public deployment.
 */
import { SPARKLINE_HOURS, periodKeyForHour, type PeriodKey } from './rules/periods';
import { PUBLIC_TIER_MAXES, publicTierOf } from './rules/frequency';
import type { DayType } from './rules/days';
import { modeSortIndex } from './modes';
import { totalDepartures } from './combinedService';

/**
 * Studio's target headways (minutes): the map's public scale, the same for every group, rail included, never a copy of
 * it (Ryan: "why does Studio have different ones than the rest of the app"; "having 10/15/20/30/60 is already a bit and
 * doubling that list would be chaotic"). The internal 5 and 8 are never shown.
 */
export const STUDIO_TARGETS: readonly number[] = PUBLIC_TIER_MAXES;

/**
 * CIV-5234 (Ryan, 2026-12-12, picked 1: "Well this is different because it is planners planning a change to the service
 * right"; "if a planner is changing service (or mocking it) in Studio then we arne't going to say "no you can't do every 9
 * minutes" if they want to"): a planner can price any whole-minute target in this range. The file carries every one
 * (atTarget is keyed by each); STUDIO_TARGETS stays the five preset choices. The range lives only here.
 */
export const STUDIO_MINUTE_RANGE = { min: 1, max: 60 } as const;
export const STUDIO_MINUTES: readonly number[] = Array.from({ length: STUDIO_MINUTE_RANGE.max - STUDIO_MINUTE_RANGE.min + 1 }, (_, i) => STUDIO_MINUTE_RANGE.min + i);
/**
 * CIV-5334 (Ryan, 2026-12-12: "do planners schedule 7.5 mins etc"; settled under accuracy first): a target in minutes and
 * seconds, typed as 7.5 or 7:30, to the second, inside STUDIO_MINUTE_RANGE. Null when it is neither, or out of range.
 */
export function parseStudioTarget(input: unknown): number | null {
  const text = String(input ?? '').trim();
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(text);
  const minutes = clock ? Number(clock[1]) + Number(clock[2]) / 60 : /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(minutes)) return null;
  const toSecond = Math.round(minutes * 60) / 60;
  return toSecond >= STUDIO_MINUTE_RANGE.min && toSecond <= STUDIO_MINUTE_RANGE.max ? toSecond : null;
}
/** Vehicles at a target from a group's vehicle-minutes (CIV-5334): over the target's minutes, rounded up once. */
export const vehiclesAtMinutes = (vehicleMinutes: number, minutes: number): number => Math.ceil(vehicleMinutes / minutes - 1e-9);
/**
 * The group's vehicles at a target, for a branch split: from its vehicle-minutes where the file has them (any target,
 * fractional too), else the file's whole-minute figure. Undefined when the file has no figure for it (built before).
 */
export function groupVehiclesAt(g: StudioVehicleGroup, minutes: number, split: StudioBranchSplit = 'current'): number | undefined {
  const vm = split === 'even' && g.vehicleMinutesEven != null ? g.vehicleMinutesEven : g.vehicleMinutes;
  if (vm != null) return vehiclesAtMinutes(vm, minutes);
  return Number.isInteger(minutes) ? groupAtTarget(g, split)[minutes] : undefined;
}
/**
 * The map tier (minutes) a target falls in when a simulated change is drawn on a frequency map: the map's own rule
 * (publicTierOf, shared/rules/frequency.ts), so every 9 is drawn as every 10. Only the drawing uses it; the figure stays the typed target's.
 */
export const studioTargetMapTier = (minutes: number): number | null => publicTierOf(minutes);

/** The days the file has figures for; Weekday is `periods`, the others are `days`. */
export type StudioDay = DayType;

/** Routes that share buses (an interlined group), or one route on its own. */
export interface StudioVehicleGroup {
  /** Member routes' short names, in route order. */
  routes: string[];
  /**
   * The map's mode (shared/modes.ts effectiveMode) of the group's routes, each once (CIV-2002: Ryan, "This is a train line so why does it say
   * buses"), so the page says trains, streetcars or buses, and vehicles when mixed. Absent from files written before it.
   */
  modes?: number[];
  /** Buses on the group's patterns at the period's midpoint (the engine's "scheduled now"). */
  scheduled: number;
  /**
   * The same buses at half past each clock hour of this row's period (clock hour 0 to 23), counted the
   * same way as `scheduled`. Only that period's hours are in it (an evening row has 19 to 22), so a day's
   * hours are read across its period rows. Absent from files built before it: readers fall back to `scheduled`.
   */
  scheduledByHour?: Partial<Record<number, number>>;
  /** Buses the group's regular patterns need at the schedule's own frequency, rounded up once. */
  implied: number;
  /**
   * One trip on each regular pattern of the group (partial trips left out): the sum of their
   * round-trip running minutes, and of their scheduled layover minutes. Layover is null when the
   * feed has no blocks for any of them.
   */
  runningMin: number;
  layoverMin: number | null;
  /**
   * Vehicles needed at each whole minute of STUDIO_MINUTES (key: minutes; files built before CIV-5234 have only the five of STUDIO_TARGETS), rounded up once for the group. Where branches share
   * a middle section, the target is for that middle, and its trips go to the branches in their current shares.
   */
  atTarget: Partial<Record<number, number>>;
  /**
   * CIV-1712 (Ryan: the planner's choice, not ours): the same, with the middle's trips split evenly among the branches.
   * Only on a group with branches that share a middle (and absent from files written before it).
   */
  atTargetEven?: Partial<Record<number, number>>;
  /**
   * CIV-5334: vehicles at a target of 1 minute, not rounded (each regular pattern's cycle times its share of the trips);
   * vehicles at any target are this over its minutes, rounded up once (vehiclesAtMinutes). Absent from files built before.
   */
  vehicleMinutes?: number;
  /** The same with the middle's trips split evenly (beside atTargetEven). */
  vehicleMinutesEven?: number;
}

/** How a target for the shared middle is shared among the branches: their current shares of trips, or evenly. */
export type StudioBranchSplit = 'current' | 'even';

/** The group's vehicles at a target, for a branch split; a file without the even figures keeps the current split. */
export function groupAtTarget(g: StudioVehicleGroup, split: StudioBranchSplit): StudioVehicleGroup['atTarget'] {
  return split === 'even' && g.atTargetEven ? g.atTargetEven : g.atTarget;
}

/**
 * The whole agency's buses at the time of day (CIV-1922): the groups' own figures added up (groups share no routes, so
 * no bus counts twice), as one group the buses table reads. A target where any group has no figure has none. Nothing is
 * calculated again here: each number is the engine's (scripts/studio/vehicles-needed.ts).
 */
export function agencyFleet(vehicles: StudioVehiclesFile, period: PeriodKey, day: StudioDay = 'Weekday'): StudioVehicleGroup | null {
  const groups = studioGroups(vehicles, day, period);
  if (!groups?.length) return null;
  const atTarget: StudioVehicleGroup['atTarget'] = {};
  for (const hw of STUDIO_MINUTES) {
    const total = groupsVehiclesAt(groups, hw);
    if (total != null) atTarget[hw] = total;
  }
  // CIV-2002: every mode the groups run, so the page says trains, streetcars or buses, and vehicles when mixed.
  const modes = [...new Set(groups.flatMap(g => g.modes ?? []))].sort((x, y) => x - y);
  return { routes: [], ...(groups.every(g => g.modes) ? { modes } : {}), scheduled: groups.reduce((x, g) => x + g.scheduled, 0), implied: groups.reduce((x, g) => x + g.implied, 0), runningMin: 0, layoverMin: null, atTarget };
}

/** The groups' vehicles at a target added up (any target, CIV-5334); undefined when any group has no figure for it. */
export function groupsVehiclesAt(groups: readonly StudioVehicleGroup[], minutes: number, split: StudioBranchSplit = 'current'): number | undefined {
  const figures = groups.map(g => groupVehiclesAt(g, minutes, split));
  return figures.every((n): n is number => typeof n === 'number') ? figures.reduce((x, n) => x + n, 0) : undefined;
}

/** The groups for a day and period: Weekday is `periods`; Saturday and Sunday are `days` (absent from files built before CIV-5234, so undefined: no figure, never an estimate). */
export function studioGroups(vehicles: StudioVehiclesFile, day: StudioDay, period: PeriodKey): StudioVehicleGroup[] | undefined {
  return day === 'Weekday' ? vehicles.periods[period] : vehicles.days?.[day]?.[period];
}

/**
 * The agency's scheduled vehicles at half past a clock hour (0 to 23) of a day type: the rows of the period
 * that hour falls in, their hourly figures added up. Null where the file has no hourly figure for that hour
 * (built before they were written, or a group without one), so a reader keeps the period figure instead of
 * mixing the two counts.
 */
export function agencyScheduledAtHour(vehicles: StudioVehiclesFile, day: StudioDay, clockHour: number): number | null {
  const hour = ((Math.floor(clockHour) % 24) + 24) % 24;
  const period = periodKeyForHour(hour);
  if (!period) return null;
  const groups = studioGroups(vehicles, day, period);
  if (!groups?.length || groups.some(g => g.scheduledByHour?.[hour] == null)) return null;
  return totalDepartures(groups.map(g => g.scheduledByHour![hour]!));
}

/**
 * CIV-6391: the day Fleet's chart and its figures read: the agency's own service day where the file has its counts, else
 * Weekday (a file from before CIV-5234), which the chart's title then names.
 */
export function fleetChartDay(vehicles: StudioVehiclesFile, day: StudioDay | null | undefined): StudioDay {
  return day && day !== 'Weekday' && vehicles.days?.[day] ? day : 'Weekday';
}

/** The agency's scheduled vehicles at each hour of the chart's day (the shared sparkline hours), null where the file has no hourly figure for that hour. */
export function agencyScheduledByHour(vehicles: StudioVehiclesFile, day: StudioDay = 'Weekday'): Record<number, number | null> {
  return Object.fromEntries(SPARKLINE_HOURS.map(h => [h, agencyScheduledAtHour(vehicles, day, h % 24)]));
}

export interface StudioVehiclesFile {
  slug: string;
  /** The feed zip's file name. */
  feed: string;
  referenceDate: string;
  periods: Partial<Record<PeriodKey, StudioVehicleGroup[]>>;
  /**
   * CIV-5234: Saturday's and Sunday's rows, built the same way from that day's own service (each route's rows come from that
   * day). Absent from files built before it: Atlas has no weekend figure there yet, and says so.
   */
  days?: Partial<Record<Exclude<StudioDay, 'Weekday'>, Partial<Record<PeriodKey, StudioVehicleGroup[]>>>>;
  /**
   * CIV-4421: every route's mode by GTFS route_id (the map's effective mode), so the Live recorder can count the vehicles on the
   * road by mode for Fleet. Absent in files built before it.
   */
  routeModes?: Record<string, number>;
}

/** An agency's buses-needed file name, in tmp/studio/ (scripts/studio/vehicles-needed.ts writes it; Studio and the MCP read it). */
export const studioVehiclesFileName = (slug: string) => `${slug}-vehicles.json`;

/**
 * CIV-5386 (Atlas-Internal#1659): the agency's groups split by mode, so "how many are streetcars" is Atlas's figure, not a sum
 * of routes. Each group goes in exactly one part, by its own modes (a group whose routes run more than one mode is its own
 * part), so the parts add up to the agency total. A group's modes come from the file, or `modesOf` for files written before
 * groups carried them. Parts are ordered as the map's mode list orders them.
 */
export function fleetPartsByMode(groups: readonly StudioVehicleGroup[], modesOf: (g: StudioVehicleGroup) => number[]): Array<{ modes: number[]; groups: StudioVehicleGroup[] }> {
  const parts = new Map<string, { modes: number[]; groups: StudioVehicleGroup[] }>();
  for (const g of groups) {
    const modes = [...new Set(g.modes ?? modesOf(g))].sort((x, y) => modeSortIndex(x) - modeSortIndex(y) || x - y);
    const key = modes.join(',');
    if (!parts.has(key)) parts.set(key, { modes, groups: [] });
    parts.get(key)!.groups.push(g);
  }
  return [...parts.values()].sort((x, y) => x.modes.length - y.modes.length || modeSortIndex(x.modes[0] ?? -1) - modeSortIndex(y.modes[0] ?? -1));
}
/** Where the Vite dev server serves an agency's file (tmp/studio/<slug>-vehicles.json). */
export const studioVehiclesDevUrl = (slug: string) => `/dev-studio/${studioVehiclesFileName(slug)}`;
