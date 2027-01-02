/**
 * Schedule adherence and bunching for one route, from its published Live summary (CIV-1860). Built once and shared: the
 * Atlas Studio MCP tools (route_reliability, route_bunching) and Studio call these same functions, so both say the
 * same thing (Ryan's rule: MCP and Studio share every capability).
 *
 * Pure: the caller passes the route's summary in (the `v3` block of atlas/live/<agency>/<route>.json); nothing here
 * fetches or reads files. Figures only (shares, minutes, period keys, stop ids); sentences belong to the caller, worded
 * with shared/liveWording.ts. Thresholds come from shared/rules/live.ts. No percentiles: a figure is a share or minutes.
 */
import { LIVE_WEEK_DAY_KEY, nearNormalSpacingLateLine, weekForBand, withMainPatternTrip, type LiveFigureBand, type LiveV3, type WeekMetrics } from './liveDashboard';
import { DAY_TYPES } from './rules/days';
import { LIVE_FEW_MEASUREMENTS } from './noticeCopy/live';
import { LIVE_PERIOD_KEYS, type LivePeriodKey } from './rules/periods';
import { busiestDayTrips, livePeriodShown } from './livePeriods';
import { BUNCHED_GAP_SEC, EARLY_AT_OR_BELOW_MIN, GAPPED_FACTOR, LATE_ABOVE_MIN, LIVE_MIN_GOOD_DAYS, LIVE_MIN_SAMPLE, onTimeWindow } from './rules/live';
import { earlyLimitAmount, onTimeWindowText } from './liveWording';
import { LIVE_AGENCY_EXTRAS } from './liveAgencyConfig';
import { round3, roundTenth } from './liveFormat';
import { BUNCHING_WORST_STOPS_SHOWN } from './rules/limits';
import { DEFAULT_CUTOFFS, bunchedText, earlyText, gappedText, lateText, type CutoffCounts } from './liveCutoffs';
import type { DeliveredHourDirection } from './routeMetrics';
import { vehicleModeWords } from './format';

/** The time-of-day keys a reliability answer covers: the whole day, then Live's six periods (CIV-5478). */
export const RELIABILITY_BANDS: readonly LiveFigureBand[] = ['all', ...LIVE_PERIOD_KEYS];

/** The definitions every figure uses, from shared/rules/live.ts. */
export const RELIABILITY_DEFINITIONS = {
  lateAboveMin: LATE_ABOVE_MIN,
  earlyAtOrBelowMin: EARLY_AT_OR_BELOW_MIN,
  bunchedGapSec: BUNCHED_GAP_SEC,
  gappedFactor: GAPPED_FACTOR,
} as const;

/** What each Live figure means, in words, from the same shared rules: the MCP's answers and Studio say it the same way. */
export const RELIABILITY_DEFINITION_TEXT = {
  late: lateText(DEFAULT_CUTOFFS.lateAfterMin),
  early: earlyText(DEFAULT_CUTOFFS.earlyBeforeMin),
  bunched: bunchedText(DEFAULT_CUTOFFS.bunchedWithinMin),
  gapped: gappedText(DEFAULT_CUTOFFS.gappedFactor),
} as const;

/**
 * CIV-2222: the late and early definitions for one agency, at its own published on-time window (onTimeWindow,
 * shared/rules/live.ts) or Atlas's where it publishes none. Bunched and gapped are Atlas's for every agency.
 */
export function reliabilityDefinitionText(slug: string | null | undefined): Record<keyof typeof RELIABILITY_DEFINITION_TEXT, string> & { onTimeWindow?: string } {
  const w = onTimeWindow(slug);
  // The MCP answer names the agency once, so the agency's own window is named with it (Ryan's words, CIV-2222).
  return w.published
    ? { ...RELIABILITY_DEFINITION_TEXT, late: lateText(w.lateAboveMin), early: `More than ${earlyLimitAmount(w.earlyAtOrBelowMin, true)} before the scheduled time.`, onTimeWindow: `${slug ? LIVE_AGENCY_EXTRAS[slug]?.shortName ?? slug : ''}’s own on-time window: ${onTimeWindowText(w)}.` }
    : { ...RELIABILITY_DEFINITION_TEXT };
}

