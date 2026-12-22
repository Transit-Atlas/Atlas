/**
 * The Live core (CIV-3173; Ryan: "should we have a 'core service' or something that feeds into everyting"): how a route
 * runs right now, one calculation for the Live map, Studio Live and the MCP's route_now. Stops in line order and the
 * "Right now" gaps between the vehicles currently on the line.
 * Its numbers live in shared/rules/live.ts; src/utils/livePerformance.ts re-exports it for the app.
 */
import { MIN_DAYS, stopNameParts, type HeadwayBandStat, type HeadwayStop, type SegmentBand, type SegmentDelayData, type SegmentDelaySegment } from './liveSegmentData.js';
import { RAD, lonLatPoint, metresBetween, projectOntoSegment } from './geoDistance.js';
import { EARTH_RADIUS_M } from './rules/limits.js';
import { liveCloudServesVehicles } from './liveAccess.js';
import { median } from './segmentStats.js';
import { SEGMENT_DEFAULTS } from './segmentProjection.js';
import { routeNow, type NowDirection, type NowSnapshot } from './liveNow.js';
import { analysisTripDirections, liveTripDirections, type RecentSnapshot } from './liveSnapshots.js';
export { type RecentSnapshot, RECENT_WINDOW_SEC, positionsSnapshot, addSnapshot, analysisTripDirections, mapDirectionPairing, liveTripDirections, type CoreSnapshot, recentFromSnapshots } from './liveSnapshots.js';
import { LIVE_MIN_SAMPLE, SHARED_SECTION_SHARE, LIVE_STALE_SEC, GAP_RANGE_FROM_SEC, LIVE_MOVED_M, LIVE_MOVED_WITHIN_SEC, LIVE_PLACE_ON_SHAPE_MAX_M } from './rules/live.js';

/** A stop needs this many gaps (over MIN_DAYS days) to appear in the strip. */
export const MIN_STRIP_GAPS = LIVE_MIN_SAMPLE;
/** Rows in the card's gap strip; every stop is listed on the Details screen. */
export const STRIP_ROWS = 8;
/** A live vehicle more than this far from the line isn't placed (shared/rules/live.ts). */
const MAX_PLACE_M = LIVE_PLACE_ON_SHAPE_MAX_M;
/** Positions older than this aren't used for "Right now": shared/rules/live.ts. */
export { LIVE_STALE_SEC };

export type GapStat = HeadwayBandStat & { gapP10Sec: number; gapP90Sec: number };

export interface LineStop {
  stopId: string;
  name: string;
  /** Short label: the cross street ("Spadina"), or "Roncesvalles & Queen" off the main street. */
  label: string;
  street: string;
  index: number;
  stat: GapStat | null;
  headway: HeadwayStop | null;
  shared: boolean;
}

export interface LineModel {
  directionId: number;
  stops: LineStop[];
  /** Consecutive stop pairs of the line, in order. */
  segments: SegmentDelaySegment[];
  /** Main street of the section every branch shares (e.g. "King St"). */
  sharedStreet: string | null;
}

const lonLatDist = (a: readonly number[], b: readonly number[]) => metresBetween(lonLatPoint(a), lonLatPoint(b));



function tripsOf(s: SegmentDelaySegment): number {
  return s.bands.all?.trips ?? 0;
}

/**
 * The line in one direction: start at the beginning of the busiest path and
 * follow the busiest next stop pair. Branch ends that aren't on that path are
 * left to the Details screen.
 */
