/**
 * Live's thresholds in one place (rules audit 4.1, move 2): how late and early count, the minimum sample, bunching, how
 * old a position may be, the polling interval and its cache, and the archive buckets. Imports nothing, so the app, the
 * local API, the scripts and the archiver can all read it. The functions that use these stay where they were
 * (shared/liveDelayStatus.ts, shared/bunching.ts, local-api/liveStore.ts), and the old homes re-export.
 */
// ---- Late and early ----

/** A departure this many minutes ahead of schedule or more is early. */
export const EARLY_AT_OR_BELOW_MIN = -1.5;
/**
 * Late is MORE than 5½ min behind, as Live says it (LATE_DEFINITION, LATE_THRESHOLD: "more than 5½ min late"); a delay of
 * exactly 5.5 is on time (CIV-1812 item 7). The analysis files' `lateAtOrAboveMin` field keeps its stored name.
 */
export const LATE_ABOVE_MIN = 5.5;

/** On time is between these: early at or below `earlyAtOrBelowMin` (negative: ahead), late above `lateAboveMin`. */
export interface OnTimeWindow {
  earlyAtOrBelowMin: number;
  lateAboveMin: number;
  /** Early only when MORE than |earlyAtOrBelowMin| ahead (TTC: ">1 min early", Ryan's words), not at it. */
  earlyStrict?: boolean;
}

/** Atlas's window, kept for every agency that publishes none of its own. */
export const DEFAULT_ON_TIME_WINDOW: OnTimeWindow = { earlyAtOrBelowMin: EARLY_AT_OR_BELOW_MIN, lateAboveMin: LATE_ABOVE_MIN };

/**
 * CIV-2222 (Ryan, 2026-11-24: "I think we do 1 but no Atlas one for now"): an agency's figures use its own published on-time
 * window. Add an agency only with its published definition.
 * TTC: early is more than 30 s before the schedule, late more than 5 min after (#1765, CIV-3024, Ryan 2026-11-28, "1"). The TTC
 * has counted any early departure as early since its February 2025 Board Period; Atlas sees each car once a minute, so its
 * departure times can be about 30 s off, and 30 s early is the TTC's rule plus that buffer. Supersedes 1 min early (CIV-2222).
 */
export const AGENCY_ON_TIME_WINDOWS: Readonly<Record<string, OnTimeWindow>> = {
  ttc: { earlyAtOrBelowMin: -0.5, lateAboveMin: 5, earlyStrict: true },
};

/** The window an agency's figures use, and whether it is the agency's own (published) or Atlas's default. */
export function onTimeWindow(slug: string | null | undefined): OnTimeWindow & { published: boolean } {
  const own = slug ? AGENCY_ON_TIME_WINDOWS[slug] : undefined;
  return own ? { ...own, published: true } : { ...DEFAULT_ON_TIME_WINDOW, published: false };
}

// ---- Minimum sample ----

/** A stop, stretch, hour or route needs at least this many departures, gaps or trips before Live states a figure for it. */
export const LIVE_MIN_SAMPLE = 30;
/**
 * The TTC report refresh fails, and publishes nothing, when fewer than this share of the timetable's routes were analysed
 * (ranked or held): on 2026-12-13 every route crashed and the run still built an empty report that a scheduled refresh
 * would have published over the good one. A normal run analyses about 98% (220 of 225).
 */
export const LIVE_MIN_ANALYSED_SHARE = 0.5;

/** A stop drawn on Live's Bunching and Buildup charts needs at least this many trips through it (CIV-4004: was typed by hand). */
export const LIVE_CHART_MIN_TRIPS = 10;
/**
 * Late departures by hour draws only when at least this share of the chart's hours each have LIVE_MIN_SAMPLE departures
 * (CIV-3159, Ryan: "If there's few measurements then should we hide the chart"); with fewer, the section is hidden.
 */
export const LIVE_MIN_CHART_HOUR_SHARE = 0.5;

// ---- Minimum days (CIV-1812 item 9) ----
// Five rules, each its own meaning and value; they are not one number set five ways, so each keeps its own name.

/** A figure resting on fewer good days than this reads as thin: dimmed, with the tile's hover text (Late by hour). */
export const LIVE_MIN_GOOD_DAYS = 3;
/** A measure needs daily values on at least this many days for a day-to-day spread; with fewer, FIXED_NOISE stands in. */
export const LIVE_MIN_SPREAD_DAYS = 3;
/** Each of two weeks needs this many healthy days before they are compared. */
export const LIVE_MIN_HEALTHY_DAYS_PER_WEEK = 4;
/**
 * A route gets Live figures (the hosted MCP's private files, CIV-1860) once its latest week has this many good days.
 * Reuses the week-comparison bar until Live sets its own rule for this.
 */
