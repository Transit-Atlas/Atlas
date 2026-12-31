// Part of scripts/live/live-segment-delay.ts (CIV-4098): gtfs. Runs when the entry imports it; code moved verbatim.
import { existsSync } from 'fs';
import { join } from 'path';
import { buildShape, projectOntoShape, type Shape } from '../../../shared/shapeProjection.js';
import { bandForHour, median, segmentKey, type Pattern, type ScheduledRunTimes, type TimeBand } from '../../../shared/segmentDelay.js';
import { fillMissingDirections } from '../live-trip-directions.js';
import { canonicalShapeIds, feedForDate, prefixedId } from '../live-gtfs-feeds.js';
import { stopTimesFileFor } from '../stopTimesByRoute.js';
import { CALENDAR_DAY_FIELDS_SUNDAY_FIRST } from '../../../shared/rules/days.js';
import { towardHeadsignLabel } from '../../../shared/cleanHeadsign.js';
import { AGENCY, EXCLUDE_HEADSIGN, FEEDS, LIVE, ROUTE, SEPARATE_SERVICE, WINDOW_SHARE, gtfsSec, readCsvFile } from './setup.js';
import { isNonPassengerHeadsign } from '../../../shared/nonPassengerHeadsign.js';
import { nameTripsFromStopSigns } from '../../../pipeline/filterGtfs.js';
import type { GtfsData } from '../../../types/gtfs.js';
import { renamedStopName, renamesById } from '../../../shared/stopRenames.js';
import { loadStopRenames } from '../live-agency-config.js';
import { mapStopIdOf } from '../../../shared/liveStopIds.js';
import { splitTripChains } from '../../../shared/splitTripChains.js';