export function lineModel(data: SegmentDelayData, directionId: number): LineModel | null {
  const segs = data.segments.filter(s => s.directionId === directionId);
  if (segs.length === 0) return null;
  const next = new Map<string, SegmentDelaySegment[]>();
  const hasIncoming = new Set<string>();
  for (const s of segs) {
    if (!next.has(s.fromStopId)) next.set(s.fromStopId, []);
    next.get(s.fromStopId)!.push(s);
    hasIncoming.add(s.toStopId);
  }
  const walk = (start: string) => {
    const path: SegmentDelaySegment[] = [];
    const seen = new Set<string>();
    let cur = start;
    while (next.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      const s = next.get(cur)!.reduce((a, b) => (tripsOf(b) > tripsOf(a) ? b : a));
      path.push(s);
      cur = s.toStopId;
    }
    return path;
  };
  const starts = [...next.keys()].filter(k => !hasIncoming.has(k));
  const paths = starts.map(walk);
  const path = paths.reduce<SegmentDelaySegment[]>((best, p) => (p.reduce((n, s) => n + tripsOf(s), 0) > best.reduce((n, s) => n + tripsOf(s), 0) ? p : best), []);
  if (path.length === 0) return null;

  const maxTrips = Math.max(...path.map(tripsOf));
  const headwayBy = new Map((data.headways ?? []).filter(h => h.directionId === directionId).map(h => [h.stopId, h]));
  const ids = [path[0].fromStopId, ...path.map(s => s.toStopId)];
  const names = [path[0].fromName, ...path.map(s => s.toName)];
  // The shared section: the analysis's own list when it has one (so the header, strip and Right now
  // use one rule); otherwise stops whose stop pairs either side carry most of the line's trips.
  const sharedList = (data as { sharedSection?: Record<string, { stops: string[] }> }).sharedSection?.[String(directionId)]?.stops;
  const sharedIds = sharedList ? new Set(sharedList) : null;
  const sharedAt = (i: number) => {
    if (sharedIds) return sharedIds.has(ids[i]);
    const before = i > 0 ? tripsOf(path[i - 1]) : 0;
    const after = i < path.length ? tripsOf(path[i]) : 0;
    return Math.max(before, after) >= SHARED_SECTION_SHARE * maxTrips;
  };
  const counts = new Map<string, number>();
  ids.forEach((_, i) => { if (sharedAt(i)) counts.set(stopNameParts(names[i]).street, (counts.get(stopNameParts(names[i]).street) ?? 0) + 1); });
  const sharedStreet = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const stops: LineStop[] = ids.map((stopId, index) => {
    const headway = headwayBy.get(stopId) ?? null;
    const st = stopNameParts(names[index]).street;
    return {
      stopId,
      name: names[index],
      street: st,
      // The cross street alone: the strip runs in line order, so the street is clear from context.
      label: stopNameParts(names[index]).cross,
      index,
      stat: null,
      headway,
      shared: sharedAt(index),
    };
  });
  return { directionId, stops, segments: path, sharedStreet };
}

/** The stop's gap stats for a band, when there are enough gaps and days and it isn't a line end. */
export function stopGapStat(stop: LineStop, band: SegmentBand): GapStat | null {
  const h = stop.headway;
  if (!h || h.terminal) return null;
  const b = h.bands[band] as GapStat | undefined;
  if (!b || b.gaps < MIN_STRIP_GAPS || b.days < MIN_DAYS || b.gapP10Sec == null || b.gapP90Sec == null) return null;
  return b;
}

export function withStats(line: LineModel, band: SegmentBand): LineStop[] {
  return line.stops.map(s => ({ ...s, stat: stopGapStat(s, band) }));
}

/** A segment's pieces, worked out once per line (CIV-5193, CIV-6302: placing every reading ran them again): each one's length, box and the metres a degree east is at its middle latitude. */
interface LinePieces {
  lens: number[]; total: number; south: number[]; north: number[]; west: number[]; east: number[]; metresPerDegreeEast: number[];
  /** CIV-6302: the whole segment's box, and the fewest metres a degree east is at any of its pieces (the box test's lower bound). */
  box: { south: number; north: number; west: number; east: number; metresPerDegreeEast: number };
}
const linePieces = new WeakMap<readonly (readonly number[])[], LinePieces>();
function piecesOf(c: readonly (readonly number[])[]): LinePieces {
  let v = linePieces.get(c);
  if (!v) {
    v = { lens: [], total: 0, south: [], north: [], west: [], east: [], metresPerDegreeEast: [], box: { south: Infinity, north: -Infinity, west: Infinity, east: -Infinity, metresPerDegreeEast: Infinity } };
    for (let i = 1; i < c.length; i++) {
      const a = c[i - 1], b = c[i], d = lonLatDist(a, b);
      v.lens.push(d);
      v.total += d;
      v.south.push(Math.min(a[1], b[1])); v.north.push(Math.max(a[1], b[1]));
      v.west.push(Math.min(a[0], b[0])); v.east.push(Math.max(a[0], b[0]));
      v.metresPerDegreeEast.push(METRES_PER_DEGREE * Math.cos(((a[1] + b[1]) / 2) * RAD));
      const box = v.box;
      box.south = Math.min(box.south, a[1], b[1]); box.north = Math.max(box.north, a[1], b[1]);
      box.west = Math.min(box.west, a[0], b[0]); box.east = Math.max(box.east, a[0], b[0]);
      box.metresPerDegreeEast = Math.min(box.metresPerDegreeEast, v.metresPerDegreeEast[v.metresPerDegreeEast.length - 1]);
    }
    linePieces.set(c, v);
  }
  return v;
}
const METRES_PER_DEGREE = RAD * EARTH_RADIUS_M;

