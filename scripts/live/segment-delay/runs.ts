// Part of scripts/live/live-segment-delay.ts (CIV-4098): runs. Runs when the entry imports it; code moved verbatim.
import type { SwapOutcome } from '../../../shared/routeMetrics.js';
import { speedStretches, speedTraversals, type SpeedStretch, type SpeedTraversal } from '../../../shared/liveSpeed.js';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { haversineM } from '../../../shared/shapeProjection.js';
import { SEGMENT_DEFAULTS, standingStillExcess, median, projectRun, segmentObservations, type HoldEvent, type TripPing, type PositionSample, type SegmentObservation } from '../../../shared/segmentDelay.js';
import { DEPARTURE_OFFSET_M, dueAt, firstDepartures, stopDepartureDelays, type RunDelays, type RunStopDelay } from '../../../shared/stopDelay.js';
import { arrivedAt, runStopTimes } from '../../../shared/stopTimes.js';
import { feedGaps } from '../../../shared/feedOutages.js';
import { feedForDate, prefixedId } from '../live-gtfs-feeds.js';
import { loadTrafficSignals } from '../live-agency-config.js';
import { ARCHIVE, FEEDS, LIVE, MAX_DELAY_SEC, AGENCY, ROUTE, SPEED_OUT, SPEED_SUMMARY_OUT, STUCK_SPOTS_OUT, OTHER_DAY_DATE_SHARE, SWAP_FIT_SEC, SWAP_FIT_SHARE, SWAP_OFF_SEC, hourOf, local, partwayByDate, partwayStarts, prevDate, serviceDateOf, serviceDayStart } from './setup.js';
import { activeServices, excludedTripIds, drawnBy, patternFor, ownPatternOf, pieceHeads, pieceNumbers, scheduleKey, stopsById, timesByTrip, tripById, trips } from './gtfs.js';

export let partwayDuplicates = 0;
// --- archived positions ---
const files = readdirSync(ARCHIVE).filter(f => f.startsWith(`${ROUTE}-`) && f.endsWith('.jsonl')).sort();
export const runs = new Map<string, PositionSample[]>();
export const snapshotTimes: number[] = [];
export const snapshotQuality: { ts: number; vehicles: number; newest: number }[] = [];
/** CIV-7398: how far a time is from a trip or piece timed `from` to `to` on a service date; 0 while it runs. */
const offTrip = (t: number, date: string, from: number, to: number) => Math.max(0, serviceDayStart(date) + from - t, t - serviceDayStart(date) - to);
/** After the service day's end, another timetable's last night is looked in only while its trip could still be out: no later than the longest delay Live counts. */
const lastNightOver = (t: number, off: number) => serviceDateOf(t) === local(t).date && off > MAX_DELAY_SEC;
/**
 * CIV-7398: the number a report's run goes by. A later piece of a split run goes by its first piece's number, in the timetable the report belongs
 * to: its date's, or the day before's (a run can cross midnight, or 6 AM). With the number in both, the one timed nearest the report wins. As in
 * tripOfRun, a timetable's number counts only where the day it covers is the nearest one to the trip's times.
 */
function runTripNumber(raw: string, t: number): string {
  if (!pieceNumbers.has(raw)) return raw;
  const today = local(t).date, days = [prevDate(today), today];
  const changes = feedForDate(FEEDS, days[0]) !== feedForDate(FEEDS, today);
  let best: { number: string; off: number } | null = null;
  for (const date of days) {
    const id = prefixedId(FEEDS, feedForDate(FEEDS, date), raw), piece = pieceHeads.get(id), rows = timesByTrip.get(id);
    if (!piece && !rows) continue;
    const from = piece ? piece.from : rows![0].dep, to = piece ? piece.to : rows![rows!.length - 1].arr;
    const off = offTrip(t, date, from, to);
    if (FEEDS.length > 1 && (days.some(d => offTrip(t, d, from, to) < off) || (changes && date !== today && lastNightOver(t, off)))) continue;
    if (!best || off < best.off) best = { number: piece ? piece.head : raw, off };
  }
  return best?.number ?? raw;
}
for (const f of files) {
  for (const line of readFileSync(join(ARCHIVE, f), 'utf8').split('\n')) {
    if (!line) continue;
    const snap = JSON.parse(line) as { ts: number; v: [string, string, number, number, number | null][] };
    snapshotTimes.push(snap.ts);
    snapshotQuality.push({ ts: snap.ts, vehicles: snap.v.length, newest: snap.v.reduce((m, v) => Math.max(m, v[4] ?? 0), 0) });
    for (const [id, rawTrip, lat, lon, t] of snap.v) {
      // CIV-5412: reports on a later piece of a split run belong to the run's first piece (gtfs.ts joins the pieces).
      const k = `${id}|${runTripNumber(rawTrip, t ?? snap.ts)}`;
      const l = runs.get(k) ?? [];
      l.push({ t: t ?? snap.ts, lat, lon });
      runs.set(k, l);
    }
  }
}
snapshotTimes.sort((a, b) => a - b);
/**
 * Snapshots the archive holds, with data, across EVERY route file: the feed's own snapshot times. A route file written
 * by the older fetcher has an empty line for each snapshot the route had no vehicles in; one written by `--routes all`
 * leaves them out. So a route's own lines say when it had vehicles, not when the feed was recorded, and a quiet
 * spell (overnight, or a late start) must not read as an outage: gaps are looked for in the feed's times.
 * With one route in the folder these are that route's own times.
 */
