/**
 * CIV-1693: the Studio "buses needed" page's data, one file per agency. Built by `scripts/studio/vehicles-needed.ts` in the
 * cloud rebuild (scripts/studio/studio-builds.ts, CIV-1974), uploaded to the private Live bucket under studio/files/ and read
 * from there by the dev server (STUDIO_VEHICLES_DEV_URL) and the MCP; never in a public deployment.
 */
import { type PeriodKey } from './rules/periods';
import { PUBLIC_TIER_MAXES, publicTierOf } from './rules/frequency';
import type { DayType } from './rules/days';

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
/** Whether a target is a whole minute Studio prices. */
export const isStudioMinute = (n: number): boolean => Number.isInteger(n) && n >= STUDIO_MINUTE_RANGE.min && n <= STUDIO_MINUTE_RANGE.max;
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
    const figures = groups.map(g => g.atTarget[hw]);
    if (figures.every((n): n is number => typeof n === 'number')) atTarget[hw] = figures.reduce((x, n) => x + n, 0);
  }
  // CIV-2002: every mode the groups run, so the page says trains, streetcars or buses, and vehicles when mixed.
  const modes = [...new Set(groups.flatMap(g => g.modes ?? []))].sort((x, y) => x - y);
  return { routes: [], ...(groups.every(g => g.modes) ? { modes } : {}), scheduled: groups.reduce((x, g) => x + g.scheduled, 0), implied: groups.reduce((x, g) => x + g.implied, 0), runningMin: 0, layoverMin: null, atTarget };
}

/** The groups for a day and period: Weekday is `periods`; Saturday and Sunday are `days` (absent from files built before CIV-5234, so undefined: no figure, never an estimate). */
export function studioGroups(vehicles: StudioVehiclesFile, day: StudioDay, period: PeriodKey): StudioVehicleGroup[] | undefined {
  return day === 'Weekday' ? vehicles.periods[period] : vehicles.days?.[day]?.[period];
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
/** Where the Vite dev server serves an agency's file (tmp/studio/<slug>-vehicles.json). */
export const studioVehiclesDevUrl = (slug: string) => `/dev-studio/${studioVehiclesFileName(slug)}`;