/** One week's figures for one time of day. Null where nothing was measured. */
export interface WeekFigures {
  dates: string[];
  /** Share of departures more than LATE_ABOVE_MIN late, and how many departures it counts. */
  late: { share: number; departures: number } | null;
  /** Typical end-to-end trip time against the timetable's, in minutes. */
  tripTime: { scheduledMin: number; typicalMin: number; trips: number } | null;
  /** Share of scheduled trips that were seen running. */
  delivered: { share: number; seen: number; notSeen: number; /** CIV-5242: by the hour trips are scheduled to start and direction; older files: absent. */ byHourDirection?: DeliveredHourDirection[] } | null;
  /** Share of gaps between vehicles that were bunched (under BUNCHED_GAP_SEC) or gapped (over GAPPED_FACTOR × the scheduled gap). */
  bunching: { badShare: number; bunchedShare: number | null; gappedShare: number | null; gaps: number; /** CIV-5237: typical recorded and scheduled gap, minutes; absent in older files. */ typicalGapMin?: number | null; scheduledGapMin?: number | null } | null;
  /** Average wait added at stops served every 15 minutes or better, in minutes. */
  extraWaitMin: number | null;
  /** How late each departure was and how big each gap was, for figures at a planner's own cutoffs (CIV-1869). Absent in older files. */
  cutoffCounts?: CutoffCounts;
}

export interface LateStop { stopId: string; name: string; direction: string; lateShare: number; typicalDelayMin: number; departures: number }

export interface BandReliability {
  thisWeek: WeekFigures | null;
  lastWeek: WeekFigures | null;
  /** The stops most often late in this time of day, worst first (the Live page's ranked stops). */
  lateStops: LateStop[];
  /**
   * CIV-5237: the same two weeks over weekdays only (Monday to Friday); CIV-6367: and over Saturdays only and Sundays only,
   * the map's own days. Each absent in files built before it.
   */
  weekdays?: DayWeeks<WeekFigures | null>;
  saturdays?: DayWeeks<WeekFigures | null>;
  sundays?: DayWeeks<WeekFigures | null>;
  /** CIV-5991: spacing near normal yet many trips count as late, in the cards' own line (nearNormalSpacingLateLine, shared/liveDashboard.ts); absent where its limits do not hold. */
  nearNormalSpacingLate?: string;
}

/** The days each week left out; `notMatched`: those of them left out because their trips didn't match the timetable, not for gaps in the recordings (CIV-6543). */
export interface LeftOutWeeks { thisWeek: string[]; lastWeek: string[]; notMatched?: string[] }

export interface RouteReliability {
  /** The service dates the figures count (days with good recordings). */
  dates: string[];
  /** The recorded days of the two weeks left out for bad recordings, each week on its own; absent when every day counted, or in older files. */
  leftOut?: LeftOutWeeks;
  directions: Record<string, string>;
  /** False when either week has too few good days to compare (the Live page's own test). */
  weeksComparable: boolean;
  bands: Partial<Record<LiveFigureBand, BandReliability>>;
  /** CIV-5478: periods left out because the route has fewer than MIN_SCHEDULE_DEPARTURES trips in them. Older files: absent. */
  fewTrips?: LivePeriodKey[];
  definitions: typeof RELIABILITY_DEFINITIONS;
}

export interface BunchingStretch { fromStopId: string; fromName: string; toStopId: string; toName: string; risePoints: number }
export interface BunchingStop { stopId: string; name: string; badShare: number; bunchedShare: number; gappedShare: number; typicalGapMin: number | null; /** CIV-5237: the timetable's typical gap at the stop, beside the recorded one; absent in older files. */ scheduledGapMin?: number | null; departures: number }