export const MULTI = FEEDS.length > 1;
const allRouteTrips: Record<string, string>[] = [];
export const excludedTripIds = new Set<string>();
for (const feed of FEEDS) {
  const pre = (id: string) => prefixedId(FEEDS, feed, id);
  let feedTrips = readCsvFile(join(feed.dir, 'trips.txt'), r => r.route_id === ROUTE);
  // CIV-6742: a trip headed "not in service" whose stops name a real destination carries passengers (Kingston 2 to the VIA
  // station), so it is kept under that name, as on the map. Before the direction fill, which reads headsigns.
  const marked = new Set(feedTrips.filter(t => isNonPassengerHeadsign(t.trip_headsign)).map(t => t.trip_id));
  if (marked.size) feedTrips = nameTripsFromStopSigns({ trips: feedTrips, stopTimes: readCsvFile(stopTimesFileFor(feed.dir, ROUTE), r => marked.has(r.trip_id)) } as unknown as GtfsData).gtfs.trips as unknown as Record<string, string>[];
  // A timetable without direction_id (Kingston): the pipeline's own direction fill, so directions match the map.
  if (feedTrips.some(t => (t.direction_id ?? '').trim() === '')) {
    const ids = new Set(feedTrips.map(t => t.trip_id));
    const fill = fillMissingDirections(feedTrips, readCsvFile(stopTimesFileFor(feed.dir, ROUTE), r => ids.has(r.trip_id)) as { trip_id: string; stop_id: string; stop_sequence: string }[], readCsvFile(join(feed.dir, 'stops.txt')) as { stop_id: string }[]);
    feedTrips = fill.trips;
    console.log(`directions: no direction_id in ${feed.dir}; ${fill.inferred ? 'read from stop order' : fill.synthesized ? 'guessed from shapes and headsigns' : 'left as given'} (pipeline synthesizeMissingDirections)`);
  }
  // #2279, #2280: the agency's excluded headsigns (beyond the every-agency "not in service" / "out of service" rule, CIV-4946) leave Live's timetable as they leave
  // the map's, so they neither set a stop's scheduled gap nor name a direction.
  for (const t of feedTrips) if (isNonPassengerHeadsign(t.trip_headsign) || LIVE.excludedHeadsigns.has((t.trip_headsign ?? '').trim().toLowerCase())) excludedTripIds.add(pre(t.trip_id));
  for (const t of feedTrips) if (EXCLUDE_HEADSIGN != null && (t.trip_headsign ?? '').toLowerCase().includes(EXCLUDE_HEADSIGN)) excludedTripIds.add(pre(t.trip_id));
  const separate = SEPARATE_SERVICE;
  if (separate != null) {
    const named = feedTrips.filter(t => (t.trip_headsign ?? '').toLowerCase().split(/\s+/).includes(separate));
    const namedIds = new Set(named.map(t => t.trip_id));
    const routeTripIds = new Set(feedTrips.map(t => t.trip_id));
    const ends = readCsvFile(stopTimesFileFor(feed.dir, ROUTE), r => routeTripIds.has(r.trip_id));
    const byTrip = new Map<string, { seq: number; stopId: string }[]>();
    for (const r of ends) { const l = byTrip.get(r.trip_id) ?? []; l.push({ seq: Number(r.stop_sequence), stopId: r.stop_id }); byTrip.set(r.trip_id, l); }
    const first = (id: string) => { const l = byTrip.get(id) ?? []; return l.reduce((a, b) => (b.seq < a.seq ? b : a), l[0])?.stopId; };
    const last = (id: string) => { const l = byTrip.get(id) ?? []; return l.reduce((a, b) => (b.seq > a.seq ? b : a), l[0])?.stopId; };
    const turnBack = new Set(named.map(t => `${1 - Number(t.direction_id)}|${last(t.trip_id)}`));
    for (const t of feedTrips) if (namedIds.has(t.trip_id) || turnBack.has(`${t.direction_id}|${first(t.trip_id)}`)) excludedTripIds.add(pre(t.trip_id));
  }
  for (const t of feedTrips) allRouteTrips.push(MULTI ? { ...t, trip_id: pre(t.trip_id), service_id: pre(t.service_id), shape_id: pre(t.shape_id), _feed: feed.key, _raw: t.trip_id, _rawShape: t.shape_id } : t);
}
export const trips = allRouteTrips.filter(t => !excludedTripIds.has(t.trip_id));
export const tripById = new Map(trips.map(t => [t.trip_id, t]));
/** A trip's id as the live position feed knows it (feed prefixes are internal). */
export const rawTripIdOf = (t: Record<string, string>) => t._raw ?? t.trip_id;
export const rawTripId_ = (prefixed: string) => { const t = tripById.get(prefixed); return t ? rawTripIdOf(t) : prefixed; };
export const timesByTrip = new Map<string, { stopId: string; seq: number; arr: number; dep: number; tp: boolean }[]>();
/** CIV-7398: when a trip left out of the timetable (a bus not in service) is out, for telling it from another timetable's trip of the same number. */
export const excludedSpans = new Map<string, { from: number; to: number }>();
export const stopsById = new Map<string, Record<string, string>>();
/** Each timetable's own stops, by its key: a stop can move at a timetable change, and stopsById keeps one place alone. */
const stopsByFeed = new Map<string, Map<string, Record<string, string>>>();
const STOP_RENAMES = renamesById(loadStopRenames(AGENCY));
for (const feed of FEEDS) {
  const pre = (id: string) => prefixedId(FEEDS, feed, id);
  // CIV-5258 (Atlas-Internal#1615): every stop by the map's stop ID (shared/liveStopIds.ts), so a stop in any Live file is
  // the schedule tools' stop; the renames match the feed's own stop_id or its stop_code, as before.
  const feedStops = readCsvFile(join(feed.dir, 'stops.txt'));
  const mapId = new Map(feedStops.map(s => [s.stop_id, mapStopIdOf(s, LIVE.timetableStopCodes)]));
  // CIV-7398: a timetable without this route has no stop times for it. Asking for them read the whole file, which failed the route where
  // that is over the 512 MB one string can hold (the TTC's December 20, 2026 timetable leaves out six express routes).
  const hasRoute = allRouteTrips.some(t => !MULTI || t._feed === feed.key);
  for (const st of hasRoute ? readCsvFile(stopTimesFileFor(feed.dir, ROUTE), r => tripById.has(pre(r.trip_id)) || excludedTripIds.has(pre(r.trip_id))) : []) {
    if (!tripById.has(pre(st.trip_id))) {
      const span = excludedSpans.get(pre(st.trip_id)), arr = gtfsSec(st.arrival_time), dep = gtfsSec(st.departure_time);
      // A stop without a printed time says nothing about when the bus is out.
      if (Number.isFinite(arr) && Number.isFinite(dep)) excludedSpans.set(pre(st.trip_id), { from: Math.min(span?.from ?? dep, dep), to: Math.max(span?.to ?? arr, arr) });
      continue;
    }
    const list = timesByTrip.get(pre(st.trip_id)) ?? [];
    list.push({ stopId: mapId.get(st.stop_id) ?? st.stop_id, seq: Number(st.stop_sequence), arr: gtfsSec(st.arrival_time), dep: gtfsSec(st.departure_time), tp: st.timepoint === '1' });
    timesByTrip.set(pre(st.trip_id), list);
  }
  // CIV-5276 (Atlas-Internal#1635): the agency's hand-checked renames, as the map's stops take them (TTC 15348 is Queen St
  // West at Sudbury St, which TTC's feed calls Queen St East): Speed, bunching and every Live stop name read the same name.
  const ownStops = new Map<string, Record<string, string>>();
  stopsByFeed.set(feed.key, ownStops);
  for (const s of feedStops) ownStops.set(mapId.get(s.stop_id)!, { ...s, stop_id: mapId.get(s.stop_id)!, stop_name: renamedStopName([s.stop_id, s.stop_code], s.stop_name, STOP_RENAMES) });
}
// The timetable most of the window's days ran on wins (the newest, in a tie), as patternFor draws a pattern by it.
for (const feed of [...FEEDS].sort((a, b) => WINDOW_SHARE.get(a.key)! - WINDOW_SHARE.get(b.key)!)) for (const [id, s] of stopsByFeed.get(feed.key)!) stopsById.set(id, s);
for (const l of timesByTrip.values()) l.sort((a, b) => a.seq - b.seq);