export const LIVE_MIN_DAYS_TO_SHOW = LIVE_MIN_HEALTHY_DAYS_PER_WEEK;
/**
 * A day is compared with the median of at least this many other days of its own type; with fewer, with every other day.
 * One (CIV-5083, #1557): Live's 15-day window holds only two of each weekend day, so at two a Saturday or Sunday was always
 * held to weekdays, and a route whose Sunday service starts later (TTC 504) lost every Sunday as a bad recording day.
 */
export const LIVE_MIN_SAME_TYPE_DAYS = 1;
/** A stop, stretch or stop pair is shown only with evidence from at least this many days. */
export const LIVE_MIN_EVIDENCE_DAYS = 5;
/**
 * An agency joins Studio's Live page once one of its routes has this many days of recordings (Ryan, CIV-1828: "How about
 * 7 days but since this is internal we could make it less"). On the dev server, which is internal, the shortest section
 * minimum (LIVE_MIN_GOOD_DAYS) is used instead, so a new agency shows sooner: liveStudioMinDays.
 */
export const LIVE_STUDIO_MIN_RECORDED_DAYS = 7;
/** Live's figures cover the last this many service days, bad-recording days left out and named ("Rolling 7 days only", docs/product/decisions/rules-live.md; Studio's stop pairs too, CIV-1828). */
export const LIVE_WINDOW_DAYS = 7;

/** CIV-5237: the most weeks a route's published trend keeps, newest first (a year). */
export const LIVE_TREND_MAX_WEEKS = 52;

/**
 * The TTC's streetcars and, since CIV-2174, its Ten-Minute Network routes. CIV-6088: the Live map no longer reads this
 * list; it follows every route of an agency in LIVE_ANALYSE_ALL_ROUTES, the same source as the weekly analysis
 * (CIV-5248), so the two cannot drift. This list stays only where it is still the rule: the v1 archive filter
 * (shared/liveArchiveFeeds.ts) and the analysis run's failure gate (scripts/live/live-analysis-routes.ts --followed).
 * CIV-6170: the cloud Studio build analyses every route the weekly analysis covers, so it no longer reads this list.
 */
export const LIVE_TTC_FOLLOWED_ROUTES: readonly string[] = [
  // The streetcars.
  '501', '503', '504', '505', '506', '507', '509', '510', '511', '512',
  // CIV-2174 (Ryan, 2026-11-23, "Yes TTC approved"): the TTC's Ten-Minute Network routes, by its rule (10 min or better
  // all day on weekdays) applied to Atlas's schedule.
  '7', '16', '22', '25', '27', '36', '41', '44', '45', '47', '60', '63', '72', '87', '89', '95', '100', '116', '165', '900', '927', '929', '960',
];

/**
 * CIV-5248 (Ryan, 2026-12-12: "1", analyse every TTC route): agencies whose weekly Live analysis covers every route in its
 * timetable that the recorder holds positions for (the recorder keeps them all, LIVE_RECORDER_ALL_ROUTES), not only the
 * routes the map follows. The route files, ranking and MCP figures follow the analysis.
 */
export const LIVE_ANALYSE_ALL_ROUTES: readonly string[] = ['ttc'];

/**
 * Two stop ids are one place when they are under this far apart: the Live analysis ranks a stop listed twice in a row
 * once (TTC 501 "Queen St East at Parliament St" then "QUEEN ST. E. AT PARLIAMENT AVE.", 16 m apart), and CIV-2047 takes
 * a trip update's stop for an analysis stop of the same name under it (the two key stops differently, GTFS id vs public
 * stop number, and a name alone repeats across a city).
 */
export const SAME_STOP_M = 30;

// ---- Bunching (shared/bunching.ts) ----

/** A gap under this many seconds is bunched. */
export const BUNCHED_GAP_SEC = 120;
/** The live gap range ("gaps 3–20 min") starts at the shortest gap of at least this many seconds, so it never reads "0.7"
 * (Ryan, 2026-11-27, CIV-1828: picked "Show the range here too, e.g. \"gaps 3–20 min\", with gaps under a minute left out"). */