export interface DirectionBunching {
  directionId: number;
  direction: string;
  /**
   * Share of gaps bunched or gapped at this direction's first BASELINE_STOPS stops with enough gaps only (bunchingProfile's
   * baseline), not the whole route: the route's share is the week's badShare (#1678).
   */
  startShare: number | null;
  /** How it changes along the route: 'forms' (it starts at one stretch), 'gradual', or 'none'. */
  pattern: 'forms' | 'gradual' | 'none' | null;
  /** The stretch where bunching forms, or where it rises most. */
  formsAt: BunchingStretch | null;
  worstStops: BunchingStop[];
  /** CIV-5508 (#1710): how many stops were measured, of which worstStops lists the worst; absent in files built before. */
  stopsMeasured?: number;
}

export interface RouteBunching {
  dates: string[];
  /** As RouteReliability.leftOut. */
  leftOut?: LeftOutWeeks;
  bands: Partial<Record<LiveFigureBand, { thisWeek: WeekFigures['bunching']; lastWeek: WeekFigures['bunching']; byDirection: DirectionBunching[]; /** CIV-5237, CIV-6367: each of the map's kinds of day only; absent in older files. */ weekdays?: DayWeeks<WeekFigures['bunching']>; saturdays?: DayWeeks<WeekFigures['bunching']>; sundays?: DayWeeks<WeekFigures['bunching']>; /** As WeekFigures.cutoffCounts (CIV-1869). */ cutoffCounts?: { thisWeek: CutoffCounts | null; lastWeek: CutoffCounts | null } }>>;
  /** CIV-5478: as RouteReliability.fewTrips. */
  fewTrips?: LivePeriodKey[];
  definitions: typeof RELIABILITY_DEFINITIONS;
}

function weekFigures(w: WeekMetrics | null | undefined): WeekFigures | null {
  if (!w) return null;
  const b = w.bunching;
  return {
    dates: w.healthyDates ?? w.dates,
    late: w.late ? { share: round3(w.late.share), departures: w.late.n } : null,
    tripTime: w.tripTime ? { scheduledMin: roundTenth(w.tripTime.scheduledMin), typicalMin: roundTenth(w.tripTime.typicalMin), trips: w.tripTime.n } : null,
    delivered: w.delivered ? { share: round3(w.delivered.share), seen: w.delivered.seen, notSeen: w.delivered.notSeen, ...(w.delivered.byHourDirection ? { byHourDirection: w.delivered.byHourDirection } : {}) } : null,
    // bunched and gapped are already shares of the gaps (shared/liveAgency.ts reads them the same way).
    bunching: b ? { badShare: round3(b.share), bunchedShare: b.bunched != null ? round3(b.bunched) : null, gappedShare: b.gapped != null ? round3(b.gapped) : null, gaps: b.gaps, ...(b.typicalGapMin !== undefined ? { typicalGapMin: b.typicalGapMin, scheduledGapMin: b.scheduledGapMin ?? null } : {}) } : null,
    extraWaitMin: w.extraWait ? roundTenth(w.extraWait.minutes) : null,
    ...(w.cutoffCounts ? { cutoffCounts: w.cutoffCounts } : {}),
  };
}

const goodDates = (v3: LiveV3) => v3.window.goodDates ?? v3.window.dates;

/** The days each week left out (recorded, but too incomplete to count), as the Live pages name them; nothing when every day counted. */
const leftOutWeeks = (v3: LiveV3): { leftOut?: LeftOutWeeks } => {
  const left = (w: WeekMetrics | null | undefined) => (w ? w.dates.filter(d => !w.healthyDates.includes(d)) : []);
  const out = { thisWeek: left(v3.weekly?.thisWeek), lastWeek: left(v3.weekly?.lastWeek) };
  const notMatched = (v3.weekly?.notMatched ?? []).filter(d => out.thisWeek.includes(d) || out.lastWeek.includes(d));
  return out.thisWeek.length || out.lastWeek.length ? { leftOut: { ...out, ...(notMatched.length ? { notMatched } : {}) } } : {};
};