// CIV-5412: a run the feed publishes as pieces (TTC 47 split at Lansdowne Station; 98% of its runs are pieces) is one
// trip here, by the rule the map's pipeline joins them with (shared/splitTripChains.ts, CIV-4682/CIV-5111): its stop
// times end to end under the first piece's id, the shared stop one stop time (the first piece's arrival, the next one's
// departure), and its line the pieces' lines end to end. A vehicle's reports on any piece are one run on that trip.
/** A later piece's trip id -> its run's first piece's. By timetable: the next one can use the same number for another run's piece. */
export const pieceHeads = new Map<string, string>();
const pieceShapes = new Map<string, string[]>(); // first piece's trip -> its pieces' shapes, in order
{
  const chains = splitTripChains(trips.map(t => ({ trip_id: t.trip_id, route_id: t.route_id, service_id: t.service_id, block_id: t.block_id, direction_id: t.direction_id })), id => timesByTrip.get(id)?.map(x => ({ stopId: x.stopId, arr: x.arr, dep: x.dep })));
  const absorbed = new Set<string>();
  for (const [head, ids] of chains) {
    let rows = timesByTrip.get(head)!;
    for (const id of ids.slice(1)) {
      const own = timesByTrip.get(id)!;
      const end = rows[rows.length - 1], start = own[0];
      rows = [...rows.slice(0, -1), { ...end, dep: start.dep, tp: end.tp || start.tp }, ...own.slice(1).map((x, i) => ({ ...x, seq: end.seq + i + 1 }))];
      absorbed.add(id);
      pieceHeads.set(id, head);
    }
    timesByTrip.set(head, rows);
    pieceShapes.set(head, ids.map(id => tripById.get(id)!.shape_id));
  }
  for (const id of absorbed) { timesByTrip.delete(id); tripById.delete(id); }
  for (let i = trips.length - 1; i >= 0; i--) if (absorbed.has(trips[i].trip_id)) trips.splice(i, 1);
  if (chains.size) console.log(`pieces: ${absorbed.size} later pieces joined to ${chains.size} runs (CIV-5412)`);
}