export const GAP_RANGE_FROM_SEC = 60;
/** A gap over this many times the scheduled gap is too long. */
export const GAPPED_FACTOR = 2;
/**
 * CIV-5991: when spacing is near normal yet many trips count as late, the weekly figures lead with the gap a
 * person at a stop found, then the late share (nearNormalSpacingLateLine in shared/liveDashboard.ts, which the
 * Live and Studio route cards and the MCP's route_reliability all read). Each limit guards that reading:
 * - scheduledGapMaxMin: scheduled every 15 min or better, so "as often as planned" only means something
 *   where a person at a stop expects the next vehicle in about that gap;
 * - minTrips: 40 or more departures in that part of the day, so the shares rest on more than a handful;
 * - lateShareMin: 40% or more count as late, high enough that it needs explaining beside near-normal spacing;
 * - recordedGapMaxFactor: the typical recorded gap is within 1.25 times the scheduled gap, so spacing really
 *   is near normal, not missing vehicles stretched out;
 * - bunchedOrGappedShareMax: 15% or less of gaps are bunched or too far apart, so the problem is lateness
 *   against the timetable, not uneven spacing.
 */
export const NEAR_NORMAL_SPACING_LATE = {
  scheduledGapMaxMin: 15,
  minTrips: 40,
  lateShareMin: 0.4,
  recordedGapMaxFactor: 1.25,
  bunchedOrGappedShareMax: 0.15,
} as const;
/** A stop is on a line's shared section when at least this share of the busiest stop's trips pass it (recorder and Live view). */
export const SHARED_SECTION_SHARE = 0.75;
/** CIV-3617 (CIV-3534 1E): the one bunched comparison every Live reader makes; both in the same unit. */
export const isBunchedGap = (gap: number, bunchedUnder: number = BUNCHED_GAP_SEC): boolean => gap < bunchedUnder;
/** The one too-long comparison: a gap over `factor` times its scheduled gap (same unit); no scheduled gap, never too long. */
export const isLongGap = (gap: number, scheduled: number | null | undefined, factor: number = GAPPED_FACTOR): boolean =>
  scheduled != null && gap > factor * scheduled;
/**
 * Which live gap colours a destination row's dot, on the map's frequency tiers (CIV-3158, Ryan 2026-11-28: "Bold the live
 * line and move the dot to it, coloured by how the buses are actually doing", then option 3, the typical (median) live gap:
 * "Feel like using a colour for a single gap isn't ideal").
 */
export const LIVE_ROW_DOT_GAP: 'median' = 'median';
/** A rise counts as a step (bunching "forms" there) when the bad share jumps by at least this much (0.10 = 10 points)... */
export const RISE = 0.1;
/** ...and the stops after it stay up: each is at least half the rise above where it started... */
export const STAYS_UP_SHARE = 0.5;
/** ...for at least the next 3 stops or about 1 km, whichever is longer. Recovering later (terminal regulation, short turns) does not undo where it formed. */
export const STAYS_UP_STOPS = 3;
export const STAYS_UP_M = 1000;
/** The baseline is the mean bad share over this many first stops with enough gaps. */
export const BASELINE_STOPS = 3;
/** Smaller climbs than RISE that add up to at least this much over the route are called gradual. */
export const GRADUAL_CLIMB = 0.05;

// ---- How old a position may be ----

/** Positions older than this aren't used for "Right now". */
export const LIVE_STALE_SEC = 180;
// ---- A stop right now (CIV-3233, the MCP's stop_now) ----

/** stop_now's arrivals per route when none are asked for (the rider's "next 5")... */
export const STOP_NOW_DEFAULT_ARRIVALS = 5;
/** ...and the most it gives. */
export const STOP_NOW_MAX_ARRIVALS = 10;
/** The most stops of one name stop_now reads (each side of the street, each platform). */
export const STOP_NOW_MAX_SIDES = 6;

// ---- A route right now (CIV-3173, the Live core: shared/liveCore.ts and shared/liveNow.ts read these) ----

/** How far back a "right now" reading looks: the map's polled positions, the recorder's snapshots. */
export const LIVE_NOW_WINDOW_MIN = 30;
/** A vehicle has moved (it runs this way, or it isn't standing) when it went at least this far along its line... */
export const LIVE_MOVED_M = 200;
/** ...within this long. */
export const LIVE_MOVED_WITHIN_SEC = 10 * 60;
/** CIV-5473, today's trips on the Live card: recorded positions are read this far apart (a trip takes far longer to run). */
export const LIVE_TRIPS_TODAY_SAMPLE_SEC = 2 * 60;
/** ...an hour with less than this share of those readings is marked as not recorded, not counted. */
export const LIVE_TRIPS_TODAY_MIN_HOUR_SHARE = 0.5;
/** ...at most this many hours are worked out from single positions (the current one and any not saved yet)... */
export const LIVE_TRIPS_TODAY_READ_HOURS = 3;
/** ...and a count is reused this long before it's worked out again. */
export const LIVE_TRIPS_TODAY_REUSE_SEC = 60;
/** A vehicle further than this from the route's drawn shape isn't placed on it (the card's line follows the street). */
export const LIVE_PLACE_ON_SHAPE_MAX_M = 60;
/**
 * A vehicle further than this from a line drawn straight from stop to stop isn't placed on it (route_now's stop passings):
 * a straight stop-to-stop line cuts corners, so it allows more than LIVE_PLACE_ON_SHAPE_MAX_M.
 */