/** Schedule against actual for one route, by time of day: late share, trip time, service delivered, this week and last, and the stops most often late. */
export function routeReliability(input: LiveV3, opts: { lateStops?: number; /** CIV-5991: the route's GTFS route_type, for the vehicle word in the near-normal spacing line. */ routeType?: number } = {}): RouteReliability {
  // #1557: trip time over each direction's main pattern, as the Live page shows it, not every short or partial trip's average.
  const v3 = withMainPatternTrip(input);
  const n = opts.lateStops ?? 3;
  const bands: RouteReliability['bands'] = {};
  const { shown, fewTrips } = bandsShown(v3);
  for (const band of shown) {
    const week = weekForBand(v3.weekly, band);
    const stops = (v3.bands?.[band]?.stops ?? []).filter(s => s.ranked).sort((a, b) => b.lateShare - a.lateShare).slice(0, n);
    if (!week && !stops.length) continue;
    const spacingLine = nearNormalSpacingLateLine(v3, band, vehicleModeWords(opts.routeType));
    bands[band] = {
      thisWeek: weekFigures(week?.thisWeek),
      lastWeek: weekFigures(week?.lastWeek),
      ...(spacingLine ? { nearNormalSpacingLate: spacingLine } : {}),
      ...daysOf(v3, band, weekFigures),
      lateStops: stops.map(s => ({ stopId: s.stopId, name: s.name, direction: v3.directionLabels[String(s.directionId)] ?? String(s.directionId), lateShare: round3(s.lateShare), typicalDelayMin: roundTenth(s.medianMin), departures: s.n })),
    };
  }
  return { dates: goodDates(v3), ...leftOutWeeks(v3), directions: v3.directionLabels, weeksComparable: v3.weekly?.comparable ?? false, bands, ...(fewTrips.length ? { fewTrips } : {}), definitions: RELIABILITY_DEFINITIONS };
}

/**
 * CIV-5478: the bands an answer covers: the whole day and each period with at least MIN_SCHEDULE_DEPARTURES of the route's
 * trips (shared/livePeriods.ts), and the periods left out for too few. A file without counts keeps every band it has.
 */
function bandsShown(v3: Pick<LiveV3, 'periodTrips'>): { shown: LiveFigureBand[]; fewTrips: LivePeriodKey[] } {
  const trips = busiestDayTrips([v3.periodTrips]);
  const fewTrips = trips ? LIVE_PERIOD_KEYS.filter(k => !livePeriodShown(trips, k)) : [];
  return { shown: RELIABILITY_BANDS.filter(b => b === 'all' || !fewTrips.includes(b)), fewTrips };
}

/**
 * One kind of day's two weeks. `fewDays` (the report's own thin-figure words) marks a week resting on fewer than
 * LIVE_MIN_GOOD_DAYS good days of that kind: a single Saturday or Sunday always does.
 */
export interface DayWeeks<T> { thisWeek: T; lastWeek: T; fewDays?: string }
type DayKey = (typeof LIVE_WEEK_DAY_KEY)[keyof typeof LIVE_WEEK_DAY_KEY];

/** CIV-5237, CIV-6367: a band's weeks for each of the map's kinds of day, through `f`; none a file lacks. */
function daysOf<T>(v3: LiveV3, band: LiveFigureBand, f: (w: WeekMetrics | null | undefined) => T): Partial<Record<DayKey, DayWeeks<T>>> {
  const out: Partial<Record<DayKey, DayWeeks<T>>> = {};
  for (const day of DAY_TYPES) {
    const key = LIVE_WEEK_DAY_KEY[day];
    const pair = v3.weekly?.[key] && weekForBand(v3.weekly[key], band);
    if (!pair) continue;
    const few = pair.thisWeek.healthyDates.length < LIVE_MIN_GOOD_DAYS;
    out[key] = { thisWeek: f(pair.thisWeek), lastWeek: f(pair.lastWeek), ...(few ? { fewDays: LIVE_FEW_MEASUREMENTS } : {}) };
  }
  return out;
}

/**
 * CIV-5442 (#1693): a stop's figure rests on thin evidence when it counts fewer departures than LIVE_MIN_SAMPLE, the one
 * minimum before Live states a figure for a stop (TTC 510's worst-bunching stops rested on 4 to 11).
 */