/** Place a point on the line: the stop pair it's on and how far along (0..1); null when the line is over `maxM` away. */
export function placeOnLine(line: LineModel, lonLat: [number, number], maxM = MAX_PLACE_M): { segIndex: number; frac: number; distM: number } | null {
  let segBest = -1, fracBest = 0, distBest = Infinity;
  const p = lonLatPoint(lonLat);
  for (let segIndex = 0; segIndex < line.segments.length; segIndex++) {
    const c = line.segments[segIndex].coordinates;
    if (c.length < 2) continue;
    const { lens, total, south, north, west, east, metresPerDegreeEast, box } = piecesOf(c);
    // CIV-6302: a segment whose whole box is farther than the best match (or maxM) has no piece that could pass the test
    // below (each piece's box lies inside it, and each piece's metres a degree east is at least the box's), so it is
    // skipped whole, without walking its pieces. The answer is unchanged.
    const segReach = Math.min(distBest, maxM) + 1e-6;
    if (outside(p.lat, box.south, box.north) * METRES_PER_DEGREE > segReach || outside(p.lon, box.west, box.east) * box.metresPerDegreeEast > segReach) continue;
    let run = 0;
    for (let i = 0; i < lens.length; i++) {
      // CIV-5193: a piece whose box is already farther than the best match can't beat it, in projectOntoSegment's own frame
      // (its distance is at least the north and the east gap to the box), so it is skipped; nor can one farther than maxM
      // be an answer (CIV-6302). The answer is unchanged.
      const reach = Math.min(distBest, maxM) + 1e-6;
      if (outside(p.lat, south[i], north[i]) * METRES_PER_DEGREE <= reach && outside(p.lon, west[i], east[i]) * metresPerDegreeEast[i] <= reach) {
        const { t, offM: d } = projectOntoSegment(p, c[i], c[i + 1]);
        if (segBest < 0 || d < distBest) { segBest = segIndex; fracBest = total > 0 ? (run + lens[i] * t) / total : 0; distBest = d; }
      }
      run += lens[i];
    }
  }
  return segBest >= 0 && distBest <= maxM ? { segIndex: segBest, frac: fracBest, distM: distBest } : null;
}

/** How far x lies outside low..high (0 inside it), in the same units. */
const outside = (x: number, low: number, high: number) => (x < low ? low - x : x > high ? x - high : 0);

/** The passing time is interpolated only between reports at most this far apart (as in the analysis). */
export const MAX_BRACKET_SEC = SEGMENT_DEFAULTS.maxBracketGapSec;

export interface LiveGaps {
  /** The feed is behind, too few cars are placed for the schedule, or a car on the line can't be placed. */
  incomplete?: boolean;
  cars: number;
  /** The vehicle ids behind `cars`, so a figure about those cars (how many are on time) counts the same ones. */
  carIds?: string[];
  /** Minutes between consecutive cars, front of the line first (whole minutes; under a minute, to the second); null when the car ahead's passing wasn't seen. */
  gapsMin: (number | null)[];
  scheduledSec: number | null;
  /** wholeLine: the timetable gap where each gap's car behind is, matching gapsMin. */
  gapsSchedSec?: (number | null)[];
  /** wholeLine: the stops' typical timetable gaps along the line in this period, lowest to highest. */
  scheduledRangeSec?: [number, number] | null;
  /** wholeLine: the counted cars off every recorded street of this direction, which have no gap either side (#1958). */
  offCarIds?: string[];
}

/**
 * The route card's longest and shortest gap between the vehicles on the line right now (CIV-2045), from each car's spot, for
 * the rows' live range. CIV-3735: no verdict here; whether gaps are too far apart or bunched is judged where vehicles pass
 * stops (stopVerdictsNow). Null unless more than half the gaps were measured.
 */