export const LIVE_PLACE_ON_STOP_LINE_MAX_M = 150;

/** A vehicle with no direction from its feed is placed on the route's nearest directional line within this distance... */
export const LIVE_DIRECTION_MATCH_MAX_M = 1_200;
/** ...a heading opposite the line's counting as this much extra distance... */
export const LIVE_DIRECTION_BEARING_WEIGHT_M = 250;
/** ...and left unplaced when two directions' lines score within this of each other. */
export const LIVE_DIRECTION_TIE_M = 75;

/** "Right now" names a time only once the vehicles' newest report is older than this: "Right now · last updated 2:04 PM" (CIV-1034). */
export const RIGHT_NOW_STALE_SEC = 2 * 60;
/** A feed's age, in seconds, at the top of each status: fresh up to 90 s, degraded to 5 min, stale to 15 min, then unavailable. */
export const FEED_AGE_LIMITS_SEC = { fresh: 90, degraded: 300, stale: 900 } as const;

// ---- Polling ----

/** The Live map asks for vehicles this often, and the vehicles answer is cached at the edge for as long. */
export const LIVE_POLL_SEC = 15;

/**
 * CIV-3173 part 2 (one feed, one clock): the Live route card re-reads the recorded last half hour this often, on the map
 * and in Studio alike, so both measure the same recordings. Two polls: the recorder writes about once a minute.
 */
export const LIVE_RECENT_REFRESH_SEC = 2 * LIVE_POLL_SEC;

/**
 * Each Live feed's pace in seconds (CIV-2073, measured 2026-11-21 over 4 min at 5 s polling; docs/operations/LIVE_POLLING.md):
 * the slower of the feed's own refresh and its vehicles' GPS reports, by median; SF 90 s, positions only, inside 511's limit (Ryan, CIV-2074 to revisit). The recorder polls at it, and Live's status
 * pill calls positions late past twice it (CIV-2084). An agency not measured uses LIVE_RECORDER_DEFAULT_PACE_SEC.
 * CIV-306 (Ryan, 2026-11-28, "1"; measured that afternoon for all 9 cities): Kingston and MBTA get their own 30 s, like
 * most cities, though their vehicles report every 6–9 s.
 */
/**
 * CIV-4835 (Ryan, CIV-4821, 2026-12-09, "1": build the faster Muni refresh, then ask 511 for a higher limit with the true
 * figure). Our 511 key's requests an hour (511's default; raise this once 511 confirms a higher cap). Muni records at the
 * faster setting (every 60 s, with trip updates: about 120 requests an hour) only when the cap allows it; until then it
 * keeps 90 s, positions only (about 40). A guard test holds Muni's rate under this cap.
 */
export const MUNI_511_REQUESTS_PER_HOUR_CAP = 60;
/** Muni's faster setting (CIV-4835) and the one it uses within the default cap (CIV-2073). */
export const MUNI_FAST = { paceSec: 60, positionsOnly: false } as const;
export const MUNI_WITHIN_DEFAULT_CAP = { paceSec: 90, positionsOnly: true } as const;
/** 511 requests an hour for a Muni setting: one call per feed (positions, plus trip updates) per pace. */
export const muniRequestsPerHour = (s: { paceSec: number; positionsOnly: boolean }): number => (3600 / s.paceSec) * (s.positionsOnly ? 1 : 2);
/** The Muni setting in use: the faster one when the key's cap allows it. */
export const MUNI_SETTING = muniRequestsPerHour(MUNI_FAST) <= MUNI_511_REQUESTS_PER_HOUR_CAP ? MUNI_FAST : MUNI_WITHIN_DEFAULT_CAP;

export const LIVE_FEED_PACE_SEC: Readonly<Record<string, number>> = {
  ttc: 30, yrt: 30, burlington: 30, halifax: 30, edmonton: 30, kingston: 30, mbta: 30, hamilton: 60, sfmta: MUNI_SETTING.paceSec,
};
/**
 * CIV-306 (Ryan, 2026-11-28, "1"): the recorder's pace for a city not yet measured. Split from LIVE_POLL_SEC, so the Live
 * map keeps asking every 15 s while the recorder reads an unmeasured city every 30 s.
 */
