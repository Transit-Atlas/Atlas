/** Release diff gate: flag names, thresholds and the flag shape every check shares (CIV-4129, split out of releaseDiff.ts). */
import { publicTierOf, TIER_MAXES } from '../shared/rules/frequency.js';
import { DAY_TYPES } from '../shared/rules/days.js';

/**
 * The weekday tiers the gate reads: the one grading scale, 5 and 8 included. A route shift is
 * counted in public steps (publicTierOf, CIV-1813): an internal move such as 10 -> 5 or 5 -> 10
 * changes nothing riders see and raises no flag; 8 -> 20 (10 -> 20 publicly) does. Only 'span' is left out: it is no service, not a tier.
 */
export const GATE_TIERS = new Set([...TIER_MAXES.map(String), 'infrequent']);
export const GATE_FLAGS = ['live-missing', 'drop', 'ordinary-drop', 'stacked-timetables', 'empty', 'mode-lost', 'duplicate', 'headway-shift', 'route-shift', 'span-shift', 'headway-lost', 'line-lost', 'day-lost', 'day-shrunk', 'weekday-empty', 'expired', 'future-start', 'placeholder-expiry', 'added', 'wrong-place', 'name-mismatch'] as const;
export type GateFlagName = typeof GATE_FLAGS[number];
export type GateLevel = 'red' | 'yellow';
/**
 * How a gate level reads in a printed report: red holds its agency back, yellow publishes but
 * wants a look. Yellow read as a stop, so the words say the outcome instead. The stored level
 * stays 'red'/'yellow'; only these printed words change.
 */
const GATE_LEVEL_LABELS: Record<GateLevel, string> = { red: 'held', yellow: 'publishes, look at it' };
export const gateLevelLabel = (level: GateLevel): string => GATE_LEVEL_LABELS[level];

export interface GateFlag {
  slug: string;
  flag: GateFlagName;
  level: GateLevel;
  message: string;
  /** CIV-7860: the hidden agency a duplicate matches. The message, which public logs print, says only "a hidden agency". */
  hiddenPeer?: string;
  /** True when a red flag was accepted with --allow / --allow-drop. */
  allowed?: boolean;
  /**
   * CIV-3979: who a red flag goes to. 'publisher': the feed contradicts itself, so live data stays and the publisher is
   * emailed (a publisher-email issue); 'ryan': nothing the checks can prove, so Ryan decides from the proof. A flag that
   * passes on its own (an ID-only change, a seasonal pause, a same-season match) is never red, so it has no sort.
   */
  sort?: HoldSort;
  /** CIV-3979: the gate's own cause for the hold log, "<kind>: <detail>" (kinds as in gateHoldLog.ts). */
  cause?: string;
  /** CIV-3979: the feed's contact (feed_info feed_contact_email or _url), for a publisher hold's email. */
  contact?: string | null;
}

export type HoldSort = 'publisher' | 'ryan';

/** A route is "shifted" when its weekday headway at least doubles or halves. */
export const HEADWAY_SHIFT_RATIO = 2;
/** CIV-3944: the one "halves or doubles" test the gate's headway-shift, same-season and route-shift checks share. */
export const halvesOrDoubles = (before: number, after: number): boolean =>
  after >= before * HEADWAY_SHIFT_RATIO || after * HEADWAY_SHIFT_RATIO <= before;
/** Red when at least this share of comparable routes shift. */
export const HEADWAY_SHIFT_RED_SHARE = 0.3;
/** Yellow when at least this share (and at least HEADWAY_SHIFT_MIN_SHIFTED routes) shift. */
export const HEADWAY_SHIFT_YELLOW_SHARE = 0.1;
/** Headway shifts are only judged with at least this many routes present in both. */
export const HEADWAY_SHIFT_MIN_ROUTES = 5;
export const HEADWAY_SHIFT_MIN_SHIFTED = 3;
/** A single route is flagged when its weekday tier moves at least this many steps (#707). */
export const ROUTE_SHIFT_TIER_STEPS = 2;
/**
 * span-shift (CIV-3657): a weekday route/direction is listed when its first or last trip start moves by at least this
 * many minutes against live. Yellow and report-only: a starting number for review, not a frequency rule.
 */
