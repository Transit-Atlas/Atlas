/**
 * Live route dashboard (B1-B4): the page and the card read the same analysis file (`v3` block written by
 * scripts/live/live-segment-delay.ts), through /api/live-dashboard. Types for that block, which routes are held back, and
 * the plain-language sentences, so the page and the tests share one wording.
 */
import { liveDirectionLabel } from './cleanHeadsign.js';
import type { LivePeriodKey } from './rules/periods.js';
import type { PeriodRecord, PeriodTripsByDay } from './livePeriods.js';
import { dateRange, longDate } from './dateText.js';
import { directionBranchFallback } from './headsignDisplay.js';
import { minutesText as min, roundTenth } from './liveFormat.js';
import { hourTime } from './timeText.js';
import { runTimeAmount } from './headwayText.js';
import { NO_DATA_YET, NOT_MEASURED_VALUE, TRIP_TIME_LABEL } from './liveWording.js';
import { countOf } from './overflowText.js';
import type { DeliveredHourDirection } from './routeMetrics.js';
import { percentText, countText } from './numberText.js';
import { LIVE_MIN_SAMPLE, LIVE_MIN_SPREAD_DAYS, LIVE_TREND_MAX_WEEKS, NEAR_NORMAL_SPACING_LATE } from './rules/live.js';
import { nearNormalSpacingLateText } from './noticeCopy/nearNormalSpacingLate.js';
import { isHourInPeriod, TIME_PERIODS, toGtfsHour } from './rules/periods.js';
import { DAY_TYPES, dayTypeOfDate, weekMonday, type DayType } from './rules/days.js';
import type { CutoffCounts } from './liveCutoffs.js';

export interface AdherenceCounts {
  n: number;
  early: number; onTime: number; late: number;
  earlyShare: number; onTimeShare: number; lateShare: number; notLateShare: number;
}
export interface AdherenceBlock {
  overall: AdherenceCounts;
  byHour: Array<{ hour: number } & AdherenceCounts>;
  byDate: Array<{ date: string } & AdherenceCounts>;
  byDirection: Record<string, AdherenceCounts>;
}
/**
 * Adherence for all days and each of the map's kinds of day (CIV-6367). Saturday and Sunday are absent in files from
 * before it, which kept one weekend block instead (read through adherenceForDay, never directly).
 */
export interface AdherenceDays { all: AdherenceBlock; weekday: AdherenceBlock; saturday?: AdherenceBlock; sunday?: AdherenceBlock }
export interface DashboardStop {
  stopId: string; name: string; directionId: number; order: number; n: number;
  medianMin: number; p90Min: number; lateShare: number; earlyShare: number; ranked: boolean; lateRank?: number;
  /** [longitude, latitude] of the stop (older files: absent). */
  lonLat?: [number, number];
  /** Most departures here are at a timepoint (the timetable's own time). Absent in older files. */
  timepoint?: boolean;
}
export interface DashboardStretch {
  fromStopId: string; toStopId: string; fromName: string; toName: string;
  n: number; medianAddedMin: number; addedShare: number;
  /** Share of trips where delay grew by 30+ seconds across this stretch: how consistent the build-up is. */
  growShare: number;
  medianDelayMin: number; p10DelayMin: number; p90DelayMin: number;
  /** Touches a terminal (loop and layover time): drawn, never named, and left out of the start and end figures. */
  terminal?: boolean;
}
export interface DashboardBuildup {
  directionId: number; startingDelayMin: number | null;
  kind: 'forms' | 'gradual' | 'none' | null;
  /** The stretch with the largest added delay that stays up for the next 3 stops / 1 km. */
  forms: DashboardStretch | null;
  /** Median delay at the end of the route minus at its start, minutes. */
  climbMin: number | null;
  start: DashboardStretch | null; biggest: DashboardStretch | null; stretches: DashboardStretch[];
}
/** The run of stops every regular pattern serves, trimmed to stops measured reliably; short turns count. */
export interface RunTimeStretch { fromStopId: string; toStopId: string; fromName: string; toName: string; stops: number; /** Stops on the longest pattern (older files: absent). */ routeStops?: number; fullRoute: boolean; mainPatternTrips: number; trips: number }
/** "Run time from Spadina Station to Queens Quay, all trips", or null for an older file. */
export function runTimeStretchLabel(s: RunTimeStretch | undefined, nice: (name: string) => string = x => x): string | null {
  return s ? `${TRIP_TIME_LABEL} over ${countOf(s.stops, 'stop')}, ${nice(s.fromName)} to ${nice(s.toName)}, all trips` : null;
}
export interface RunTimeBranch { fromStopId: string; toStopId: string; fromName: string; toName: string; stops: number; all: RunTimeFigures; /** By time of day (older files: absent, all day only). */ bands?: Partial<Record<DashboardBand, RunTimeFigures | null>>; byHour: Array<{ hour: number } & RunTimeFigures> }
/** A direction's name from the file ("Eastbound"), or the shared fallback ("Direction 1" for direction 0) where the file has none. */
// #1619: stored labels from before the "East to …" fix lose their doubled "To" here too.
export const directionLabel = (v3: LiveV3, d: number): string => { const l = v3.directionLabels[String(d)]; return l != null ? liveDirectionLabel(l) : directionBranchFallback(d); };

/** Run time against the timetable in the whole minutes the tiles show (typical and scheduled each rounded first, so the difference matches the two figures). */
export const runTimeDiffMin = (typicalMin: number, scheduledMin: number): number => Math.round(typicalMin) - Math.round(scheduledMin);

/** A branch's figures for a time of day: null when that period has none (or an older file has only all day). */
export function branchFigures(b: RunTimeBranch, band: DashboardBand): RunTimeFigures | null {
  return b.bands ? b.bands[band] ?? null : band === 'all' ? b.all : null;
}
/** A regular pattern's run time over its own reliably measured stops (`stops` of its `patternStops`; `fullPattern` when none is trimmed). */
export type RunTimePattern = RunTimeBranch & { kind: 'main' | 'shortTurn' | 'branch'; patternStops: number; fullPattern: boolean };
export interface RunTimeFigures { n: number; scheduledMin: number; typicalMin: number; p90Min: number; overMin: number }
export interface WeekMetrics {
  days: number;
  dates: string[];
  healthyDates: string[];
  late: { share: number; n: number } | null;
  tripTime: { n: number; scheduledMin: number; typicalMin: number; overMin: number } | null;
  /** The same over each direction's main pattern only (CIV-945; older files: absent). */
  mainPatternTrip?: { n: number; scheduledMin: number; typicalMin: number; overMin: number } | null;
  extraWait: { minutes: number; gaps: number } | null;
  bunching: { share: number; gaps: number; /** Too close (CIV-302); absent in older files. */ bunched?: number; /** Too far apart. */ gapped?: number; /** CIV-5237: typical recorded and scheduled gap, minutes; absent in older files. */ typicalGapMin?: number | null; scheduledGapMin?: number | null } | null;
  delivered: { share: number; seen: number; notSeen: number; unknown: number; /** CIV-5242: weeks only; absent in older files. */ byHourDirection?: DeliveredHourDirection[] } | null;
  /** How late each trip-start departure was and how big each gap was, for planners' own cutoffs (CIV-1869). Weeks only; absent in older files. */
  cutoffCounts?: CutoffCounts;
}
/** CIV-5237: one week of the trend: its main figures for the whole day and each time of day. */
export type TrendFigures = Pick<WeekMetrics, 'late' | 'bunching' | 'extraWait'> & { delivered: { share: number; seen: number; notSeen: number } | null };
export interface LiveTrendWeek { /** CIV-6241: the Monday of its calendar week; absent in entries saved before it, which could start on any day. */ week?: string; /** CIV-7855: only in a run's own weeks, never saved: the run has no earlier date for the route, so it may not have been recorded all week. */ unproven?: true; dates: string[]; healthyDates: string[]; bands: Partial<Record<LiveFigureBand, TrendFigures>> }
/** A trend with every week's figures passed through `f` (the gap-trust filters, CIV-5237). */
const mapTrend = (t: LiveTrendWeek[] | undefined, f: (x: TrendFigures) => TrendFigures) => t?.map(w => ({ ...w, bands: Object.fromEntries(Object.entries(w.bands).map(([b, x]) => [b, x && f(x)])) }));
/**
 * CIV-6241: the saved entries that are a whole calendar week, each marked with its Monday. An entry saved before the mark could start on any
 * day or hold two days only; it counts when its dates are in one Monday-to-Sunday week and hold every day of the week the route runs, by all its entries.
 */
