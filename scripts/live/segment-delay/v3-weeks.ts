// Part of scripts/live/live-segment-delay.ts (CIV-4098): v3-weeks. Runs when the entry imports it; code moved verbatim.
import { bandForHour, headwayBandStat, segmentKey, type TimeBand } from '../../../shared/segmentDelay.js';
import { adherenceReport, tripStartLateness } from '../../../shared/stopDelay.js';
import { HOLD_DEFAULTS } from '../../../shared/segmentHolds.js';
import { gapCounter, gapRatioCounter } from '../../../shared/liveCutoffs.js';
import { addGapCounts, BUNCHED_GAP_SEC, stopBunching } from '../../../shared/bunching.js';
import { delayStatus } from '../../../shared/liveDelayStatus.js';
import { delivered, deliveredByHourDirection, goodDayTotals, runTimeStat, trendWeekSplit, weekSplit, MIN_HEALTHY_DAYS } from '../../../shared/routeMetrics.js';
import { regularPatterns } from '../../../shared/mainStretch.js';
import { median } from '../../../shared/segmentStats.js';
import { LIVE_WEEK_DAY_KEY } from '../../../shared/liveDashboard.js';
import { DAY_TYPES, dayTypeOfDate, type DayType } from '../../../shared/rules/days.js';
import { periodTripsByDay } from '../../../shared/livePeriods.js';
import { DAYS, EXCLUDE_HEADSIGN, LIVE, WINDOW, serviceDateOf } from './setup.js';
import { directionLabels, patterns, stopsById, tripsPerShape } from './gtfs.js';
import { delaysExcluded, feedSorted, runDelays, tripOutcomes } from './runs.js';
import { headwayByStop, headwayByStopHour, segGeom } from './headways.js';
import { BANDS, bandsV3, buildupV3, bunchingV3, daysNotMatched, goodLimits, goodRuns, goodWindowDates, healthV3, inGoodDays, inWindow, nearCutoffShare, lastServiceDate, orderIndex, r1, r3, reachedDates, stopInfo, stopOrder, stopStatsV3, windowDates, windowLimits, windowRuns } from './v3-core.js';
import { mainPatternRows, mainRunTimes, runningTimeV3 } from './v3-runtime.js';

// Extra wait: at each stop, how much longer riders wait than scheduled (average wait from actual gaps minus from scheduled gaps), where service is every 15 min or better.
const EXTRA_WAIT_MAX_SCHEDULED_SEC = 900;
const extraWaitV3 = Object.fromEntries(BANDS.map(band => [band, [...headwayByStop].flatMap(([key, m]) => {
  const [stopId, dir] = key.split('|');
  const stat = headwayBandStat((m.get(band) ?? []).filter(w => inGoodDays.has(w.date)));
  if (!stat || stat.excessWaitSec == null || stat.scheduledMedianGapSec > EXTRA_WAIT_MAX_SCHEDULED_SEC || stat.gaps < 10) return [];
  return [{ directionId: Number(dir), ...stopInfo(stopId), order: orderIndex(Number(dir), stopId), scheduledGapMin: r1(stat.scheduledMedianGapSec / 60), extraWaitMin: r1(stat.excessWaitSec / 60), gaps: stat.gaps }];
}).sort((a, b) => a.directionId - b.directionId || a.order - b.order)]));
// Which days of the archive are healthy, then the same measures for this week and last week.
// CIV-5181: weeks are the calendar days ending on the archive's last service day, the same for every route.
const minOf = (sec: number | null) => (sec == null ? null : r1(sec / 60));
const weeks = weekSplit(reachedDates, healthV3, lastServiceDate);
/**
 * The week's figures over `days`, for the whole day or one time of day (CIV-1459: the Live map's week tables follow the
 * period picked). A trip's time of day is the hour it is due to start, in every measure (CIV-6202).
 */
