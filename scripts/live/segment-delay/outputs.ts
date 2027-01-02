// Part of scripts/live/live-segment-delay.ts (CIV-4098): outputs. Runs when the entry imports it; code moved verbatim.
import { SPEED_FILE_SCHEMA, isWeekday, speedStretchKey, summarizeSpeed, type SpeedFile } from '../../../shared/liveSpeed.js';
import { countedSpells, dropLineEnds } from '../../../shared/liveStuck.js';
import { SPEED_MINIMUMS, STUCK_TIME, speedMinWeekdays } from '../../../shared/rules/live.js';
import { LIVE_PERIOD_KEYS } from '../../../shared/rules/periods.js';
import { setAsideByDate, type SetAsideReport } from '../../../shared/liveTripRecord.js';
import { writeFileSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { TRIP_STOP_STATUS_LABELS, bandForHour, segmentKey } from '../../../shared/segmentDelay.js';
import { stopGapsRow, type StopGapsRow } from '../../../shared/bunching.js';
import { AGENCY, FEEDS, GTFS, OBS_OUT, OUT, ROUTE, RUNTIMES_OUT, SKIP_AGENCY_SUMMARY, SPEED_OUT, SPEED_SUMMARY_OUT, STRINGS_DIR, STUCK_SPOTS_OUT, TZ, hourOf, readCsvFile, serviceDayStart } from './setup.js';
import { MULTI, directionLabels, rawShapeIdOf, rawTripIdOf, rawTripId_, stopsById, trips } from './gtfs.js';
import { delaysExcluded, unmatchedRuns, observations, outages, runsExcluded, runsMatched, runsTotal, runsUnmatched, speedRuns, speedStretchesByPattern } from './runs.js';
import { busiest, dates, headwayByStop, headways, nextStop, segGeom, sharedSectionStats, slice, stats, terminalStops, windowsKept, windowsTotal } from './headways.js';
import { degradedEmpty, degradedStale, degradedThin, feedDown, holdStats, missed, shortTurns, standingStillDegraded, tripInstances, tripsFeedGap, tripsNotSeen, tripsShortExcluded, tripsShortTurned, tripsUnlistedCover } from './v2.js';
import { daysNotMatched, goodWindowDates, inGoodDays, orderIndex, recentDates, recentGood, recentSegments, stopInfo, stopOrder, windowDates, windowRuns } from './v3-core.js';
import { windowRunTimes } from './v3-runtime.js';
import { v3 } from './v3-weeks.js';

// String-line data: for the last 3 service days, each trip's actual and timetable time at every stop on the direction's main pattern (index = place in the main pattern's order), in seconds after `base`.
if (STRINGS_DIR) {
  mkdirSync(STRINGS_DIR, { recursive: true });
  for (const date of windowDates.slice(-3)) {
    const runs = windowRuns.filter(r => r.date === date);
    const base = Math.min(...runs.flatMap(r => r.stops.map(x => x.t)));
    const trips = runs.map(r => ({
      id: rawTripId_(r.tripId), dir: r.directionId,
      s: r.stops.flatMap(x => { const i = orderIndex(r.directionId, x.stopId); return i >= 0 ? [[i, Math.round(x.t - base), Math.round(x.t - x.delaySec - base)]] : []; }),
    })).filter(t => t.s.length > 1);
    const dirs = [...stopOrder.keys()].sort((a, b) => a - b);
    writeFileSync(join(STRINGS_DIR, `${ROUTE}-${date}.json`), JSON.stringify({
      schema: 1, agency: AGENCY, route: ROUTE, date, base, timeZone: TZ, directionLabels,
      stops: Object.fromEntries(dirs.map(d => [String(d), stopOrder.get(d)!.map(stopInfo).map(x => ({ stopId: x.stopId, name: x.name }))])),
      trips,
    }));
  }
}
// CIV-5823: also the vehicle on each run and the runs with no timetable trip, for the lasting trip record (scripts/live/live-trip-record.ts); output only.
if (OBS_OUT) {
  // CIV-7602: a window date is one the route has a rated run on. A day its trips were set aside may have none, so it is added by name.
  const report = process.env.LIVE_SET_ASIDE_REPORT;
  const asideOn = report ? [...setAsideByDate(JSON.parse(readFileSync(report, 'utf8')) as SetAsideReport)].filter(([, routes]) => routes.some(r => r.route === ROUTE)).map(([date]) => date) : [];
  const inWin = new Set([...windowDates, ...asideOn]);
  writeFileSync(OBS_OUT, JSON.stringify({
    schema: 2, agency: AGENCY, route: ROUTE,
    runs: windowRuns.map(r => ({ ...r, tripId: rawTripId_(r.tripId) })),
    unmatched: unmatchedRuns.filter(u => inWin.has(u.date)),
  }));
}
if (SPEED_OUT || SPEED_SUMMARY_OUT || STUCK_SPOTS_OUT) {
  // CIV-4074/4075: each traversal at its run's own pattern's first or last stop is marked lineEnd as it is built; here,
  // before any figure or file uses them, dropLineEnds leaves those out of Speed and Stuck alike and settles stuckSec.
  // The same days and feed checks as every other window figure.
  const inWindow = speedRuns.filter(t => inGoodDays.has(t.date) && !feedDown(t.departT) && !feedDown(t.departT + t.sec));
  const kept = dropLineEnds(inWindow);
  if (STUCK_SPOTS_OUT) writeStuckSpots(STUCK_SPOTS_OUT, countedSpells(inWindow));
  if (SPEED_OUT) writeFileSync(SPEED_OUT, JSON.stringify(kept.map(({ key, departT, sec, date, stuckSec }) => (stuckSec == null ? [key, departT, sec, date] : [key, departT, sec, date, stuckSec]))));
  if (SPEED_SUMMARY_OUT) {
    // CIV-4070: the route's Speed file (shared/liveSpeed.ts SpeedFile): the figures plus stop names and each stretch's line,
    // drawn along the busiest pattern that runs it.
    const geom = new Map<string, [number, number][]>();
    for (const p of busiest) for (const s of speedStretchesByPattern.get(p.id) ?? []) {
      const k = speedStretchKey(s);
      if (geom.has(k)) continue;
      const i = p.stops.findIndex(x => x.stopId === s.fromStopId);
      const j = i < 0 ? -1 : p.stops.findIndex((x, n) => n > i && x.stopId === s.toStopId);
      if (j > i) geom.set(k, slice(p.shape, p.stops[i].along, p.stops[j].along));
    }
    const name = (id: string) => stopsById.get(id)?.stop_name ?? id;
    const weekdayDates = goodWindowDates.filter(isWeekday).sort();
    // CIV-4488: a Mac-only demo minimum (Spokane, 4) while the route has fewer recorded weekdays than SPEED_MINIMUMS.weekdays.
    const minWeekdays = speedMinWeekdays(AGENCY, weekdayDates.length);
    const file: SpeedFile = {
      schema: SPEED_FILE_SCHEMA, agency: AGENCY, route: ROUTE, generatedAt: new Date().toISOString(), timeZone: TZ,
      dates: weekdayDates, leftOutDates: windowDates.filter(d => isWeekday(d) && !inGoodDays.has(d)).sort(), ...(daysNotMatched.some(isWeekday) ? { notMatched: daysNotMatched.filter(isWeekday) } : {}), directionLabels, stopIdsOnMap: true,
      ...(minWeekdays < SPEED_MINIMUMS.weekdays ? { minWeekdays } : {}),
      stretches: summarizeSpeed([...speedStretchesByPattern.values()].flat(), kept, hourOf, undefined, minWeekdays)
        .map(s => ({ ...s, fromName: name(s.fromStopId), toName: name(s.toStopId), coordinates: geom.get(speedStretchKey(s)) ?? [] })),
    };
    writeFileSync(SPEED_SUMMARY_OUT, JSON.stringify(file));
    // CIV-4657: how many stretches had a wait at their last stop left out (counts only).
    const waited = new Set(kept.filter(t => t.waitLeftOutSec).map(t => t.key));
    console.log(`speed: ${file.stretches.length} stretches, ${file.stretches.filter(s => !s.notMeasured).length} measured, ${file.dates.length} weekdays, ${waited.size} with a wait at the last stop left out`);
  }
}
if (RUNTIMES_OUT) writeFileSync(RUNTIMES_OUT, JSON.stringify(windowRunTimes.map(r => { const x = r as typeof r & { tripId: string; patternId: string }; return { ...r, tripId: rawTripId_(x.tripId), patternId: rawShapeIdOf(x.patternId) }; })));
console.log(`v3: window ${windowDates.length} days (${windowDates[0]}..${windowDates[windowDates.length - 1]}), runs ${windowRuns.length}, stop passages ${v3.totals.stopPassages}, dropped off-timetable ${delaysExcluded}`);

/**
 * CIV-4173 trial (review only, never published): every stuck spot the count uses (line ends dropped; weekdays and the
 * Live periods, as summarizeStuck counts), tagged when it meets the red-light test. Tagged spots stay in the count.
 */
function writeStuckSpots(path: string, counted: ReturnType<typeof countedSpells>) {
  const name = (id: string) => stopsById.get(id)?.stop_name ?? id;
  const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
  const spots = counted.flatMap(({ traversal: t, spell: s }) => {
    const band = bandForHour(hourOf(t.departT)), dir = t.key.split('|')[0];
    if ((!STUCK_TIME.weekends && !isWeekday(t.date)) || !(LIVE_PERIOD_KEYS as readonly string[]).includes(band)) return [];
    const weekday = new Date(`${t.date}T12:00:00Z`).toLocaleDateString('en-CA', { weekday: 'short', timeZone: 'UTC' });
    return [{
      date: t.date, weekday, band, dir: directionLabels[dir] ?? dir, sec: Math.round(s.end - s.start), lat: round5(s.lat), lon: round5(s.lon),
      between: `${name(s.beforeStopId)} → ${name(s.afterStopId)}`, redLight: !!s.signal, ...(s.signal ? { signal: s.signal } : {}),
    }];
  });
  const tagged = spots.filter(x => x.signal);
  const bySignal = new Map<string, number>();
  for (const x of tagged) bySignal.set(x.signal!, (bySignal.get(x.signal!) ?? 0) + 1);
  const [top, topN] = [...bySignal].sort((a, b) => b[1] - a[1])[0] ?? ['none', 0];
  writeFileSync(path, JSON.stringify({
    route: ROUTE,
    meta: { agency: AGENCY, generatedAt: new Date().toISOString(), dates: goodWindowDates.slice().sort(), tag: 'red light, stop just past it', redLight: STUCK_TIME.redLight, spots: spots.length, tagged: tagged.length },
    spots,
  }));
  console.log(`stuck-spots: ${spots.length} spots, ${tagged.length} tagged red light; top signal ${top} (${tagged.length ? Math.round((topN / tagged.length) * 100) : 0}% of tagged)`);
}

/** A stop pair as the output writes it: its figures, whether it touches a pattern end, its stop names and its line. */
const segmentOut = (s: (typeof stats)[number]) => ({
  ...s,
  terminal: terminalStops.has(s.fromStopId) || terminalStops.has(s.toStopId),
  fromName: stopsById.get(s.fromStopId)?.stop_name ?? s.fromStopId,
  toName: stopsById.get(s.toStopId)?.stop_name ?? s.toStopId,
  coordinates: segGeom.get(segmentKey(s.fromStopId, s.toStopId)) ?? [],
});
const usedDates = dates;
const result = {
  agency: AGENCY,
  route: ROUTE,
  generatedAt: new Date().toISOString(),
  gtfs: MULTI ? FEEDS.map(f => f.version ?? f.key).join('+') : existsSync(join(GTFS, 'feed_info.txt')) ? readCsvFile(join(GTFS, 'feed_info.txt'))[0]?.feed_version ?? null : null,
  ...(MULTI ? { gtfsFeeds: FEEDS.map(f => ({ version: f.version, from: f.start, to: f.end })) } : {}),
  dates: usedDates,
  directionLabels,
  // The timetable runs this route entirely as replacement buses (e.g. 503, 507 in fall 2026).
  replacementBuses: trips.length > 0 && trips.every(t => /replacement bus/i.test(t.trip_headsign)),
  // Trip number -> direction, so the live card can place current vehicles (the live feed's trip IDs match this timetable).
  // The position feed's own trip numbers (not the feed-prefixed ids used inside this script), once each.
  tripDirections: Object.fromEntries([...new Set(trips.map(t => t.direction_id))].map(d => [d, [...new Set(trips.filter(t => t.direction_id === d).map(rawTripIdOf))]])),
  runsTotal,
  runsMatched,
  runsUnmatched,
  runsExcluded,
  observations: observations.length,
  headwayWindows: { total: windowsTotal, kept: windowsKept },
  segments: stats.map(segmentOut),
  // CIV-1828: the same stop pairs over the last LIVE_WINDOW_DAYS service dates, good days only (Studio's Live page).
  recent: { dates: recentDates, goodDates: [...recentGood].sort(), segments: recentSegments.map(segmentOut) },
  v2: {
    tripInstances, tripsNotSeen, tripsUnlistedCover, tripsFeedGap, tripsShortExcluded, tripsShortTurned,
    notSeenLabel: 'No vehicle reported under this trip\'s number: N of M scheduled trips. Not a count of cancellations; trips cut short aren\'t included.',
    degradedSnapshots: { empty: degradedEmpty, stale: degradedStale, thin: degradedThin },
    standingStillDroppedForFeed: standingStillDegraded,
    statusLabels: TRIP_STOP_STATUS_LABELS,
    standingStillLabel: 'Stood still 2+ min near this stop (terminals, turn-back points, carhouses, layovers and operator changes left out)',
    missed, shortTurns, standingStill: holdStats,
  },
  sharedSection: sharedSectionStats(terminalStops),
  v3: { ...v3, stopIdsOnMap: true as const },
  headways: headways.map(h => {
    const to = nextStop.get(`${h.stopId}|${h.directionId}`);
    return { ...h, terminal: terminalStops.has(h.stopId), coordinates: to ? segGeom.get(segmentKey(h.stopId, to)) ?? [] : [] };
  }),
};
writeFileSync(OUT, JSON.stringify(result));

// Gaps through the day (B4 chart): every measured gap at each stop with enough gaps, on the window's good days only
// (CIV-318). A separate file beside the analysis, loaded only when the chart is shown. Per stop: m = minutes after the
// service day's start (GTFS style, so 1 am is 1500), g = the gap in seconds, s = the timetable's typical gap in that stretch of service, seconds.
const gapsOut: Record<string, Record<string, StopGapsRow>> = {};
for (const [key, m] of headwayByStop) {
  const [stopId, dir] = key.split('|');
  const row = stopGapsRow(m.get('all') ?? [], inGoodDays, serviceDayStart);
  if (row) (gapsOut[dir] ??= {})[stopId] = row;
}
writeFileSync(OUT.replace(/-segments\.json$/, '-gaps.json'), JSON.stringify({ schema: 1, agency: AGENCY, route: ROUTE, dates: goodWindowDates, directions: gapsOut }));
console.log(`dates ${usedDates.length} (${usedDates[0]}..${usedDates[usedDates.length - 1]}), runs matched ${runsMatched}/${runsTotal} (no timetable trip: ${runsUnmatched}${runsExcluded ? `, left out on purpose: ${runsExcluded}` : ""}), passes ${observations.length}, segments ${stats.length}, headway windows ${windowsKept}/${windowsTotal}, outages ${outages.length}`);

// The agency page reads one summary of every route's analysis. A run of one route rebuilds it; a batch of routes passes
// --skip-agency-summary and builds it once after the last one (CIV-5248, CIV-6682), as each rebuild reads every route's file.
if (!SKIP_AGENCY_SUMMARY) {
  const { rebuildAgencySummary } = await import('../live-agency-summary');
  rebuildAgencySummary(AGENCY, GTFS, dirname(OUT));
}