function calendarWeeks(trend: readonly LiveTrendWeek[]): Array<LiveTrendWeek & { week: string }> {
  const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
  // An unproven week may be left out, and the publish check, which reads the built file, couldn't count its days (CIV-7855).
  const runsOn = new Set(trend.filter(w => !w.unproven).flatMap(w => w.dates.map(dow)));
  return trend.flatMap(w => {
    if (w.week) return [{ ...w, week: w.week }];
    const [week, ...others] = new Set(w.dates.map(weekMonday));
    return week && !others.length && new Set(w.dates.map(dow)).size === runsOn.size ? [{ ...w, week }] : [];
  });
}
/**
 * CIV-5237: the published trend with this run's weeks added: one entry per calendar week (CIV-6241), newest first, at most
 * LIVE_TREND_MAX_WEEKS. A week this run also reached gets its new figures, unless it has no good day to take them from (CIV-7855). An
 * unproven week counts only when the published trend has that week or an earlier one: the route was already being recorded then.
 */
export function mergeTrend(published: readonly LiveTrendWeek[] | undefined, fresh: readonly LiveTrendWeek[] | undefined): LiveTrendWeek[] | undefined {
  const byWeek = new Map<string, LiveTrendWeek>();
  for (const { unproven, ...w } of calendarWeeks([...(published ?? []), ...(fresh ?? [])])) {
    if (unproven && ![...byWeek.keys()].some(saved => saved <= w.week)) continue;
    if (w.healthyDates.length || !byWeek.get(w.week)?.healthyDates.length) byWeek.set(w.week, w);
  }
  return byWeek.size ? [...byWeek].sort(([a], [b]) => b.localeCompare(a)).slice(0, LIVE_TREND_MAX_WEEKS).map(([, w]) => w) : undefined;
}
/** The trend a published route file holds; a route held back by hand carries it beside its reason (CIV-6241). */
export const publishedTrend = (file: { v3?: { trend?: LiveTrendWeek[] }; trend?: LiveTrendWeek[] }): LiveTrendWeek[] | undefined => file.v3?.trend ?? file.trend;
/** This week and last, with each time of day: the weekly figures, or their weekdays-only twin (CIV-5237). */
export interface WeekPair { thisWeek: WeekMetrics; lastWeek: WeekMetrics; bands?: WeekBands }
/** A week pair with every week passed through `f`, so a filter never misses the weekday twin (CIV-5237). */
export function mapWeekPair<P extends WeekPair>(w: P, f: (m: WeekMetrics) => WeekMetrics): P {
  return { ...w, thisWeek: f(w.thisWeek), lastWeek: f(w.lastWeek), bands: w.bands && Object.fromEntries(Object.entries(w.bands).map(([b, x]) => [b, x && { thisWeek: f(x.thisWeek), lastWeek: f(x.lastWeek) }])) };
}
/** The weekly block with every week passed through `f`, its one-kind-of-day twins too (CIV-5237, CIV-6367). */
export function mapWeekly<W extends NonNullable<LiveV3['weekly']>>(w: W, f: (m: WeekMetrics) => WeekMetrics): W {
  const out = { ...mapWeekPair(w, f) };
  for (const day of DAY_TYPES) { const k = LIVE_WEEK_DAY_KEY[day]; const pair = w[k]; if (pair) out[k] = mapWeekPair(pair, f); }
  return out;
}
/** The two weeks for each time of day (CIV-1459), on the same days as the whole day's. */
export type WeekBands = Partial<Record<Exclude<LiveFigureBand, 'all'>, { thisWeek: WeekMetrics; lastWeek: WeekMetrics }>>;

/**
 * The week comparison for the time of day picked (CIV-1459: every number follows the period, CIV-1097/CIV-1451). Null when
 * the file has no figures for that period, so a page never shows the whole day's numbers as if they were the period's.
 */
