/**
 * Scheduled running time per route, direction and day type (CIV-84): how long the main pattern's
 * full end-to-end trips take, from the first stop's departure to the last stop's arrival, by hour
 * of departure and by Atlas period. Additive data for the route card; never in map tiles.
 *
 * Fail closed: only the main pattern counts (the shapes the headway filter analyses, between their
 * two terminals, one stop pattern), and an hour or period with fewer than two trips is left out
 * rather than guessed. Loops (start and end at the same stop or station) are measured as a full
 * loop and flagged, never halved.
 */
import type { DayName, GtfsData, GtfsRoute } from '../types/gtfs.js';
import { SPARKLINE_HOURS, TIME_PERIODS, type PeriodKey } from '../shared/config.js';
import { expandTripFrequencyWindows, parseFrequencyWindow, t2m, type FrequencyWindow } from './transit-utils.js';
import { pickRepresentativeWeekday, ROUTE_FULL_WEEK_MIN_WEEKDAYS } from './representativeWeekday.js';
import { WEEKDAYS, type DayType } from '../shared/rules/days.js';
import { median } from '../shared/segmentStats.js';
import { readStopTimes } from './stopTimesView.js';

export type RunningTimeDayType = DayType;

export interface RunningTimeRange {
  median: number;
  min: number;
  max: number;
}

export interface RunningTimeSummary {
  /** Median scheduled minutes for trips departing in each sparkline hour (GTFS hour, 6..28 and 5). */
  byHour: Record<string, number>;
  byPeriod: Partial<Record<PeriodKey, RunningTimeRange>>;
  /** The pattern starts and ends at the same place, so every value is one full loop. */
  loop?: true;
}

const MIN_TRIPS = 2;
/** A scheduled trip longer than this is treated as bad data, not a real run. */
const MAX_TRIP_MINUTES = 600;

interface TripRun {
  tripId: string;
  /** Direction as route features carry it (blank becomes '0', as in phase 1). */
  dirId: string;
  /** Route and direction as shape selection keys its analysis shapes (blank stays blank). */
  shapeDirKey: string;
  routeId: string;
  serviceId: string;
  shapeId: string | null;
  from: string;
  to: string;
  stops: number;
  /** Order-independent signature of the trip's stop set, so express and local runs split. */
  pattern: string;
  start: number;
  minutes: number;
}

/** Minutes as Atlas gives a running time: whole minutes. Every running-time figure rounds here (CIV-3632). */
export function wholeMinutes(minutes: number): number {
  return Math.round(minutes);
}

/**
 * trip_time's figures for one route's runs between two stops (CIV-3632): the typical run (the middle one, the upper
 * of the two middle runs when the count is even) and the shortest and longest, in whole minutes like the hour-by-hour
 * figures, or nulls with no runs.
 */
export function runsRange(minutes: readonly number[]): { typicalMinutes: number | null; shortest: number | null; longest: number | null } {
  if (!minutes.length) return { typicalMinutes: null, shortest: null, longest: null };
  const sorted = [...minutes].sort((a, b) => a - b);
  return { typicalMinutes: wholeMinutes(sorted[Math.floor(sorted.length / 2)]), shortest: wholeMinutes(sorted[0]), longest: wholeMinutes(sorted[sorted.length - 1]) };
}

function hashStop(stopId: string): number {
  let h = 2166136261;
  for (let i = 0; i < stopId.length; i++) h = Math.imul(h ^ stopId.charCodeAt(i), 16777619);
  return h >>> 0;
}