export function gapExtremes(live: Pick<LiveGaps, 'gapsMin' | 'gapsSchedSec' | 'scheduledSec'>): { longest: { min: number }; shortest: { min: number }; /** The range's low end: the shortest gap of at least GAP_RANGE_FROM_SEC (CIV-1828), null when none is. */ rangeFrom: number | null } | null {
  const measured = live.gapsMin.map((g, i) => ({ g, i })).filter((x): x is { g: number; i: number } => x.g != null);
  if (measured.length * 2 <= live.gapsMin.length || measured.length === 0) return null;
  const long = measured.reduce((a, b) => (b.g > a.g ? b : a));
  const short = measured.reduce((a, b) => (b.g < a.g ? b : a));
  return {
    longest: { min: long.g },
    shortest: { min: short.g },
    rangeFrom: measured.reduce<number | null>((a, b) => (b.g * 60 >= GAP_RANGE_FROM_SEC && (a == null || b.g < a) ? b.g : a), null),
  };
}

/** Metres along the line to the start of each stop pair, and each pair's length. */
function lineMetres(line: LineModel): { start: number[]; len: number[] } {
  const start: number[] = [], len: number[] = [];
  let run = 0;
  for (const seg of line.segments) {
    let l = 0;
    for (let i = 1; i < seg.coordinates.length; i++) l += lonLatDist(seg.coordinates[i - 1], seg.coordinates[i]);
    start.push(run); len.push(l); run += l;
  }
  return { start, len };
}

export interface LiveGapsOptions {
  /**
   * An unlisted trip seen fewer than twice has no movement yet to tell its direction. By default
   * that makes the result incomplete (the archive path, which had 30 min of history). The Live card
   * builds its history from the map's polls after it opens, so it skips such a car instead.
   */
  skipUnseenAdded?: boolean;
  /** With 0 or 1 placed cars, return the count (no gaps) instead of null. */
  countFewCars?: boolean;
  /**
   * The whole line, not only the shared section (CIV-899): every current car on a trip going this way
   * is counted wherever it is, gaps run end to end, and each gap is judged against the timetable where
   * the car behind is. A car off every recorded street of this direction (a new diversion) is still
   * counted and ordered by its nearest point on the line; the gaps either side of it are unknown ("–").
   * A car on a recorded branch that isn't the drawn line is counted but has no gap on this line.
   */
  wholeLine?: boolean;
  /**
   * Trips today's timetable runs that the analysis's timetable doesn't list, already known to go this way
   * (from the map's own direction for each vehicle, see liveTripDirections). Treated like listed trips.
   */
  extraTrips?: ReadonlySet<string>;
  /**
   * The snapshots hold one card row's cars only, picked from a whole-line result that already passed the
   * missing-cars check (#1895). That check counts cars against the whole route's timetable, every branch
   * together, so a branch row could never pass it; it is skipped for the row.
   */
  rowSubset?: boolean;
}

/**
 * Real time gaps between the cars on the shared section now, from the last
 * 30 minutes of archived positions: a gap is how long ago the car ahead
 * passed the spot where the car behind is now. Nothing is estimated; when the
 * car ahead's passing wasn't seen, that gap is null.
 */