export function weekForBand<W extends { thisWeek: WeekMetrics; lastWeek: WeekMetrics; bands?: WeekBands }>(w: W | null | undefined, band: LiveFigureBand): W | null {
  if (!w) return null;
  if (band === 'all') return w;
  const b = w.bands?.[band];
  return b ? { ...w, thisWeek: b.thisWeek, lastWeek: b.lastWeek } : null;
}
export interface DeliveredFigures { seen: number; notSeen: number; unknown: number; share: number | null }
/** Time-of-day keys: the whole day, then Live's six periods (CIV-5478: Late and Overnight too). */
export type DashboardBand = 'all' | LivePeriodKey;
/** CIV-5237: the time-of-day keys Live's weekly figures and the MCP cover: the same as DashboardBand since CIV-5478. */
export type LiveFigureBand = DashboardBand;
/** A per-band record: the whole day and the daytime four in every file, Late and Overnight only in newer ones. */
export type LiveBandRecord<T> = Record<'all', T> & PeriodRecord<T>;
export interface DashboardBandData {
  stops: DashboardStop[];
  buildup: DashboardBuildup[];
  adherence: LiveV3['adherence'];
}
export type BunchingLinkKind = 'terminal_departures' | 'stood_still' | 'slow_stretch' | 'short_turns';
export interface DashboardBunchingStretch {
  fromStopId: string; toStopId: string; fromName: string; toName: string;
  rise: number; fromBadShare: number; toBadShare: number;
  links: Array<{ kind: BunchingLinkKind; linked: boolean; value: number | null }>;
}
export interface DashboardBunchingBand {
  baselineBadShare: number | null;
  kind: 'forms' | 'gradual' | 'none' | null;
  climb: number | null;
  forms: DashboardBunchingStretch | null;
  biggestRise: DashboardBunchingStretch | null;
  stops: Array<{ stopId: string; name: string; order: number; n: number; badShare: number; bunchedShare: number; gappedShare: number; medianGapSec: number | null; /** CIV-5237: the timetable's typical gap; older files: absent. */ scheduledMedianGapSec?: number | null }>;
  /** Stops only a branch serves: gap figures only, no order and no part in `kind`/`forms`. Absent in files from before CIV-311. */
  branchStops?: Array<{ stopId: string; name: string; n: number; badShare: number; bunchedShare: number; gappedShare: number; medianGapSec: number | null; /** CIV-5237: the timetable's typical gap; older files: absent. */ scheduledMedianGapSec?: number | null }>;
}
export interface LiveV3 {
  schema: 3;
  /** goodDates: the window's days with good recordings, the days every figure counts (older files lack it). */
  window: { days: number; dates: string[]; requestedDays: number; goodDates?: string[] };
  thresholds: { earlyAtOrBelowMin: number; lateAtOrAboveMin: number; bunchedGapSec: number; /** CIV-2222: the agency's own published on-time window (older files: absent, Atlas's). */ onTimeWindowPublished?: boolean };
  method: string;
  /** CIV-5258: every stop ID is the map's (shared/liveStopIds.ts); older files: absent (the TTC's were its Live timetable's own IDs). */
  stopIdsOnMap?: true;
  /** The good-prefixed fields count the good days (window.goodDates) only; older files lack them (CIV-910). */
  swaps: { reassigned: number; dropped: number; /** CIV-5312: runs far off their own trip that fit no other (not swaps); older files: absent. */ farOff?: number; /** CIV-5312: runs on another day's timetable, left out (feed-quality flag); older files: absent. */ otherDay?: number; rate: number; goodReassigned?: number; goodDropped?: number; goodRate?: number };
  /** Runs the analysis does not use, with why (old files do not have this). */
  leftOut?: { noTimetableTrip: number; excluded: number; excludedLabel: string | null; kept: number; goodNoTimetableTrip?: number; goodExcluded?: number; goodKept?: number };
  uncertainty: { nearCutoffShare: number; goodNearCutoffShare?: number; withinMin: number; note: string };
  /** goodRuns and goodStopPassages count the good days (window.goodDates) only; older files lack them (CIV-910). */
  totals: { runs: number; stopPassages: number; droppedOffTimetable: number; goodRuns?: number; goodStopPassages?: number };
  directionLabels: Record<string, string>;
  adherence: {
    timepoints: AdherenceDays;
    allStops: AdherenceDays;
  };
  stops: DashboardStop[];
  buildup: DashboardBuildup[];
  /** Per direction, per stop on a regular pattern, by hour of day (index 0-23): [departures, late share, gaps, bunched share, too-long share, extra wait minutes], null where nothing was measured. Older files: absent. */
  stopHours?: Record<string, Record<string, Array<[number, number | null, number, number | null, number | null, number | null] | null>>>;
  /** Per direction, the street line between each pair of consecutive stops on a regular pattern, for the planner map. Older files: absent (the map draws straight lines). */
  segmentLines?: Record<string, Array<{ from: string; to: string; coordinates: [number, number][] }>>;
  /** Per direction, the regular patterns (20%+ of the direction's trips) as ordered stops, the main one first: the trunk and the branches. Older files: absent. */
  patterns?: Record<string, Array<{ main: boolean; trips: number; stops: Array<{ stopId: string; name: string }> }>>;
  /** Running time against the timetable, by time of day then direction; `null` where no trip was measured. */
  runningTime?: {
    /** Per direction, the stops run time is measured between (older files measure the main pattern end to end). */
    stretch?: Record<string, RunTimeStretch>;
    /** Per direction, a line for each regular pattern that runs well past the main stretch (a branch, or the full route beside a common short turn), measured over the whole pattern. */
    branches?: Record<string, RunTimeBranch[]>;
    /** Per direction, every regular pattern timed on its own trips only, the main (busiest) first (CIV-945). Older files: absent. */
    patterns?: Record<string, RunTimePattern[]>;
    bands: LiveBandRecord<Record<string, RunTimeFigures | null>>;
    byHour: Record<string, Array<{ hour: number } & RunTimeFigures>>;
  };
  /** Extra wait at stops where service is every 15 minutes or better, by time of day. */
  extraWait?: LiveBandRecord<Array<{ directionId: number; stopId: string; name: string; order: number; scheduledGapMin: number; extraWaitMin: number; gaps: number }>>;
  serviceDelivered?: {
    byDay: Array<{ date: string; healthy: boolean; share: number | null; seen: number; notSeen: number; unknown: number; byDirection: Record<string, number | null> }>;
    overall: DeliveredFigures & { byDirection: Record<string, DeliveredFigures> };
  };
  /** One day at a time, the same figures as a week (CIV-278): each day's measures and whether it was a good day. */
  daily?: Record<string, { healthy: boolean; lateByHour?: Array<{ hour: number; n: number; lateShare: number }> } & Pick<WeekMetrics, 'late' | 'tripTime' | 'extraWait' | 'bunching' | 'delivered' | 'mainPatternTrip'>>;
  weekly?: {
    /** CIV-6543: the days left out because their trips didn't match the timetable, not for gaps in the recordings; absent when there are none. */
    notMatched?: string[];
    minHealthyDays: number; health: Array<{ date: string; snapshots: number; healthy: boolean }>; thisWeek: WeekMetrics; lastWeek: WeekMetrics; comparable: boolean;
    /** The same two weeks for each time of day (CIV-1459; older files: absent). */
    bands?: WeekBands;
    /** CIV-5237 (Ryan, "1"): the same two weeks over their weekdays only, Monday to Friday (older files: absent). */
    weekdays?: WeekPair;
    /** CIV-6367: the same two weeks over Saturdays only, and Sundays only, as the map splits its days (older files: absent). */
    saturdays?: WeekPair;
    sundays?: WeekPair;
  };
  /** CIV-5237: one entry per whole calendar week, newest first (mergeTrend; older files: absent). */
  trend?: LiveTrendWeek[];
  /** Stops, build-up and adherence for each time of day. The top-level `adherence`, `stops` and `buildup` are the 'all' entry. */
  /** CIV-5237 / CIV-5478: Late and Overnight are absent in older files. */
  bands: LiveBandRecord<DashboardBandData>;
  /** CIV-5478: the timetable's trips per period and service date, which periods show (shared/livePeriods.ts). Older files: absent. */
  periodTrips?: PeriodTripsByDay;
  bunching: Array<{ directionId: number; bands: Record<string, DashboardBunchingBand> }>;
}

/** What /api/live-dashboard answers. `reason` is always a plain sentence that says what to do or when it will exist. */
export type LiveDashboardResponse =
  | { status: 'ready'; agency: string; route: string; /** "504 King", for the page title (from the agency summary). */ routeTitle?: string | null; /** CIV-6166: the route's own short and long names from its feed (the agency summary row), so the title is labelled by the map card's rule (routeLabels) without parsing routeTitle. Missing on files written before it. */ routeName?: { shortName: string; longName: string | null } | null; generatedAt: string; replacementBuses: boolean; v3: LiveV3; note: string | null; /** Directions whose first stops are measured poorly (see `note`), and how many stops are affected. */ uncertainStart: UncertainStart[]; /** CIV-2000: Studio's view of a held route (gapsOnlyV3), with why its delays are hidden. */ held?: string }
  /** CIV-2000: a route the quality check holds back also carries what can still be trusted (gapsOnlyV3), for Studio. */
  | { status: 'held'; reason: string; agency?: string; route?: string; generatedAt?: string; v3?: LiveV3; /** Its saved weeks, when it has no v3 to hold them (publishedTrend). */ trend?: LiveTrendWeek[]; /** Studio's line (heldRouteLine), read from the full file: the gaps-only v3 no longer carries the delay counts it judges by. */ line?: string }
  | { status: 'no_analysis' | 'unknown_route'; reason: string };

