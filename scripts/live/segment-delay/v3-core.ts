// Part of scripts/live/live-segment-delay.ts (CIV-4098): v3-core. Runs when the entry imports it; code moved verbatim.
import { haversineM } from '../../../shared/shapeProjection.js';
import { aggregateSegments, bandForHour, type TimeBand } from '../../../shared/segmentDelay.js';
import { adherenceByDayKind, delayBuildup, stopDelayStats, type RunDelays } from '../../../shared/stopDelay.js';
import { bunchingLinks, bunchingProfile, stopBunching, type GapWindow } from '../../../shared/bunching.js';
import { dayHealth, goodDates, keepGoodDays, limitCounts, serviceDatesReached, snapshotsPerDate } from '../../../shared/routeMetrics.js';
import { stopsOffMainStretch, regularPatterns, RELIABLE_STOP_MIN_SHARE } from '../../../shared/mainStretch.js';
import { LIVE_BANDS } from '../../../shared/rules/periods.js';
import { LIVE_MIN_SAMPLE, LIVE_WINDOW_DAYS, SAME_STOP_M } from '../../../shared/rules/live.js';
import { DAYS, DAYS_NOT_MATCHED, MAX_DELAY_SEC, WINDOW, hourOf, partwayByDate, serviceDateOf } from './setup.js';
import { patterns, scheduled, stopsById, timesByTrip, tripsPerShape } from './gtfs.js';
import { firstLocal, holds, keptRuns, leftOutRuns, observations, runDelays, scheduleKeyForDate, shortTurnEvents, snapshotQuality, snapshotTimes, swapLog, partwayDuplicates } from './runs.js';
import { busiest, headwayByStop, terminalStops } from './headways.js';
import { feedDown } from './v2.js';

// --- v3: the dashboard analysis over the last DAYS service dates ---
// #1858: a service day the archive has not reached yet (cars out before 4 a.m. on its first trips) is not a window day.
export const lastServiceDate = serviceDateOf(snapshotTimes[snapshotTimes.length - 1]);
/** CIV-6543: the days left out because they don't match the timetable, of those the route was recorded on. */
export const daysNotMatched = [...new Set(snapshotQuality.filter(q => q.vehicles > 0).map(q => serviceDateOf(q.ts)))].filter(d => DAYS_NOT_MATCHED.has(d) && d >= firstLocal && d <= lastServiceDate).sort();
/** Every service date reached (CIV-5181: the weeks read these too, so no route's week runs into a day not reached yet). */
export const reachedDates = [...serviceDatesReached(runDelays.map(r => r.date), lastServiceDate, scheduleKeyForDate), ...daysNotMatched].sort();
export const windowDates = reachedDates.slice(-DAYS);
export const inWindow = new Set(windowDates);
export const windowRuns = runDelays.filter(r => inWindow.has(r.date));
{
  const pw = windowDates.map(d => partwayByDate.get(d)).filter(Boolean) as { runs: number; far: number; rematched: number }[];
  const sum = (k: 'runs' | 'far' | 'rematched') => pw.reduce((a, x) => a + x[k], 0);
  const starts = windowRuns.reduce((a, r) => a + r.stops.filter(x => x.tripStart && Math.abs(x.delaySec) <= MAX_DELAY_SEC).length, 0);
  console.log(`#1789: ${sum('runs')} runs in the window started partway and are rated at the first stop they served, of ${starts} rated trip starts (${sum('far')} first seen at the 4th stop or later, ${sum('rematched')} matched to another trip); ${partwayDuplicates} pieces of trips already rated, over every date, left unrated`);
}
// Which days of the archive are healthy (good recordings). The window keeps all its dates, but the stop lists, run time by hour,
// delay build-up, bunching, extra wait and each direction's late share count only the good ones (CIV-318), the same set the weekly tiles use.
// Snapshots count when they carry at least one of this route's vehicles (an empty line and an absent one are the same), once
// per timestamp, and each day is held to the median of the other days that ran the same timetable (docs/product/LIVE_METHOD.md).
const snapshotsByDate = snapshotsPerDate(snapshotQuality, t => { const d = serviceDateOf(t); return scheduleKeyForDate(d) ? d : null; });
// A day that doesn't match the timetable is never a good one, and no other day is held to it (CIV-6543).
export const healthV3 = [...dayHealth(snapshotsByDate, d => scheduleKeyForDate(d) ?? 'none'), ...daysNotMatched.map(date => ({ date, snapshots: 0, healthy: false }))].sort((a, b) => a.date.localeCompare(b.date));
export const goodWindowDates = goodDates(windowDates, healthV3);
export const inGoodDays = new Set(goodWindowDates);
export const goodRuns = keepGoodDays(runDelays, inGoodDays);
export const stopOrder = new Map<number, string[]>();
const alongOf = new Map<string, number>(); // `${direction}|${stop}` -> metres along the busiest pattern
for (const p of busiest) if (!stopOrder.has(p.directionId)) { stopOrder.set(p.directionId, p.stops.map(s => s.stopId)); for (const st of p.stops) alongOf.set(`${p.directionId}|${st.stopId}`, st.along); }
export const stopInfo = (stopId: string) => ({ stopId, name: stopsById.get(stopId)?.stop_name ?? stopId, lonLat: [Number(stopsById.get(stopId)?.stop_lon), Number(stopsById.get(stopId)?.stop_lat)] as [number, number] });
export const orderIndex = (dir: number, stopId: string) => stopOrder.get(dir)?.indexOf(stopId) ?? -1;
export const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
export const r3 = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 1000);