function weekMetrics(days: readonly string[], band: TimeBand | 'all' = 'all', keepCounts = false) {
  const ds = new Set(days);
  const inBand = (hour: number) => band === 'all' || bandForHour(hour) === band;
  const runs = runDelays.filter(r => ds.has(r.date)).map(r => (band === 'all' ? r : { ...r, stops: r.stops.filter(x => inBand(x.hour)) })).filter(r => r.stops.length > 0);
  const tp = adherenceReport(runs, { tripStartsOnly: true, window: WINDOW }).overall;
  let ewtSum = 0, ewtW = 0, bad = 0, gaps = 0, close = 0, far = 0;
  const gapSteps = gapCounter(), ratioSteps = gapRatioCounter();
  const recordedGaps: number[] = [], scheduledGaps: number[] = [];
  for (const [key, m] of headwayByStop) {
    const wins = (m.get(band) ?? []).filter(w => ds.has(w.date));
    for (const w of wins) if (w.actualGaps.length) { recordedGaps.push(...w.actualGaps); scheduledGaps.push(...w.scheduledGaps); }
    if (keepCounts) addGapCounts(wins, gapSteps, ratioSteps);
    const stat = headwayBandStat(wins);
    if (stat && stat.excessWaitSec != null && stat.scheduledMedianGapSec <= EXTRA_WAIT_MAX_SCHEDULED_SEC && stat.gaps >= 10) { ewtSum += stat.excessWaitSec * stat.gaps; ewtW += stat.gaps; }
    const sb = stopBunching(key.split('|')[0], wins);
    bad += sb.badShare * sb.n; gaps += sb.n; close += sb.bunchedShare * sb.n; far += sb.gappedShare * sb.n;
  }
  const rt = runTimeStat(mainRunTimes.filter(r => ds.has(r.date) && inBand(r.startHour)));
  const mp = runTimeStat(mainPatternRows.filter(r => ds.has(r.date) && inBand(r.startHour)));
  const outcomes = tripOutcomes.filter(o => ds.has(o.date) && inBand(o.startHour));
  const dv = delivered(outcomes);
  return {
    days: days.length,
    late: tp.n ? { share: r3(tp.lateShare), n: tp.n } : null,
    tripTime: rt && { n: rt.n, scheduledMin: rt.scheduledMin, typicalMin: rt.typicalMin, overMin: rt.overMin },
    // The same over each direction's main pattern only (CIV-945: the planner's Run time for a picked route).
    mainPatternTrip: mp && { n: mp.n, scheduledMin: mp.scheduledMin, typicalMin: mp.typicalMin, overMin: mp.overMin },
    extraWait: ewtW ? { minutes: r1(ewtSum / ewtW / 60), gaps: ewtW } : null,
    // The two parts of the bunching share: gaps too close (under 2 min) and too far apart (over twice the timetable's).
    // CIV-5237 (Ryan, "1"): the typical recorded gap and the timetable's typical gap over the same stops and days, side by side.
    bunching: gaps ? { share: r3(bad / gaps), gaps, bunched: r3(close / gaps), gapped: r3(far / gaps), typicalGapMin: minOf(median(recordedGaps)), scheduledGapMin: minOf(median(scheduledGaps)) } : null,
    // CIV-5242 (Ryan, "1"): weeks split the trips by the hour they're scheduled to start and their direction, so a planner sees
    // where and when trips went unseen; still "not seen", never "cancelled" (Live can't tell the two apart).
    delivered: dv.share == null ? null : { share: r3(dv.share), seen: dv.seen, notSeen: dv.notSeen, unknown: dv.unknown, ...(keepCounts ? { byHourDirection: deliveredByHourDirection(outcomes) } : {}) },
    // How late each departure was and how big each gap was, so a planner's own cut-off can be worked out (CIV-1869). Weeks only.
    ...(keepCounts ? { cutoffCounts: { lateness: tripStartLateness(runs), gaps: gapSteps.steps(), gapRatio: ratioSteps.steps() } } : {}),
  };
}
const serviceDeliveredV3 = {
  byDay: healthV3.filter(h => windowDates.includes(h.date)).map(h => {
    const rows = tripOutcomes.filter(o => o.date === h.date);
    return { date: h.date, healthy: h.healthy, ...delivered(rows), share: r3(delivered(rows).share), byDirection: Object.fromEntries([...new Set(rows.map(r => r.directionId))].sort().map(d => [String(d), r3(delivered(rows.filter(r => r.directionId === d)).share)])) };
  }),
  overall: (() => {
    const rows = tripOutcomes.filter(o => inWindow.has(o.date) && healthV3.find(h => h.date === o.date)?.healthy);
    const dv = delivered(rows);
    return { ...dv, share: r3(dv.share), byDirection: Object.fromEntries([...new Set(rows.map(r => r.directionId))].sort().map(d => { const x = delivered(rows.filter(r => r.directionId === d)); return [String(d), { ...x, share: r3(x.share) }]; })) };
  })(),
};
// One day at a time, the same figures as a week (CIV-278, the Yesterday view): every service date reached in the archive, with
// whether it was a good day and its late share by the hour trips start.
const dailyV3 = Object.fromEntries(reachedDates.map(date => {
  const h = healthV3.find(x => x.date === date);
  const hours = adherenceReport(runDelays.filter(r => r.date === date), { tripStartsOnly: true, window: WINDOW }).byHour;
  return [date, { healthy: !!h?.healthy, ...weekMetrics([date]), lateByHour: hours.map(x => ({ hour: x.hour, n: x.n, lateShare: r3(x.lateShare) })) }];
}));
/** The two weeks over one of the map's kinds of day only, for the whole day and each time of day (CIV-5237, CIV-6367). */
const weekPairForDay = (day: DayType) => {
  const of = (ds: readonly string[]) => ds.filter(d => dayTypeOfDate(d) === day);
  const pair = (band: TimeBand | 'all') => ({
    thisWeek: { dates: of(weeks.thisWeek), healthyDates: of(weeks.thisHealthy), ...weekMetrics(of(weeks.thisHealthy), band) },
    lastWeek: { dates: of(weeks.lastWeek), healthyDates: of(weeks.lastHealthy), ...weekMetrics(of(weeks.lastHealthy), band) },
  });
  return { ...pair('all'), bands: Object.fromEntries(BANDS.filter((b): b is TimeBand => b !== 'all').map(band => [band, pair(band)])) };
};
const weeklyV3 = {
  minHealthyDays: MIN_HEALTHY_DAYS,
  health: healthV3.filter(h => reachedDates.includes(h.date)),
  ...(daysNotMatched.length ? { notMatched: daysNotMatched } : {}),
  thisWeek: { dates: weeks.thisWeek, healthyDates: weeks.thisHealthy, ...weekMetrics(weeks.thisHealthy, 'all', true) },
  lastWeek: { dates: weeks.lastWeek, healthyDates: weeks.lastHealthy, ...weekMetrics(weeks.lastHealthy, 'all', true) },
  comparable: weeks.thisHealthy.length >= MIN_HEALTHY_DAYS && weeks.lastHealthy.length >= MIN_HEALTHY_DAYS,
  // The same two weeks for each time of day (CIV-1459), on the same days.
  bands: Object.fromEntries(BANDS.filter((b): b is TimeBand => b !== 'all').map(band => [band, {
    thisWeek: { dates: weeks.thisWeek, healthyDates: weeks.thisHealthy, ...weekMetrics(weeks.thisHealthy, band, true) },
    lastWeek: { dates: weeks.lastWeek, healthyDates: weeks.lastHealthy, ...weekMetrics(weeks.lastHealthy, band, true) },
  }])),
  // CIV-5237 (Ryan, "1"): the same two weeks over their weekdays only, so weekday figures aren't blended with weekends.
  // CIV-6367 (Ryan: "Then we need to unify that dont we"): and over Saturdays only and Sundays only, the map's own days.
  ...Object.fromEntries(DAY_TYPES.map(day => [LIVE_WEEK_DAY_KEY[day], weekPairForDay(day)])),
};

