import type { HeadwayByPeriod, PeriodKey } from './config.js';

/**
 * History v2 snapshot data (additive; old snapshots carry none of it).
 *
 * The weekday headline is the route's all-day value the map uses (routeAllDayHeadway:
 * worst direction, main-stretch median), never the fastest pattern. Anything the feed
 * cannot prove is left out: a missing key means unknown, never zero.
 */

/** Below this many minutes a headline is stored with the `fast` flag (stored only; never hidden). */
export const HISTORY_FAST_BELOW_MIN = 2;
/** Above this many minutes a headline is stored with the `slow` flag (stored only; never hidden). */
export const HISTORY_SLOW_ABOVE_MIN = 300;

export type HistoryFlag = 'fast' | 'slow' | 'limited';

/**
 * A weekend day's headline: a number, limited (no all-day value), or positively no service.
 * CIV-1425: a known day may carry its per-period values `p` (worst direction, like rep.p).
 * CIV-1431: a day with a number may carry its shared-stretch values `t` / `tp`, read the same way as
 * the weekday's (rep.t, rep.tp): `t` only when better than h, `tp` only where better than p's value.
 */
export type HistoryDayValue =
  | { h: number; p?: HeadwayByPeriod; t?: number; tp?: HeadwayByPeriod }
  | { lim: true; p?: HeadwayByPeriod }
  | { none: true };

/** The representative weekday value: `h` (minutes), or `lim` when the route has no all-day value. Neither = blank. */
export interface HistoryRep {
  h?: number;
  lim?: true;
  p?: HeadwayByPeriod;
  /** CIV-555: the route's shared-stretch (trunk) value when it is better than h, for the "every 8–60" headline. */
  t?: number;
  /** CIV-555: the same per period, only where better than p's value (History shows one period at a time). */
  tp?: HeadwayByPeriod;
}

export interface HistorySnapshotV2 {
  /** The real service day the processor read (same auto-detected reference date as the map), YYYYMMDD. */
  refDate: string;
  /** The route key (historyRouteKey). */
  key: string;
  rep: HistoryRep;
  sat?: HistoryDayValue;
  sun?: HistoryDayValue;
  flag?: HistoryFlag;
}

/** One route inside an immutable sidecar object history-v2/{slug}/{periodKey}.json. */
export interface HistoryV2SidecarRoute {
  name?: string;
  /**
   * CIV-1485: the feed's route_desc, written only for an agency with historyNameFromDesc and only when the route has
   * no long name of its own (King County Metro). The reused-number test reads it as the name; History does not show it.
   */
  desc?: string;
  rep: HistoryRep;
  sat?: HistoryDayValue;
  sun?: HistoryDayValue;
  flag?: HistoryFlag;
  /** CIV-471/CIV-1850: weekday periods the route ran no trip at all (absent: unknown). Added only by the add-only backfill. */
  noTripPeriods?: PeriodKey[];
}

/**
 * How the snapshot's reference date was chosen (pipeline/historyRefQuality.ts). Sidecars written
 * before CIV-1101 Part B carry a holiday verdict from a date list; newer ones say the week was
 * picked by vote and are never flagged holiday.
 */
export interface RefDateQuality {
  holiday: boolean;
  reason: string;
  /** Trips running on refDate. */
  tripsOnRef: number;
  /** Median trips over the other days of the same day type in the feed's calendar window. */
  medianTrips: number;
  /**
   * Present only on sidecars from the retired v2 re-pick (before CIV-1101 Part B), which read the feed
   * at another real date of the same feed because the old pick was a holiday or split week. Additive.
   */
  repicked?: RefDateRepick;
  /** CIV-1101 Part B: 'vote' = the one service-day model's week; 'legacy' = the old picker's kill switch. Absent on older sidecars. */
  pickedBy?: 'vote' | 'legacy';
  /** Monday of the week read, when picked by vote. */
  weekStart?: string;
}

/** A reference date replaced by a normal week of the same feed. */
export interface RefDateRepick {
  from: string;
  to: string;
  /** Why `from` was not used. */
  reason: string;
  fromYear: number;
  toYear: number;
  tripsOnFrom: number;
  tripsOnTo: number;
}