function summarize(runs: readonly TripRun[], loop: boolean): RunningTimeSummary | null {
  // One run per departure minute. Every run here shares one stop pattern, so a repeat is the same
  // trip under overlapping service_ids, not a different variant.
  const byStart = new Map<number, number>();
  for (const run of runs) if (!byStart.has(run.start)) byStart.set(run.start, run.minutes);
  const deps = [...byStart.entries()];
  const byHour: Record<string, number> = {};
  for (const hour of SPARKLINE_HOURS) {
    const mins = deps.filter(([start]) => Math.floor(start / 60) === hour).map(([, m]) => m).sort((a, b) => a - b);
    if (mins.length >= MIN_TRIPS) byHour[String(hour)] = wholeMinutes(median(mins) ?? NaN);
  }
  const byPeriod: Partial<Record<PeriodKey, RunningTimeRange>> = {};
  for (const { key, startHour, endHour } of TIME_PERIODS) {
    const mins = deps.filter(([start]) => start >= startHour * 60 && start < endHour * 60).map(([, m]) => m).sort((a, b) => a - b);
    if (mins.length >= MIN_TRIPS) byPeriod[key] = { median: wholeMinutes(median(mins) ?? NaN), min: mins[0], max: mins[mins.length - 1] };
  }
  if (Object.keys(byHour).length === 0 && Object.keys(byPeriod).length === 0) return null;
  return { byHour, byPeriod, ...(loop ? { loop: true as const } : {}) };
}

/**
 * The same summary for runs between two stops (CIV-1650's trip_time): median minutes by hour of departure and by period,
 * MIN_TRIPS per hour or period, one run per departure minute. Only `start` and `minutes` are read.
 */
export function runningTimeSummary(runs: ReadonlyArray<{ start: number; minutes: number }>): RunningTimeSummary | null {
  return summarize(runs as readonly TripRun[], false);
}

function dominant<T>(items: readonly T[], keyOf: (item: T) => string): string | undefined {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
}

function typicalStops(runs: readonly TripRun[]): number {
  return median(runs.map(r => r.stops)) ?? NaN;
}

/**
 * Running time keyed `${routeId}::${directionId}::${dayType}`. `analysisShapes` is the shape
 * filter phase 1 uses (`route::dir` keys); routes without an entry (rail) use their dominant shape.
 */
/** Share of a direction's trips that must reach a stop count for it to count as the longest regular trip. */
const MIN_LONG_SHARE = 0.1;