// CIV-5237 (Ryan, "1"): every whole calendar week the recordings hold (CIV-6241), newest first, with its main figures for the whole day and each time
// of day. The weekly run reaches two weeks; live-publish adds them to the published trend, and a one-off longer run fills it.
const trendFigures = (days: readonly string[], band: TimeBand | 'all') => {
  const m = weekMetrics(days, band);
  return { late: m.late, bunching: m.bunching, delivered: m.delivered && { share: m.delivered.share, seen: m.delivered.seen, notSeen: m.delivered.notSeen }, extraWait: m.extraWait };
};
const trendV3 = trendWeekSplit(reachedDates, healthV3, new Set(feedSorted.map(serviceDateOf))).map(w => ({
  week: w.week, ...(w.unproven && { unproven: w.unproven }), dates: w.dates, healthyDates: w.healthy,
  bands: Object.fromEntries(BANDS.map(band => [band, trendFigures(w.healthy, band)])),
}));

// Regular patterns per direction (20%+ of the direction's trips), each as its ordered stops, so the page can draw the
// trunk and where a route forks into branches (504A/504B). `main` marks the pattern whose order the stops' `order` follows.
const patternsV3: Record<string, Array<{ main: boolean; trips: number; stops: Array<{ stopId: string; name: string }> }>> = {};
for (const d of [...stopOrder.keys()].sort((a, b) => a - b)) {
  const dirPatterns = [...patterns.values()].filter(p => p.directionId === d);
  const regular = regularPatterns(dirPatterns.map(q => ({ stops: q.stops.map(st => st.stopId), trips: tripsPerShape.get(q.id) ?? 0 })));
  const mainStops = stopOrder.get(d)!;
  patternsV3[String(d)] = regular
    .map(q => ({ main: q.stops.length === mainStops.length && q.stops.every((id, i) => id === mainStops[i]), trips: q.trips, stops: q.stops.map(id => ({ stopId: id, name: stopsById.get(id)?.stop_name ?? id })) }))
    .sort((a, b) => Number(b.main) - Number(a.main) || b.trips - a.trips);
}

