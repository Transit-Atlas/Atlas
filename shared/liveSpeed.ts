/**
 * CIV-2919: Speed, the average speed of a route's recorded trips by stretch and time of day (Ryan's method pick: average speed
 * by time of day, no baseline). A stretch is consecutive stops merged until it is at least SPEED_MINIMUMS.stretchM long. Each
 * traversal runs from leaving its first stop (DEPARTURE_OFFSET_M past it) to reaching its last, so a trip's time at the first
 * stop isn't counted and its time at the stops along the stretch is. Reaching the last stop is arriving there: a wait at it
 * isn't counted either (CIV-4657, arrivedAt). The traversals (start time and duration, no vehicle ids)
 * are the private file; summarizeSpeed builds the only figures a reader sees from them.
 */
import { LIVE_PERIOD_KEYS, type LivePeriodKey } from './rules/periods.js';
import type { PeriodRecord } from './livePeriods.js';
import { SPEED_MINIMUMS, STUCK_TIME } from './rules/live.js';
import { patternLineEnd, stuckSpells, type StuckOpts, type StuckSpell, type TrafficSignal } from './liveStuck.js';
import { bandForHour, type Pattern, type Projected } from './segmentDelay.js';
import { arrivedAt, runStopTimes } from './stopTimes.js';
import { roundTenth } from './liveFormat.js';
import type { HoldEvent } from './segmentHolds.js';
import { lineEndStops, touchesLineEnd } from './liveSpeedRank.js';

/** One stretch of a pattern: pattern stop indexes from and to, and its length along the shape (metres). */
export interface SpeedStretch {
  fromStopId: string;
  toStopId: string;
  directionId: number;
  metres: number;
}

/** One recorded trip over one stretch: when it left the first stop (epoch seconds), how long it took, and its service date. */
export interface SpeedTraversal {
  key: string;
  departT: number;
  sec: number;
  date: string;
  /** CIV-4075, while STUCK_TIME is on: seconds of this traversal spent stuck between stops, set by dropLineEnds. */
  stuckSec?: number;
  /** CIV-4074: of stuckSec, the seconds at a red light with the stop just past it (CIV-4173's tag); set with stuckSec. */
  redLightSec?: number;
  /** The stuck spells inside this traversal (clipped to it) until dropLineEnds settles stuckSec; never written out. */
  stuckSpells?: StuckSpell[];
  /**
   * CIV-4074: the stretch starts at this run's own pattern's first stop or ends at its last (shared/liveStuck.ts
   * patternLineEnd), so its time is mostly waiting to start or turn back; dropLineEnds leaves it out of Speed and Stuck.
   */
  lineEnd?: true;
  /** CIV-4657: seconds of standing at the last stop left out (arrivedAt), for the build's count; never written out. */
  waitLeftOutSec?: number;
}

export const speedStretchKey = (s: Pick<SpeedStretch, 'directionId' | 'fromStopId' | 'toStopId'>) => `${s.directionId}|${s.fromStopId}|${s.toStopId}`;

/**
 * A pattern's stretches: from its first stop, the fewest consecutive stops that reach SPEED_MINIMUMS.stretchM, then the next
 * from where that one ends. A short remainder at the end joins the last stretch. A pattern shorter than the minimum has none.
 */
export function speedStretches(pattern: Pattern, offsetM: number, minM: number = SPEED_MINIMUMS.stretchM): SpeedStretch[] {
  const stops = pattern.stops;
  const out: { from: number; to: number }[] = [];
  let i = 0;
  for (let j = 1; j < stops.length; j++) {
    // Measured as the traversal runs: from leaving stop i (offsetM past it) to reaching stop j.
    if (stops[j].along - (stops[i].along + offsetM) >= minM) { out.push({ from: i, to: j }); i = j; }
  }
  if (out.length && i < stops.length - 1) out[out.length - 1].to = stops.length - 1;
  return out.map(({ from, to }) => ({
    fromStopId: stops[from].stopId,
    toStopId: stops[to].stopId,
    directionId: pattern.directionId,
    metres: stops[to].along - (stops[from].along + offsetM),
  }));
}