const shapeIds = new Set([...trips.map(t => t.shape_id), ...[...pieceShapes.values()].flat()]);
const shapePts = new Map<string, { seq: number; lon: number; lat: number }[]>();
for (const feed of FEEDS) {
  const pre = (id: string) => prefixedId(FEEDS, feed, id);
  for (const r of readCsvFile(join(feed.dir, 'shapes.txt'), r => shapeIds.has(pre(r.shape_id)))) {
    const l = shapePts.get(pre(r.shape_id)) ?? [];
    l.push({ seq: Number(r.shape_pt_sequence), lon: Number(r.shape_pt_lon), lat: Number(r.shape_pt_lat) });
    shapePts.set(pre(r.shape_id), l);
  }
}
// CIV-5412: a joined run's line, its pieces' lines end to end (the pieces' own lines stay for unjoined trips).
for (const [head, parts] of pieceShapes) {
  if (!parts.every(p => shapePts.has(p))) continue;
  const id = parts.join('+');
  if (!shapePts.has(id)) {
    const pts = parts.flatMap((p, i) => { const l = [...shapePts.get(p)!].sort((a, b) => a.seq - b.seq); return i === 0 ? l : l.slice(1); });
    shapePts.set(id, pts.map((p, i) => ({ ...p, seq: i })));
  }
  tripById.get(head)!.shape_id = id;
}
// Several feeds give the same physical pattern a different shape id in each: a pattern in several feeds counts as one (see canonicalShapeIds).
/** A shape's id as the timetable names it (feed prefixes are internal). */
const rawShapeIds = new Map(trips.map(t => [t.shape_id, t._rawShape ?? t.shape_id]));
export const rawShapeIdOf = (id: string) => rawShapeIds.get(id) ?? id;
if (MULTI) {
  // A pattern whose stops change at a feed change (a stop added or removed) is two patterns here, one per feed: see
  // live-gtfs-feeds.ts, where patterns merge only when their stops match.
  const remap = canonicalShapeIds(trips.map(t => ({ feed: t._feed, shapeId: t.shape_id, direction: t.direction_id, stops: (timesByTrip.get(t.trip_id) ?? []).map(x => x.stopId) })), FEEDS.map(f => f.key));
  for (const t of trips) { t._ownShape = t.shape_id; t.shape_id = remap.get(t.shape_id) ?? t.shape_id; }
}
export const tripsPerShape = new Map<string, number>();
if (MULTI) {
  // How many trips run a pattern is judged against one timetable's worth, so that adding a feed does not double every count (the thresholds
  // below, such as 50 trips, are for one feed). Each feed counts by its share of the window's days (CIV-7398): the most any one ran it let a
  // timetable with one day in the window, or none, choose a direction's main pattern (TTC 118, December 5 to 19, 2026).
  for (const t of trips) tripsPerShape.set(t.shape_id, (tripsPerShape.get(t.shape_id) ?? 0) + WINDOW_SHARE.get(t._feed)!);
  for (const [shape, n] of tripsPerShape) tripsPerShape.set(shape, n > 0 ? Math.max(1, Math.round(n)) : 0);
} else {
  for (const t of trips) tripsPerShape.set(t.shape_id, (tripsPerShape.get(t.shape_id) ?? 0) + 1);
}

export const patterns = new Map<string, Pattern>();
/** A pattern's stops along its line: `line` is the shape's id in shapes.txt, `stopAt` gives each stop's place. */
function buildPattern(id: string, line: string, trip: Record<string, string> | undefined, stopAt: ReadonlyMap<string, Record<string, string>>): Pattern | null {
  const pts = shapePts.get(line);
  if (!pts || !trip) return null;
  pts.sort((a, b) => a.seq - b.seq);
  const shape: Shape = buildShape(pts.map(p => [p.lon, p.lat]), 10);
  const stops: Pattern['stops'] = [];
  let last = -1;
  for (const st of timesByTrip.get(trip.trip_id) ?? []) {
    const s = stopAt.get(st.stopId);
    if (!s) continue;
    const p = projectOntoShape(shape, Number(s.stop_lat), Number(s.stop_lon));
    if (!p || p.along < last) continue;
    stops.push({ stopId: st.stopId, along: p.along });
    last = p.along;
  }
  const pattern = { id, directionId: Number(trip.direction_id), shape, stops };
  drawnBy.set(pattern, timetableOfLine.get(line) ?? '');
  return pattern;
}
/** A pattern as the timetable most of the window's days ran on draws it (else the newest that has it): for figures over the whole window. A trip is measured on ownPatternOf. */
export function patternFor(shapeId: string): Pattern | null {
  const known = patterns.get(shapeId);
  if (known) return known;
  const drawn = trips.filter(t => t.shape_id === shapeId).reduce<Record<string, string> | undefined>((best, t) => (!best || WINDOW_SHARE.get(t._feed)! >= WINDOW_SHARE.get(best._feed)! && t._feed !== best._feed ? t : best), undefined);
  const pattern = buildPattern(shapeId, MULTI && drawn ? drawn._ownShape : shapeId, drawn, drawn && MULTI ? ownStopsOf(drawn) : stopsById);
  if (pattern) patterns.set(shapeId, pattern);
  return pattern;
}
/** The stops as a trip's own timetable places them. */
export const ownStopsOf = (trip: Record<string, string>): ReadonlyMap<string, Record<string, string>> => stopsByFeed.get(trip._feed) ?? stopsById;
const ownPatterns = new Map<string, Pattern | null>();
/** CIV-7398: which timetable drew a pattern's line, for the check that a day is measured on its own (runs.ts). */
export const drawnBy = new WeakMap<Pattern, string>();
/** The first trip each line has in its timetable: its stops are the line's, as when that timetable is loaded alone. Two trips on one line can stop at different places. */
const firstTripOfLine = new Map([...trips].reverse().map(t => [t._ownShape ?? t.shape_id, t]));
const timetableOfLine = new Map(trips.map(t => [t._ownShape ?? t.shape_id, t._feed ?? '']));
/**
 * CIV-7398: the pattern a trip's vehicle is measured on, drawn by the trip's own timetable. A new timetable redraws lines and moves stops, and
 * measuring the days before it on its line lost stop times (Durham, December 17 to 20, 2026: 198). It keeps the id patternFor
 * gives, so a pattern in several timetables still counts as one.
 */