export function computeRunningTimes(
  gtfs: GtfsData,
  routeById: ReadonlyMap<string, GtfsRoute>,
  activeServiceIdsByCalendarDay: ReadonlyMap<DayName, ReadonlySet<string>>,
  analysisShapes: ReadonlyMap<string, ReadonlySet<string>>,
  /** CIV-3754: when given, filled with each direction's service patterns (runningTimePatterns). */
  patternsOut?: Map<string, RunningTimePatterns>,
): Map<string, RunningTimeSummary> {
  const activeAnyDay = new Set<string>();
  for (const ids of activeServiceIdsByCalendarDay.values()) for (const id of ids) activeAnyDay.add(id);
  const tripById = new Map((gtfs.trips ?? [])
    .filter(t => activeAnyDay.has(t.service_id) && routeById.has(t.route_id))
    .map(t => [t.trip_id, t]));
  const parentOf = new Map((gtfs.stops ?? []).filter(s => s.parent_station).map(s => [s.stop_id, s.parent_station!]));
  const place = (stopId: string) => parentOf.get(stopId) ?? stopId;
  const joinedFrom = new Map((gtfs.shapes ?? []).flatMap(shape => (shape.joinedFrom ? [[shape.id, shape.joinedFrom] as const] : [])));

  // One pass over stop_times: first departure, last arrival, stop count and stop-set signature.
  const first = new Map<string, { seq: number; stop: string; time: number | null }>();
  const last = new Map<string, { seq: number; stop: string; time: number | null }>();
  const stopCount = new Map<string, number>();
  const signature = new Map<string, number>();
  for (const st of readStopTimes(gtfs)) {
    if (!tripById.has(st.trip_id)) continue;
    const seq = parseInt(st.stop_sequence);
    if (Number.isNaN(seq)) continue;
    stopCount.set(st.trip_id, (stopCount.get(st.trip_id) ?? 0) + 1);
    signature.set(st.trip_id, ((signature.get(st.trip_id) ?? 0) + hashStop(place(st.stop_id))) % 4294967296);
    const f = first.get(st.trip_id);
    if (!f || seq < f.seq) first.set(st.trip_id, { seq, stop: st.stop_id, time: t2m(st.departure_time) ?? t2m(st.arrival_time) });
    const l = last.get(st.trip_id);
    if (!l || seq > l.seq) last.set(st.trip_id, { seq, stop: st.stop_id, time: t2m(st.arrival_time) ?? t2m(st.departure_time) });
  }

  // Frequency-based trips: parsed and expanded with the shared rules (#702, #706), so one-trip
  // TransLoc-style rows don't invent departures; the template's duration applies to each one.
  const windowsByTrip = new Map<string, FrequencyWindow[]>();
  for (const freq of gtfs.frequencies ?? []) {
    const window = parseFrequencyWindow(freq);
    if (!window || !tripById.has(freq.trip_id)) continue;
    const list = windowsByTrip.get(freq.trip_id) ?? [];
    list.push(window);
    windowsByTrip.set(freq.trip_id, list);
  }

  const runs: TripRun[] = [];
  for (const [tripId, trip] of tripById) {
    const f = first.get(tripId), l = last.get(tripId);
    // Missing or impossible times are dropped, never patched.
    if (!f || !l || f.time === null || l.time === null) continue;
    const minutes = l.time - f.time;
    if (!(minutes > 0) || minutes > MAX_TRIP_MINUTES) continue;
    const stops = stopCount.get(tripId) ?? 0;
    const base = {
      tripId,
      routeId: trip.route_id,
      dirId: trip.direction_id?.trim() || '0',
      shapeDirKey: `${trip.route_id}::${trip.direction_id ?? '0'}`,
      serviceId: trip.service_id,
      shapeId: trip.shape_id || null,
      from: place(f.stop),
      to: place(l.stop),
      stops,
      pattern: `${stops}:${signature.get(tripId)}`,
      minutes,
    };
    const windows = windowsByTrip.get(tripId);
    if (windows) {
      for (const start of expandTripFrequencyWindows(windows, minutes)) runs.push({ ...base, start: Math.round(start) });
    } else {
      runs.push({ ...base, start: f.time });
    }
  }

  const byRouteDir = new Map<string, TripRun[]>();
  for (const run of runs) {
    const key = `${run.routeId}::${run.dirId}`;
    const list = byRouteDir.get(key) ?? [];
    list.push(run);
    byRouteDir.set(key, list);
  }

  const out = new Map<string, RunningTimeSummary>();
  const pendingPatterns: PendingPatterns[] = [];
  for (const [key, list] of byRouteDir) {
    // Main pattern: the analysis shapes (looked up with shape selection's own direction key, which
    // keeps a blank direction blank), or, without a filter, the busiest shape.
    let shapes: ReadonlySet<string> | undefined;
    for (const run of list) shapes = shapes ?? analysisShapes.get(run.shapeDirKey);
    if (!shapes) {
      const top = dominant(list.filter(r => r.shapeId), r => r.shapeId!);
      shapes = top ? new Set([top]) : undefined;
    }
    const onShapes = shapes ? list.filter(run => run.shapeId && shapes!.has(run.shapeId)) : list;
    // Very short trips never set the pattern. Two-stop trips are set aside whenever the direction has
    // longer trips (a route whose every trip has two stops, like a ferry, keeps them), and so are
    // shuttles under a quarter of the direction's longest regular trip (TTC 52's short trips beside
    // 60-stop runs). The longest regular trip is the longest stop count that at least
    // MIN_LONG_SHARE of the direction's trips (and at least 2) reach, so one long interlined trip
    // can't set it. Then trips under half the main pattern's typical (median) stop count drop out.
    // If the analysis shapes hold no full-length trips, the direction's are used.
    const hasLonger = list.some(run => run.stops >= 3);
    const reach = Math.max(2, Math.ceil(list.length * MIN_LONG_SHARE));
    const byLength = list.map(r => r.stops).sort((a, b) => b - a);
    const longest = byLength[Math.min(reach, byLength.length) - 1];
    const notShuttle = (run: TripRun) => (!hasLonger || run.stops >= 3) && run.stops >= longest / 4;
    const pick = (pool: TripRun[]) => {
      const real = pool.filter(notShuttle);
      return real.length > 0 ? real.filter(run => run.stops >= typicalStops(real) / 2) : [];
    };
    // CIV-7637: a joined trip runs on the analysis shapes when one of its halves does.
    const joinedOnShapes = (run: TripRun) => !!run.shapeId && !shapes?.has(run.shapeId) && !!joinedFrom.get(run.shapeId)?.some(half => shapes?.has(half));
    // The main pattern among some of the direction's trips, and every trip of the direction on it.
    const onMainPattern = (pool: readonly TripRun[], ofJoined = false): TripRun[] => {
      const inPool = new Set(pool);
      let candidates = pick((ofJoined ? [...onShapes, ...list.filter(joinedOnShapes)] : onShapes).filter(run => inPool.has(run)));
      if (candidates.length === 0) candidates = pick([...pool]);
      // Between the pattern's own two terminals, on one stop pattern: short turns, partial trips and
      // express runs between the same terminals drop out instead of blending into the median.
      const pair = dominant(candidates, run => `${run.from}>${run.to}`);
      if (!pair) return [];
      const onPair = candidates.filter(run => `${run.from}>${run.to}` === pair);
      const pattern = dominant(onPair, run => run.pattern);
      // Every trip of the direction on that terminal pair and stop pattern counts, whatever its
      // shape_id: TTC gives the same full Finch to Vaughan run a shape per time band (#852), so
      // the busiest shape alone covered one band and the other hours read blank.
      return list.filter(run => `${run.from}>${run.to}` === pair && run.pattern === pattern);
    };
    const full = onMainPattern(list);
    if (full.length === 0) continue;
    const loop = full[0].from === full[0].to;

    const servicesOn = (day: DayName) => activeServiceIdsByCalendarDay.get(day) ?? new Set<string>();
    const runsOn = (day: DayName, of: readonly TripRun[] = full) => of.filter(run => servicesOn(day).has(run.serviceId));
    // Weekday: the same representative weekday rule the Weekday stop data uses.
    let weekdayRuns = WEEKDAYS.map(day => runsOn(day));
    const routeWeekdays = WEEKDAYS.filter(day => list.some(run => servicesOn(day).has(run.serviceId))).length;
    const usualWeekday = (counts: number[]) => pickRepresentativeWeekday(counts, routeWeekdays >= ROUTE_FULL_WEEK_MIN_WEEKDAYS);
    let weekdayIndex = usualWeekday(weekdayRuns.map(r => r.length));
    // CIV-7637: trips joined on some days only (the TTC 52 on weekdays) start at another stop than the days left as published, so the
    // main pattern may hold no usual weekday at all: the weekday is then the direction's own usual one, on that day's main pattern.
    if (list.some(run => run.shapeId && joinedFrom.has(run.shapeId))) {
      const all = WEEKDAYS.map(day => runsOn(day, list));
      weekdayIndex = usualWeekday(all.map(r => r.length));
      if (weekdayIndex !== null) {
        const onUsual = onMainPattern(all[weekdayIndex], true);
        weekdayRuns = WEEKDAYS.map(day => runsOn(day, onUsual));
      }
    }
    const days: [RunningTimeDayType, TripRun[]][] = [
      ['Saturday', runsOn('Saturday')],
      ['Sunday', runsOn('Sunday')],
    ];
    if (weekdayIndex !== null) days.unshift(['Weekday', weekdayRuns[weekdayIndex]]);
    for (const [dayType, dayRuns] of days) {
      const summary = summarize(dayRuns, loop);
      if (summary) out.set(`${key}::${dayType}`, summary);
    }
    if (patternsOut) {
      const dayList: [RunningTimeDayType, (run: TripRun) => boolean][] = [
        ['Saturday', run => servicesOn('Saturday').has(run.serviceId)],
        ['Sunday', run => servicesOn('Sunday').has(run.serviceId)],
      ];
      if (weekdayIndex !== null) dayList.unshift(['Weekday', run => servicesOn(WEEKDAYS[weekdayIndex]).has(run.serviceId)]);
      // Short turns count as patterns here (OC Transpo 40's 9-stop Elmvale trips); only two-stop runs beside longer ones drop.
      const real = list.filter(run => !hasLonger || run.stops >= 3);
      const found = directionPatterns(real, dayList);
      for (const [dayType, patterns] of found) pendingPatterns.push({ key: `${key}::${dayType}`, patterns });
    }
  }
  if (patternsOut && pendingPatterns.length) fillPatterns(gtfs, pendingPatterns, place, patternsOut);
  return out;
}