/** The stretches one run crossed whole within one unbroken leg: left the first stop (offset past it) and reached the last. */
export function speedTraversals(
  projected: Projected[], pattern: Pattern, stretches: readonly SpeedStretch[], date: string, offsetM: number,
  stuck: StuckOpts | null = STUCK_TIME.enabled ? STUCK_TIME : null,
  /** CIV-4173: the agency's traffic signals, to tag red-light spells (their count is unchanged); null: no tags. */
  signals: readonly TrafficSignal[] | null = null,
  /** CIV-4657: the stops where this run's timetable holds it (arrival before departure), so a standing spell there inside a stretch is left out. */
  scheduledHoldStops: ReadonlySet<string> = new Set(),
): SpeedTraversal[] {
  const spells = stuck ? stuckSpells(projected, pattern, stuck, signals) : null;
  const atLineEnd = patternLineEnd(pattern);
  const times = runStopTimes(projected, pattern, { offsetM });
  // CIV-4657 (accuracy first): a stretch ends when the vehicle reaches its last stop, but where it stands at that stop (a
  // timed hold: STA's Plaza Bay 3 holds 9 min) its positions can sit short of the stop's point until it leaves, so the
  // crossing came at departure and the hold read as slow running. The stretch now ends where it began standing at that
  // stop (detectHolds: 2+ min in place within 60 m), its arrival, so no wait at the end stop is counted, scheduled or not.
  const standing = times.stands;
  const out: SpeedTraversal[] = [];
  // Both lists split the run into the same legs (the split doesn't depend on the offset).
  for (let leg = 0; leg < Math.min(times.arrivals.length, times.departures.length); leg++) {
    for (const s of stretches) {
      // A stop a leg passes twice (a loop's end) reads its last time here.
      const a = times.at(s.fromStopId, { leg, keep: 'last' }).leave, crossed = times.at(s.toStopId, { leg, keep: 'last' }).arrive;
      if (a == null || crossed == null || crossed <= a) continue;
      const b = arrivedAt(standing, s.toStopId, a, crossed);
      // CIV-4657: a timed hold at a stop inside the stretch (STA route 36, Garland @ Regal: 7 min) is a wait, not running;
      // where the timetable holds this run at a stop and it stood there, that spell is left out too. Ordinary dwell counts.
      const heldInside = scheduledHoldStops.size ? standing.filter(h => h.stopId !== s.toStopId && h.stopId !== s.fromStopId && scheduledHoldStops.has(h.stopId) && h.start > a && h.end < b) : [];
      const insideSec = heldInside.reduce((sum, h) => sum + (h.end - h.start), 0);
      const inside = spells?.flatMap(x => (x.end > a && x.start < b ? [{ ...x, start: Math.max(a, x.start), end: Math.min(b, x.end) }] : []));
      const lineEnd = atLineEnd(s.fromStopId) || atLineEnd(s.toStopId);
      out.push({
        key: speedStretchKey(s), departT: Math.round(a), sec: Math.round(b - a - insideSec), date,
        ...(inside ? { stuckSpells: inside } : {}), ...(lineEnd ? { lineEnd: true as const } : {}),
        ...(b < crossed || insideSec > 0 ? { waitLeftOutSec: Math.round(crossed - b + insideSec) } : {}),
      });
    }
  }
  return out;
}

export { arrivedAt };

/**
 * CIV-6202: a run's trip time between two stops, from leaving the first to arriving at the second, standing there left out
 * (arrivedAt, the rule Speed uses). Null where it left or reached neither. The 504's westbound cars stood about 8 minutes at Dundas
 * West before their position crossed its point, and that wait read as trip time.
 */
export function tripTimeSec(run: { dep: ReadonlyMap<string, number>; arr: ReadonlyMap<string, number>; standing: readonly HoldEvent[] }, from: string, to: string): number | null {
  const left = run.dep.get(from), crossed = run.arr.get(to) ?? run.dep.get(to);
  return left == null || crossed == null ? null : arrivedAt(run.standing, to, left, crossed) - left;
}

/** A service date (YYYY-MM-DD) that falls Monday to Friday: the days Speed counts. */
export const isWeekday = (date: string) => { const d = new Date(`${date}T12:00:00Z`).getUTCDay(); return d >= 1 && d <= 5; };