/**
 * Routes whose analysis is built but not shown until a known problem is fixed, by hand. Pages say only that the route
 * isn't included, never why (Ryan, 2026-10-16). Empty since CIV-2000: the 512's hold became the quality check below.
 */
export const LIVE_DASHBOARD_HOLD: Readonly<Record<string, string>> = {};

/** Things to know when reading one route's numbers. */
export const LIVE_DASHBOARD_NOTES: Readonly<Record<string, string>> = {
  'ttc::510': 'Delay at the first few stops is less exact (about 2–3 min late), because streetcars report their location less often in the Union Station tunnel.',
};

export interface UncertainStart { directionId: number; stops: number }
/** Directions whose delay at the first few stops is less exact: the page notes it and leaves those stops out of the ranking. */
export const LIVE_DASHBOARD_UNCERTAIN_START: Readonly<Record<string, readonly UncertainStart[]>> = { 'ttc::510': [{ directionId: 1, stops: 4 }] };

export function dashboardHold(agency: string, route: string): string | null {
  return LIVE_DASHBOARD_HOLD[liveRouteKey(agency, route)] ?? null;
}

/** The key the per-route lists here use: "ttc::509". */
export const liveRouteKey = (agency: string, route: string): string => `${agency}::${route}`;

/**
 * CIV-3470: service changes the agency runs but its timetable doesn't show (a stretch served by buses, a diversion).
 * Live would compare those vehicles with trips they no longer run, so while any day of a route's report falls between
 * `from` and `to` (service dates, inclusive) it shows no figures: the stretch the change covers has no passes under
 * scheduled trip numbers, so gaps fail too. The hold lifts by itself once the report's days have passed `to`.
 * `to` is the one stored end date: the held line's Learn more explainer reads it too (CIV-3478).
 */
export interface LiveDiversion { from: string; to: string; /** The route's number as riders say it ("509"). */ route: string; /** The route's name ("Harbourfront"): the explainer says "the 509 Harbourfront" (CIV-3478, Ryan's pick "2"). */ routeName: string; /** What runs instead ("buses"). */ replacement: string; /** What is replaced ("streetcars"). */ vehicles: string; /** The replaced stretch's ends, as the agency's notice names them ("Spadina Avenue", "Union Station"; CIV-3478). */ stretchStart: string; stretchEnd: string }
/** The diversion in a clause: "buses are replacing its streetcars east of Spadina". */
export const diversionWhat = (d: LiveDiversion): string => `buses are replacing its ${d.vehicles} between ${d.stretchStart} and ${d.stretchEnd}`;
/** Studio's line on a diversion-held route, Ryan's words (CIV-3478, 2026-11-30); its Learn more opens the Service change explainer. */
export const DIVERSION_LINE = 'Weekly figures are unavailable due to bus replacement of streetcars.';
export const LIVE_DIVERSIONS: Readonly<Record<string, LiveDiversion>> = {
  'ttc::509': { from: '2026-11-23', to: '2026-12-19', route: '509', routeName: 'Harbourfront', replacement: 'buses', vehicles: 'streetcars', stretchStart: 'Spadina Avenue', stretchEnd: 'Union Station' },
};
/** The diversion overlapping this report's days, if any. */
export function activeDiversion(v3: LiveV3, routeKey: string): LiveDiversion | null {
  const d = LIVE_DIVERSIONS[routeKey];
  return d && (v3.window?.dates ?? []).some(day => day >= d.from && day <= d.to) ? d : null;
}

/**
 * Quality checks every analysed route must pass before it is shown (the 512 rule, applied to all routes):
 * - trip numbers that do not fit their timetable slot ("swapped") on more than 10% of trips: the delays cannot be trusted;
 * - fewer than 300 departures at stops with a scheduled time in the week: too few to say how late it runs;
 * - more than half the vehicles under trip numbers that are not on the timetable: the figures would describe a minority.
 * Calibrated on the 10 streetcars: 512 has 15% swaps (held), the rest 0-6%; 501's 35% unlisted runs stay shown.
 */
export const QUALITY_MAX_SWAP_RATE = 0.1;
const QUALITY_MIN_TIMEPOINT_DEPARTURES = 300;
const QUALITY_MAX_UNLISTED_SHARE = 0.5;
/** Which quality check a route fails (CIV-2000), with the fact behind it: the one sentence qualityHold and Studio's line share. */
export type QualityFail = { kind: 'diversion' | 'swaps' | 'fewDepartures' | 'noStopTimes' | 'unlisted'; fact: string };
/** `routeKey`: liveRouteKey(agency, route), for the diversions list. */
export function qualityFail(v3: LiveV3, routeKey: string): QualityFail | null {
  const diversion = activeDiversion(v3, routeKey);
  if (diversion) return { kind: 'diversion', fact: `${diversionWhat(diversion)} until ${longDate(diversion.to)}, and the schedule Atlas compares with doesn’t show the change` };
  // A file without these blocks cannot be judged here; the page says what is missing section by section.
  if (!v3.swaps || !v3.adherence?.timepoints?.all?.overall) return null;
  if (v3.swaps.rate > QUALITY_MAX_SWAP_RATE) return { kind: 'swaps', fact: `about ${percentText(v3.swaps.rate)} of its trips ran under a trip number that does not match the schedule` };
  const n = v3.adherence.timepoints.all.overall.n;
  if (n === 0) return { kind: 'noStopTimes', fact: 'its schedule gives no stop times to compare with' };
  if (n < QUALITY_MIN_TIMEPOINT_DEPARTURES) return { kind: 'fewDepartures', fact: `only ${countText(n)} departures at stops with a scheduled time were measured this week` };
  const lo = v3.leftOut;
  const seen = lo ? lo.kept + lo.noTimetableTrip + lo.excluded : 0;
  if (lo && seen > 0 && lo.noTimetableTrip / seen > QUALITY_MAX_UNLISTED_SHARE) return { kind: 'unlisted', fact: `${percentText(lo.noTimetableTrip / seen)} of its vehicles ran under trip numbers that are not on the schedule` };
  return null;
}
export function qualityHold(v3: LiveV3, routeKey: string): string | null {
  const f = qualityFail(v3, routeKey);
  if (!f) return null;
  const fact = f.fact.charAt(0).toUpperCase() + f.fact.slice(1);
  switch (f.kind) {
    case 'diversion': return `${fact}. Its delays cannot be measured against the schedule.`;
    case 'swaps': return `${fact}. Its delays cannot be trusted yet.`;
    case 'noStopTimes': return `${fact}. How late it runs cannot be measured.`;
    case 'fewDepartures': return `${fact}, too few to say how late it runs.`;
    case 'unlisted': return `${fact}. The figures would describe only a minority of its service.`;
  }
}
/**
 * Whether a held route's gaps and bunching can still be shown (CIV-2000). Gaps count every pass by a vehicle under one of
 * the stop's scheduled trip numbers: a swapped trip number still counts, and a thin week only means fewer gaps. A route
 * with no stop times has no scheduled gaps, and one run mostly under unlisted trip numbers would leave most vehicles out.
 */