/**
 * CIV-3754 (Ryan, 2026-12-02, Option 1: "we should do option 1 for now", charts stacked by service pattern): a direction's
 * service patterns, each run between its own two terminals (GO KI westbound: Union to Bramalea, Mount Pleasant, Georgetown,
 * Kitchener, Stratford). Only directions with two or more patterns that share one terminal, so each pattern is a longer or
 * shorter run of the same line. Card data in the agency JSON beside `runningTimes`; never in map tiles.
 */
export interface RunningTimePattern {
  /** Terminals, as stop or station names. */
  from: string;
  to: string;
  /** Rank by trips on the direction's weekday (0 = busiest), else by its own day's trips; keeps a pattern's colour on every day. */
  rank: number;
  /** Departures by sparkline hour. */
  departuresByHour: Record<string, number>;
  /** Median scheduled minutes by sparkline hour, one trip enough (an hourly pattern still draws). */
  minutesByHour: Record<string, number>;
}

export interface RunningTimePatterns {
  patterns: RunningTimePattern[];
  /**
   * Each hour's longest trip split where the shorter patterns end, nearest the shared terminal first: [pattern index,
   * minutes] per piece. The pieces add up to that trip's minutes.
   */
  stackByHour: Record<string, [number, number][]>;
}

interface PendingPatterns {
  key: string;
  patterns: { from: string; to: string; rank: number; runs: TripRun[] }[];
}