export interface SpeedStretchSummary extends SpeedStretch {
  /** Average speed (km/h) per time-of-day slot: the slot's total distance over its total time. Null below a minimum. */
  kmh: PeriodRecord<number | null>;
  trips: PeriodRecord<number>;
  weekdays: number;
  totalTrips: number;
  /** Why the whole stretch shows no figure, if it doesn't. */
  notMeasured?: 'lineEnd' | 'length' | 'weekdays' | 'trips';
  /** CIV-4075, while STUCK_TIME is on: per slot, average minutes per trip stood still between stops, and the share of trips that did. */
  stuck?: PeriodRecord<StuckSlot | null>;
}

interface StuckSlot {
  minPerTrip: number; share: number; trips: number;
  /** CIV-4074: the share of the stuck time spent at a red light with the stop just past it (CIV-4173's tag); only when above 0. */
  redLightShare?: number;
}

/** Stuck time per slot from the traversals that carry it (weekdays only unless `weekends`); null below the Speed per-slot minimum. */
export function summarizeStuck(
  list: readonly SpeedTraversal[], hourOf: (epochSec: number) => number, weekends: boolean,
): Record<LivePeriodKey, StuckSlot | null> {
  const slot = Object.fromEntries(LIVE_PERIOD_KEYS.map(k => [k, [] as number[]])) as Record<LivePeriodKey, number[]>;
  const red = Object.fromEntries(LIVE_PERIOD_KEYS.map(k => [k, 0])) as Record<LivePeriodKey, number>;
  for (const t of list) {
    if (t.stuckSec == null || (!weekends && !isWeekday(t.date))) continue;
    const band = bandForHour(hourOf(t.departT));
    if ((LIVE_PERIOD_KEYS as readonly string[]).includes(band)) { slot[band as LivePeriodKey].push(t.stuckSec); red[band as LivePeriodKey] += t.redLightSec ?? 0; }
  }
  return Object.fromEntries(LIVE_PERIOD_KEYS.map(k => {
    const xs = slot[k];
    if (xs.length < SPEED_MINIMUMS.tripsPerSlot) return [k, null];
    const total = xs.reduce((a, b) => a + b, 0);
    return [k, {
      minPerTrip: roundTenth(total / xs.length / 60),
      share: Math.round((xs.filter(x => x > 0).length / xs.length) * 100) / 100,
      trips: xs.length,
      ...(total > 0 && red[k] > 0 ? { redLightShare: Math.round((red[k] / total) * 100) / 100 } : {}),
    }];
  })) as Record<LivePeriodKey, StuckSlot | null>;
}

/** One stretch as the route's Speed file carries it: its figures, its stop names and its line on the map. */
export interface SpeedFileStretch extends SpeedStretchSummary {
  fromName: string;
  toName: string;
  /** The stretch along the busiest pattern that runs it, [lon, lat] pairs. Empty when none was drawn. */
  coordinates: [number, number][];
}

/**
 * CIV-4070: one route's Speed figures, the file Studio and the MCP both read (`speedFileName`). Built by
 * live-segment-delay.ts --speed-summary-out beside the route's segments file; studio-live-cloud.ts uploads it with the
 * route's other Studio Live files (private bucket, studio-live/runs/<run>/<slug>/, named in studio-live/current.json).
 */
export interface SpeedFile {
  schema: 1;
  agency: string;
  /** The route key the route's other Live files use (`<slug>-<route>-segments.json`, the agency summary's `route`). */
  route: string;
  generatedAt: string;
  timeZone: string;
  /** The weekday service dates the figures count (good days only). */
  dates: string[];
  /** The weekday service dates in the window left out for bad recordings; absent in files built before it was carried. */
  leftOutDates?: string[];
  /** CIV-6543: those of them left out because their trips didn't match the timetable, not for bad recordings. */
  notMatched?: string[];
  directionLabels: Record<string, string>;
  /** CIV-5258: every stop ID is the map's (shared/liveStopIds.ts); older files: absent. */
  stopIdsOnMap?: true;
  stretches: SpeedFileStretch[];
  /** CIV-4488: the weekdays minimum these figures used, written only when it is a demo minimum below SPEED_MINIMUMS.weekdays (speedMinWeekdays). */
  minWeekdays?: number;
}