const gapsTrusted = (f: QualityFail): boolean => f.kind === 'swaps' || f.kind === 'fewDepartures';

/** Studio's one line on a held route (CIV-2000): what is shown and why. PENDING RYAN'S OK. */
export function heldRouteLine(v3: LiveV3, routeKey: string): string | null {
  const f = qualityFail(v3, routeKey);
  if (!f) return null;
  if (gapsTrusted(f)) return `Its delays are hidden because ${f.fact}.`;
  // CIV-3470: a diversion hides the week's figures only; the card's live rows (the agency's own arrival predictions,
  // not matched to the schedule) stay, so the line names which figures are gone.
  return f.kind === 'diversion' ? DIVERSION_LINE : `No figures: ${f.fact}.`;
}

const emptyCounts = (): AdherenceCounts => ({ n: 0, early: 0, onTime: 0, late: 0, earlyShare: 0, onTimeShare: 0, lateShare: 0, notLateShare: 0 });
const emptyBlock = (): AdherenceBlock => ({ overall: emptyCounts(), byHour: [], byDate: [], byDirection: {} });
const emptyAdherence = (): LiveV3['adherence'] => {
  const set = (): AdherenceDays => ({ all: emptyBlock(), weekday: emptyBlock(), saturday: emptyBlock(), sunday: emptyBlock() });
  return { timepoints: set(), allStops: set() };
};
/**
 * CIV-5478: one band's stops, build-up and adherence; empty where the file has none for it (Late or Overnight in a file from
 * before them), so a page shows no figures for that period, never the whole day's.
 */
export function liveBandData(v3: Pick<LiveV3, 'bands'>, band: DashboardBand): DashboardBandData {
  return v3.bands[band] ?? { stops: [], buildup: [], adherence: emptyAdherence() };
}
const gapsOnlyWeek = (m: WeekMetrics): WeekMetrics => ({
  ...m, late: null, tripTime: null, mainPatternTrip: null, delivered: null,
  ...(m.cutoffCounts ? { cutoffCounts: { ...m.cutoffCounts, lateness: { start: 0, counts: [] } } } : {}),
});

/** CIV-2000: the map measures a held route still has, the ones read from gaps between vehicles. */
export const GAP_MEASURES: ReadonlySet<string> = new Set(['extraWait', 'bunching']);

/**
 * CIV-2000 (Ryan: a held route shows what can be trusted and explains what can't): the route's file with only the
 * figures that do not depend on matching vehicles to their trips. Gaps and bunching count every vehicle passing a stop,
 * whatever trip number it carries, so they stay; every delay figure (lateness, run time, build-up, late stops) and
 * service delivered (which counts trip numbers) is emptied at build time, so no published file carries them.
 */
export function gapsOnlyV3(v3: LiveV3, routeKey: string): LiveV3 {
  const f = qualityFail(v3, routeKey);
  const g = gapsOnlyFigures(v3);
  if (!f || gapsTrusted(f)) return g;
  // Gaps can't be trusted either: no figures at all, only the route's shape for the map.
  const noGaps = (m: WeekMetrics): WeekMetrics => ({ ...m, extraWait: null, bunching: null, cutoffCounts: undefined });
  return {
    ...g, bunching: [], extraWait: undefined, stopHours: undefined,
    daily: g.daily && Object.fromEntries(Object.entries(g.daily).map(([d, x]) => [d, { ...x, extraWait: null, bunching: null }])),
    trend: mapTrend(g.trend, x => ({ ...x, extraWait: null, bunching: null })),
    weekly: g.weekly && mapWeekly(g.weekly, noGaps),
  };
}
function gapsOnlyFigures(v3: LiveV3): LiveV3 {
  // #2005: each stop keeps its place on the route, unmeasured (n 0, never ranked), so the map still draws and frames the route.
  const unmeasured = (s: DashboardStop): DashboardStop => ({ stopId: s.stopId, name: s.name, directionId: s.directionId, order: s.order, ...(s.lonLat ? { lonLat: s.lonLat } : {}), n: 0, medianMin: 0, p90Min: 0, lateShare: 0, earlyShare: 0, ranked: false });
  const bands = Object.fromEntries(Object.entries(v3.bands ?? {}).map(([b, d]) => [b, { stops: (d?.stops ?? []).map(unmeasured), buildup: [], adherence: emptyAdherence() }])) as unknown as LiveV3['bands'];
  return {
    ...v3,
    adherence: emptyAdherence(), stops: [], buildup: [], bands,
    runningTime: undefined, serviceDelivered: undefined,
    stopHours: v3.stopHours && Object.fromEntries(Object.entries(v3.stopHours).map(([d, byStop]) => [d, Object.fromEntries(Object.entries(byStop).map(([id, hours]) => [id, hours.map(h => (h ? [h[0], null, h[2], h[3], h[4], h[5]] as typeof h : null))]))])),
    daily: v3.daily && Object.fromEntries(Object.entries(v3.daily).map(([d, x]) => [d, { ...x, late: null, tripTime: null, mainPatternTrip: null, delivered: null, lateByHour: undefined }])),
    trend: mapTrend(v3.trend, x => ({ ...x, late: null, delivered: null })),
    weekly: v3.weekly && mapWeekly(v3.weekly, gapsOnlyWeek),
  };
}

/** Why the dashboard has nothing for this route, or null when it should. `analysed`: an analysis file exists for it. */
export function dashboardUnavailable(agency: string, route: string, analysed: boolean): { status: 'held' | 'no_analysis' | 'unknown_route'; reason: string; /** The developer command that builds it: for dev builds and the console, never the page. */ devHint?: string } | null {
  const hold = dashboardHold(agency, route);
  if (hold) return { status: 'held', reason: hold };
  if (!analysed) {
    return { status: 'no_analysis', reason: `No analysis is built for ${agency} ${route} yet. It needs saved vehicle locations and the schedule for the route.`, devHint: `npm run live:analyze -- ${route}` };
  }
  return null;
}


/** B3's one-line takeaway above the chart: what the bars show, in the chart's own terms. */
export function buildupTakeaway(b: DashboardBuildup, lessExactStops = 0): string {
  // The start is read at the first stop measured well (510 northbound's first stops are in the tunnel).
  // Terminal stretches (the run out of and into a loop) are left out of the start and end figures.
  const inner = b.stretches.filter(s => !s.terminal);
  const first = b.stretches.find((s, i) => s.n >= LIVE_MIN_SAMPLE && !s.terminal && i >= Math.max(0, lessExactStops - 1)) ?? inner[0];
  const last = [...inner].reverse().find(s => s.n >= LIVE_MIN_SAMPLE) ?? inner[inner.length - 1];
  const ends = first && last ? ` (${min(first.medianDelayMin)} at the start, ${min(last.medianDelayMin)} at the end)` : '';
  if (b.kind === 'forms' && b.forms) return `Delay jumps by ${min(b.forms.medianAddedMin)} between ${b.forms.fromName} and ${b.forms.toName}, and stays up${ends}.`;
  if (b.kind === 'gradual') return `Delay builds slowly along the route; no single stretch stands out${ends}.`;
  if (b.kind === 'none') return `Delay stays about the same from end to end${ends}.`;
  return 'Too few trips to say where delay builds up.';
}