/** A pattern needs this many trips on the day to count; fewer are odd runs, not a pattern riders can use. */
const MIN_PATTERN_TRIPS = 2;

function directionPatterns(real: readonly TripRun[], dayList: [RunningTimeDayType, (run: TripRun) => boolean][]): [RunningTimeDayType, PendingPatterns['patterns']][] {
  const out: [RunningTimeDayType, PendingPatterns['patterns']][] = [];
  const pairOf = (run: TripRun) => `${run.from}>${run.to}`;
  let weekdayRank: Map<string, number> | null = null;
  for (const [dayType, onDay] of dayList) {
    const dayRuns = real.filter(onDay);
    const byPair = new Map<string, TripRun[]>();
    for (const run of dayRuns) (byPair.get(pairOf(run)) ?? byPair.set(pairOf(run), []).get(pairOf(run))!).push(run);
    // One run per departure minute per pair (overlapping service_ids repeat a trip).
    const pairs = [...byPair.entries()].map(([pair, runs]) => {
      const seen = new Set<number>();
      return { pair, runs: runs.filter(r => (seen.has(r.start) ? false : (seen.add(r.start), true))) };
    }).filter(p => p.runs.length >= MIN_PATTERN_TRIPS);
    if (pairs.length < 2) continue;
    // The shared terminal: the start (or end) most of the trips have; patterns that don't share it are left out.
    const fromCount = new Map<string, number>(), toCount = new Map<string, number>();
    for (const p of pairs) { fromCount.set(p.runs[0].from, (fromCount.get(p.runs[0].from) ?? 0) + p.runs.length); toCount.set(p.runs[0].to, (toCount.get(p.runs[0].to) ?? 0) + p.runs.length); }
    const topFrom = [...fromCount.entries()].sort((a, b) => b[1] - a[1])[0];
    const topTo = [...toCount.entries()].sort((a, b) => b[1] - a[1])[0];
    const shared = topFrom[1] >= topTo[1] ? (p: { runs: TripRun[] }) => p.runs[0].from === topFrom[0] : (p: { runs: TripRun[] }) => p.runs[0].to === topTo[0];
    const kept = pairs.filter(shared);
    if (kept.length < 2 || kept.some(p => p.runs[0].from === p.runs[0].to)) continue;
    const ranked = [...kept].sort((a, b) => b.runs.length - a.runs.length || a.pair.localeCompare(b.pair));
    if (dayType === 'Weekday') weekdayRank = new Map(ranked.map((p, i) => [p.pair, i]));
    const rankOf = (pair: string, i: number) => weekdayRank?.get(pair) ?? (weekdayRank ? weekdayRank.size + i : i);
    out.push([dayType, ranked.map((p, i) => ({ from: p.runs[0].from, to: p.runs[0].to, rank: rankOf(p.pair, i), runs: p.runs }))]);
  }
  return out;
}