export const SPAN_SHIFT_MINUTES = 60;

/** A gate tier as riders see it: a numeric tier's public grade (5 and 8 read 10), 'infrequent' as is. */
export const publicTier = (tier: string | undefined): string | undefined => {
  if (tier == null) return undefined;
  const n = Number(tier);
  return Number.isFinite(n) ? String(publicTierOf(n) ?? 'infrequent') : tier;
};
/** At most this many routes are named in a route-shift message. */
export const ROUTE_SHIFT_MAX_LISTED = 10;
/** The route id of a `routeId|start|end` signature. */
export const routeIdOfSignature = (sig: string): string => sig.slice(0, sig.lastIndexOf('|', sig.lastIndexOf('|') - 1));
/**
 * headway-lost is red when at least this share of the live weekday
 * route/directions with a headway lose it while still running on weekdays, and
 * at least HEADWAY_LOST_RED_MIN of them do. On the 2026-10-11 pre-#710-fix dry
 * run the broken agencies sat at 100% (lanta 59/59, lancaster 30/30,
 * seattle-streetcar 4/4) and the next highest were real partial-weekday
 * routes: roundabout 2/4 (one weekday only), kalamazoo 13/38. 75% splits them.
 */
export const HEADWAY_LOST_RED_SHARE = 0.75;
export const HEADWAY_LOST_RED_MIN = 3;
/** Day types compared by day-lost / day-shrunk, as route lines label them. */
export const GATE_DAYS = DAY_TYPES;
/**
 * day-shrunk is yellow when a day type's route lines fall below this share of
 * live, with at least DAY_SHRUNK_MIN_LIVE live. On the 2026-10-12 bundle dry
 * run every whole-day loss sat at 0 (clallamtransit, raba; gcrta on the
 * earlier runs), cdta Saturday fell 92 -> 56 (0.61, Albany routes missing
 * though they run that Saturday in the GTFS) and nyc-ferry Saturday/Sunday
 * 21 -> 13 (0.62, summer routes ending); the next lowest was a weekday at
 * 0.72 and everything else at 0.83 or more. 0.65 catches both (#741).
 */
export const DAY_SHRUNK_RATIO = 0.65;
export const DAY_SHRUNK_MIN_LIVE = 5;
/** Route-signature overlap (Jaccard) at or above which two agencies count as near-identical. */
export const DUPLICATE_SIMILARITY = 0.9;
/** CIV-4307: a renamed line's ends are within this many metres of the old line's (Sonoma County Transit 40 to 40x). */
export const RENAME_END_METERS = 300;
/**
 * CIV-5041: words too common in line names to tie a renamed line to its old name on their own ("Route 2" is not "Route 3").
 * A line renamed with a changed name passes only on a shared word outside this list, plus a shared end.
 */
export const RENAME_GENERIC_WORDS: readonly string[] = ['route', 'line', 'bus', 'loop', 'express', 'local', 'shuttle', 'connector', 'connection', 'circulator', 'limited', 'rapid', 'night', 'owl', 'sunday', 'saturday', 'weekday', 'only', 'the', 'and', 'to', 'via', 'of', 'at', 'st', 'ave', 'rd', 'road', 'street', 'avenue', 'inbound', 'outbound', 'red', 'blue', 'green', 'gold', 'orange', 'purple', 'yellow'];
/**
 * CIV-4307: a line missing from the new feed passes as ended with the live feed only when the new feed starts at least
 * this many days after the live feed's expiry. A feed that takes over the next day (UTA, 20261205 to 20261206) is a
 * routine handover, where a dropped line may be a partial zip, so it stays held as before; a gap of a week or more
 * means the old timetable ran out and the agency published a new one (Sonoma County Transit, 17 days).
 */
export const LIVE_END_GAP_DAYS = 7;
/** Both agencies need at least this many routes before near-identity is judged. */
export const DUPLICATE_MIN_ROUTES = 3;