/** B4: one sentence per direction and period. "Linked to", never "caused by". */
export function bunchingSentence(label: string, b: DashboardBunchingBand): string {
  if (b.kind == null) return `${label}: too few measured stops to say where bunching forms.`;
  const first = b.stops.find(s => s.n >= LIVE_MIN_SAMPLE);
  if (b.kind === 'forms' && b.forms) {
    return `${label}: bunching forms between ${b.forms.fromName} and ${b.forms.toName}: gaps that are too short or too long go from ${percentText(b.forms.fromBadShare)} to ${percentText(b.forms.toBadShare)} (${Math.round(b.forms.rise * 100)} points) and stay up.`;
  }
  if (b.kind === 'gradual') {
    const top = b.stops.filter(s => s.n >= LIVE_MIN_SAMPLE).reduce((m, s) => Math.max(m, s.badShare), 0);
    return `${label}: bunching builds gradually, from ${first ? percentText(first.badShare) : 'the start'} at the first measured stop to ${percentText(top)} at its highest. No single stretch steps up by 10 points.`;
  }
  return `${label}: gaps stay close to the schedule along the route.`;
}

/**
 * CIV-5991: whether weekday trips are later in this part of the day than in the hours before it (over the whole day: later in
 * its second half than its first), so the line may say trips fall behind as the day goes on. Hours past midnight end the service
 * day; hours under LIVE_MIN_SAMPLE departures are left out, and with none on either side nothing is claimed.
 */
function laterThanEarlierHours(v3: LiveV3, band: DashboardBand): boolean {
  const hours = (v3.adherence?.timepoints?.weekday?.byHour ?? v3.bands?.all?.adherence?.timepoints?.weekday?.byHour ?? [])
    .filter(h => h.n >= LIVE_MIN_SAMPLE).map(h => ({ ...h, at: toGtfsHour(h.hour) })).sort((x, y) => x.at - y.at);
  const start = TIME_PERIODS.find(p => p.key === band)?.startHour ?? hours[Math.floor(hours.length / 2)]?.at;
  if (start == null) return false;
  const share = (xs: typeof hours) => xs.reduce((n, h) => n + h.lateShare * h.n, 0) / xs.reduce((n, h) => n + h.n, 0);
  const before = hours.filter(h => h.at < start), during = hours.filter(h => h.at >= start && (band === 'all' || isHourInPeriod(h.hour, band)));
  return before.length > 0 && during.length > 0 && share(during) > share(before);
}

/**
 * CIV-5991 (Ryan picked 1: lead with what a person at the stop found, then the late share): the one line for a part of a weekday
 * whose spacing is near normal while many trips count as late. Read from the week's weekday figures, as the approved words say
 * ("On weekday middays"), under NEAR_NORMAL_SPACING_LATE. Live's and Studio's route cards and the MCP's route_reliability all
 * read it here. Null when any limit fails or the file has no weekday or gap figures. No figure changes.
 */
export function nearNormalSpacingLateLine(v3: LiveV3, band: DashboardBand, vehicle: { one: string; many: string }): string | null {
  const w = v3.weekly?.weekdays && weekForBand(v3.weekly.weekdays, band)?.thisWeek;
  const b = w?.bunching;
  if (!w?.late || !b) return null;
  const { scheduledGapMaxMin, minTrips, lateShareMin, recordedGapMaxFactor, bunchedOrGappedShareMax } = NEAR_NORMAL_SPACING_LATE;
  const scheduled = b.scheduledGapMin, recorded = b.typicalGapMin;
  if (!scheduled || !recorded || scheduled > scheduledGapMaxMin || recorded > recordedGapMaxFactor * scheduled) return null;
  if (w.late.n < minTrips || w.late.share < lateShareMin || b.share > bunchedOrGappedShareMax) return null;
  return nearNormalSpacingLateText({ band, recordedGapMin: recorded, scheduledGapMin: scheduled, mostLate: w.late.share > 0.5, fallsBehind: laterThanEarlierHours(v3, band), vehicle });
}

export const LINK_LABELS: Record<BunchingLinkKind, string> = {
  terminal_departures: 'Uneven departures at the terminal',
  stood_still: 'Vehicles standing still in this stretch',
  slow_stretch: 'Running slower than the schedule in this stretch',
  short_turns: 'Trips cut short in this stretch',
};

export function linkValueText(kind: BunchingLinkKind, value: number | null): string {
  if (value == null) return NOT_MEASURED_VALUE;
  if (kind === 'terminal_departures') return `${percentText(value)} of gaps off`;
  if (kind === 'slow_stretch') return `${value >= 0 ? '+' : ''}${Math.round(value)} s vs schedule`;
  return `${roundTenth(value)} a day`; // stood_still and the rest
}

/** B2: stops ranked by late share among those with enough departures, for the chosen direction (null = both). */
export function rankStops(stops: readonly DashboardStop[], directionId: number | null, uncertain: readonly UncertainStart[] = []): DashboardStop[] {
  const lessExact = (s: DashboardStop) => uncertain.some(u => u.directionId === s.directionId && s.order >= 0 && s.order < u.stops);
  return stops
    .filter(s => s.ranked && !lessExact(s) && (directionId == null || s.directionId === directionId))
    .sort((a, b) => b.lateShare - a.lateShare || b.n - a.n);
}

/** The analysis is "stale" once its newest day is more than this many days old. */
export const STALE_AFTER_DAYS = 2;

/** How many days old an analysis is whose newest day is `upTo`, and whether that is past STALE_AFTER_DAYS. */
export function analysisAge(upTo: string, now: number): { daysOld: number; stale: boolean } {
  const daysOld = Math.floor((now - Date.parse(`${upTo}T12:00:00Z`)) / 86_400_000);
  return { daysOld, stale: daysOld > STALE_AFTER_DAYS };
}

export interface Freshness {
  /** Newest service date in the window (YYYY-MM-DD). */
  upTo: string | null;
  daysOld: number | null;
  stale: boolean;
  /** Plain sentence for the page; for a stale analysis it also says how to rebuild. */
  text: string;
  /** The developer command that rebuilds the analysis: for dev builds and the console, never the page. */
  devHint?: string;
}

/** "Data up to <date>", and a warning when it is more than two days old. `route` is for the developer rebuild command (`devHint`). */
export function freshness(v3: LiveV3, route: string, now: number): Freshness {
  const upTo = v3.window.dates[v3.window.dates.length - 1] ?? null;
  if (!upTo) return { upTo: null, daysOld: null, stale: true, text: NO_DATA_YET, devHint: `npm run live:analyze -- ${route}` };
  const { daysOld, stale } = analysisAge(upTo, now);
  return {
    upTo, daysOld, stale,
    // #1489: the short date every Live page writes ("Oct 14"), not the file's YYYY-MM-DD.
    text: stale ? `Data up to ${dateRange(upTo, upTo)}, ${countOf(daysOld, 'day')} ago.` : `Data up to ${dateRange(upTo, upTo)}.`,
    devHint: stale ? `npm run live:analyze -- ${route} (needs fresh saved vehicle locations)` : undefined,
  };
}

// --- running time, extra wait, service delivered and the week-over-week comparison ---