export const SPEED_FILE_SCHEMA = 1 as const;
/** A route's Speed file name, beside `<slug>-<route>-segments.json`. */
export const SPEED_FILE_SUFFIX = '-speed.json';
export const speedFileName = (slug: string, route: string) => `${slug}-${route}${SPEED_FILE_SUFFIX}`;
export const isSpeedFileName = (name: string) => name.endsWith(SPEED_FILE_SUFFIX);

/**
 * CIV-4070: an agency's network Speed file, every measured stretch across its routes in one file, so a network answer
 * (the MCP's network_slow_spots) reads one file instead of one per route. Built from the route Speed files by
 * `speedNetworkFile`; no lines on the map (each route's own file has them) and no unmeasured stretches, to stay small
 * (each route's line ends, found from all its stretches, go in lineEnds instead).
 */
export interface SpeedNetworkFile {
  schema: 1;
  agency: string;
  generatedAt: string;
  timeZone: string;
  /** Every weekday service date any route's figures count. */
  dates: string[];
  /** The weekday dates every route in the file left out for bad recordings; absent when none were left out by all, or a route file predates it. */
  leftOutDates?: string[];
  /** CIV-6543: those of them left out because their trips didn't match the timetable, not for bad recordings. */
  notMatched?: string[];
  /** CIV-4488: as SpeedFile.minWeekdays, the lowest any route's figures used; absent when every route used SPEED_MINIMUMS.weekdays. */
  minWeekdays?: number;
  routes: Array<{
    route: string;
    /** The route's name as the agency summary gives it, where it has one. */
    title?: string;
    directionLabels: Record<string, string>;
    /** CIV-5258: as SpeedFile.stopIdsOnMap. */
    stopIdsOnMap?: true;
    /** Measured stretches only, in route order. */
    stretches: Array<Omit<SpeedFileStretch, 'coordinates'>>;
    /**
     * CIV-5937 (Atlas-Internal#1751): the route's line ends (lineEndStops keys), found from every stretch with a figure or
     * not, as route_speed finds them. Without it the ends were read from the measured stretches left here, so the stretch next
     * to an unmeasured end counted as one and was dropped (TTC 510's 4.8 km/h Queens Quay West to Front St). Older files lack it.
     */
    lineEnds?: string[];
  }>;
}

/** The network Speed file's name; not a route Speed file name, so no route key can clash with it. */
export const SPEED_NETWORK_FILE_SUFFIX = '-speed-network.json';
export const speedNetworkFileName = (slug: string) => `${slug}${SPEED_NETWORK_FILE_SUFFIX}`;

/** The network Speed file from an agency's route Speed files (routes with no measured stretch are left out). */
export function speedNetworkFile(agency: string, files: readonly SpeedFile[], titleOf: (route: string) => string | undefined = () => undefined, generatedAt = new Date().toISOString()): SpeedNetworkFile {
  const routes: SpeedNetworkFile['routes'] = [];
  const dates = new Set<string>();
  // The days every route in the file left out, as the agency page names only the days every route left out; a route file without them leaves the network's unstated.
  let leftOut: Set<string> | null = null;
  let leftOutKnown = true;
  const notMatched = new Set<string>();
  const demoMins = files.flatMap(f => (f.minWeekdays != null ? [f.minWeekdays] : []));
  for (const f of [...files].sort((a, b) => a.route.localeCompare(b.route, undefined, { numeric: true }))) {
    const stretches = f.stretches.filter(s => !s.notMeasured).map(({ coordinates: _drop, ...s }) => s);
    if (!stretches.length) continue;
    for (const d of f.dates) dates.add(d);
    if (f.leftOutDates) {
      const own = new Set(f.leftOutDates);
      if (leftOut) { for (const d of leftOut) if (!own.has(d)) leftOut.delete(d); }
      else leftOut = own;
    } else leftOutKnown = false;
    for (const d of f.notMatched ?? []) notMatched.add(d);
    const title = titleOf(f.route);
    routes.push({ route: f.route, ...(title ? { title } : {}), directionLabels: f.directionLabels, ...(f.stopIdsOnMap ? { stopIdsOnMap: true as const } : {}), stretches, lineEnds: [...lineEndStops(f.stretches)].sort() });
  }
  const allNotMatched = leftOutKnown ? [...notMatched].filter(d => leftOut?.has(d)).sort() : [];
  return { schema: SPEED_FILE_SCHEMA, agency, generatedAt, timeZone: files[0]?.timeZone ?? '', dates: [...dates].sort(), ...(leftOutKnown && leftOut?.size ? { leftOutDates: [...leftOut].sort() } : {}), ...(allNotMatched.length ? { notMatched: allNotMatched } : {}), ...(demoMins.length ? { minWeekdays: Math.min(...demoMins) } : {}), routes };
}