export const LIVE_RECORDER_DEFAULT_PACE_SEC = 30;
/**
 * CIV-7762: agencies whose hour the recorder packs in a run of its own (shared/liveSlots.ts packGroups). A rush hour of the TTC's
 * recordings is most of what every agency records, and takes about two thirds of a Worker's memory to pack.
 */
export const LIVE_PACKED_ALONE_SLUGS: readonly string[] = ['ttc'];

/**
 * Agencies the recorder reads vehicle positions only for, no trip updates (CIV-2073, Ryan said "1" twice, knowing their
 * cards then show no delay, destination or next stop): SF, to stay inside 511's ~60 requests an hour at 90 s. Revisit
 * when 511 raises the limit (CIV-2074).
 */
export const LIVE_POSITIONS_ONLY_SLUGS: readonly string[] = MUNI_SETTING.positionsOnly ? ['sfmta'] : [];
/**
 * CIV-2073 step B (Ryan, 2026-11-24): the routes the cloud recorder (atlas.live.v2) keeps for an agency, where they differ
 * from its archive feed's route filter (shared/liveArchiveFeeds.ts). TTC: the routes Live analyses (the streetcars, and the
 * Ten-Minute Network routes once CIV-2174 adds them to LIVE_TTC_FOLLOWED_ROUTES), not the whole fleet; with trip updates.
 */
export const LIVE_RECORDER_ROUTE_IDS: Readonly<Record<string, readonly string[]>> = {
  // YRT: every Viva route (CIV-2176), not only the Blue Live shows; route ids from YRT's GTFS routes.txt, 2026-11-24.
  yrt: ['601', '60102', '603', '60301', '605', '607'],
};
/**
 * CIV-2939 option 2 (Ryan, 2026-11-25, "1": keep every TTC route's positions, 60 days like everything else): agencies the
 * cloud recorder keeps whole, every vehicle on a route. Since CIV-6088 the Live map follows every route of an
 * analyse-all agency, so it shows these vehicles; weekly figures still come from the analysis per route.
 */
export const LIVE_RECORDER_ALL_ROUTES: readonly string[] = ['ttc'];
export const livePaceSec = (slug: string): number => LIVE_FEED_PACE_SEC[slug] ?? LIVE_RECORDER_DEFAULT_PACE_SEC;
/**
 * CIV-2990 (#1832; Ryan, 2026-11-26, picked "Not on a trip: 622, of which 521 at garages"): a vehicle with no trip is
 * "at a garage" when it stands still (speed under GARAGE_STANDING_SPEED_MS, or no speed reported) with at least
 * GARAGE_MIN_VEHICLES such vehicles, itself included, within GARAGE_RADIUS_M. No garage list: a garage is where parked
 * vehicles gather. Ryan's word-for-word OK on all three numbers, 2026-11-26 (under 1 m/s, groups of 5+, within 100 m;
 * docs/product/decisions/2026-11.md, CIV-2990).
 */
export const GARAGE_MIN_VEHICLES = 5;
export const GARAGE_RADIUS_M = 100;
export const GARAGE_STANDING_SPEED_MS = 1;
/** Positions older than this many paces read as late (CIV-2084, Ryan: "within 2× the agency's pace"). */
export const LIVE_STALE_PACES = 2;
/**
 * CIV-3223 (Ryan, 2026-11-28, "1"): when the recorder misses a minute, Live keeps showing an agency's last positions,
 * marked "Delayed", until they are this many of its paces old (2 minutes at the TTC's 30 s), then "Unavailable". Per
 * agency: each agency's own pace. Never more than the reader looks back (LATEST_STEPS_BACK, shared/liveSource.ts).
 */
export const LIVE_UNAVAILABLE_PACES = 4;

// ---- Archive ----

/** The R2 bucket every archived agency is recorded to (CIV-1906: one Live bucket, kept LIVE_RAW_KEPT_DAYS). */
export const DEFAULT_LIVE_ARCHIVE_BUCKET = 'atlas-live';
/**
 * CIV-5823: the days atlas-live's lifecycle rule keeps every raw snapshot (60 since CIV-1906), the one value the rule is
 * set and checked from (scripts/ops/live-lifecycle.ts; the weekly live-weekly-summary.yml job fails when the bucket's
 * rule says otherwise). How long to keep them is with Ryan (CIV-5823); a change here goes with --apply.
 */