// The Limits counts (unscheduled trips, mismatched trip numbers, near a limit) over the whole window, and over the good days
// only, which the pages show so these shares leave out a bad-recording day like every other figure (CIV-910).
const limitInput = { leftOut: leftOutRuns, kept: keptRuns, swaps: swapLog, runs: windowRuns };
const limitCutoffs = { earlyAtOrBelowMin: WINDOW.earlyAtOrBelowMin, lateAtOrAboveMin: WINDOW.lateAboveMin, withinMin: 0.75 };
export const windowLimits = limitCounts(limitInput, inWindow, limitCutoffs);
export const goodLimits = limitCounts(limitInput, inGoodDays, limitCutoffs);
export const nearCutoffShare = windowLimits.nearCutoffShare;
export const BANDS: readonly (TimeBand | 'all')[] = LIVE_BANDS;
// B2 ranks only stops on a regular pattern (the main stretch's rule: 20%+ of the direction's trips), so a rare
// diversion or odd pattern with a few late trips cannot top the list. Other stops are listed, not ranked.
const regularStops = new Set<string>();
for (const d of new Set([...patterns.values()].map(p => p.directionId))) {
  const dirPatterns = [...patterns.values()].filter(p => p.directionId === d);
  for (const p of regularPatterns(dirPatterns.map(q => ({ stops: q.stops.map(st => st.stopId), trips: tripsPerShape.get(q.id) ?? 0 })))) for (const st of p.stops) regularStops.add(`${d}|${st}`);
}
// One place listed twice: a pattern with two consecutive stop ids under SAME_STOP_M apart (TTC 501 "Queen St East at
// Parliament St" then "QUEEN ST. E. AT PARLIAMENT AVE.", 16 m and 9 s apart). B2 ranks the place once, under the first id.
const repeatedStops = new Set<string>();
for (const p of patterns.values()) {
  for (let i = 1; i < p.stops.length; i++) {
    const a = stopsById.get(p.stops[i - 1].stopId), b = stopsById.get(p.stops[i].stopId);
    if (a && b && a.stop_id !== b.stop_id && haversineM(Number(a.stop_lat), Number(a.stop_lon), Number(b.stop_lat), Number(b.stop_lon)) < SAME_STOP_M) repeatedStops.add(`${p.directionId}|${b.stop_id}`);
  }
}
/** Stops (B2) and delay build-up (B3) for a set of runs. */
function stopsAndBuildup(rs: readonly RunDelays[]) {
  // B2 also needs the stop measured on enough of the runs the timetable sends there (the run-time stretch's coverage
  // bar, RELIABLE_STOP_MIN_SHARE): where vehicles leave the drawn shape, only a few odd runs are timed and would rank.
  const due = new Map<string, number>();
  for (const r of rs) for (const st of new Set((timesByTrip.get(r.tripId) ?? []).map(x => x.stopId))) due.set(`${r.directionId}|${st}`, (due.get(`${r.directionId}|${st}`) ?? 0) + 1);
  const tpCount = new Map<string, [number, number]>();
  for (const r of rs) for (const st of r.stops) { const k = `${r.directionId}|${st.stopId}`; const c = tpCount.get(k) ?? [0, 0]; c[1]++; if (st.timepoint) c[0]++; tpCount.set(k, c); }
  const tpShare = new Map([...tpCount].map(([k, [tp, all]]) => [k, all ? tp / all : 0]));
  const covered = (dir: number, stopId: string, n: number) => n >= RELIABLE_STOP_MIN_SHARE * (due.get(`${dir}|${stopId}`) ?? Infinity);
  const stops = stopDelayStats(rs, WINDOW).map(s => ({
    ...stopInfo(s.stopId), directionId: s.directionId, order: orderIndex(s.directionId, s.stopId), n: s.n,
    medianMin: r1(s.medianMin), p90Min: r1(s.p90Min), lateShare: r3(s.lateShare), earlyShare: r3(s.earlyShare),
    ranked: s.ranked && regularStops.has(`${s.directionId}|${s.stopId}`) && !repeatedStops.has(`${s.directionId}|${s.stopId}`) && covered(s.directionId, s.stopId, s.n),
    // Where the timetable really schedules a time (most departures here are at timepoints); elsewhere its times are
    // interpolated, so a delay there is not a measure of running against the timetable (LIVE_METHOD).
    timepoint: (tpShare.get(`${s.directionId}|${s.stopId}`) ?? 0) >= 0.5,
  })).sort((a, b) => a.directionId - b.directionId || a.order - b.order);
  // B2 ranks by late share (5.5+ min late) among stops with enough departures; median and p90 sit beside it.
  for (const dir of new Set(stops.map(x => x.directionId))) {
    stops.filter(x => x.directionId === dir && x.ranked).sort((a, b) => (b.lateShare ?? 0) - (a.lateShare ?? 0) || b.n - a.n).forEach((x, i) => { (x as typeof x & { lateRank?: number }).lateRank = i + 1; });
  }
  const buildup = delayBuildup(rs, stopOrder, alongOf, stopId => terminalStops.has(stopId)).map(d => {
    const named = (s: typeof d.start) => s && { ...s, fromName: stopInfo(s.fromStopId).name, toName: stopInfo(s.toStopId).name, medianAddedMin: r1(s.medianAddedMin), addedShare: r3(s.addedShare), growShare: r3(s.growShare), medianDelayMin: r1(s.medianDelayMin), p10DelayMin: r1(s.p10DelayMin), p90DelayMin: r1(s.p90DelayMin) };
    return { directionId: d.directionId, startingDelayMin: r1(d.startingDelayMin), kind: d.kind, climbMin: r1(d.climbMin), forms: named(d.forms), start: named(d.start), biggest: named(d.biggest), stretches: d.stretches.map(s => named(s)) };
  });
  return { stops, buildup };
}
// CIV-6367: all days and each of the map's kinds of day (DAY_TYPES), Saturday and Sunday apart (shared/stopDelay.ts).
const adherenceFor = (rs: readonly RunDelays[]) => ({
  timepoints: adherenceByDayKind(rs, { tripStartsOnly: true, window: WINDOW }),
  allStops: adherenceByDayKind(rs, { window: WINDOW }),
});
// Every section can be filtered by time of day: the same analysis on the departures that fall in each period.
const bandRuns = (band: TimeBand | 'all') => (band === 'all' ? goodRuns
  : goodRuns.map(r => ({ ...r, stops: r.stops.filter(x => bandForHour(x.hour) === band) })).filter(r => r.stops.length > 0));