/** "Scheduled 22 min · usually 27" (with the hour when one is given). */
export function runningTimeSentence(label: string, r: RunTimeFigures | null | undefined, atHour?: number): string {
  if (!r) return `${label}: too few trips were measured over the main stretch to say.`;
  if (r.n < LIVE_MIN_SAMPLE) return `${label}: too few trips (${r.n}) were measured from end to end to say.`;
  return `${label}: ${runningTimeFigures(r)}${atHour != null ? ` at ${hourTime(atHour)}` : ''}.`;
}

/** The figures of that sentence without the label: "scheduled 34 min · usually 31". A missing figure is left out, never invented. */
export function runningTimeFigures(r: { scheduledMin?: number | null; typicalMin?: number | null }): string {
  const ok = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x);
  const parts: string[] = [];
  if (ok(r.scheduledMin)) parts.push(`scheduled ${runTimeAmount(r.scheduledMin)}`);
  if (ok(r.typicalMin)) parts.push(`usually ${parts.length ? Math.round(r.typicalMin) : runTimeAmount(r.typicalMin)}`);
  return parts.join(' · ');
}

export type CompareKey = 'late' | 'tripTime' | 'extraWait' | 'bunching' | 'delivered';

/**
 * The week-change colouring rule, shared by the dashboard (src/utils/liveKpi.ts) and the full analysis page, so both
 * always agree. A change is coloured only when it is bigger than normal noise, for every measure the same way: twice
 * the standard error of the difference of the two weekly means, from that measure's day-to-day spread (dailyNoise).
 * The analysis file holds a value per day for all five measures. A fixed amount (FIXED_NOISE) stands in only where
 * fewer than LIVE_MIN_SPREAD_DAYS good days leave no spread to measure (or an older file has no daily values).
 */
/** E17, after the term "Coloured changes" (approved by Ryan, CIV-1075). */
export const COLOURED_CHANGES = "are bigger than the figure’s normal day-to-day range. Grey changes fall inside that range and may just be normal variation.";
/** The same rule as one sentence, for the week table's caption hover. */
export const NOISE_RULE = `Coloured changes ${COLOURED_CHANGES}`;

/**
 * PROVISIONAL: smallest change that counts, in the figure's own unit (share as 0-1, or minutes), for measures without
 * daily values, and for late and delivered when too few days are recorded to measure the spread.
 */
export const FIXED_NOISE: Record<CompareKey, number> = { late: 0.02, bunching: 0.02, delivered: 0.01, tripTime: 1, extraWait: 0.5 };

/**
 * Noise for a week-over-week change measured from daily values: 2 x the standard error of the difference of two weekly
 * means. The file holds daily values for this week only, so their spread stands in for both weeks:
 * 2 * sd * sqrt(1/n1 + 1/n2). `null` with fewer than LIVE_MIN_SPREAD_DAYS days (no spread to measure).
 * TODO (planned day-split rebuild of the analysis): store last week's daily values too, so each week uses its own
 * spread: 2 * sqrt(sd1^2/n1 + sd2^2/n2).
 */
export function dailyNoise(daily: readonly number[], nThis: number, nLast: number): number | null {
  if (daily.length < LIVE_MIN_SPREAD_DAYS || nThis < 1 || nLast < 1) return null;
  const mean = daily.reduce((a, x) => a + x, 0) / daily.length;
  const sd = Math.sqrt(daily.reduce((a, x) => a + (x - mean) ** 2, 0) / (daily.length - 1));
  return 2 * sd * Math.sqrt(1 / nThis + 1 / nLast);
}

/**
 * CIV-6367 (Ryan: "Then we need to unify that dont we"): Live's kinds of day are the map's own (DAY_TYPES: Weekday,
 * Saturday, Sunday), with All days in front. Saturday and Sunday are read apart, never as one weekend.
 */
export type DayKind = 'all' | DayType;
export const LIVE_DAYS: readonly DayKind[] = ['all', ...DAY_TYPES];
export const ofKind = (d: string, kind: DayKind) => kind === 'all' || dayTypeOfDate(d) === kind;
/** Where the analysis keeps each kind of day's adherence block. */
const ADHERENCE_DAY_KEY = { all: 'all', Weekday: 'weekday', Saturday: 'saturday', Sunday: 'sunday' } as const satisfies Record<DayKind, string>;
/** Where the weekly block keeps each kind of day's two weeks. */
export const LIVE_WEEK_DAY_KEY = { Weekday: 'weekdays', Saturday: 'saturdays', Sunday: 'sundays' } as const satisfies Record<DayType, string>;
/**
 * One kind of day's adherence block. A file from before CIV-6367 has no Saturday or Sunday block: its per-date counts come
 * from the all-days block (the hours and directions it kept only as totals stay empty, so nothing is blended).
 */
export function adherenceForDay(days: AdherenceDays, kind: DayKind): AdherenceBlock {
  const stored = days[ADHERENCE_DAY_KEY[kind]];
  if (stored) return stored;
  const byDate = days.all.byDate.filter(d => ofKind(d.date, kind));
  const sum = (f: (c: AdherenceCounts) => number) => byDate.reduce((a, d) => a + f(d), 0);
  const n = sum(d => d.n), early = sum(d => d.early), onTime = sum(d => d.onTime), late = sum(d => d.late);
  const share = (x: number) => (n > 0 ? x / n : 0);
  const overall: AdherenceCounts = { n, early, onTime, late, earlyShare: share(early), onTimeShare: share(onTime), lateShare: share(late), notLateShare: share(early + onTime) };
  return { overall, byHour: [], byDate, byDirection: {} };
}

/**
 * The good days and their trip and stop-departure counts: what the header and "Last N service days" line show, so they
 * agree with every figure (CIV-910). A file without the good-day counts falls back to the whole window.
 */
export function goodDayCounts(v3: LiveV3): { days: number; dates: string[]; runs: number; stopPassages: number } {
  const t = v3.totals;
  if (t.goodRuns == null || t.goodStopPassages == null || !v3.window.goodDates?.length) return { days: v3.window.days, dates: v3.window.dates, runs: t.runs, stopPassages: t.stopPassages };
  return { days: v3.window.goodDates.length, dates: v3.window.goodDates, runs: t.goodRuns, stopPassages: t.goodStopPassages };
}

/**
 * The Limits section's unscheduled-trips, mismatched-trip-numbers and near-a-limit figures over the good days, so they
 * leave out a bad-recording day like every other figure (CIV-910). A file without the good-day fields falls back to the
 * whole window, field group by field group.
 */
export function goodDayLimits(v3: LiveV3): {
  leftOut: { noTimetableTrip: number; excluded: number; kept: number } | null;
  swaps: { reassigned: number; dropped: number; rate: number };
  nearCutoffShare: number;
} {
  const good = !!v3.window.goodDates?.length;
  const lo = v3.leftOut, sw = v3.swaps, u = v3.uncertainty;
  const leftOut = !lo ? null
    : good && lo.goodNoTimetableTrip != null && lo.goodExcluded != null && lo.goodKept != null
      ? { noTimetableTrip: lo.goodNoTimetableTrip, excluded: lo.goodExcluded, kept: lo.goodKept }
      : { noTimetableTrip: lo.noTimetableTrip, excluded: lo.excluded, kept: lo.kept };
  const swaps = good && sw.goodReassigned != null && sw.goodDropped != null && sw.goodRate != null
    ? { reassigned: sw.goodReassigned, dropped: sw.goodDropped, rate: sw.goodRate }
    : { reassigned: sw.reassigned, dropped: sw.dropped, rate: sw.rate };
  const nearCutoffShare = good && u.goodNearCutoffShare != null ? u.goodNearCutoffShare : u.nearCutoffShare;
  return { leftOut, swaps, nearCutoffShare };
}