/**
 * The Speed figures: weekday traversals only, by the shared time-of-day periods (agency-local hour from `hourOf`). A stretch
 * below a minimum shows nothing; a slot below its own minimum shows nothing in that slot.
 */
export function summarizeSpeed(
  stretches: readonly SpeedStretch[], traversals: readonly SpeedTraversal[], hourOf: (epochSec: number) => number,
  stuck: StuckOpts | null = STUCK_TIME.enabled ? STUCK_TIME : null,
  /** CIV-4488: the weekdays a stretch needs (speedMinWeekdays); SPEED_MINIMUMS.weekdays everywhere but a Mac-only demo. */
  minWeekdays: number = SPEED_MINIMUMS.weekdays,
): SpeedStretchSummary[] {
  const byKey = new Map<string, SpeedTraversal[]>();
  const allByKey = new Map<string, SpeedTraversal[]>();
  for (const t of traversals) {
    if (isWeekday(t.date)) (byKey.get(t.key) ?? byKey.set(t.key, []).get(t.key)!).push(t);
    (allByKey.get(t.key) ?? allByKey.set(t.key, []).get(t.key)!).push(t);
  }
  const seen = new Set<string>();
  const out: SpeedStretchSummary[] = [];
  // CIV-5053: a stretch at a line end has no traversals (dropLineEnds, CIV-4074), so it says so, never "too few weekdays"
  // (Spokane 1's four end stretches read as if more recording would measure them). Line ends as the slowest lists read them.
  const ends = lineEndStops(stretches);
  for (const s of stretches) {
    const key = speedStretchKey(s);
    if (seen.has(key)) continue;
    seen.add(key);
    const list = byKey.get(key) ?? [];
    const weekdays = new Set(list.map(t => t.date)).size;
    const slotSec = Object.fromEntries(LIVE_PERIOD_KEYS.map(k => [k, [] as number[]])) as Record<LivePeriodKey, number[]>;
    for (const t of list) {
      const band = bandForHour(hourOf(t.departT));
      if ((LIVE_PERIOD_KEYS as readonly string[]).includes(band)) slotSec[band as LivePeriodKey].push(t.sec);
    }
    const trips = Object.fromEntries(LIVE_PERIOD_KEYS.map(k => [k, slotSec[k].length])) as Record<LivePeriodKey, number>;
    // Only a line-end stretch with no recorded trip at all: one that keeps trips (another pattern runs through) reads as any other.
    const notMeasured = (allByKey.get(key)?.length ?? 0) === 0 && touchesLineEnd(s, ends) ? 'lineEnd' as const
      : s.metres < SPEED_MINIMUMS.stretchM ? 'length' as const
      : weekdays < minWeekdays ? 'weekdays' as const
      : list.length < SPEED_MINIMUMS.trips ? 'trips' as const : undefined;
    const kmh = Object.fromEntries(LIVE_PERIOD_KEYS.map(k => {
      const secs = slotSec[k];
      if (notMeasured || secs.length < SPEED_MINIMUMS.tripsPerSlot) return [k, null];
      const total = secs.reduce((a, b) => a + b, 0);
      return [k, roundTenth((s.metres * secs.length / total) * 3.6)];
    })) as Record<LivePeriodKey, number | null>;
    const all = allByKey.get(key) ?? [];
    const stuckBySlot = stuck && !notMeasured && all.some(t => t.stuckSec != null) ? summarizeStuck(all, hourOf, stuck.weekends) : null;
    out.push({ ...s, kmh, trips, weekdays, totalTrips: list.length, ...(notMeasured ? { notMeasured } : {}), ...(stuckBySlot ? { stuck: stuckBySlot } : {}) });
  }
  return out;
}