export const bandsV3 = Object.fromEntries(BANDS.map(band => {
  const rs = bandRuns(band);
  return [band, { ...stopsAndBuildup(rs), adherence: adherenceFor(rs) }];
}));
export const stopStatsV3 = bandsV3.all.stops;
export const buildupV3 = bandsV3.all.buildup;

// Bunching (B4): gaps between consecutive vehicles at each stop, per direction and band, then what lines up with it.
const windowHolds = holds.filter(h => inGoodDays.has(serviceDateOf(h.start)) && !feedDown(h.start) && !feedDown(h.end) && !feedDown((h.start + h.end) / 2));
const windowShortTurns = keepGoodDays(shortTurnEvents, inGoodDays);
const windowSegments = aggregateSegments(keepGoodDays(observations, inGoodDays), scheduled, scheduleKeyForDate, hourOf);
// CIV-1828: Studio's stop pairs over the last LIVE_WINDOW_DAYS service dates ("Rolling 7 days only"), good days only; the
// window's other dates are the left-out days the page names.
export const recentDates = windowDates.slice(-LIVE_WINDOW_DAYS);
export const recentGood = new Set(goodWindowDates.filter(d => recentDates.includes(d)));
export const recentSegments = aggregateSegments(keepGoodDays(observations, recentGood), scheduled, scheduleKeyForDate, hourOf);
const perDay = (n: number) => (goodWindowDates.length ? n / goodWindowDates.length : 0);
// Stops only a regular branch serves (CIV-311): gap figures only, no forms/gradual for them.
const branchOnlyOf = (dir: number, order: string[]) => stopsOffMainStretch(
  regularPatterns([...patterns.values()].filter(p => p.directionId === dir).map(q => ({ stops: q.stops.map(st => st.stopId), trips: tripsPerShape.get(q.id) ?? 0 }))), order);