export function ownPatternOf(trip: Record<string, string>): Pattern | null {
  const shared = patternFor(trip.shape_id);
  if (!MULTI) return shared;
  const line = trip._ownShape;
  let own = ownPatterns.get(line);
  if (own === undefined) { own = buildPattern(trip.shape_id, line, firstTripOfLine.get(line), ownStopsOf(trip)); ownPatterns.set(line, own); }
  return own;
}

// Direction labels from headsigns. TTC: the most common first word per direction plus "bound" ("East - 504A King
// towards ..." gives "Eastbound"); a few short turns are signed the other way. Other agencies: the most common headsign.
export const directionLabels: Record<string, string> = {};
{
  const words = new Map<string, Map<string, number>>();
  const firstWord = LIVE.directionLabels === 'headsignFirstWordBound';
  for (const t of trips) {
    const m = words.get(t.direction_id) ?? new Map<string, number>();
    const w = firstWord ? t.trip_headsign.split(' ')[0] : (t.trip_headsign ?? '').trim();
    m.set(w, (m.get(w) ?? 0) + 1);
    words.set(t.direction_id, m);
  }
  for (const [dir, m] of words) { const top = [...m].sort((a, b) => b[1] - a[1])[0][0]; directionLabels[dir] = firstWord ? `${top}bound` : towardHeadsignLabel(top); }
}

// --- calendar ---
// Each row remembers its feed. A date is looked up only in the feed that covers it, with that feed's service ids.
const calendar: Record<string, string>[] = [];
const calDates: Record<string, string>[] = [];
for (const feed of FEEDS) {
  // calendar.txt is optional in GTFS (Kingston has only calendar_dates.txt).
  for (const c of existsSync(join(feed.dir, 'calendar.txt')) ? readCsvFile(join(feed.dir, 'calendar.txt')) : []) calendar.push({ ...c, service_id: prefixedId(FEEDS, feed, c.service_id), _feed: feed.key });
  for (const c of existsSync(join(feed.dir, 'calendar_dates.txt')) ? readCsvFile(join(feed.dir, 'calendar_dates.txt')) : []) calDates.push({ ...c, service_id: prefixedId(FEEDS, feed, c.service_id), _feed: feed.key });
}
const routeServices = new Set(trips.map(t => t.service_id));
export function activeServices(date: string): string[] | null {
  const ymd = date.replace(/-/g, '');
  const feed = MULTI ? feedForDate(FEEDS, date) : null;
  if (MULTI && !feed) return null;
  const cal = feed ? calendar.filter(c => c._feed === feed.key) : calendar;
  const exceptions = feed ? calDates.filter(c => c._feed === feed.key) : calDates;
  // Covered by a calendar row spanning the date, or by service added on it (the same rule as readFeedCoverage).
  if (!cal.some(c => c.start_date <= ymd && c.end_date >= ymd) && !exceptions.some(c => c.date === ymd && c.exception_type === '1')) return null;
  const dow = CALENDAR_DAY_FIELDS_SUNDAY_FIRST[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const on = new Set(cal.filter(c => c.start_date <= ymd && c.end_date >= ymd && c[dow] === '1').map(c => c.service_id));
  for (const cd of exceptions) {
    if (cd.date !== ymd) continue;
    if (cd.exception_type === '1') on.add(cd.service_id);
    if (cd.exception_type === '2') on.delete(cd.service_id);
  }
  return [...on].filter(s => routeServices.has(s)).sort();
}

// --- timetable A->B running time per band, per service set ---
export const scheduled: ScheduledRunTimes = new Map();
export function scheduleKey(services: string[]): string {
  const key = services.join('+');
  if (scheduled.has(key)) return key;
  const raw = new Map<string, Map<TimeBand, number[]>>();
  for (const t of trips) {
    if (!services.includes(t.service_id)) continue;
    const times = timesByTrip.get(t.trip_id) ?? [];
    for (let i = 0; i < times.length - 1; i++) {
      const k = segmentKey(times[i].stopId, times[i + 1].stopId);
      const band = bandForHour(Math.floor(times[i].dep / 3600));
      const m = raw.get(k) ?? new Map<TimeBand, number[]>();
      const l = m.get(band) ?? [];
      l.push(times[i + 1].arr - times[i].dep);
      m.set(band, l);
      raw.set(k, m);
    }
  }
  scheduled.set(key, new Map([...raw].map(([k, m]) => [k, new Map([...m].map(([b, l]) => [b, median(l)!]))])));
  return key;
}