export function liveGaps(data: SegmentDelayData & { tripDirections?: Record<string, string[]> }, line: LineModel, stops: LineStop[], band: SegmentBand, snapshots: RecentSnapshot[], nowSec: number, opts: LiveGapsOptions = {}): LiveGaps | null {
  const trips = new Set([...(data.tripDirections?.[String(line.directionId)] ?? []), ...(opts.extraTrips ?? [])]);
  if (trips.size === 0 || snapshots.length === 0) return null;
  const whole = !!opts.wholeLine;
  // The timetable at each stop, read from the timetable itself rather than the recorded-gap stats
  // (those need enough recorded passings, which the line ends often lack).
  const schedBand = (i: number) => stops[i]?.headway?.bands[band] ?? stops[i]?.headway?.bands.all ?? null;
  const schedAt = (i: number) => schedBand(i)?.scheduledMedianGapSec ?? null;
  const sched = whole
    ? median(stops.map((_, i) => schedAt(i)).filter((x): x is number => x != null))
    : median(stops.filter(s => s.shared && s.stat).map(s => s.stat!.scheduledMedianGapSec));
  const scheduledRangeSec = (() => {
    if (!whole) return undefined;
    const bs = stops.map((_, i) => schedBand(i)).filter((b): b is HeadwayBandStat => !!b);
    if (!bs.length) return null;
    // Each stop's typical timetable gap: the 10th-90th percentiles within a stop span bunched timetable
    // pairs and would read "every 2–15" on a route that runs every 5 and every 10.
    return [Math.min(...bs.map(b => b.scheduledMedianGapSec)), Math.max(...bs.map(b => b.scheduledMedianGapSec))] as [number, number];
  })();
  const extra = whole ? { scheduledRangeSec } : {};
  const latest = snapshots[snapshots.length - 1];
  // nowSec is the server's clock (the archive's), not the browser's. The archive is written every
  // minute: an old newest snapshot means the feed or the archive is behind.
  if (nowSec - latest.capturedAt > LIVE_STALE_SEC) return { incomplete: true, cars: 0, gapsMin: [], scheduledSec: sched, ...extra };

  const { start, len } = lineMetres(line);
  const onShared = (segIndex: number) => (whole ? segIndex >= 0 && segIndex < line.segments.length : !!stops[segIndex]?.shared && !!stops[segIndex + 1]?.shared);
  // Every recorded stop pair of this direction, branches included: a car near one of them is on a
  // known street even when it isn't on the drawn line.
  const recorded: LineModel = { ...line, segments: data.segments.filter(s => s.directionId === line.directionId) };
  // A vehicle's report is in several snapshots and read in three passes below: each place is worked out once (CIV-6302).
  const placed = new Map<string, { m: number; segIndex: number } | null>();
  const along = (lon: number, lat: number) => {
    const key = `${lon},${lat}`;
    const had = placed.get(key);
    if (had !== undefined) return had;
    const p = placeOnLine(line, [lon, lat]);
    const at = p ? { m: start[p.segIndex] + p.frac * len[p.segIndex], segIndex: p.segIndex } : null;
    placed.set(key, at);
    return at;
  };
  const known = new Set([...Object.values(data.tripDirections ?? {}).flat(), ...(opts.extraTrips ?? [])]);
  // Trips the timetable doesn't list (e.g. added buses with negative trip numbers) count in this
  // direction only when their own recent track moved 200 m or more forward along this line.
  const added = new Map<string, { m: number; t: number }[]>();
  for (const snap of snapshots) {
    for (const [id, tripId, lat, lon, t] of snap.v) {
      if (known.has(tripId)) continue;
      const a = along(lon, lat);
      if (!a) continue;
      const key = `${id}|${tripId}`;
      if (!added.has(key)) added.set(key, []);
      added.get(key)!.push({ m: a.m, t });
    }
  }
  const forward = new Set<string>(), backward = new Set<string>();
  for (const [key, tr] of added) {
    const recent = tr.filter(x => tr[tr.length - 1].t - x.t <= LIVE_MOVED_WITHIN_SEC);
    if (recent.length < 2) continue;
    const moved = recent[recent.length - 1].m - recent[0].m;
    if (moved >= LIVE_MOVED_M) forward.add(key);
    else if (moved <= -LIVE_MOVED_M) backward.add(key);
  }
  const movingOtherWay = (id: string, tripId: string) => backward.has(`${id}|${tripId}`);
  const unseen = (id: string, tripId: string) => (added.get(`${id}|${tripId}`)?.length ?? 0) < 2;
  // Parked: two or more reports in the last 10 min that stay within 200 m.
  const parked = (id: string, tripId: string) => {
    const tr = added.get(`${id}|${tripId}`) ?? [];
    const recent = tr.filter(x => tr[tr.length - 1].t - x.t <= LIVE_MOVED_WITHIN_SEC);
    return recent.length >= 2 && Math.max(...recent.map(x => x.m)) - Math.min(...recent.map(x => x.m)) < LIVE_MOVED_M;
  };
  const inDirection = (id: string, tripId: string) => trips.has(tripId) || forward.has(`${id}|${tripId}`);

  // Each car's track on its current trip: (reported time, metres along the line).
  const tracks = new Map<string, { t: number; m: number }[]>();
  for (const snap of snapshots) {
    for (const [id, tripId, lat, lon, t] of snap.v) {
      if (!inDirection(id, tripId)) continue;
      const a = along(lon, lat);
      if (!a) continue;
      const key = `${id}|${tripId}`;
      if (!tracks.has(key)) tracks.set(key, []);
      const tr = tracks.get(key)!;
      if (!tr.length || t > tr[tr.length - 1].t) tr.push({ t, m: a.m });
    }
  }
  const now: { key: string; t: number; m: number; segIndex: number; off?: boolean }[] = [];
  let unplaceable = 0;
  let cars = 0;
  const carIds: string[] = [];
  for (const [id, tripId, lat, lon, t] of latest.v) {
    // Staleness is measured once: the car's own report time against the server clock.
    if (nowSec - t > LIVE_STALE_SEC) continue;
    const a = along(lon, lat);
    if (!inDirection(id, tripId)) {
      // A current car on this section whose direction we can't tell (an unlisted trip with too few
      // reports, or moving back and forth): the gaps either side of it would be wrong. One that
      // stayed within 200 m over 10 min is parked (standby buses wait on the line), not missing.
      if (opts.skipUnseenAdded && unseen(id, tripId)) continue;
      if (!known.has(tripId) && a && onShared(a.segIndex) && !parked(id, tripId) && !movingOtherWay(id, tripId)) unplaceable++;
      continue;
    }
    cars++;
    carIds.push(id);
    if (a && onShared(a.segIndex)) now.push({ key: `${id}|${tripId}`, t, m: a.m, segIndex: a.segIndex });
    else if (whole && !a && !placeOnLine(recorded, [lon, lat])) {
      const p = placeOnLine(line, [lon, lat], Infinity);
      if (p) now.push({ key: `${id}|${tripId}`, t, m: start[p.segIndex] + p.frac * len[p.segIndex], segIndex: p.segIndex, off: true });
    }
  }
  if (!whole) cars = now.length;
  const counted = whole ? carIds : now.map(c => c.key.split('|')[0]);
  // Same idea as the archive's "thin" feed rule: fewer than half the cars the schedule puts on the
  // section means some aren't reporting, and a missing car would show as one long gap.
  // On the whole line each stop pair counts against its own timetable gap (a branch every 10 beside a trunk every 5).
  let sharedSec = 0;
  let expectedWhole = 0;
  line.segments.forEach((seg, i) => {
    if (!onShared(i)) return;
    const b = seg.bands[band] ?? seg.bands.all;
    sharedSec += b ? b.actualMedianSec : 0;
    const g = schedAt(i) ?? sched;
    if (b && g) expectedWhole += b.actualMedianSec / g;
  });
  const expected = whole ? expectedWhole : sched ? sharedSec / sched : 0;
  if (unplaceable > 0 || (!opts.rowSubset && expected >= 2 && now.length < expected / 2)) return { incomplete: true, cars, carIds: counted, gapsMin: [], scheduledSec: sched, ...extra };
  if (now.length < 2) return opts.countFewCars ? { cars, carIds: counted, gapsMin: [], scheduledSec: sched, ...extra } : null;
  now.sort((a, b) => b.m - a.m);
  const gapsMin = now.slice(1).map((car, i) => {
    // Next to a car off the recorded streets the order is only approximate: no gap is claimed.
    if (car.off || now[i].off) return null;
    const track = tracks.get(now[i].key) ?? [];
    for (let k = 1; k < track.length; k++) {
      const a = track[k - 1], b = track[k];
      if (a.m <= car.m && b.m >= car.m && b.m > a.m) {
        // Reports too far apart (the car ahead dropped out a while): don't guess when it passed.
        if (b.t - a.t > MAX_BRACKET_SEC) return null;
        const passed = a.t + ((car.m - a.m) / (b.m - a.m)) * (b.t - a.t);
        const gap = car.t - passed;
        // Negative only from clock skew between cars. Whole minutes, but under a minute in seconds, so the card can say
        // "40 sec" (gapText) instead of "0 min" (CIV-2021).
        return gap < 0 ? null : gap < 60 ? Math.round(gap) / 60 : Math.round(gap / 60);
      }
    }
    return null;
  });
  if (!whole) return { cars, carIds: counted, gapsMin, scheduledSec: sched };
  return { cars, carIds: counted, gapsMin, scheduledSec: sched, gapsSchedSec: now.slice(1).map(car => schedAt(car.segIndex) ?? sched), scheduledRangeSec, offCarIds: now.filter(c => c.off).map(c => c.key.split('|')[0]) };
}