export const bunchingV3 = [...stopOrder].map(([dir, order]) => ({
  directionId: dir,
  bands: Object.fromEntries(BANDS.map(band => {
    const stops = order.map(stopId => {
      const wins: GapWindow[] = (headwayByStop.get(`${stopId}|${dir}`)?.get(band) ?? []).filter(w => inGoodDays.has(w.date));
      return { ...stopBunching(stopId, wins), alongM: alongOf.get(`${dir}|${stopId}`) };
    });
    const profile = bunchingProfile(stops, stopId => terminalStops.has(stopId));
    const evidenceFor = (fromId: string, toId: string) => {
      const a = order.indexOf(fromId), b = order.indexOf(toId); // only inside the stretch itself
      const near = new Set(order.slice(a, b + 1));
      const evs = windowHolds.filter(h => h.directionId === dir && near.has(h.stopId));
      // Segments touching a terminal include the layover (the car arrives and waits), so they are not running slow.
      const segs = windowSegments.filter(s => s.directionId === dir && near.has(s.fromStopId) && near.has(s.toStopId) && !terminalStops.has(s.fromStopId) && !terminalStops.has(s.toStopId));
      const slow = segs.map(s => ({ fromStopId: s.fromStopId, toStopId: s.toStopId, gainedSec: s.bands[band === 'all' ? 'all' : band]?.gainedMedianSec ?? null }))
        .filter((s): s is { fromStopId: string; toStopId: string; gainedSec: number } => s.gainedSec != null)
        .sort((x, y) => y.gainedSec - x.gainedSec)[0] ?? null;
      // The first stop with enough gaps stands for the terminal end (no gaps are measured at the very first stop).
      const term = stops.find(x => x.n >= LIVE_MIN_SAMPLE);
      return {
        terminalBadShare: term ? term.badShare : null,
        standStill: { eventsPerDay: perDay(evs.length), minutesPerDay: perDay(evs.reduce((m, h) => m + (h.end - h.start) / 60, 0)) },
        slowestSegment: slow,
        shortTurnsPerDay: perDay(windowShortTurns.filter(e => e.directionId === dir && near.has(e.stopId)).length),
      };
    };
    const describe = (s: typeof profile.forms) => s && { ...s, fromName: stopInfo(s.fromStopId).name, toName: stopInfo(s.toStopId).name, rise: r3(s.rise), fromBadShare: r3(s.fromBadShare), toBadShare: r3(s.toBadShare), links: bunchingLinks(evidenceFor(s.fromStopId, s.toStopId)), evidence: evidenceFor(s.fromStopId, s.toStopId) };
    return [band, {
      baselineBadShare: r3(profile.baselineBadShare),
      kind: profile.kind,
      climb: r3(profile.climb),
      forms: describe(profile.forms),
      biggestRise: describe(profile.biggestRise),
      stops: stops.map((s, i) => ({ ...stopInfo(s.stopId), order: i, n: s.n, bunchedShare: r3(s.bunchedShare), gappedShare: r3(s.gappedShare), badShare: r3(s.badShare), medianGapSec: s.medianGapSec == null ? null : Math.round(s.medianGapSec), scheduledMedianGapSec: s.scheduledMedianGapSec == null ? null : Math.round(s.scheduledMedianGapSec), spread: r1(s.spread) })),
      branchStops: branchOnlyOf(dir, order).map(stopId => {
        const wins: GapWindow[] = (headwayByStop.get(`${stopId}|${dir}`)?.get(band) ?? []).filter(w => inGoodDays.has(w.date));
        const s = stopBunching(stopId, wins);
        return { ...stopInfo(stopId), n: s.n, bunchedShare: r3(s.bunchedShare), gappedShare: r3(s.gappedShare), badShare: r3(s.badShare), medianGapSec: s.medianGapSec == null ? null : Math.round(s.medianGapSec), scheduledMedianGapSec: s.scheduledMedianGapSec == null ? null : Math.round(s.scheduledMedianGapSec), spread: r1(s.spread) };
      }),
    }];
  })),
}));