export const LIVE_RAW_KEPT_DAYS = 60;
/**
 * CIV-5823 (Ryan, 2026-12-16, "1 I think"): the raw recordings are kept LIVE_RAW_KEPT_DAYS, plus a small record of every
 * trip forever: per agency per service date, every trip's date, trip id, vehicle id and actual time and lateness at each
 * stop, plus the runs that matched no timetable trip (scripts/live/live-trip-record.ts). One gzipped file per agency per
 * date at `trips/<agency>/<YYYY-MM-DD>.json.gz` in atlas-live, written once and never overwritten or deleted.
 */
export const LIVE_TRIP_RECORD_PREFIX = 'trips/';
/** The agencies whose trip record is built inside live-report-refresh.yml (from the analysis it has already done), not by live-trip-record.yml. */
export const LIVE_TRIP_RECORD_IN_REPORT_REFRESH: readonly string[] = ['ttc'];
/**
 * Agencies whose daily trip record waits (CIV-5823, 2026-12-24): Live's analysis drops whole trips on routes that end where they start
 * (Transit-Atlas/Atlas-Internal#2269), and a saved day is never replaced. Kingston loses about 46 trips a day; Edmonton has 35 such
 * routes and isn't measured yet. Their recordings are kept, so their days are filled in once the fix is live: empty this list then.
 */
export const LIVE_TRIP_RECORD_ON_HOLD: readonly string[] = ['kingston', 'edmonton'];
/**
 * The switch for the trip record's R2 writes. On since Ryan's go-ahead (CIV-5823, 2026-12-21), but for a pause from 2026-12-25
 * until CIV-7262 timed trip starts right, because a saved day is never replaced. OFF: the job counts and sizes the files it
 * would make, and saves nothing. The write step uses the write-capable R2 keys (secrets R2_ACCESS_KEY_ID and
 * R2_SECRET_ACCESS_KEY, bucket atlas-live) only when this is true.
 */
export const LIVE_TRIP_RECORD_WRITES = true;
/**
 * The raw recorder prefixes in atlas-live, the only ones the delete rule may name: the v2 snapshots, the hour packs, the
 * counted hours, the v1 positions, and (scripts/ops/live-lifecycle.ts adds them) each trip-update feed's own `<slug>/`.
 * LIVE_TRIP_RECORD_PREFIX is never among them.
 */
export const LIVE_RAW_PREFIXES: readonly string[] = ['live/', 'packs/', 'hour-trips/', 'positions/'];
/**
 * The raw-recordings delete rule is paused (Ryan, 2026-12-16): it goes back on (true) only after the trip record has read
 * every kept day. While false, scripts/ops/live-lifecycle.ts's check fails if any rule would delete a raw prefix, so nothing
 * expires unread; with either value it fails if any rule could delete LIVE_TRIP_RECORD_PREFIX.
 */
export const LIVE_RAW_DELETE_RULE_ON = false;
/**
 * Agencies archived to a bucket of their own (each archiver's wrangler file binds the same one: liveRules.test.ts). None
 * since CIV-1906 moved Kingston into atlas-live; kept so a future agency that needs its own bucket says so in one place.
 */
export const LIVE_ARCHIVE_BUCKET_BY_SLUG: Readonly<Record<string, string>> = {};

/**
 * The cutoffs a planner may set for themselves (CIV-1869), in the units they set them. Steps match the counts Live
 * keeps (shared/liveCutoffs.ts), so every figure is exact. Ranges settled by the manager (2026-11-18), not by Ryan.
 */
export const CUTOFF_LIMITS = {
  lateAfterMin: { min: 0, max: 30, step: 0.5 },
  earlyBeforeMin: { min: 0, max: 10, step: 0.5 },
  bunchedWithinMin: { min: 0.5, max: 10, step: 0.5 },
  gappedFactor: { min: 1, max: 6, step: 0.25 },
} as const;

/**
 * CIV-2919 (Ryan, 2026-11-26, option 1: "Use them as starting values and check later"): the Speed app's minimums. Below any
 * of them a stretch shows no figure ("Not measured"). Starting values: 400 m, 30 trips and 10 per slot are untested prototype
 * guesses and 7 weekdays is Strategy's proposal; they are tested on TTC, HSR and MBTA routes before anything ships.
 */
/**
 * CIV-4074 (Studio's Speed map, PENDING RYAN'S OK, CIV-4070: "Any new on-screen words or method numbers need Ryan's OK"):
 * a stretch's colour on the map by its average km/h for the time of day. Slower is worse: under `red` is red, under `amber`
 * amber, else grey. Starting guesses for the review page, not tested.
 */