/**
 * #1958: a card row's own line, from its shape, to measure that row's gaps along the streets its vehicles run. The
 * direction's line follows the analysis's main pattern, so a branch past the split (TTC 510 to Queens Quay) or
 * replacement buses on other streets (504C, which the analysis leaves out) sit off it, and no gap next to them is claimed.
 * One stretch with no stops: the row's gaps are judged against the row's own timetable gap, not the stops'.
 */
export function rowLineModel(directionId: number, coordinates: readonly [number, number][]): LineModel {
  return { directionId, stops: [], sharedStreet: null, segments: [{ fromStopId: '', toStopId: '', fromName: '', toName: '', directionId, bands: {}, coordinates: [...coordinates] }] };
}

/**
 * CIV-3735: whether a direction's gaps are too far apart or bunched right now, judged where vehicles pass stops, as the
 * weekly figures count them (Ryan, 2026-11-18; OK'd for Live and Studio in CIV-3654, 2026-12-01). The same calculation as
 * route_now's bunchedNow and gappedNow (shared/liveNow.ts routeNow, whose verdict is shared/bunching.ts's stopGapKind),
 * along the analysis's line for each direction, each stop against its own timetable gap in the band.
 * Too far apart: a stop where riders have waited over the gapped factor times its scheduled gap since the last vehicle;
 * the longest figure is the longest such wait (else the longest wait at any stop). Bunched: the last two vehicles passed a
 * stop within the bunched cut-off, the later one recently; the shortest figure is the closest such pair at any stop.
 */
