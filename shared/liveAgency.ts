/**
 * Live agency dashboard (CIV-262): one page for a whole agency, built from the route analysis files (`v3` blocks) of the
 * routes that have one. Network figures are weighted by what was measured (departures, trips, gaps), never averaged per
 * route, so a quiet route does not count as much as the 504. Every figure says how many of the agency's routes it covers.
 * Pure: the builder script (scripts/live/live-agency-summary.ts) reads the files, this turns them into the page's numbers.
 */
import { directionLabel as dirLabel, runTimeDiffMin, withMainPatternTrip, dailyValuesOf, healthyLateByHour, rankStops, type DailyValues, type LiveV3, type UncertainStart, type WeekBands, type WeekMetrics } from './liveDashboard.js';
import { LIVE_PERIOD_KEYS } from './rules/periods.js';
import { busiestDayTrips, type PeriodTrips } from './livePeriods.js';
import { LIVE_MIN_SAMPLE, LIVE_WINDOW_DAYS } from './rules/live.js';
import { daysAfter, weekEndingOn } from './routeMetrics.js';
import { compareRouteNumber } from './sortCompare';

/** Stops and stretches need this many measurements to be ranked (the route page's rule). */
export const AGENCY_MIN_N = LIVE_MIN_SAMPLE;
/** Worst stops: no more than this many from one route direction. */
export const STOPS_PER_DIRECTION = 3;

/** A route's names, as both the analysis input and the agency table row carry them (CIV-5213). */
interface AgencyRouteNames {
  route: string;
  /** The route's number as riders know it (GTFS route_short_name), where the analysis files are keyed by another id (Hamilton's feed uses route_id 5687 for route 01). */
  shortName?: string;
  /** Route name as the route page shows it ("504 — King"). */
  label: string;
  /** The route as a page title names it ("504 King"). */
  titleLabel?: string;
  /** GTFS route_type and route_long_name, for the routes table (grouped by mode, the agency pages' name cell). */
  mode?: number;
  longName?: string | null;
}

export interface AgencyRouteInput extends AgencyRouteNames {
  v3: LiveV3;
  uncertainStart?: readonly UncertainStart[];
}

/** The number a route row shows (CIV-1896): its short name where the analysis is keyed by another id, else its key. */
export const liveRouteNumber = (r: Pick<AgencyRouteRow, 'route' | 'shortName'>): string => r.shortName ?? r.route;

/**
 * The row an address's route names: by its key ("601"), else by the number riders know ("blue"), as Live's figures are
 * found (CIV-3188). An address with "blue" found no row, so Studio Live's title read the bare code "blue", not "Viva Blue".
 */
export function findLiveRouteRow<T extends { route: string; shortName?: string }>(rows: readonly T[], route: string): T | null {
  return rows.find(r => r.route === route) ?? rows.find(r => liveRouteNumber(r) === route) ?? null;
}

/** shortName is absent when it is the same as route. */
export interface AgencyRouteRow extends AgencyRouteNames {
  lateShare: number | null;
  lateN: number;
  lateLastWeek: number | null;
  /** Running time over the timetable, as a share of the scheduled time (0.06 = 6% longer). */
  runTimeOver: number | null;
  /** Typical minus scheduled trip time in whole minutes (the Run time tile's figure); older files: absent. */
  runTimeDiffMin?: number | null;
  bunchingShare: number | null;
  /** Its two parts, too close and too far apart (CIV-302), when the analysis has them. */
  bunchedShare?: number | null;
  gappedShare?: number | null;
  deliveredShare: number | null;
  /** CIV-2000: share of trips under a trip number 15+ min off its own slot (the quality check's swap rate). Older files: absent. */
  swapRate?: number;
  /** Late share by hour of day, all days, at timepoints. */
  lateByHour: Array<{ hour: number; value: number; n: number }>;
}