export const SPEED_MAP_STEPS_KMH_PENDING = { red: 10, amber: 15 } as const;

/**
 * CIV-4074 (Studio's Stuck map, PENDING RYAN'S OK): a stretch's colour by the average minutes per trip vehicles stood still
 * there (STUCK_TIME). More is worse: from `amber` amber, from `red` red, else grey. Starting guesses for the review page.
 */
export const STUCK_MAP_STEPS_MIN_PENDING = { amber: 0.5, red: 1 } as const;
/**
 * CIV-4074: Studio's Stuck view and the stuck lines on a stretch card stay held (built, not shown) until the stuck rule is
 * picked (CIV-4075): on Nov 2-16 no TTC streetcar stretch reached the colour start, so the view would be grey everywhere.
 */
export const STUCK_VIEW_SHOWN = false;
/** CIV-4074 (PENDING RYAN'S OK): how many stretches the route card's slowest-stretches section lists. */
export const SLOWEST_STRETCH_ROWS_PENDING = 5;

export const SPEED_MINIMUMS = {
  /** A stretch is consecutive stops merged until it is at least this long (metres along the route shape). */
  stretchM: 400,
  /** Weekdays with at least one recorded trip over the stretch. */
  weekdays: 7,
  /** Recorded weekday trips over the stretch, all times of day together. */
  trips: 30,
  /** Recorded weekday trips over the stretch in one time-of-day slot. */
  tripsPerSlot: 10,
} as const;

/**
 * CIV-4488 (Ryan, 2026-12-08, picked 1): "For the Spokane demo on Ryan's Mac only, Speed shows a Spokane stretch once it
 * has 4 recorded weekdays instead of 7. The other minimums (400 m, 30 trips in total, 10 trips in that part of the day)
 * stay. Every Spokane figure says how many weekdays it rests on ("based on 4 weekdays"). Everywhere else the minimum stays
 * 7. This ends when Spokane has 7 recorded weekdays, about Dec 15." Only Mac-only agencies may be listed
 * (liveSpeedDemo-4488.test.ts); the hosted MCP and the public site never read them.
 */
export const SPEED_DEMO_MIN_WEEKDAYS: Readonly<Record<string, number>> = { spokane: 4 };

/**
 * The weekdays a stretch needs before Speed shows it: SPEED_MINIMUMS.weekdays, or an agency's demo minimum while it has fewer
 * recorded weekdays than that. Ends on its own: once `recordedWeekdays` reaches SPEED_MINIMUMS.weekdays, the usual minimum.
 */
export function speedMinWeekdays(slug: string, recordedWeekdays: number): number {
  const demo = SPEED_DEMO_MIN_WEEKDAYS[slug];
  return demo != null && recordedWeekdays < SPEED_MINIMUMS.weekdays ? demo : SPEED_MINIMUMS.weekdays;
}

/**
 * CIV-4070 M4: stuck time, the minutes per trip a vehicle stood still between stops on a Speed stretch, and the share of
 * trips that got stuck there. Trial (Ryan 2026-12-05, CIV-4075): results reviewed at the trial follow-up in the 2026-12-05 decision entry (docs/product/decisions/2026-12.md).
 * A vehicle is stuck when it moves less than `stillM` along the route for at least `minSec`, centred more than `nearStopM`
 * from any stop, weekdays only. A run's stretches at its own pattern's first or last stop are left out, as from Speed
 * (shared/liveStuck.ts patternLineEnd, CIV-4074).
 */
export const STUCK_TIME = {
  enabled: true,
  /** Shortest stand-still counted (seconds from the first position in place to the last). */
  minSec: 120,
  /** Most a vehicle may move along the route over the spell and still be standing still (metres). */
  stillM: 25,
  /** A stand-still centred this close to a stop is time at the stop, not stuck. */
  nearStopM: 60,
  /** Whether weekend trips count with weekdays. */
  weekends: false,
  /**
   * The red-light test (CIV-4173 trial, Ryan: "Count them as stuck for the trial, tagged"): a stuck spot centred 0 to
   * beforeSignalM before a traffic signal (one within signalOnRouteM of the route's line), whose next stop is 0 to
   * stopPastSignalM past that signal, is tagged "red light, stop just past it" (shared/liveStuck.ts redLightSignal).
   * mode 'tag': the spot stays in the stuck count; the tag shows only in the trial spots file (--stuck-spots-out).
   */
  redLight: { mode: 'tag', beforeSignalM: 75, stopPastSignalM: 60, signalOnRouteM: 30 },
} as const;