function fillPatterns(gtfs: GtfsData, pending: readonly PendingPatterns[], place: (stopId: string) => string, out: Map<string, RunningTimePatterns>): void {
  const stopName = new Map((gtfs.stops ?? []).map(st => [st.stop_id, st.stop_name?.trim() || st.stop_id]));
  // Each hour's longest trip: the run of the farthest-reaching pattern nearest its hour's median minutes.
  // A trip can be the chosen one on several day types (a Monday-to-Sunday service), so each trip keeps a list of jobs.
  const stackTrips = new Map<string, { key: string; hour: number; ends: Map<string, number> }[]>();
  const built: { key: string; result: RunningTimePatterns; sharedFrom: boolean }[] = [];
  for (const { key, patterns } of pending) {
    const reach = patterns.map(p => median(p.runs.map(r => r.minutes)) ?? NaN);
    const sharedFrom = patterns.every(p => p.from === patterns[0].from);
    const result: RunningTimePatterns = {
      patterns: patterns.map(p => {
        const departuresByHour: Record<string, number> = {};
        const minutesByHour: Record<string, number> = {};
        for (const hour of SPARKLINE_HOURS) {
          const mins = p.runs.filter(r => Math.floor(r.start / 60) === hour).map(r => r.minutes).sort((a, b) => a - b);
          if (mins.length === 0) continue;
          departuresByHour[String(hour)] = mins.length;
          minutesByHour[String(hour)] = wholeMinutes(median(mins) ?? NaN);
        }
        return { from: stopName.get(p.from) ?? p.from, to: stopName.get(p.to) ?? p.to, rank: p.rank, departuresByHour, minutesByHour };
      }),
      stackByHour: {},
    };
    // The outer ends (the terminal each pattern doesn't share), where a longer trip is split.
    const ends = new Map(patterns.map((p, i) => [sharedFrom ? p.to : p.from, i]));
    for (const hour of SPARKLINE_HOURS) {
      const inHour = patterns.map((p, i) => ({ i, runs: p.runs.filter(r => Math.floor(r.start / 60) === hour) })).filter(x => x.runs.length);
      if (inHour.length === 0) continue;
      const far = inHour.sort((a, b) => reach[b.i] - reach[a.i])[0];
      const mins = far.runs.map(r => r.minutes).sort((a, b) => a - b);
      const mid = median(mins) ?? NaN;
      const trip = [...far.runs].sort((a, b) => Math.abs(a.minutes - mid) - Math.abs(b.minutes - mid))[0];
      (stackTrips.get(trip.tripId) ?? stackTrips.set(trip.tripId, []).get(trip.tripId)!).push({ key, hour, ends });
    }
    built.push({ key, result, sharedFrom });
  }
  // Times at every outer end the chosen trips pass, and each trip's first and last time, from one more pass over stop_times.
  const timesAt = new Map<string, { firstSeq: number; first: number; lastSeq: number; last: number; at: Map<string, number> }>();
  for (const st of readStopTimes(gtfs)) {
    const jobs = stackTrips.get(st.trip_id);
    if (!jobs) continue;
    const seq = parseInt(st.stop_sequence);
    const arr = t2m(st.arrival_time) ?? t2m(st.departure_time);
    const dep = t2m(st.departure_time) ?? arr;
    if (Number.isNaN(seq) || arr === null || dep === null) continue;
    let rec = timesAt.get(st.trip_id);
    if (!rec) { rec = { firstSeq: seq, first: dep, lastSeq: seq, last: arr, at: new Map() }; timesAt.set(st.trip_id, rec); }
    if (seq < rec.firstSeq) { rec.firstSeq = seq; rec.first = dep; }
    if (seq > rec.lastSeq) { rec.lastSeq = seq; rec.last = arr; }
    const at = place(st.stop_id);
    for (const [j, job] of jobs.entries()) {
      const idx = job.ends.get(at);
      if (idx !== undefined) rec.at.set(`${j}:${idx}`, seq === rec.firstSeq ? dep : arr);
    }
  }
  const byKey = new Map(built.map(b => [b.key, b]));
  for (const [tripId, jobs] of stackTrips) for (const [j, job] of jobs.entries()) {
    const rec = timesAt.get(tripId);
    const b = byKey.get(job.key);
    if (!rec || !b) continue;
    // Minutes from the shared terminal to each outer end the trip passes: outward trips count from their first stop,
    // inward trips back from their last; nearest first, each piece the stretch to the next end.
    const fromTerminal = [...rec.at.entries()]
      .filter(([k]) => k.startsWith(`${j}:`))
      .map(([k, t]) => [Number(k.slice(k.indexOf(':') + 1)), b.sharedFrom ? t - rec.first : rec.last - t] as const)
      .filter(([, m]) => m > 0)
      .sort((x, y) => x[1] - y[1]);
    const pieces: [number, number][] = [];
    let prev = 0;
    for (const [i, m] of fromTerminal) {
      const piece = wholeMinutes(m - prev);
      if (piece > 0) { pieces.push([i, piece]); prev = m; }
    }
    if (pieces.length) b.result.stackByHour[String(job.hour)] = pieces;
  }
  for (const b of built) out.set(b.key, b.result);
}