export interface StopVerdictNow {
  longest: { min: number; tooFar: boolean } | null;
  shortest: { min: number; tooClose: boolean } | null;
}

/** The analysis's directions as routeNow's patterns: each direction's line (lineModel), its stops with the band's timetable gap. */
export function analysisNowDirections(data: SegmentDelayData & { directionLabels?: Record<string, string> }, band: SegmentBand, lineOf: (directionId: number) => LineModel | null = d => lineModel(data, d)): NowDirection[] {
  const ids = [...new Set(data.segments.map(s => s.directionId))].sort((a, b) => a - b);
  return ids.flatMap(directionId => {
    const line = lineOf(directionId);
    if (!line) return [];
    const stops = line.stops.map((s, i) => {
      const at = i === 0 ? line.segments[0].coordinates[0] : line.segments[i - 1].coordinates.at(-1);
      // The timetable at the stop, as liveGaps reads it (the band's, else the whole day's).
      const sched = (s.headway?.bands[band] ?? s.headway?.bands.all)?.scheduledMedianGapSec ?? null;
      return at ? [{ stopId: s.stopId, name: s.name, lon: at[0], lat: at[1], scheduledGapMin: sched != null ? sched / 60 : null }] : [];
    }).flat();
    return stops.length >= 2 ? [{ directionId, label: data.directionLabels?.[String(directionId)] ?? String(directionId), patterns: [stops] }] : [];
  });
}

/** Each direction's stop verdict right now (StopVerdictNow), from the card's recorded snapshots of this route's vehicles. */
export function stopVerdictsNow(data: SegmentDelayData & { tripDirections?: Record<string, string[]>; directionLabels?: Record<string, string> }, recent: readonly RecentSnapshot[], nowSec: number, band: SegmentBand, made?: { lineOf: (directionId: number) => LineModel | null; dirOf: ReadonlyMap<string, number> }): Map<number, StopVerdictNow> {
  const directions = analysisNowDirections(data, band, made?.lineOf);
  const dirOf = made?.dirOf ?? analysisTripDirections(data.tripDirections);
  const snapshots: NowSnapshot[] = recent.map(s => ({ capturedAt: s.capturedAt, vehicles: s.v.map(([id, tripId, lat, lon, t]) => ({ id, r: 'route', tripId, d: dirOf.get(tripId) ?? null, lat, lon, t })) }));
  const now = routeNow({ snapshots, routeIds: ['route'], directions, nowSec });
  return new Map(now.directions.map(d => {
    const tooFar = d.gappedNow.length > 0;
    const longest = tooFar ? Math.max(...d.gappedNow.map(x => x.minutes)) : d.longestWait?.minutes ?? null;
    return [d.directionId, {
      longest: longest != null ? { min: longest, tooFar } : null,
      shortest: d.closestNow ? { min: d.closestNow.minutes, tooClose: d.bunchedNow.length > 0 } : null,
    }];
  }));
}

// ---- One route right now, for every reader (CIV-3173) ----

/** The analysis band a period reads (the card's figures need one); null where the analysis has no figures for it (late night). */
export function liveBandFor(data: Pick<SegmentDelayData, 'headways'>, period: string | null): SegmentBand | null {
  return period && (data.headways ?? []).some(h => h.bands[period as SegmentBand]) ? (period as SegmentBand) : null;
}