export const thinEvidence = (departures: number | null | undefined): boolean => departures != null && departures < LIVE_MIN_SAMPLE;

/** Bunching for one route, by time of day and direction: how much, where it forms, and the stops where gaps go most wrong. */
export function routeBunching(v3: LiveV3, opts: { worstStops?: number } = {}): RouteBunching {
  const n = opts.worstStops ?? BUNCHING_WORST_STOPS_SHOWN;
  const bands: RouteBunching['bands'] = {};
  const { shown, fewTrips } = bandsShown(v3);
  for (const band of shown) {
    const week = weekForBand(v3.weekly, band);
    const byDirection: DirectionBunching[] = [];
    for (const d of v3.bunching ?? []) {
      const b = d.bands?.[band];
      if (!b) continue;
      const at = b.forms ?? b.biggestRise;
      byDirection.push({
        directionId: d.directionId,
        direction: v3.directionLabels[String(d.directionId)] ?? String(d.directionId),
        startShare: b.baselineBadShare != null ? round3(b.baselineBadShare) : null,
        pattern: b.kind,
        formsAt: at ? { fromStopId: at.fromStopId, fromName: at.fromName, toStopId: at.toStopId, toName: at.toName, risePoints: roundTenth(at.rise * 100) } : null,
        // CIV-5923 (Atlas-Internal#1792): a stop with no gap counted was never measured, so it is neither counted nor listed
        // (an Evening with no gaps recorded listed its first three stops as the worst, each with 0 departures).
        stopsMeasured: b.stops.filter(measuredStop).length,
        worstStops: b.stops.filter(measuredStop).sort((x, y) => y.badShare - x.badShare).slice(0, n).map(s => ({
          stopId: s.stopId, name: s.name, badShare: round3(s.badShare), bunchedShare: round3(s.bunchedShare), gappedShare: round3(s.gappedShare),
          typicalGapMin: s.medianGapSec != null ? roundTenth(s.medianGapSec / 60) : null,
          ...(s.scheduledMedianGapSec !== undefined ? { scheduledGapMin: s.scheduledMedianGapSec != null ? roundTenth(s.scheduledMedianGapSec / 60) : null } : {}), departures: s.n,
        })),
      });
    }
    if (!week && !byDirection.length) continue;
    const [tw, lw] = [weekFigures(week?.thisWeek), weekFigures(week?.lastWeek)];
    bands[band] = {
      thisWeek: tw?.bunching ?? null, lastWeek: lw?.bunching ?? null, byDirection,
      ...daysOf(v3, band, w => weekFigures(w)?.bunching ?? null),
      ...(tw?.cutoffCounts || lw?.cutoffCounts ? { cutoffCounts: { thisWeek: tw?.cutoffCounts ?? null, lastWeek: lw?.cutoffCounts ?? null } } : {}),
    };
  }
  return { dates: goodDates(v3), ...leftOutWeeks(v3), bands, ...(fewTrips.length ? { fewTrips } : {}), definitions: RELIABILITY_DEFINITIONS };
}

/** CIV-5923: a bunching stop with at least one gap between vehicles counted. */
export const measuredStop = (s: { n: number }): boolean => s.n > 0;

/** The small per-route file the hosted MCP reads (a few KB instead of the route's full summary), written by live-publish. */
export interface LiveReliabilityFile {
  schema: 1;
  agency: string;
  route: string;
  routeTitle: string;
  generatedAt: string;
  reliability: RouteReliability;
  bunching: RouteBunching;
  /** CIV-5258: as LiveV3.stopIdsOnMap: the stop IDs are the map's. */
  stopIdsOnMap?: true;
}

export function liveReliabilityFile(agency: string, route: string, routeTitle: string, generatedAt: string, v3: LiveV3, routeType?: number): LiveReliabilityFile {
  return { schema: 1, agency, route, routeTitle, generatedAt, reliability: routeReliability(v3, { routeType }), bunching: routeBunching(v3), ...(v3.stopIdsOnMap ? { stopIdsOnMap: true as const } : {}) };
}