// By hour of day, for each stop on a regular pattern: [departures, late share, gaps, bunched share, too-long share, extra wait min], or null for an hour with nothing. Index = hour 0-23.
const lateByStopHour = new Map<string, { n: number; late: number }>();
for (const r of goodRuns) for (const st of r.stops) {
  const k = `${r.directionId}|${st.stopId}|${st.hour % 24}`;
  const c = lateByStopHour.get(k) ?? { n: 0, late: 0 };
  c.n++; if (delayStatus(st.delaySec / 60, WINDOW) === 'late') c.late++;
  lateByStopHour.set(k, c);
}
const stopHoursV3: Record<string, Record<string, Array<[number, number | null, number, number | null, number | null, number | null] | null>>> = {};
for (const [d, ps] of Object.entries(patternsV3)) {
  stopHoursV3[d] = {};
  for (const id of new Set(ps.flatMap(q => q.stops.map(x => x.stopId)))) {
    const row = Array.from({ length: 24 }, (_, h) => {
      const late = lateByStopHour.get(`${d}|${id}|${h}`);
      const wins = (headwayByStopHour.get(`${id}|${d}`)?.get(h) ?? []).filter(w => inGoodDays.has(w.date));
      const sb = stopBunching(id, wins);
      const stat = headwayBandStat(wins);
      const extra = stat && stat.excessWaitSec != null && stat.scheduledMedianGapSec <= EXTRA_WAIT_MAX_SCHEDULED_SEC && stat.gaps >= 5 ? r1(stat.excessWaitSec / 60) : null;
      if (!late && !sb.n) return null;
      return [late?.n ?? 0, late && late.n ? r3(late.late / late.n) : null, sb.n, sb.n ? r3(sb.bunchedShare) : null, sb.n ? r3(sb.gappedShare) : null, extra] as [number, number | null, number, number | null, number | null, number | null];
    });
    if (row.some(x => x)) stopHoursV3[d][id] = row;
  }
}

// The street line between each pair of consecutive stops on a regular pattern (the planner map draws these).
const segmentLinesV3: Record<string, Array<{ from: string; to: string; coordinates: [number, number][] }>> = {};
for (const [d, ps] of Object.entries(patternsV3)) {
  const seen = new Set<string>();
  segmentLinesV3[d] = [];
  for (const q of ps) for (let i = 0; i + 1 < q.stops.length; i++) {
    const from = q.stops[i].stopId, to = q.stops[i + 1].stopId;
    const k = `${from}>${to}`;
    const coordinates = segGeom.get(segmentKey(from, to));
    if (seen.has(k) || !coordinates?.length) continue;
    seen.add(k);
    segmentLinesV3[d].push({ from, to, coordinates });
  }
}

// CIV-5478: the timetable's trips per period and service date over the window, so a period with too few trips is hidden.
const periodTripsV3 = periodTripsByDay(tripOutcomes, inWindow);
console.log(`CIV-5478 period trips (busiest day): ${Object.entries(periodTripsV3).map(([k, byDate]) => `${k} ${Math.max(...Object.values(byDate ?? {}))}`).join(', ') || 'none'}`);

