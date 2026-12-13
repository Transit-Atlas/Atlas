/**
 * CIV-1693: the Studio "buses needed" page's data, one file per agency. Built by `scripts/studio/vehicles-needed.ts` in the
 * cloud rebuild (scripts/studio/studio-builds.ts, CIV-1974), uploaded to the private Live bucket under studio/files/ and read
 * from there by the dev server (STUDIO_VEHICLES_DEV_URL) and the MCP; never in a public deployment.
 */
import { type PeriodKey } from './rules/periods';
import { PUBLIC_TIER_MAXES } from './rules/frequency';

/**
 * Studio's target headways (minutes): the map's public scale, the same for every group, rail included, never a copy of
 * it (Ryan: "why does Studio have different ones than the rest of the app"; "having 10/15/20/30/60 is already a bit and
 * doubling that list would be chaotic"). The internal 5 and 8 are never shown.
 */
export const STUDIO_TARGETS: readonly number[] = PUBLIC_TIER_MAXES;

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
   * Vehicles needed at each of STUDIO_TARGETS (key: minutes), rounded up once for the group. Where branches share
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
export function agencyFleet(vehicles: StudioVehiclesFile, period: PeriodKey): StudioVehicleGroup | null {
  const groups = vehicles.periods[period];
  if (!groups?.length) return null;
  const atTarget: StudioVehicleGroup['atTarget'] = {};
  for (const hw of STUDIO_TARGETS) {
    const figures = groups.map(g => g.atTarget[hw]);
    if (figures.every((n): n is number => typeof n === 'number')) atTarget[hw] = figures.reduce((x, n) => x + n, 0);
  }
  // CIV-2002: every mode the groups run, so the page says trains, streetcars or buses, and vehicles when mixed.
  const modes = [...new Set(groups.flatMap(g => g.modes ?? []))].sort((x, y) => x - y);
  return { routes: [], ...(groups.every(g => g.modes) ? { modes } : {}), scheduled: groups.reduce((x, g) => x + g.scheduled, 0), implied: groups.reduce((x, g) => x + g.implied, 0), runningMin: 0, layoverMin: null, atTarget };
}

export interface StudioVehiclesFile {
  slug: string;
  /** The feed zip's file name. */
  feed: string;
  referenceDate: string;
  periods: Partial<Record<PeriodKey, StudioVehicleGroup[]>>;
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