/** One direction right now, as the Live route card counts it: its vehicles and the gaps between them. */
export interface DirectionNow {
  directionId: number;
  /** The analysis's own name for the direction. */
  label: string;
  /** The cars counted on this direction (the card's "N vehicles" for the direction). */
  vehicles: number;
  vehicleIds: string[];
  /** The gaps between those cars, as the card reads them (gapExtremes); null when too few were measured. */
  gaps: ReturnType<typeof gapExtremes>;
  /** CIV-3735: too far apart and bunched, judged where vehicles pass stops (stopVerdictsNow), as the card's Longest and Shortest gap. */
  verdict: StopVerdictNow | null;
  /** The feed is behind or a car on the line couldn't be placed: no figures. */
  incomplete: boolean;
  /** CIV-5476: the typical (median) gap in minutes, the figure the card's row dot is coloured by (LIVE_ROW_DOT_GAP); null with no gaps. */
  medianMin?: number | null;
}

/**
 * Every direction of a route right now: the same calculation as the Live route card (liveGaps over the whole line, cars
 * not yet seen twice skipped, a count even with 0 or 1 car). `extraTrips` comes from the vehicles' own directions
 * (liveTripDirections) for trips the analysis's timetable doesn't list.
 */
export function routeDirectionsNow(data: SegmentDelayData & { tripDirections?: Record<string, string[]>; directionLabels?: Record<string, string> }, recent: RecentSnapshot[], nowSec: number, period: string | null, vehicles: readonly { tripId: string; directionId: number | null }[] = []): DirectionNow[] {
  const band: SegmentBand = liveBandFor(data, period) ?? 'all';
  // CIV-6302: each direction's line and the trips' directions are worked out once here, for the verdicts and the gaps
  // alike (each was worked out twice per route; with 199 TTC routes in one answer that added up).
  const lines = new Map<number, LineModel | null>();
  const lineOf = (directionId: number) => (lines.has(directionId) ? lines.get(directionId)! : lines.set(directionId, lineModel(data, directionId)).get(directionId)!);
  const dirOf = analysisTripDirections(data.tripDirections);
  const extra = liveTripDirections(vehicles, data.tripDirections, dirOf);
  const verdicts = stopVerdictsNow(data, recent, nowSec, band, { lineOf, dirOf });
  return Object.entries(data.directionLabels ?? {}).flatMap(([id, label]): DirectionNow[] => {
    const directionId = Number(id);
    const line = lineOf(directionId);
    if (!line) return [];
    const live = liveGaps(data, line, withStats(line, band), band, recent, nowSec, { skipUnseenAdded: true, countFewCars: true, wholeLine: true, extraTrips: extra.get(directionId) });
    if (!live) return [{ directionId, label, vehicles: 0, vehicleIds: [], gaps: null, verdict: null, incomplete: false }];
    const gaps = live.incomplete ? null : gapExtremes(live);
    const measured = live.gapsMin.filter((g): g is number => g != null);
    return [{ directionId, label, vehicles: live.cars, vehicleIds: live.carIds ?? [], gaps, verdict: live.incomplete ? null : verdicts.get(directionId) ?? null, incomplete: !!live.incomplete, medianMin: gaps && measured.length ? median(measured) : null }];
  });
}

/**
 * CIV-3173: what Live covers for an agency, the one answer every reader takes (the Worker, Studio and the MCP) instead of
 * keeping its own list. Two things can differ: the Live map shows vehicles for YRT with no weekly figures, and Studio has
 * Kingston's weekly figures with no public vehicles (CIV-1716).
 */
export interface LiveAgencyCoverage {
  /** The public Live map shows the agency's vehicles: its polling config and the cloud recorder both cover it. */
  hasVehicles: boolean;
  /** Studio Live has the agency's weekly figures (the recordings' own list, shared/liveStudioAgencies.ts); null where the
   *  reader has no such list (the Worker). */
  hasWeeklyFigures: boolean | null;
}

/** One agency's Live coverage. `weeklyFigureAgencies` is the recordings' own list (LIVE_STUDIO_AGENCIES_URL's `agencies`). */
export function liveAgencyCoverage(slug: string, weeklyFigureAgencies?: readonly string[]): LiveAgencyCoverage {
  return { hasVehicles: liveCloudServesVehicles(slug), hasWeeklyFigures: weeklyFigureAgencies ? weeklyFigureAgencies.includes(slug) : null };
}