export const v3 = {
  schema: 3,
  window: { days: windowDates.length, dates: windowDates, requestedDays: DAYS, goodDates: goodWindowDates },
  thresholds: { earlyAtOrBelowMin: WINDOW.earlyAtOrBelowMin, lateAtOrAboveMin: WINDOW.lateAboveMin, onTimeWindowPublished: WINDOW.published, bunchedGapSec: BUNCHED_GAP_SEC },
  method: 'Delay at a stop = the time the car left it (interpolated between archived positions, at the point 25 m past the stop on the trip\'s shape, or, where it stood still for ' + HOLD_DEFAULTS.minSec / 60 + ' minutes or more just past its first stop (within ' + HOLD_DEFAULTS.nearM + ' m, Live\'s own limits for standing at any stop), 25 m on from where it last stood there; a car seen standing at the stop itself, two reports in a row in one place, left it at the 25 m point after its last stand there) minus the timetable\'s departure for that trip at that stop. Departure, not arrival: at terminals a car arrives and waits, which would look early. Trips are matched by trip number; a run 15+ min off its own trip is reassigned when another scheduled trip on the same pattern fits within 3 min at 80% of stops, otherwise dropped; passages over an hour off are dropped. Estimated from positions: the ' + LIVE.shortName + ' feed has no delay values. Positions come about every minute, so each time is interpolated; ' + Math.round(nearCutoffShare * 100) + '% of timepoint departures fall within 0.75 min of an on-time cutoff, where a small error can change the label. "Early" means the car left before the timetable\'s time; cars often wait to leave on time, so lateness is the reliable figure and the headline is the share that is not late.',
  leftOut: {
    /** Runs seen in the window under a trip number that is not in the timetable (unscheduled buses, extra moves). */
    noTimetableTrip: windowLimits.noTimetableTrip,
    /** Runs of the service left out on purpose (see `excludedLabel`). */
    excluded: windowLimits.excluded,
    excludedLabel: EXCLUDE_HEADSIGN ? 'replacement buses' : null,
    kept: windowLimits.kept,
    // The same over the good days (window.goodDates) only, which the pages show (CIV-910).
    goodNoTimetableTrip: goodLimits.noTimetableTrip, goodExcluded: goodLimits.excluded, goodKept: goodLimits.kept,
  },
  swaps: {
    reassigned: windowLimits.reassigned, dropped: windowLimits.dropped, farOff: windowLimits.farOff, otherDay: windowLimits.otherDay, rate: r3(windowLimits.swapRate),
    goodReassigned: goodLimits.reassigned, goodDropped: goodLimits.dropped, goodRate: r3(goodLimits.swapRate),
  },
  uncertainty: { nearCutoffShare: r3(nearCutoffShare), goodNearCutoffShare: r3(goodLimits.nearCutoffShare), withinMin: 0.75, note: 'Share of terminal departures within 0.75 min of an on-time cutoff; positions are about a minute apart, so those can land on either side.' },
  totals: {
    runs: windowRuns.length, stopPassages: windowRuns.reduce((n, r) => n + r.stops.length, 0), droppedOffTimetable: delaysExcluded,
    // The same over the good days (window.goodDates) only: what the pages show, so the counts match every figure (CIV-910).
    ...(({ runs, stopPassages }) => ({ goodRuns: runs, goodStopPassages: stopPassages }))(goodDayTotals(windowRuns, inGoodDays)),
  },
  directionLabels,
  // The headline adherence counts each trip's departure from the end of the line (its first stop), as the TTC does; the
  // key stays 'timepoints' for older readers. allStops counts every stop.
  adherence: bandsV3.all.adherence,
  // Everything above filtered to one time of day (keys: all and Live's six periods); `adherence`, `stops` and `buildup` are the 'all' entry.
  bands: bandsV3,
  periodTrips: periodTripsV3,
  runningTime: runningTimeV3,
  patterns: patternsV3,
  segmentLines: segmentLinesV3,
  stopHours: stopHoursV3,
  extraWait: extraWaitV3,
  serviceDelivered: serviceDeliveredV3,
  weekly: weeklyV3,
  trend: trendV3,
  daily: dailyV3,
  stops: stopStatsV3,
  buildup: buildupV3,
  bunching: bunchingV3,
};
