// Part of scripts/live/live-segment-delay.ts (CIV-4098): v2. Runs when the entry imports it; code moved verbatim.
import { haversineM, projectOntoShape } from '../../../shared/shapeProjection.js';
import { SEGMENT_DEFAULTS, bandForHour, classifyTripStops, isTurnBack, median, segmentKey, type TripStopStatus, type TimeBand } from '../../../shared/segmentDelay.js';
import { routeEmptyMinutes, MIN_SCHEDULED_TRIPS } from '../../../shared/feedOutages.js';
import { stationOrLoop } from '../../../shared/mainStretch.js';
import { LIVE_SHORT_TRIP_MAX_STOPS, LIVE_SHORT_TRIP_MIN_SEC } from '../../../shared/rules/live.js';
import { LIVE, hourOf, serviceDayStart, serviceDateOf } from './setup.js';
import { tripOutcomeOf } from '../../../shared/routeMetrics.js';
import { activeServices, ownPatternOf, patterns, stopsById, ownStopsOf, timesByTrip, tripById, trips, tripsPerShape } from './gtfs.js';
import { feedSorted, holds, nearCarhouse, outages, passagesAt, scheduleKeyForDate, shortTurnEvents, snapshotQuality, snapshotTimes, tripOffRoute, tripOutcomes, tripPings, unlistedRuns, vehicleRuns } from './runs.js';
import { dates, nextStop, segGeom, terminalStops } from './headways.js';

// --- v2: missed trips, short turns, holds (not on the card yet) ---
for (const l of vehicleRuns.values()) l.sort((a, b) => a.first.t - b.first.t);

// Feed health per minute: an outage (no snapshot), an empty or stale snapshot, or
// far fewer vehicles than the timetable has in service all count as degraded.
const scheduledInService = new Map<number, number>();
const tripInstanceList: { svcDate: string; trip: typeof trips[number]; base: number }[] = [];
for (const svcDate of dates) {
  const services = activeServices(svcDate)!;
  const base = serviceDayStart(svcDate);
  for (const trip of trips) {
    if (!services.includes(trip.service_id)) continue;
    const times = timesByTrip.get(trip.trip_id) ?? [];
    if (times.length < 2) continue;
    tripInstanceList.push({ svcDate, trip, base });
    for (let m = Math.floor((base + times[0].dep) / 60); m <= Math.floor((base + times[times.length - 1].arr) / 60); m++) {
      scheduledInService.set(m, (scheduledInService.get(m) ?? 0) + 1);
    }
  }
}
const degradedMinutes = new Set<number>();
export let degradedEmpty = 0, degradedStale = 0, degradedThin = 0;
// Route-only outage: the feed has snapshots (any route's) but none of this route's vehicles while it is scheduled.
// Built from times only, so an empty line (older fetcher) and an absent line (`--routes all`) read the same.
const routeSnaps = snapshotQuality.filter(q => q.vehicles > 0).sort((a, b) => a.ts - b.ts);
const routeEmpty = routeEmptyMinutes(feedSorted, routeSnaps.map(q => q.ts), m => scheduledInService.get(m) ?? 0);
degradedEmpty = routeEmpty.snapshots;
for (const m of routeEmpty.minutes) degradedMinutes.add(m);
routeSnaps.forEach((q, i) => {
  const m = Math.floor(q.ts / 60);
  const expected = scheduledInService.get(m) ?? 0;
  const prev = routeSnaps[i - 1];
  if (q.vehicles > 0 && (q.newest < q.ts - 300 || (prev && prev.newest === q.newest && q.ts - prev.ts >= 50))) { degradedStale++; degradedMinutes.add(m); }
  else if (expected >= MIN_SCHEDULED_TRIPS && q.vehicles < 0.5 * expected) { degradedThin++; degradedMinutes.add(m); }
});
const firstSnap = snapshotTimes[0], lastSnap = snapshotTimes[snapshotTimes.length - 1];
export const feedDown = (t: number) => {
  if (t - 120 < firstSnap || t + 120 > lastSnap) return true;
  if (outages.some(([x, y]) => x < t + 120 && y > t - 120)) return true;
  for (let m = Math.floor((t - 120) / 60); m <= Math.floor((t + 120) / 60); m++) if (degradedMinutes.has(m)) return true;
  return false;
};