/**
 * CIV-4374: the marker a sidecar carries when its routes were read under the main-stretch rule (CIV-4247/CIV-4165).
 * A sidecar without it was read the older way (CIV-4851: History says so).
 */
export const HISTORY_V2_READING_MAIN_STRETCH = 'mainStretch' as const;

export interface HistoryV2Sidecar {
  version: 2;
  slug: string;
  periodKey: string;
  refDate: string;
  routes: Record<string, HistoryV2SidecarRoute>;
  /**
   * Routes in `routes` that came from a supplemental feed (e.g. rail), by feed url. Present only
   * when a supplemental feed was part of this snapshot; its absence means bus feed only.
   */
  supplementalRoutes?: Record<string, string[]>;
  /** Optional and additive: absent on sidecars written before the holiday check. */
  refDateQuality?: RefDateQuality;
  /**
   * CIV-1101 Part B: sha256 over the feed zips this sidecar was built from (feedSetSha256: main,
   * then supplementals). The weekly refresh keeps a period's first sidecar when the same feed reads
   * a later week; this proves it is the same feed. Absent on older sidecars.
   */
  feedSha256?: string;
  /**
   * CIV-5721: the plain sha256 of the main zip alone (no supplementals). Its first 16 hex end the zip's raw archive
   * key, so a rebuild finds the period's zip from the keys. Absent on sidecars written before it.
   */
  mainZipSha256?: string;
  /** CIV-4374: HISTORY_V2_READING_MAIN_STRETCH when the routes were read under the main-stretch rule. Absent = the older reading. */
  reading?: typeof HISTORY_V2_READING_MAIN_STRETCH;
}

export function historyFlagFor(rep: HistoryRep): HistoryFlag | undefined {
  if (rep.lim) return 'limited';
  if (rep.h == null) return undefined;
  if (rep.h < HISTORY_FAST_BELOW_MIN) return 'fast';
  if (rep.h > HISTORY_SLOW_ABOVE_MIN) return 'slow';
  return undefined;
}

/** YYYYMMDD -> year, or null when it is not a real date string. */
export function yearOfRefDate(refDate: string | null | undefined): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(refDate ?? '');
  return match ? Number(match[1]) : null;
}

// ---- per-year route shapes (History v2, flag-gated; see docs/data/DATA_HISTORY.md "Route shapes") ----

/** One [lon, lat] vertex list. Always >= 2 vertices, rounded to `decimals` places. */
export type HistoryShapeLine = number[][];

/**
 * Agency-level shapes file `atlas/history-v2-shapes/{slug}.json` (a separate, lazily loaded file: it is never
 * part of history-config.json or of a snapshot). Shapes are stored ONCE in `shapes` and referenced by index:
 * a route whose line is identical in several years points at the same entry.
 */
export interface HistoryShapesFile {
  version: 1;
  slug: string;
  /** Coordinate decimals the lines were rounded to. */
  decimals: number;
  /** Douglas-Peucker tolerance (metres) the lines were simplified with. */
  toleranceM: number;
  /** Distinct lines. */
  shapes: HistoryShapeLine[];
  /** Indexes into `shapes` that are drawn from the stop order (straight links between stops), not a real shape. */
  approx?: number[];
  /** year -> route key -> index into `shapes`. A route absent from a year has no shape that year. */
  years: Record<string, Record<string, number>>;
}

/** One archived period's shapes (build input, `history-v2-shapes/{slug}/{periodKey}.json`, immutable like a sidecar). */
export interface HistoryPeriodShapes {
  version: 1;
  slug: string;
  periodKey: string;
  refDate: string;
  decimals: number;
  toleranceM: number;
  /** route key -> line (`a: true` = derived from the stop order). */
  routes: Record<string, { c: HistoryShapeLine; a?: true }>;
  /** The feed's trips and how many have no usable shape_id (CIV-843). Absent in files written before it. */
  trips?: ShapeTripStats;
}

/** Trips of one feed by shape_id: blank, or naming no line in shapes.txt (CIV-843). */
export interface ShapeTripStats {
  total: number;
  emptyShapeId: number;
  unknownShapeId: number;
}