/** A route the quality check holds back (CIV-2000): listed, never counted in the network's figures. */
export interface AgencyHeldRoute { route: string; mode?: number; longName?: string | null; swapRate?: number;
  /** CIV-4555: why the quality check holds it back, qualityHold's sentence (the MCP gives it). Older files and hand holds: absent. */
  reason?: string }

export interface AgencyHotspotStop { route: string; routeLabel: string; stopId: string; name: string; directionId: number; direction: string; lateShare: number; medianMin: number; p90Min: number; n: number; lat?: number; lon?: number }
export interface AgencyHotspotStretch { route: string; routeLabel: string; directionId: number; direction: string; fromStopId: string; toStopId: string; fromName: string; toName: string; value: number; n: number; from?: [number, number]; to?: [number, number];
  /** Bunching only (CIV-1805): the share bunched or gapped at the stretch's first and last stop. Older files: absent. */
  fromShare?: number; toShare?: number }

export interface AgencySummary {
  schema: 1;
  agency: string;
  generatedAt: string;
  /** Routes in the agency's timetable, and the routes this page covers (held routes are listed, not counted). */
  totalRoutes: number;
  covered: string[];
  /** CIV-2000: held routes with their name and swap rate, so Studio can list them. Older files: route only. */
  held: AgencyHeldRoute[];
  weekly: {
    thisWeek: WeekMetrics; lastWeek: WeekMetrics; comparable: boolean; minHealthyDays: number;
    /** The days every route left out (the footer names only these; each route page lists its own). Older files: absent. */
    leftOutEverywhere?: { thisWeek: string[]; lastWeek: string[] };
    /** CIV-6543: as LiveV3.weekly.notMatched, over every route. */
    notMatched?: string[];
    /** The same two weeks for each time of day (CIV-1459; older files: absent). */
    bands?: WeekBands;
  } | null;
  /** CIV-5478: the agency's trips per period on its busiest day, over the routes covered, which periods show (shared/livePeriods.ts). Absent when a route's file predates the counts. */
  periodTrips?: PeriodTrips;
  /** Network late share per day of this week (days with good recordings), for the change's noise. */
  daily: Required<DailyValues>;
  routes: AgencyRouteRow[];
  worstStops: AgencyHotspotStop[];
  delayStarts: AgencyHotspotStretch[];
  bunchingForms: AgencyHotspotStretch[];
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** One week across routes, each figure weighted by its own sample (departures, trips, gaps). */
export function combineWeeks(weeks: readonly WeekMetrics[], lastDay?: string): WeekMetrics {
  // CIV-5181: with a last day, the network's week is the 7 calendar days ending on it, never a union reaching past them.
  const inWeek = lastDay ? new Set(weekEndingOn(lastDay)) : null;
  const dates = [...new Set(weeks.flatMap(w => w.dates))].filter(d => !inWeek || inWeek.has(d)).sort();
  // A day counts for the network when every route had good recordings that day.
  const healthyDates = dates.filter(d => weeks.every(w => !w.dates.includes(d) || w.healthyDates.includes(d)));
  const late = weeks.flatMap(w => (w.late && w.late.n > 0 ? [w.late] : []));
  const trip = weeks.flatMap(w => (w.tripTime && w.tripTime.n > 0 ? [w.tripTime] : []));
  const wait = weeks.flatMap(w => (w.extraWait && w.extraWait.gaps > 0 ? [w.extraWait] : []));
  const bunch = weeks.flatMap(w => (w.bunching && w.bunching.gaps > 0 ? [w.bunching] : []));
  const deliv = weeks.flatMap(w => (w.delivered ? [w.delivered] : []));
  const lateN = sum(late.map(x => x.n));
  const tripN = sum(trip.map(x => x.n));
  const gapsW = sum(wait.map(x => x.gaps));
  const gapsB = sum(bunch.map(x => x.gaps));
  const seen = sum(deliv.map(x => x.seen)), notSeen = sum(deliv.map(x => x.notSeen)), unknown = sum(deliv.map(x => x.unknown));
  return {
    days: dates.length,
    dates,
    healthyDates,
    late: lateN > 0 ? { share: sum(late.map(x => x.share * x.n)) / lateN, n: lateN } : null,
    // Minutes averaged over trips: the scheduled and typical trip of the network, and the gap between them.
    tripTime: tripN > 0 ? {
      n: tripN,
      scheduledMin: sum(trip.map(x => x.scheduledMin * x.n)) / tripN,
      typicalMin: sum(trip.map(x => x.typicalMin * x.n)) / tripN,
      overMin: sum(trip.map(x => x.overMin * x.n)) / tripN,
    } : null,
    extraWait: gapsW > 0 ? { minutes: sum(wait.map(x => x.minutes * x.gaps)) / gapsW, gaps: gapsW } : null,
    bunching: gapsB > 0 ? {
      share: sum(bunch.map(x => x.share * x.gaps)) / gapsB, gaps: gapsB,
      ...(bunch.every(x => x.bunched != null && x.gapped != null) ? { bunched: sum(bunch.map(x => x.bunched! * x.gaps)) / gapsB, gapped: sum(bunch.map(x => x.gapped! * x.gaps)) / gapsB } : {}),
    } : null,
    delivered: seen + notSeen > 0 ? { share: seen / (seen + notSeen), seen, notSeen, unknown } : null,
  };
}

/** Running time over the timetable as a share of scheduled time (null without measured trips). */
export function runTimeOver(t: WeekMetrics['tripTime']): number | null {
  return t && t.n > 0 && t.scheduledMin > 0 ? (t.typicalMin - t.scheduledMin) / t.scheduledMin : null;
}

/** The network's late share for each of this week's good days: all routes' late departures over all their departures. */
function networkDaily(inputs: readonly AgencyRouteInput[], healthy: readonly string[]): Required<DailyValues> {
  const late: number[] = [], delivered: number[] = [];
  // The other three measures: each good day's routes added up, as the week's are (combineWeeks).
  const days = healthy.flatMap(d => {
    const rows = inputs.flatMap(({ v3 }) => (v3.daily?.[d] ? [{ days: 1, dates: [d], healthyDates: [d], ...v3.daily[d] }] : []));
    return rows.length ? [combineWeeks(rows)] : [];
  });
  const rest = dailyValuesOf(days);
  for (const d of healthy) {
    let n = 0, l = 0, seen = 0, total = 0;
    for (const { v3 } of inputs) {
      const row = v3.bands.all.adherence.timepoints.all.byDate.find(x => x.date === d);
      if (row) { n += row.n; l += row.late; }
      const day = v3.serviceDelivered?.byDay.find(x => x.date === d);
      if (day) { seen += day.seen; total += day.seen + day.notSeen; }
    }
    if (n > 0) late.push(l / n);
    if (total > 0) delivered.push(seen / total);
  }
  return { late, delivered, tripTime: rest.tripTime, extraWait: rest.extraWait, bunching: rest.bunching };
}


export function agencySummary(input: {
  agency: string;
  totalRoutes: number;
  routes: readonly AgencyRouteInput[];
  held?: ReadonlyArray<AgencyHeldRoute>;
  generatedAt?: string;
  top?: { stops?: number; stretches?: number };
}): AgencySummary {
  const { agency } = input;
  // Run time over each route's main pattern only (CIV-945), so the network's figure and each route's row match the route's own.
  const routes = input.routes.map(r => ({ ...r, v3: withMainPatternTrip(r.v3) }));
  const topStops = input.top?.stops ?? 10, topStretches = input.top?.stretches ?? 10;
  const withWeekly = routes.filter(r => r.v3.weekly);
  const weekly = withWeekly.length ? (() => {
    // CIV-5181: one shared last day (the newest any route reached), so both weeks are 7 calendar days and never share one.
    const thisEnd = withWeekly.flatMap(r => r.v3.weekly!.thisWeek.dates).sort().at(-1);
    const lastEnd = thisEnd ? daysAfter(thisEnd, -LIVE_WINDOW_DAYS) : undefined;
    const thisWeek = combineWeeks(withWeekly.map(r => r.v3.weekly!.thisWeek), thisEnd);
    const lastWeek = combineWeeks(withWeekly.map(r => r.v3.weekly!.lastWeek), lastEnd);
    const minHealthyDays = Math.max(...withWeekly.map(r => r.v3.weekly!.minHealthyDays));
    // A day every route that ran it left out (CIV-910 Q2). A day only some routes left out still counts on the others.
    const everywhere = (weeks: readonly WeekMetrics[], network: WeekMetrics) => network.dates
      .filter(d => weeks.every(w => !w.dates.includes(d) || !w.healthyDates.includes(d)));
    const leftOutEverywhere = {
      thisWeek: everywhere(withWeekly.map(r => r.v3.weekly!.thisWeek), thisWeek),
      lastWeek: everywhere(withWeekly.map(r => r.v3.weekly!.lastWeek), lastWeek),
    };
    const notMatched = [...new Set(withWeekly.flatMap(r => r.v3.weekly!.notMatched ?? []))].sort();
    // Each time of day across routes, only where every route's file has it (CIV-1459): a period missing on some routes would
    // otherwise read as the network's.
    const periods = LIVE_PERIOD_KEYS.filter(b => withWeekly.every(r => r.v3.weekly!.bands?.[b]));
    const bands: WeekBands = Object.fromEntries(periods.map(b => [b, {
      thisWeek: combineWeeks(withWeekly.map(r => r.v3.weekly!.bands![b]!.thisWeek), thisEnd),
      lastWeek: combineWeeks(withWeekly.map(r => r.v3.weekly!.bands![b]!.lastWeek), lastEnd),
    }]));
    return { thisWeek, lastWeek, minHealthyDays, comparable: thisWeek.healthyDates.length >= minHealthyDays && lastWeek.healthyDates.length >= minHealthyDays, leftOutEverywhere, ...(notMatched.length ? { notMatched } : {}), ...(periods.length ? { bands } : {}) };
  })() : null;

  const rows: AgencyRouteRow[] = routes.map(({ route, shortName, label, titleLabel, mode, longName, v3 }) => {
    const t = v3.weekly?.thisWeek, l = v3.weekly?.lastWeek;
    const block = v3.bands.all.adherence.timepoints.all;
    return {
      route, ...(shortName && shortName !== route ? { shortName } : {}), label, ...(titleLabel ? { titleLabel } : {}), ...(mode != null ? { mode, longName: longName ?? null } : {}),
      lateShare: t?.late?.share ?? null,
      lateN: t?.late?.n ?? 0,
      lateLastWeek: v3.weekly?.comparable ? l?.late?.share ?? null : null,
      runTimeOver: runTimeOver(t?.tripTime ?? null),
      runTimeDiffMin: t?.tripTime && t.tripTime.n > 0 ? runTimeDiffMin(t.tripTime.typicalMin, t.tripTime.scheduledMin) : null,
      bunchingShare: t?.bunching?.share ?? null,
      ...(t?.bunching?.bunched != null && t.bunching.gapped != null ? { bunchedShare: t.bunching.bunched, gappedShare: t.bunching.gapped } : {}),
      deliveredShare: t?.delivered?.share ?? null,
      ...(v3.swaps ? { swapRate: v3.swaps.rate } : {}),
      // The route's good days only, like its tiles (the all-days hours when the file has no per-day figures).
      lateByHour: (healthyLateByHour(v3, 'all') ?? block.byHour).filter(h => h.n > 0).map(h => ({ hour: h.hour, value: h.lateShare, n: h.n })),
    };
  }).sort((a, b) => (b.lateShare ?? -1) - (a.lateShare ?? -1) || compareRouteNumber(a.route, b.route));

  const worstStops: AgencyHotspotStop[] = routes.flatMap(({ route, label, v3, uncertainStart }) =>
    rankStops(v3.stops, null, uncertainStart ?? [])
      .filter(s => s.n >= AGENCY_MIN_N)
      .map(s => ({ route, routeLabel: label, stopId: s.stopId, name: s.name, directionId: s.directionId, direction: dirLabel(v3, s.directionId), lateShare: s.lateShare, medianMin: s.medianMin, p90Min: s.p90Min, n: s.n })))
    .sort((a, b) => b.lateShare - a.lateShare || b.n - a.n)
    // At most PER_DIRECTION stops from one route direction, so one late stretch (a diversion) does not fill the list.
    .filter((s, _i, all) => all.filter(x => x.route === s.route && x.directionId === s.directionId).indexOf(s) < STOPS_PER_DIRECTION)
    .slice(0, topStops);

  // Only directions whose route page says "delay jumps here and stays up" (kind 'forms'): a gradual build-up has no
  // single place, and the biggest single step is often the run into a terminal loop.
  const delayStarts: AgencyHotspotStretch[] = routes.flatMap(({ route, label, v3 }) => v3.buildup.flatMap(b => {
    const s = b.kind === 'forms' ? b.forms : null;
    if (!s || s.n < AGENCY_MIN_N || s.medianAddedMin <= 0) return [];
    return [{ route, routeLabel: label, directionId: b.directionId, direction: dirLabel(v3, b.directionId), fromStopId: s.fromStopId, toStopId: s.toStopId, fromName: s.fromName, toName: s.toName, value: s.medianAddedMin, n: s.n }];
  })).sort((a, b) => b.value - a.value).slice(0, topStretches);

  // Same rule for bunching: only where the route page says it forms and stays up.
  const bunchingForms: AgencyHotspotStretch[] = routes.flatMap(({ route, label, v3 }) => v3.bunching.flatMap(d => {
    const band = d.bands.all;
    const s = band?.kind === 'forms' ? band.forms : null;
    if (!s || s.rise <= 0) return [];
    const n = band.stops.find(x => x.stopId === s.toStopId)?.n ?? 0;
    if (n < AGENCY_MIN_N) return [];
    return [{ route, routeLabel: label, directionId: d.directionId, direction: dirLabel(v3, d.directionId), fromStopId: s.fromStopId, toStopId: s.toStopId, fromName: s.fromName, toName: s.toName, value: s.rise, n, fromShare: s.fromBadShare, toShare: s.toBadShare }];
  })).sort((a, b) => b.value - a.value).slice(0, topStretches);

  const periodTrips = busiestDayTrips(routes.map(r => r.v3.periodTrips));
  return {
    schema: 1,
    agency,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    totalRoutes: input.totalRoutes,
    covered: routes.map(r => r.route),
    held: (input.held ?? []).map(h => ({ route: h.route, ...(h.mode != null ? { mode: h.mode, longName: h.longName ?? null } : {}), ...(h.swapRate != null ? { swapRate: h.swapRate } : {}), ...(h.reason ? { reason: h.reason } : {}) })),
    weekly,
    ...(periodTrips ? { periodTrips } : {}),
    daily: weekly ? networkDaily(routes, weekly.thisWeek.healthyDates) : { late: [], delivered: [], tripTime: [], extraWait: [], bunching: [] },
    routes: rows,
    worstStops,
    delayStarts,
    bunchingForms,
  };
}

/** CIV-5991: a route's GTFS route_type as the agency's Live summary records it (listed or held); undefined in older files. */
export function liveRouteMode(summary: Pick<AgencySummary, 'routes' | 'held'> | null | undefined, route: string): number | undefined {
  return summary?.routes.find(r => r.route === route)?.mode ?? summary?.held.find(h => h.route === route)?.mode;
}