const passByTrip = new Map<string, number[]>(); // `${tripId}|${stopId}` -> pass times
for (const [k, list] of passagesAt) {
  const stopId = k.split('|')[0];
  for (const p of list) {
    const kk = `${p.tripId}|${stopId}`;
    const l = passByTrip.get(kk) ?? [];
    l.push(p.t);
    passByTrip.set(kk, l);
  }
}
type Counts = Record<TripStopStatus, number> & { days: Set<string> };
const newCounts = (): Counts => ({ ran: 0, timing_gap: 0, quiet_spell: 0, off_route: 0, not_seen: 0, unlisted_cover: 0, started_other_trip: 0, joined_late: 0, stopped_reporting: 0, feed_gap: 0, days: new Set() });
const statusByStop = new Map<string, Map<TimeBand | 'all', Counts>>();
const shortTurnsAt = new Map<string, Map<TimeBand | 'all', { n: number; days: Set<string> }>>();
let firstStopJoinedLate = 0;
export let tripsShortExcluded = 0, tripsUnlistedCover = 0;
export let tripInstances = 0, tripsNotSeen = 0, tripsShortTurned = 0, tripsFeedGap = 0;
for (const { svcDate, trip, base } of tripInstanceList) {
  const times = timesByTrip.get(trip.trip_id)!;
  const stopIds = times.map(x => x.stopId);
  const scheduledT = times.map(x => base + x.dep);
  const start = scheduledT[0], end = scheduledT[scheduledT.length - 1];
  if (end + 3600 > lastSnap) continue; // not finished yet
  // Short pieces (LIVE_SHORT_TRIP_MAX_STOPS stops or fewer, or under LIVE_SHORT_TRIP_MIN_SEC) are left out: too short to judge.
  if (stopIds.length <= LIVE_SHORT_TRIP_MAX_STOPS || end - start < LIVE_SHORT_TRIP_MIN_SEC) { tripsShortExcluded++; continue; }
  tripInstances++;
  const lo = start - 1800, hi = end + 3600;
  const pings = (tripPings.get(trip.trip_id) ?? []).filter(p => p.t >= lo && p.t <= hi);
  const firstPing = pings.length ? Math.min(...pings.map(p => p.t)) : null;
  const passT = new Map<string, number>();
  for (const st of stopIds) {
    const t = (passByTrip.get(`${trip.trip_id}|${st}`) ?? []).find(x => x >= lo && x <= hi);
    if (t != null) passT.set(st, t);
  }
  const pattern = ownPatternOf(trip);
  const ownStops = ownStopsOf(trip);
  const stopAlong = stopIds.map(st => {
    const stop = ownStops.get(st);
    return pattern && stop ? projectOntoShape(pattern.shape, Number(stop.stop_lat), Number(stop.stop_lon))?.along ?? 0 : 0;
  });
  // Every piece of this trip, on every car that reported it.
  const pieces = [...vehicleRuns.entries()].flatMap(([vehicle, vr]) => vr
    .map((r, i) => ({ vehicle, r, next: vr[i + 1], prev: vr[i - 1] }))
    .filter(x => x.r.tripId === trip.trip_id && x.r.last.t >= lo && x.r.first.t <= hi));
  const overlappingCars = pieces.some(x => pieces.some(y => y.vehicle !== x.vehicle && y.r.first.t < x.r.last.t && x.r.first.t < y.r.last.t));
  const offRoute = (tripOffRoute.get(trip.trip_id) ?? []).filter(([a, b, n]) => b >= lo && a <= hi && n >= 2).map(([a, b]) => [a, b] as [number, number]);
  // Turn-back: well short of the route end, the same car starts a trip in the
  // opposite direction within 20 min and 500 m, and actually heads back.
  let startedOtherTripAfterIndex: number | null = null;
  const lastIdx = Math.max(-1, ...stopIds.map((st, i) => (passT.has(st) ? i : -1)));
  if (lastIdx >= 0 && pattern && pieces.length) {
    const final = pieces.reduce((m, x) => (x.r.last.t > m.r.last.t ? x : m));
    const { r, next } = final;
    const nextDir = next ? tripById.get(next.tripId)?.direction_id : undefined;
    const lastProj = projectOntoShape(pattern.shape, r.last.lat, r.last.lon);
    if (process.env.DEBUG_TRIPS?.split(',').includes(`${trip.trip_id}@${svcDate}`)) {
      console.log('  tb-in', 'next', next?.tripId, 'nextDir', nextDir, 'dir', trip.direction_id, 'perp', lastProj?.perpDistM?.toFixed(0), 'carhouse', nearCarhouse(r.last.lat, r.last.lon),
        'gap', next ? next.first.t - r.last.t : null, 'dist', next ? haversineM(r.last.lat, r.last.lon, next.first.lat, next.first.lon).toFixed(0) : null,
        'fromEnd', lastProj ? (pattern.shape.total - lastProj.along).toFixed(0) : null, 'nextSamples', next?.samples.slice(0, 5).map(x => projectOntoShape(pattern.shape, x.lat, x.lon)).map(x => `${x?.along.toFixed(0)}/${x?.perpDistM.toFixed(0)}`).join(' '), 'lastAlong', lastProj?.along.toFixed(0));
    }
    // By a carhouse, a car pulling in and a car turning back look alike unless it
    // heads out again within 5 minutes.
    const nextGap = next ? next.first.t - r.last.t : Infinity;
    if (next && nextDir != null && lastProj && lastProj.perpDistM <= SEGMENT_DEFAULTS.maxPerpM && !feedDown(r.last.t)
      && (!nearCarhouse(r.last.lat, r.last.lon) || nextGap <= 300)) {
      // Actual reversal: the next trip moves forward along *its own* (opposite) route.
      const nextTrip = tripById.get(next.tripId);
      const nextPattern = nextTrip ? ownPatternOf(nextTrip) : null;
      // (within its first 15 minutes: it may lay over first)
      const nextAlongs = nextPattern ? next.samples.filter(x => x.t <= next.first.t + 900)
        .map(x => projectOntoShape(nextPattern.shape, x.lat, x.lon))
        .filter(x => x && x.perpDistM <= SEGMENT_DEFAULTS.maxPerpM)
        .map(x => x!.along) : [];
      if (isTurnBack({
        metresFromRouteEnd: Math.min(pattern.shape.total - lastProj.along, stopAlong[stopAlong.length - 1] - stopAlong[lastIdx]),
        nextTripSameDirection: nextDir === trip.direction_id,
        gapSec: next.first.t - r.last.t,
        distanceM: haversineM(r.last.lat, r.last.lon, next.first.lat, next.first.lon),
        reversedM: nextAlongs.length ? Math.max(...nextAlongs) - nextAlongs[0] : 0,
        overlappingCars,
        offRouteBeforeEnd: offRoute.some(([, b]) => b >= r.last.t - 600),
      })) startedOtherTripAfterIndex = lastIdx;
    }
  }
  // The car that first reported this trip had just finished another trip right by
  // this trip's first stop (within 400 m and 10 min): it started at the start.
  let startedAtFirstStop = false;
  if (pieces.length) {
    const firstPiece = pieces.reduce((m, x) => (x.r.first.t < m.r.first.t ? x : m));
    const prev = firstPiece.prev;
    const firstStop = stopsById.get(stopIds[0]);
    if (prev && prev.tripId !== trip.trip_id && firstPiece.r.first.t - prev.last.t <= 600 && firstStop
      && haversineM(prev.last.lat, prev.last.lon, Number(firstStop.stop_lat), Number(firstStop.stop_lon)) <= 400) startedAtFirstStop = true;
  }
  const unlistedCover = unlistedRuns.some(([a, b]) => a <= end && b >= start);
  const statuses = classifyTripStops({
    stopIds, stopAlong, scheduledT, passT, pings, offRoute, startedAtFirstStop, unlistedCover, startedOtherTripAfterIndex, feedDown,
  });
  if (process.env.DEBUG_TRIPS?.split(',').includes(`${trip.trip_id}@${svcDate}`)) {
    const tally: Record<string, number> = {};
    statuses.forEach(st => { tally[st] = (tally[st] ?? 0) + 1; });
    console.log('debug', trip.trip_id, svcDate, JSON.stringify(tally), 'first status', statuses[0], 'turn-back', startedOtherTripAfterIndex);
    console.log('  pings', firstPing, pings.length, 'sched', start, end, 'passT', JSON.stringify([...passT]));
  }
  if (process.env.DEBUG_FIRST && statuses[0] === 'joined_late') {
    firstStopJoinedLate++;
    if (firstStopJoinedLate <= 6) {
      const fp = pieces.length ? pieces.reduce((m, x) => (x.r.first.t < m.r.first.t ? x : m)) : null;
      console.log('  JL', trip.trip_id, svcDate, 'firstPing-start', (firstPing ?? 0) - start, 'prev', fp?.prev ? `${fp.prev.tripId} ended ${fp.r.first.t - fp.prev.last.t}s before` : 'none', 'pieces', pieces.length, 'startedAtFirstStop', startedAtFirstStop);
    }
  }
  if (statuses.every(st => st === 'not_seen')) tripsNotSeen++;
  tripOutcomes.push({
    date: svcDate, directionId: Number(trip.direction_id), startHour: hourOf(scheduledT[0]),
    // CIV-4235: with the agency's liveDeliveredNeedsTimedStop setting (TTC), a trip counts as run only after a timed stop.
    outcome: tripOutcomeOf(statuses, { needsTimedStop: LIVE.deliveredNeedsTimedStop }),
  });
  if (statuses.every(st => st === 'unlisted_cover')) tripsUnlistedCover++;
  if (firstPing == null && statuses.every(st => st === 'feed_gap')) tripsFeedGap++;
  if (startedOtherTripAfterIndex != null) {
    tripsShortTurned++;
    shortTurnEvents.push({ stopId: stopIds[startedOtherTripAfterIndex], directionId: Number(trip.direction_id), date: svcDate });
    if (process.env.DEBUG_FIRST) console.log('  TB', trip.trip_id, svcDate, stopsById.get(stopIds[startedOtherTripAfterIndex])?.stop_name, 'cars', new Set(pieces.map(x => x.vehicle)).size);
    const k = `${stopIds[startedOtherTripAfterIndex]}|${trip.direction_id}`;
    const m = shortTurnsAt.get(k) ?? new Map();
    for (const b of [bandForHour(hourOf(scheduledT[startedOtherTripAfterIndex])), 'all'] as const) {
      const c = m.get(b) ?? { n: 0, days: new Set<string>() };
      c.n++; c.days.add(svcDate); m.set(b, c);
    }
    shortTurnsAt.set(k, m);
  }
  statuses.forEach((st, i) => {
    const k = `${stopIds[i]}|${trip.direction_id}`;
    const m = statusByStop.get(k) ?? new Map();
    for (const b of [bandForHour(hourOf(scheduledT[i])), 'all'] as const) {
      const c = m.get(b) ?? newCounts();
      c[st]++; c.days.add(svcDate); m.set(b, c);
    }
    statusByStop.set(k, m);
  });
}
// A station or loop where a main pattern ends (50+ trips, the same bar as the terminals above) is a terminal at every
// one of its stops, so a car waiting in another bay of the same station is never read as delay or a hold. A rare
// pattern short-turning at a mid-route station does not make that station a terminal.
const terminalPlaces = new Set<string>();
for (const p of patterns.values()) {
  if ((tripsPerShape.get(p.id) ?? 0) < 50) continue;
  for (const st of [p.stops[0], p.stops[p.stops.length - 1]]) {
    const place = st ? stationOrLoop(stopsById.get(st.stopId)?.stop_name ?? '') : null;
    if (place) terminalPlaces.add(place);
  }
}
for (const p of patterns.values()) for (const st of p.stops) {
  const place = stationOrLoop(stopsById.get(st.stopId)?.stop_name ?? '');
  if (place && terminalPlaces.has(place)) terminalStops.add(st.stopId);
}
// Ends of minor scheduled patterns (e.g. "to Roncesvalles and Queen"): waits there are
// planned layovers, not holds, so they're flagged separately from the main terminals.
export const turnbackStops = new Set<string>();
for (const p of patterns.values()) {
  if ((tripsPerShape.get(p.id) ?? 0) < 5 || p.stops.length < 2) continue;
  for (const st of [p.stops[0], p.stops[p.stops.length - 1]]) if (!terminalStops.has(st.stopId)) turnbackStops.add(st.stopId);
}
const stopMeta = (stopId: string) => {
  const stop = stopsById.get(stopId);
  return {
    stopName: stop?.stop_name ?? stopId,
    terminal: terminalStops.has(stopId),
    scheduledTurnback: turnbackStops.has(stopId),
    nearCarhouse: !!stop && nearCarhouse(Number(stop.stop_lat), Number(stop.stop_lon)),
  };
};
export const missed = [...statusByStop].map(([k, m]) => {
  const [stopId, dir] = k.split('|');
  return {
    stopId, directionId: Number(dir), ...stopMeta(stopId),
    bands: Object.fromEntries([...m].map(([b, c]) => {
      const { days, ...counts } = c;
      const scheduledPasses = Object.values(counts).reduce((a, x) => a + x, 0);
      // Share not seen, out of passes where the feed was up (feed gaps are unknown, not missed).
      const known = scheduledPasses - counts.feed_gap;
      return [b, { scheduledPasses, ...counts, days: days.size, notSeenShare: known ? Math.round((counts.not_seen / known) * 1000) / 1000 : null }];
    })),
  };
});
export const shortTurns = [...shortTurnsAt].map(([k, m]) => {
  const [stopId, dir] = k.split('|');
  return { stopId, directionId: Number(dir), ...stopMeta(stopId), bands: Object.fromEntries([...m].map(([b, c]) => [b, { trips: c.n, days: c.days.size }])) };
});
const holdsAt = new Map<string, Map<TimeBand | 'all', { durations: number[]; days: Set<string> }>>();
// Stood-still events (labelled that way, not "holds"): excess over the timetable's dwell.
export let standingStillDegraded = 0;
for (const h of holds) {
  const date = serviceDateOf(h.start);
  if (feedDown(h.start) || feedDown(h.end) || feedDown((h.start + h.end) / 2)) { standingStillDegraded++; continue; }
  if (!scheduleKeyForDate(date)) continue;
  const k = `${h.stopId}|${h.directionId}`;
  const m = holdsAt.get(k) ?? new Map();
  for (const b of [bandForHour(hourOf(h.start)), 'all'] as const) {
    const c = m.get(b) ?? { durations: [], days: new Set<string>() };
    c.durations.push(h.end - h.start); c.days.add(date); m.set(b, c);
  }
  holdsAt.set(k, m);
}
export const holdStats = [...holdsAt].map(([k, m]) => {
  const [stopId, dir] = k.split('|');
  const to = nextStop.get(`${stopId}|${dir}`);
  return {
    stopId, directionId: Number(dir), ...stopMeta(stopId),
    coordinates: to ? segGeom.get(segmentKey(stopId, to)) ?? [] : [],
    bands: Object.fromEntries([...m].map(([b, c]) => [b, {
      events: c.durations.length,
      days: c.days.size,
      medianSec: Math.round(median(c.durations)!),
      totalMin: Math.round(c.durations.reduce((a, x) => a + x, 0) / 60),
    }])),
  };
});
if (process.env.DEBUG_FIRST) console.log('joined_late at first stop:', firstStopJoinedLate);
console.log(`v2: trip instances ${tripInstances} (short pieces left out ${tripsShortExcluded}), not seen ${tripsNotSeen}, unlisted cover ${tripsUnlistedCover}, feed-gap trips ${tripsFeedGap}, turned back ${tripsShortTurned}, stood-still events ${holds.length}, degraded snapshots empty/stale/thin ${degradedEmpty}/${degradedStale}/${degradedThin}, stood-still dropped for degraded feed ${standingStillDegraded}`);