/** The days every Live surface counts: this week's days with good recordings (all the window's days for a file without the weekly block). */
export const healthyDatesOf = (v3: LiveV3): string[] => v3.weekly?.thisWeek.healthyDates ?? v3.window.dates;

/**
 * Late and ahead counts for one kind of day over the good days only, from the per-date counts of an adherence block
 * (the whole route or one time of day). Null when no day of that kind is left.
 */
export function healthyCounts(byDate: ReadonlyArray<{ date: string; n: number; late: number; early?: number }>, healthyDates: readonly string[], kind: DayKind): { n: number; late: number; early: number; lateShare: number; earlyShare: number; days: number } | null {
  const ok = new Set(healthyDates);
  const rows = byDate.filter(d => ok.has(d.date) && ofKind(d.date, kind));
  const n = rows.reduce((a, d) => a + d.n, 0);
  if (n <= 0) return null;
  const late = rows.reduce((a, d) => a + d.late, 0), early = rows.reduce((a, d) => a + (d.early ?? 0), 0);
  return { n, late, early, lateShare: late / n, earlyShare: early / n, days: rows.length };
}

/**
 * Late share by the hour a trip starts over the good days only, for one kind of day, from the per-day figures the
 * analysis stores (`daily`). Null for a file without them: the caller then keeps the all-days hours.
 */
export function healthyLateByHour(v3: LiveV3, kind: DayKind): Array<{ hour: number; n: number; lateShare: number }> | null {
  if (!v3.daily) return null;
  const ok = new Set(healthyDatesOf(v3));
  const sums = new Map<number, { n: number; late: number }>();
  for (const [date, day] of Object.entries(v3.daily)) {
    if (!ok.has(date) || !day.healthy || !ofKind(date, kind)) continue;
    for (const h of day.lateByHour ?? []) { const x = sums.get(h.hour) ?? { n: 0, late: 0 }; x.n += h.n; x.late += h.lateShare * h.n; sums.set(h.hour, x); }
  }
  return [...sums].filter(([, x]) => x.n > 0).sort((a, b) => a[0] - b[0]).map(([hour, x]) => ({ hour, n: x.n, lateShare: x.late / x.n }));
}

/** Each measure's value on each good day, in the figure's own unit (share 0-1, or minutes): the day-to-day spread behind the noise. */
export type DailyValues = Partial<Record<CompareKey, number[]>>;

/** One value per good day for each measure, from per-day figures (late share, typical trip minutes, extra wait minutes, bunching share, trips that ran). */
export function dailyValuesOf(days: ReadonlyArray<Pick<NonNullable<LiveV3['daily']>[string], 'late' | 'tripTime' | 'extraWait' | 'bunching' | 'delivered'>>): Required<DailyValues> {
  const pick = <T,>(f: (d: (typeof days)[number]) => T | null | undefined, v: (x: T) => number) => days.flatMap(d => { const x = f(d); return x == null ? [] : [v(x)]; });
  return {
    late: pick(d => (d.late && d.late.n > 0 ? d.late : null), x => x.share),
    tripTime: pick(d => (d.tripTime && d.tripTime.n > 0 ? d.tripTime : null), x => x.typicalMin),
    extraWait: pick(d => (d.extraWait && d.extraWait.gaps > 0 ? d.extraWait : null), x => x.minutes),
    bunching: pick(d => (d.bunching && d.bunching.gaps > 0 ? d.bunching : null), x => x.share),
    delivered: pick(d => d.delivered, x => x.share),
  };
}

/**
 * The analysis with run time over each direction's main pattern only (CIV-945), wherever the file has it: the week's
 * and each day's `tripTime` become `mainPatternTrip`. Older files come back unchanged.
 */
export function withMainPatternTrip(v3: LiveV3): LiveV3 {
  if (!v3.weekly || v3.weekly.thisWeek.mainPatternTrip === undefined) return v3;
  const main = <T extends { tripTime: unknown; mainPatternTrip?: WeekMetrics['mainPatternTrip'] }>(x: T): T => ({ ...x, tripTime: x.mainPatternTrip ?? null });
  return { ...v3, weekly: mapWeekly(v3.weekly, main), daily: v3.daily && Object.fromEntries(Object.entries(v3.daily).map(([d, x]) => [d, main(x)])) };
}

/** This week's daily values on days with good recordings, where the file has them. */
export function weekDailyValues(v3: LiveV3): Required<DailyValues> {
  const ok = new Set(v3.weekly?.thisWeek.healthyDates ?? []);
  const perDay = dailyValuesOf(Object.entries(v3.daily ?? {}).filter(([d, x]) => ok.has(d) && x.healthy).map(([, x]) => x));
  return {
    ...perDay,
    late: v3.bands.all.adherence.timepoints.all.byDate.filter(d => ok.has(d.date) && d.n > 0).map(d => d.lateShare),
    delivered: (v3.serviceDelivered?.byDay ?? []).flatMap(d => (ok.has(d.date) && d.share != null ? [d.share] : [])),
  };
}

/**
 * The one colouring decision: 'better' or 'worse' only when the change is bigger than the noise (measured when given,
 * else FIXED_NOISE), otherwise 'same'. `measured` says which noise was used, for the hover text.
 */
export function weekChangeTone(key: CompareKey, now: number, before: number, lowerIsBetter: boolean, noise: number | null = null): { tone: 'better' | 'worse' | 'same'; big: boolean; measured: boolean } {
  const big = Math.abs(now - before) > (noise ?? FIXED_NOISE[key]);
  return { tone: !big ? 'same' : (now > before) !== lowerIsBetter ? 'better' : 'worse', big, measured: noise != null };
}

/**
 * One line above a run-time chart: the hour that runs furthest over (or under) the schedule, in whole minutes.
 * Only hours with at least `minN` trips count.
 */
export function runTimeTakeaway(label: string, hours: ReadonlyArray<{ hour: number; n: number; scheduledMin: number; typicalMin: number }>, minN = 5): string {
  const ok = hours.filter(h => h.n >= minN);
  if (!ok.length) return `${label}: too few trips were measured to say.`;
  const over = ok.reduce((a, h) => (h.typicalMin - h.scheduledMin > a.typicalMin - a.scheduledMin ? h : a));
  const under = ok.reduce((a, h) => (h.typicalMin - h.scheduledMin < a.typicalMin - a.scheduledMin ? h : a));
  const o = Math.round(over.typicalMin - over.scheduledMin);
  const u = Math.round(under.scheduledMin - under.typicalMin);
  if (o >= 1) return `${label} runs about ${o} min over schedule at ${hourTime(over.hour)}.`;
  if (u >= 1) return `${label} runs at or under schedule across the day, about ${u} min under at ${hourTime(under.hour)}.`;
  return `${label} runs close to schedule across the day.`;
}