/** CIV-5304: least distance a Live vehicle must move between two positions for the move to give its marker a heading. */
export const MOVED_HEADING_MIN_M = 20;

/**
 * CIV-5300: how far back the Live vehicle card reads a vehicle's positions on its current trip, so its earlier stops get a
 * status too (the half hour route_now reads covers only the latest stops). A trip that began longer ago shows its stops
 * from this far back.
 */
export const LIVE_TRIP_STOPS_MAX_MIN = 180;
/** CIV-5300: the card reads positions from this long before the trip's first timetabled departure (a vehicle can leave early). */
export const LIVE_TRIP_START_SLACK_SEC = 300;

/**
 * Live's trip measures leave out short pieces as too short to judge: a trip of this many stops or fewer, or scheduled
 * under LIVE_SHORT_TRIP_MIN_SEC from first to last stop. With every trip that short (YRT Viva Yellow, CIV-5311), a route
 * has no delivered-trips figure.
 */
export const LIVE_SHORT_TRIP_MAX_STOPS = 10;
export const LIVE_SHORT_TRIP_MIN_SEC = 720;

// ---- Motion (CIV-5331) ----

/**
 * CIV-5331 (Ryan: smooth movement between reported positions): a Live vehicle glides from where it is drawn to its newest
 * report over this long, the time until the next poll, and then stops there: it never runs past the newest point.
 */
export const LIVE_GLIDE_MS = LIVE_POLL_SEC * 1000;
/** A jump longer than this between two reports (a vehicle that vanished and came back, a feed error) snaps, never glides. */
export const LIVE_GLIDE_MAX_JUMP_M = 3000;
/** Both points must lie this close to the vehicle's route line for the glide to follow the line; else it runs straight. */
export const LIVE_GLIDE_ON_LINE_M = 60;
/** The way along the line may run at most this many times the straight distance (a loop or a wrong match runs straight). */
export const LIVE_GLIDE_DETOUR_MAX = 3;

/**
 * CIV-5299 (Ryan: "But 1", smooth changes on each update): how long a change on the Live vehicle card takes, a stop that
 * slides into its strip or a figure that fades to its new value. Reduced motion shows changes at once.
 */
export const LIVE_CARD_CHANGE_MS = 300;
/** CIV-6092: how many stops the vehicle card's strip lists before its "Show all stops" switch (plus the next stop). */
export const LIVE_CARD_FOLDED_STOPS = 3;

/**
 * CIV-5237: the most service dates one Live report run reads: the trend backfill's longest window (live-report-refresh.yml's
 * days input and live-gtfs-for-window's --days both stop here). A report window, not the bucket's retention: it must stay
 * within LIVE_RAW_KEPT_DAYS (CIV-5823 guard).
 */
export const LIVE_ARCHIVE_KEPT_DAYS = 56;

/**
 * The trip-number swap check (CIV-5585: one source for the analysis and the method text): a run whose median delay is this
 * far off its own trip may be on a swapped trip number...
 */
export const SWAP_OFF_SEC = 900;
/** ...when another scheduled trip on the same pattern fits within this many seconds at this share of stops. */
export const SWAP_FIT_SEC = 180;
export const SWAP_FIT_SHARE = 0.8;

/**
 * CIV-6170: the most routes whose whole analysis files (0.8 to 1.9 MB each) a page or the live reader opens together, for a
 * build from before the small network and gaps files. The live reader has 128 MB; the TTC had 33 such routes when this was set.
 */
export const LIVE_WHOLE_FILES_MAX = 40;
/** CIV-6170: the most text the live reader keeps of the analysis files it has opened, in characters; the oldest go first. */
export const LIVE_READER_KEPT_CHARS = 24_000_000;

/**
 * CIV-6170: the most each small whole-agency file may weigh, in bytes: as written, and compressed as a person downloads it.
 * Set a little above the TTC, the largest (199 routes shown, 2026-12-16): lines 2.33 MB, 0.91 compressed; one part of the day's
 * figures at most 1.04 MB, 0.29 compressed; gaps about 2.9 MB for 220 routes (read by the live reader only). The daily build
 * refuses a file over its limit and keeps the agency's last ones, so no agency can bring the old downloads back.
 */
export const LIVE_FILE_LIMITS = {
  lines: { bytes: 3_000_000, compressed: 1_200_000 },
  figures: { bytes: 1_300_000, compressed: 400_000 },
  gaps: { bytes: 3_500_000, compressed: 1_800_000 },
} as const;