/**
 * The agency JSON's `runningTimes` block: `{ "<routeId>::<directionId>::<dayType>": { h, p, loop? } }`
 * with `h` = median minutes by sparkline hour and `p` = [median, min, max] by period. Short keys
 * keep it near 0.2 KB per route/direction/day.
 */
export function runningTimesJson(runningTimes: ReadonlyMap<string, RunningTimeSummary>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, summary] of [...runningTimes].sort(([a], [b]) => a.localeCompare(b))) {
    out[key] = {
      h: summary.byHour,
      p: Object.fromEntries(Object.entries(summary.byPeriod).map(([period, r]) => [period, [r!.median, r!.min, r!.max]])),
      ...(summary.loop ? { loop: true } : {}),
    };
  }
  return out;
}

/**
 * CIV-3754: the agency JSON's `runningTimePatterns` block, keyed like `runningTimes`:
 * `{ p: [{ f, t, r, n, m }], s }` with f/t the terminals' names, r the rank, n departures by hour, m median minutes by
 * hour, and s each hour's longest trip split by pattern end ([pattern index, minutes] pieces, nearest the shared
 * terminal first).
 */
export function runningTimePatternsJson(patterns: ReadonlyMap<string, RunningTimePatterns>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of [...patterns].sort(([a], [b]) => a.localeCompare(b))) {
    out[key] = {
      p: value.patterns.map(p => ({ f: p.from, t: p.to, r: p.rank, n: p.departuresByHour, m: p.minutesByHour })),
      s: value.stackByHour,
    };
  }
  return out;
}