const feedTimes = new Set<number>();
for (const f of readdirSync(ARCHIVE).filter(x => x.endsWith('.jsonl') && !x.startsWith('.'))) {
  for (const line of readFileSync(join(ARCHIVE, f), 'utf8').split('\n')) {
    if (!line) continue;
    const m = /^\{"ts":(\d+),"v":(\[\]|\[)/.exec(line);
    const snap = m ? null : (JSON.parse(line) as { ts: number; v: unknown[] });
    const ts = m ? Number(m[1]) : snap!.ts, hasData = m ? m[2] !== '[]' : snap!.v.length > 0;
    if (hasData) feedTimes.add(ts);
  }
}
export const feedSorted = [...feedTimes].sort((a, b) => a - b);
export const outages = feedGaps(feedSorted);

// Local dates fully inside the archive and the GTFS calendar.
export const firstLocal = local(snapshotTimes[0] + 3 * 3600).date; // skip the partial first local day
export const lastLocal = local(snapshotTimes[snapshotTimes.length - 1]).date;
const dateOk = new Map<string, string | null>();
export function scheduleKeyForDate(date: string): string | null {
  if (!dateOk.has(date)) {
    const services = date >= firstLocal && date <= lastLocal ? activeServices(date) : null;
    dateOk.set(date, services && services.length ? scheduleKey(services) : null);
  }
  return dateOk.get(date)!;
}

/**
 * #1858: a run's service date comes from its own trip, not the clock alone. A trip timetabled before the service-day
 * end (the TTC's first 501/504 cars at 03:51) belongs to the day it starts, so a car out before the day's end on it was put on
 * the previous day and read 24 h late. Of the clock's local date and the day before, take the one that puts the trip's
 * scheduled start nearest the run's first report.
 */
function runServiceDate(t: number, tripId: string): string {
  const startSec = timesByTrip.get(tripId)?.[0]?.dep;
  if (startSec == null) return serviceDateOf(t);
  const today = local(t).date;
  const off = (d: string) => Math.abs(serviceDayStart(d) + startSec - t);
  return off(today) <= off(prevDate(today)) ? today : prevDate(today);
}

/**
 * The trip a run is on, and its service date. Transit-Atlas/Atlas-Internal#2275: its number is looked up in the timetable of the day the trip starts, as
 * runServiceDate says, not of the clock's day: a bus out before the service day's end on the first morning of a new timetable
 * (Halifax, 2026-11-30: 120 runs) is on a trip only the new one has. With the number in both, the start nearest its first report wins.
 * CIV-7398: a trip counts only on a day its own timetable covers. A number only the other day's timetable has is no trip of this one's.
 */
function tripOfRun(t: number, raw: string): { tripId: string; date: string } {
  const clock = serviceDateOf(t), today = local(t).date;
  const idOn = (date: string) => prefixedId(FEEDS, feedForDate(FEEDS, date), raw);
  // The day before's, even after 6 AM: a run timed 29:56 on the old timetable's last night can be first seen then.
  const next = idOn(today), lastNight = idOn(prevDate(today)), rows = timesByTrip.get(lastNight);
  const own = clock === today && (!rows || lastNightOver(t, offTrip(t, prevDate(today), rows[0].dep, rows[rows.length - 1].arr))) ? next : lastNight;
  const known = (id: string) => tripById.has(id) || excludedTripIds.has(id);
  const startOf = (id: string) => timesByTrip.get(id)?.[0]?.dep;
  const dateOf = (id: string, day: string) => (startOf(id) == null ? day : runServiceDate(t, id));
  const ownDate = dateOf(own, clock), nextDate = dateOf(next, today);
  if (next === own) return { tripId: own, date: idOn(ownDate) === own ? ownDate : clock };
  const ownFits = known(own) && idOn(ownDate) === own, nextFits = known(next) && idOn(nextDate) === next;
  if (ownFits && nextFits) {
    const off = (id: string, d: string) => { const start = startOf(id); return start == null ? Infinity : Math.abs(serviceDayStart(d) + start - t); };
    return off(next, nextDate) < off(own, ownDate) ? { tripId: next, date: nextDate } : { tripId: own, date: ownDate };
  }
  if (ownFits) return { tripId: own, date: ownDate };
  if (nextFits) return { tripId: next, date: nextDate };
  // Neither day has this trip. The number is given as the timetable without it knows it, so the run is on no timetable trip.
  if (known(own) && !known(next)) return { tripId: next, date: ownDate };
  if (known(next) && !known(own)) return { tripId: own, date: nextDate };
  return known(next) || clock === today ? { tripId: next, date: today } : { tripId: own, date: clock };
}

export let runsTotal = 0, runsMatched = 0, runsUnmatched = 0, runsExcluded = 0;
export const observations: SegmentObservation[] = [];
// Passages by stop+direction, for headways.
export const passagesAt = new Map<string, { tripId: string; t: number; date: string }[]>();
export const holds: (HoldEvent & { directionId: number })[] = [];
export const runDelays: RunDelays[] = [];
export let delaysExcluded = 0;
/** Runs (a vehicle on a trip number) the analysis does not use, with why, and the ones it does, by service date. */
export const leftOutRuns: { date: string; reason: 'excluded' | 'no_timetable_trip' }[] = [];
export const keptRuns: string[] = [];
/** Every run's service date, to check that the timetable feeds cover the window. */
export const allRunDates = new Set<string>();
/** End-to-end trip time per run: first-stop departure to last-stop arrival, against the timetable's. */
export const runTimes: { date: string; directionId: number; startHour: number; schedSec: number; actualSec: number; tripId: string; patternId: string }[] = [];
/** Per run: when it left each stop (25 m past) and reached each stop, where it stood still at one, and the timetable's times there, for run time over the main stretch. */
export const stretchRuns: { date: string; directionId: number; patternId: string; dep: Map<string, number>; arr: Map<string, number>; standing: HoldEvent[]; sched: Map<string, { dep: number; arr: number }>; base: number }[] = [];
/** One entry per scheduled trip: did a vehicle run it, was it not seen, or can't we tell (data gap)? */
export const tripOutcomes: { date: string; directionId: number; /** Local hour the trip is scheduled to start (its time of day, CIV-1459). */ startHour: number; outcome: 'seen' | 'not_seen' | 'unknown' }[] = [];
let runsWithDelays = 0;
export const swapLog: { date: string; outcome: SwapOutcome }[] = [];
export const shortTurnEvents: { stopId: string; directionId: number; date: string }[] = [];
// Per vehicle: its runs in time order (for turn-backs); per trip: when it was seen.
export const speedStretchesByPattern = new Map<string, SpeedStretch[]>();
export const speedRuns: SpeedTraversal[] = [];
// CIV-4173: the agency's traffic signals for the red-light tag (none: no tags).
const SIGNALS = loadTrafficSignals(AGENCY);
export const vehicleRuns = new Map<string, { tripId: string; first: PositionSample; last: PositionSample; samples: PositionSample[] }[]>();
export const tripPings = new Map<string, TripPing[]>(); // per trip number: reports, with position along its route
export const unlistedRuns: [number, number][] = [];
/** CIV-5823: the same runs by service date, with their vehicle and the feed's own trip number, for the lasting trip record (output only). */
export const unmatchedRuns: { date: string; tripId: string; vehicleId: string; firstT: number; lastT: number }[] = []; // when cars on trip numbers missing from the timetable were running
export const tripOffRoute = new Map<string, [number, number, number][]>(); // [start, end, pings]
// Carhouses (the TTC's streetcar carhouses; none for other agencies): cars entering or leaving service stand still nearby.
const CARHOUSES = LIVE.carhouses;
export const nearCarhouse = (lat: number, lon: number) => CARHOUSES.some(([a, b]) => haversineM(lat, lon, a, b) <= 400);
// Places where off-shape positions are terminal-loop or yard geometry, not diversions (carhouses, the TTC's Dufferin Gate loop).
const NOT_DIVERSIONS = LIVE.notDiversions;
const notDiversion = (lat: number, lon: number) => NOT_DIVERSIONS.some(([a, b]) => haversineM(lat, lon, a, b) <= 400);
// CIV-5312 (CIV-5409): far-off runs that fit another service day's trip, kept as late until the date is judged after the
// loop; what each one added, so a date judged to have run another day's timetable can take it back out.
const otherDayRuns = new Map<string, { log: { outcome: SwapOutcome }; added: Set<object>; undo: (() => void)[] }[]>();
const delayRunsByDate = new Map<string, number>();
// CIV-5435 (accuracy first): which vehicles reported each trip on each service date, so a run far off its own trip is
// reassigned only to a trip no other vehicle ran that day. TTC 47: 600 of 601 "swaps" fit a trip 15-60 min later in
// another block that its own bus ran; those were late buses on their own trips, not swapped trip numbers.
const vehiclesOnTrip = new Map<string, Set<string>>();
for (const [key, samples] of runs) {
  const [vehicle, raw] = key.split('|');
  if (!samples.length) continue;
  const first = samples.reduce((a, b) => (b.t < a.t ? b : a));
  const { tripId, date } = tripOfRun(first.t, raw);
  const k = `${date}|${tripId}`;
  (vehiclesOnTrip.get(k) ?? vehiclesOnTrip.set(k, new Set()).get(k)!).add(vehicle);
}
/** CIV-7398: per service date, the trips measured on that day's own timetable (its trip, its line and its stops), and on another one. */
const measuredOn = new Map<string, { own: number; other: number }>();
const ranByAnother = (date: string, tripId: string, vehicle: string) => [...(vehiclesOnTrip.get(`${date}|${tripId}`) ?? [])].some(v => v !== vehicle);
for (const [key, samples] of runs) {
  const rawTripId = key.split('|')[1];
  samples.sort((a, b) => a.t - b.t);
  const dedup = samples.filter((s, i) => i === 0 || s.t !== samples[i - 1].t);
  let start = 0;
  for (let i = 1; i <= dedup.length; i++) {
    if (i < dedup.length && dedup[i].t - dedup[i - 1].t <= 600) continue;
    const run = dedup.slice(start, i);
    start = i;
    runsTotal++;
    // The position feed's trip number belongs to the timetable in force on the run's service date.
    const { tripId, date: runDate } = tripOfRun(run[0].t, rawTripId);
    allRunDates.add(runDate);
    if (excludedTripIds.has(tripId)) leftOutRuns.push({ date: runDate, reason: 'excluded' });
    else if (!tripById.has(tripId)) leftOutRuns.push({ date: runDate, reason: 'no_timetable_trip' });
    else keptRuns.push(runDate);
    // Any ping (even a single one) counts as the trip being seen.
    const vehicleId = key.split('|')[0];
    const vr = vehicleRuns.get(vehicleId) ?? [];
    vr.push({ tripId, first: run[0], last: run[run.length - 1], samples: run });
    vehicleRuns.set(vehicleId, vr);
    const trip = tripById.get(tripId);
    // #1859: runs of trips left out on purpose (e.g. --exclude-headsign replacement buses) are counted apart from runs with no timetable trip.
    if (!trip) { if (excludedTripIds.has(tripId)) runsExcluded++; else runsUnmatched++; unlistedRuns.push([run[0].t, run[run.length - 1].t]); if (!excludedTripIds.has(tripId)) unmatchedRuns.push({ date: runDate, tripId: rawTripId, vehicleId, firstT: run[0].t, lastT: run[run.length - 1].t }); continue; }
    const pattern = ownPatternOf(trip);
    const projected = pattern ? projectRun(run, pattern) : [];
    const tp = tripPings.get(tripId) ?? [];
    run.forEach((smp, idx) => {
      const pr = projected[idx];
      tp.push({ t: smp.t, along: pr && pr.perpM <= SEGMENT_DEFAULTS.maxPerpM ? pr.along : null });
    });
    tripPings.set(tripId, tp);
    if (!pattern || run.length < 2) continue;
    runsMatched++;
    if (FEEDS.length > 1) {
      const day = measuredOn.get(runDate) ?? measuredOn.set(runDate, { own: 0, other: 0 }).get(runDate)!, own = feedForDate(FEEDS, runDate)?.key;
      if (trip._feed === own && drawnBy.get(pattern) === own) day.own++; else day.other++;
    }
    // Off-route stretches (detours), for labelling untimed stops.
    const off = tripOffRoute.get(tripId) ?? [];
    // Consecutive off-shape pings only (no merging strays minutes apart), and not
    // within 300 m of either end, where terminal loops don't follow the drawn shape.
    let prevOff = false;
    for (const [idx, p] of projected.entries()) {
      const isOff = p.perpM > SEGMENT_DEFAULTS.maxPerpM && p.along > 300 && p.along < pattern.shape.total - 300
        && !notDiversion(run[idx].lat, run[idx].lon);
      if (isOff) {
        const lastOff = off[off.length - 1];
        if (prevOff && lastOff) { lastOff[1] = p.t; lastOff[2]++; } else off.push([p.t, p.t, 1]);
      }
      prevOff = isOff;
    }
    tripOffRoute.set(tripId, off);
    const times = timesByTrip.get(tripId) ?? [];
    const stopTimes = runStopTimes(projected, pattern);
    const standing = stopTimes.stands;
    for (const h of standing) {
      if (!times.length) continue;
      const stop = stopsById.get(h.stopId);
      const base = serviceDayStart(runDate);
      const st = times.find(x => x.stopId === h.stopId);
      const excess = standingStillExcess({
        start: h.start, end: h.end, runFirst: run[0].t, runLast: run[run.length - 1].t,
        stopIndex: pattern.stops.findIndex(x => x.stopId === h.stopId), patternStops: pattern.stops.length,
        nearCarhouse: !!stop && nearCarhouse(Number(stop.stop_lat), Number(stop.stop_lon)),
        scheduledStart: base + times[0].dep, scheduledEnd: base + times[times.length - 1].arr,
        scheduledDwellSec: st ? st.dep - st.arr : 0,
      });
      if (excess != null) holds.push({ ...h, end: h.start + excess, directionId: pattern.directionId });
    }
    const legs = stopTimes.arrivals;
    if (SPEED_OUT || SPEED_SUMMARY_OUT || STUCK_SPOTS_OUT) {
      let stretches = speedStretchesByPattern.get(pattern.id);
      // By the pattern's one line, so every day's traversals are of the same stretches.
      if (!stretches) { stretches = speedStretches(patternFor(trip.shape_id) ?? pattern, DEPARTURE_OFFSET_M); speedStretchesByPattern.set(pattern.id, stretches); }
      // CIV-4657: the stops this trip's timetable holds it at (arrival before departure).
      const heldAt = new Set(times.filter(x => x.dep > x.arr).map(x => x.stopId));
      speedRuns.push(...speedTraversals(projected, pattern, stretches, runDate, DEPARTURE_OFFSET_M, undefined, SIGNALS, heldAt));
    }
    // v3: delay at each stop = when the car LEFT it (25 m past) minus the timetable's departure for this trip there.
    // Terminal "passes" are layover arrivals, so the arrival moment would fake early cars.
    const deps = stopTimes.departures.flat();
    const firstDeparture = deps[0];
    if (firstDeparture && times.length) {
      const svcDate = runDate;
      const base = serviceDayStart(svcDate);
      const observed = firstDepartures(deps);
      // CIV-2033: the same delay-at-a-stop the Live vehicle card uses (shared/stopDelay.ts).
      const delaysFor = (tid: string) => stopDepartureDelays(observed, timesByTrip.get(tid) ?? [], base);
      let assigned = tripId;
      let otherDayRun: { log: { outcome: SwapOutcome }; added: Set<object>; undo: (() => void)[] } | null = null;
      let rows = delaysFor(tripId);
      const startedPartway = rows.length > 0 && !rows.some(r => r.tripStart);
      const med = median(rows.map(r => r.delaySec));
      if (rows.length >= 5 && med != null && Math.abs(med) >= SWAP_OFF_SEC) {
        // 15+ min off its own trip: is it really another scheduled trip on the same pattern (a swapped trip number)?
        const services = activeServices(svcDate) ?? [];
        let best: { id: string; share: number } | null = null;
        // #1789: a run that started partway may be running another pattern in the same direction (a short turn), so it
        // is matched against every trip in its direction, not only those on its own shape.
        for (const c of trips) {
          if (c.trip_id === tripId || !services.includes(c.service_id)) continue;
          // CIV-5435: a trip its own vehicle ran that day is not the one this bus is on; this bus is late on its own.
          if (ranByAnother(svcDate, c.trip_id, vehicleId)) continue;
          if (startedPartway ? c.direction_id !== trip.direction_id : c.shape_id !== trip.shape_id) continue;
          const cr = delaysFor(c.trip_id);
          if (cr.length < 5) continue;
          const share = cr.filter(r => Math.abs(r.delaySec) <= SWAP_FIT_SEC).length / cr.length;
          if (share >= SWAP_FIT_SHARE && (!best || share > best.share)) best = { id: c.trip_id, share };
        }
        if (best) { assigned = best.id; rows = delaysFor(best.id); swapLog.push({ date: svcDate, outcome: 'reassigned' }); }
        else {
          // CIV-5312 (accuracy first): a run that fits no other trip ran its own trip far off the timetable (DRT 920/921's
          // very late buses): it stays on it, late or early. CIV-5409: one that fits a trip of another service day stays too,
          // unless most of the date's runs do (judged after the loop): a late bus fits a weekend trip by chance.
          const otherDayFit = trips.some(c => {
            if (c.trip_id === tripId || services.includes(c.service_id)) return false;
            if (startedPartway ? c.direction_id !== trip.direction_id : c.shape_id !== trip.shape_id) return false;
            const cr = delaysFor(c.trip_id);
            return cr.length >= 5 && cr.filter(r => Math.abs(r.delaySec) <= SWAP_FIT_SEC).length / cr.length >= SWAP_FIT_SHARE;
          });
          const log = { date: svcDate, outcome: 'far_off' as SwapOutcome };
          swapLog.push(log);
          if (otherDayFit) {
            otherDayRun = { log, added: new Set(), undo: [] };
            (otherDayRuns.get(svcDate) ?? otherDayRuns.set(svcDate, []).get(svcDate)!).push(otherDayRun);
          }
        }
      }
      runsWithDelays++;
      if (rows.length) delayRunsByDate.set(svcDate, (delayRunsByDate.get(svcDate) ?? 0) + 1);
      // #1789 (CIV-2907): a run seen first partway along its trip (a short turn re-entering service, or no position at the
      // terminal) has no departure from the end of the line. Ryan: "if it doesn't stop at all stops and we mark it as missing
      // or not on time when it actually is but ran a different service pattern ... that is an issue on our end". It is rated
      // at the first stop it served, against the timetable of the trip it was matched to.
      if (rows.length && startedPartway) {
        const c = partwayByDate.get(svcDate) ?? { runs: 0, far: 0, rematched: 0 };
        c.runs++;
        if (assigned !== tripId) c.rematched++;
        const first = rows.reduce((a, b) => (b.p.t < a.p.t ? b : a));
        const tt = timesByTrip.get(assigned) ?? [];
        const far = tt.findIndex(st => st.stopId === first.p.stopId) >= 3;
        if (far) c.far++;
        partwayByDate.set(svcDate, c);
        otherDayRun?.undo.push(() => { c.runs--; if (far) c.far--; });
        // Matched to a trip that starts where it was first seen: that stop is already its trip start.
        if (!rows.some(r => r.tripStart)) first.tripStart = true;
      }
      if (rows.length) {
        const tt = timesByTrip.get(assigned) ?? [];
        const firstSt = pattern.stops[0], lastSt = pattern.stops[pattern.stops.length - 1];
        const dep0 = stopTimes.at(firstSt?.stopId).leave;
        const arrN = stopTimes.at(lastSt?.stopId).arrive;
        if (dep0 != null && arrN != null && tt.length > 1 && tt[0].stopId === firstSt.stopId && tt[tt.length - 1].stopId === lastSt.stopId) {
          const schedSec = tt[tt.length - 1].arr - tt[0].dep;
          const actualSec = arrivedAt(standing, lastSt.stopId, dep0, arrN) - dep0;
          if (schedSec > 0 && actualSec > 0 && Math.abs(actualSec - schedSec) <= 3600) { const rt = { date: svcDate, directionId: pattern.directionId, startHour: Math.floor(tt[0].dep / 3600), schedSec, actualSec, tripId: assigned, patternId: pattern.id }; runTimes.push(rt); otherDayRun?.added.add(rt); }
        }
        const dep = new Map<string, number>(), arr = new Map<string, number>(), sched = new Map<string, { dep: number; arr: number }>();
        for (const p of observed) dep.set(p.stopId, p.t);
        for (const p of legs.flat()) if (!arr.has(p.stopId)) arr.set(p.stopId, p.t);
        for (const st of tt) if (!sched.has(st.stopId)) sched.set(st.stopId, { dep: st.dep, arr: st.arr });
        const sr = { date: svcDate, directionId: pattern.directionId, patternId: pattern.id, dep, arr, standing, sched, base };
        stretchRuns.push(sr);
        otherDayRun?.added.add(sr);
      }
      const stopsOut: RunStopDelay[] = [];
      for (const r of rows) {
        if (Math.abs(r.delaySec) > MAX_DELAY_SEC) { delaysExcluded++; continue; }
        const row: RunStopDelay = { stopId: r.p.stopId, t: r.p.t, hour: hourOf(dueAt(r.p.t, r.delaySec)), delaySec: r.delaySec, timepoint: r.timepoint, tripStart: r.tripStart };
        if (startedPartway && r.tripStart && r.p.stopId !== (timesByTrip.get(assigned) ?? [])[0]?.stopId) partwayStarts.add(row);
        stopsOut.push(row);
      }
      if (stopsOut.length) {
        const rd: RunDelays = { date: svcDate, directionId: pattern.directionId, tripId: assigned, vehicleId, stops: stopsOut };
        runDelays.push(rd);
        otherDayRun?.added.add(rd);
        otherDayRun?.undo.push(() => { for (const x of stopsOut) partwayStarts.delete(x); });
      }
    }
    for (const o of segmentObservations(legs, pattern, '')) observations.push({ ...o, date: serviceDateOf(o.departT) });
    for (const leg of legs) for (const p of leg) {
      const k = `${p.stopId}|${pattern.directionId}`;
      const l = passagesAt.get(k) ?? [];
      l.push({ tripId, t: p.t, date: runDate });
      passagesAt.set(k, l);
    }
  }
}
if (measuredOn.size) {
  const days = [...measuredOn].sort(([a], [b]) => (a < b ? -1 : 1));
  console.log(`timetables: ${days.map(([date, n]) => `${date} on the one from ${feedForDate(FEEDS, date)?.start ?? 'none'} (${n.own} trips)`).join(', ')}`);
  const wrong = days.filter(([, n]) => n.other > 0);
  if (wrong.length) throw new Error(`Measured on another day's timetable (CIV-7398): ${wrong.map(([date, n]) => `${date} ${n.other} of ${n.own + n.other} trips`).join(', ')}`);
}

// CIV-5312 (CIV-5409): a date where most runs fit another service day's trip ran another day's timetable: those runs are
// left out as a timetable mismatch (neither late nor a swap). On any other date they stay on their own trip as late.
{
  const drop = new Set<object>();
  for (const [date, list] of otherDayRuns) {
    if (list.length < OTHER_DAY_DATE_SHARE * (delayRunsByDate.get(date) ?? 0)) continue;
    for (const r of list) { r.log.outcome = 'other_day'; for (const x of r.added) drop.add(x); for (const u of r.undo) u(); }
  }
  if (drop.size) for (const a of [runTimes, stretchRuns, runDelays] as object[][]) {
    const kept = a.filter(x => !drop.has(x));
    a.length = 0;
    a.push(...kept);
  }
}

// #1789: one trip start per trip per day. A piece of a trip seen again after a break, or a second car on the same trip
// number, is not a run of its own: its partway start is dropped when that trip already has a start, or an earlier one.
{
  const byTrip = new Map<string, RunStopDelay[]>();
  for (const r of runDelays) for (const x of r.stops) if (x.tripStart) {
    const k = `${r.date}|${r.tripId}`;
    (byTrip.get(k) ?? byTrip.set(k, []).get(k)!).push(x);
  }
  for (const starts of byTrip.values()) {
    if (starts.length < 2) continue;
    const own = starts.filter(x => !partwayStarts.has(x));
    const keep = own.length ? null : starts.reduce((a, b) => (b.t < a.t ? b : a));
    for (const x of starts) if (partwayStarts.has(x) && x !== keep) { x.tripStart = false; partwayDuplicates++; }
  }
}
