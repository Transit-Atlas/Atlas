/**
 * A route right now (CIV-1870): where its vehicles are bunched and where riders have waited longest, from the last half
 * hour of the Live recorder's position snapshots. One calculation for the Atlas Studio MCP's route_now and Studio
 * (CIV-1893).
 *
 * Gaps are observed at stops, as Live's weekly figures count them (shared/bunching.ts): the time between two vehicles
 * passing the same stop, whichever branch or trip they run. Each stop is judged against its own scheduled gap for the
 * period, Atlas's published figure for that stop (stopPeriodHeadways: both branches together on a shared stretch).
 * Bunched and gapped use the shared cutoffs (shared/liveCutoffs.ts), standard unless a planner sets their own.
 *
 * Pure: the caller passes the snapshots and the route's patterns (nowDirections builds them from the route's rows).
 */
import { buildShape } from './shapeProjection.js';
import { towardHeadsignLabel } from './cleanHeadsign.js';
import { projectRun, type Pattern, type PositionSample } from './segmentDelay.js';
import { runStopTimes } from './stopTimes.js';
import { DEFAULT_CUTOFFS, type Cutoffs } from './liveCutoffs.js';
import { stopGapKind, type GapKind } from './bunching.js';
import { isLongGap, LIVE_MOVED_M, LIVE_MOVED_WITHIN_SEC, LIVE_NOW_WINDOW_MIN, LIVE_PLACE_ON_STOP_LINE_MAX_M, LIVE_STALE_SEC } from './rules/live.js';
import type { PeriodKey } from './rules/periods.js';
import { directionBranchFallback } from './headsignDisplay.js';
import { liveDirectionName } from './liveGrouping.js';
import { mostCommonPattern } from './mainStretch.js';
import { feedPlaceName } from './nameCase.js';
import { round3, roundTenth } from './liveFormat.js';

/** How far back a "right now" answer looks for vehicles passing stops. */
export const NOW_WINDOW_MIN = LIVE_NOW_WINDOW_MIN;
/** Bunched "now" means the last two vehicles at a stop passed within the cutoff, the later one at most this long ago. */
export const NOW_RECENT_MIN = LIVE_MOVED_WITHIN_SEC / 60;
/** The line is drawn through its stops, so a vehicle between two stops on a curve sits a little off it. */
const NOW_MAX_OFF_LINE_M = LIVE_PLACE_ON_STOP_LINE_MAX_M;
/** A vehicle counts as running when it moved at least this far along its line in the last NOW_RECENT_MIN minutes. */
const NOW_MOVING_M = LIVE_MOVED_M;
/** One vehicle passing a stop twice this close together (a trip id changing at a terminal) counts once. */
const SAME_VEHICLE_SEC = 120;

export interface NowVehicle { id: string; r: string; tripId?: string | null; d: number | null; lat: number; lon: number; t: number | null }
export interface NowSnapshot { capturedAt: number; vehicles: NowVehicle[] }
/** When a vehicle reported its position. One with no time of its own (some feeds send 0) is as new as the reading it came in. */
const reportedAt = (v: { t?: number | null }, capturedAt: number): number => (v.t != null && v.t > 0 ? v.t : capturedAt);
/** CIV-8167: whether a vehicle in the newest reading is out now, by its own report time: a feed can keep one that stopped reporting. */
export const reportsNow = (v: { t?: number | null }, capturedAt: number, nowSec: number): boolean => nowSec - reportedAt(v, capturedAt) <= LIVE_STALE_SEC;
/** A stop on a pattern, with its scheduled gap this period (null where the route has none then). */
export interface NowStop { stopId: string; name: string; lat: number; lon: number; scheduledGapMin: number | null }
/** One direction of the route: where it heads and each regular pattern's stops in order (branches, short turns). */
export interface NowDirection {
  directionId: number; label: string; patterns: NowStop[][];
  /** CIV-5388: each pattern's own name, in the same order, for a stop only a branch or short turn serves. */
  patternLabels?: string[];
}

export type { GapKind };

/** Stops next to each other where the same thing is happening now. */
export interface NowStretch {
  fromStop: string;
  toStop: string;
  stops: number;
  /** #1970 (CIV-3263): every stop in the stretch, in order, as named along the pattern it came from (a branch or short turn can differ from the longest pattern). */
  stopNames: string[];
  /** Bunched: the shortest gap between the last two vehicles. Gapped: the longest wait so far. Minutes. */
  minutes: number;
  /** Bunched: how long ago the later vehicle passed. */
  minAgo?: number;
  /** The scheduled gap there this period. */
  scheduledGapMin: number | null;
}

export interface NowDirectionFigures {
  directionId: number;
  direction: string;
  /** Vehicles in the newest snapshot moving along this direction's lines. */
  vehiclesNow: number;
  /** Vehicles in the newest snapshot on this direction that haven't moved lately (at a terminal, held, out of service). */
  standingNow: number;
  /** The vehicle ids behind vehiclesNow and standingNow (CIV-3173: pairs this direction with the Live core's). */
  vehicleIdsNow: string[];
  /**
   * CIV-3242: each vehicle on this direction now and the last stop it was seen passing in the half hour (null when it
   * passed none yet), front of the line first: the vehicle furthest along leads.
   */
  lastPassedNow: Array<{
    vehicleId: string; stop: string | null; passedAt: number | null; moving: boolean;
    /** CIV-5162 (#1593): the line's stops between that last stop and the map's next stop, which it wasn't seen passing. */
    stopsNotSeenPassed?: number;
  }>;
  /** Where the last two vehicles passed within the bunched cutoff, the later one in the last NOW_RECENT_MIN minutes. */
  bunchedNow: NowStretch[];
  /**
   * CIV-3735: the closest the last two vehicles passed any stop, the later one in the last NOW_RECENT_MIN minutes (minutes,
   * rounded down as bunchedNow's are). bunchedNow is non-empty exactly when this is under the bunched cutoff.
   */
  closestNow: { stop: string; minutes: number; seconds: number } | null;
  /** Where riders have waited more than the gapped factor times the scheduled gap since the last vehicle seen there. */
  gappedNow: NowStretch[];
  /**
   * Stops where no vehicle was seen passing in the whole half hour though the route is scheduled there now: either none
   * ran there, or vehicles ran elsewhere (a diversion the stop list doesn't show). Not called gapped, since Atlas can't
   * tell which.
   */
  noneSeen: Array<{ fromStop: string; toStop: string; stops: number; stopNames: string[]; scheduledGapMin: number | null }>;
  /** The stop where riders have waited longest since the last vehicle seen there, against its scheduled gap. */
  longestWait: { stop: string; minutes: number; scheduledGapMin: number | null } | null;
  /**
   * #1573: stops a vehicle was seen before and after, but not passing, since the last vehicle seen at them: it went another
   * way (a diversion) or its readings there were lost. Their wait isn't a real gap, so they are kept out of gappedNow,
   * noneSeen and longestWait.
   */
  wentPastNow: Array<{ fromStop: string; toStop: string; stops: number; stopNames: string[] }>;
  /** Every gap at every stop in the half hour, against each stop's scheduled gap. */
  lastHalfHour: { gaps: number; bunchedShare: number; gappedShare: number } | null;
}

export interface RouteNow {
  /** Unix seconds of the newest snapshot. Null when there is none in the half hour. */
  asOf: number | null;
  ageSec: number | null;
  /** The newest snapshot is older than LIVE_STALE_SEC: no current figures. */
  stale: boolean;
  windowMin: number;
  cutoffs: Cutoffs;
  directions: NowDirectionFigures[];
}


/** A gap's kind at the cutoffs: bunched under the bunched cutoff, gapped over the factor times the scheduled gap. */
export function gapKind(gapSec: number, scheduledGapMin: number | null, c: Cutoffs): GapKind {
  // CIV-3735: the weekly figures' own verdict (shared/bunching.ts), so "right now" and the week can't drift apart.
  return stopGapKind(gapSec, scheduledGapMin == null ? null : scheduledGapMin * 60, c);
}

/** The rows a route file holds for one route on one day, as much as nowDirections reads of them. */
export interface NowRouteRow {
  directionId: number | string; headsign?: string | null; stopOrder?: string[] | null; stopPeriodHeadways?: Record<string, Partial<Record<PeriodKey, number>>> | null;
  /** The row's trips that day (CIV-5088: the row most trips run leads its direction). */
  departuresInDay?: number | null;
  /** CIV-4659: the row's lone trips at stops off its own stop list (RouteProperties.stopLoneDepartures). */
  stopLoneDepartures?: Record<string, number[]> | null;
}

/**
 * CIV-4547: the direction name for a stop only the route's lone trips serve (CIV-4659: the stop card lists them there),
 * named as nowDirections names a direction; null where no row has a lone trip at the stop. Lone trips set no frequency,
 * so such a stop has no scheduled gap.
 */
export function loneTripTowards(rows: readonly NowRouteRow[], stopId: string, names?: ReadonlyMap<number, string>): { towards: string; directionId: number } | null {
  const row = rows.find(r => (r.stopLoneDepartures?.[stopId]?.length ?? 0) > 0);
  if (!row) return null;
  const d = Number(row.directionId);
  return { towards: directionBranchFallback(d, names ? names.get(d) : row.headsign ? towardHeadsignLabel(row.headsign) : undefined), directionId: d };
}

/**
 * The route's patterns for a "right now" answer, from its rows on the day: each regular pattern (a row with a stop
 * list) per direction, with each stop's scheduled gap for the period. A direction is named after its main pattern (CIV-5388).
 */
export function nowDirections(
  rows: readonly NowRouteRow[],
  stops: ReadonlyMap<string, { name: string; lat: number; lon: number }>,
  period: PeriodKey | null,
  /**
   * CIV-4002: each direction's name on the Live map (liveDirectionNamesFromRows). Passing it writes names Live's way ("to X");
   * its own name is used only where the pattern listed has none (CIV-5388), as the map names a direction by its longest shape.
   */
  names?: ReadonlyMap<number, string>,
): NowDirection[] {
  const nameOf = (d: number, headsign?: string | null) => {
    const h = headsign?.trim();
    return directionBranchFallback(d, h ? (names ? liveDirectionName(feedPlaceName(h)) : towardHeadsignLabel(h)) : names?.get(d));
  };
  const out: NowDirection[] = [];
  for (const d of [...new Set(rows.map(r => Number(r.directionId)))].sort((a, b) => a - b)) {
    const longestFirst = rows.filter(r => Number(r.directionId) === d && r.stopOrder && r.stopOrder.length >= 2).sort((a, b) => b.stopOrder!.length - a.stopOrder!.length);
    if (!longestFirst.length) continue;
    // CIV-5088 (#1562): the pattern most trips run leads, as on the Live page (the TTC 504's longest ran Queen St W while
    // most cars ran King St W); the rest follow longest first. Rows with no trip count keep the longest first.
    const main = mostCommonPattern(longestFirst.map(r => ({ r, stops: r.stopOrder!, trips: r.departuresInDay ?? 0 })))?.r;
    const mine = main ? [main, ...longestFirst.filter(r => r !== main)] : longestFirst;
    const named = mine.map(r => ({
      label: nameOf(d, r.headsign),
      stops: r.stopOrder!.flatMap(id => {
        const s = stops.get(id);
        return s ? [{ stopId: id, name: s.name, lat: s.lat, lon: s.lon, scheduledGapMin: (period && r.stopPeriodHeadways?.[id]?.[period]) ?? null }] : [];
      }),
    })).filter(p => p.stops.length >= 2);
    // CIV-5388 (#1610): named after the pattern its stops list, so the label and the stops are the same branch (TTC 29's
    // Dufferin Gate stops were labelled after the longer Princes' Gates pattern).
    if (named.length) out.push({ directionId: d, label: named[0].label, patterns: named.map(p => p.stops), patternLabels: named.map(p => p.label) });
  }
  return out;
}

/**
 * A direction's stops in order along its main pattern (the one most trips run; the longest without trip counts), first to last, and how many other patterns (branches, short turns) it has.
 * The one copy route_now (CIV-3234) and route_frequency's stops (CIV-4788) both read.
 */
export function directionStopsInOrder(d: NowDirection): { stopsInOrder: string[]; otherPatterns?: number } {
  return { stopsInOrder: d.patterns[0].map(s => s.name), ...(d.patterns.length > 1 ? { otherPatterns: d.patterns.length - 1 } : {}) };
}

/**
 * #1562: each other pattern's stops that stopsInOrder doesn't list, with the listed stop before them (`after`) and after
 * them (`then`; null where the pattern ends off the list). The TTC 504's longest pattern ran Queen St W, so its cars on
 * the King St W pattern were passing stops the answer's list never named. Patterns wholly on the list add nothing.
 */
export function directionOtherPatternStops(d: NowDirection): Array<{ after: string | null; stopNames: string[]; then: string | null }> {
  const onMain = new Set(d.patterns[0].map(s => s.stopId));
  const seen = new Set<string>();
  const out: Array<{ after: string | null; stopNames: string[]; then: string | null }> = [];
  for (const p of d.patterns.slice(1)) {
    let run: NowStop[] = [];
    let before: NowStop | null = null;
    const flush = (next: NowStop | null) => {
      const key = run.map(s => s.stopId).join('\u0000');
      if (run.length && !seen.has(key)) { seen.add(key); out.push({ after: before?.name ?? null, stopNames: run.map(s => s.name), then: next?.name ?? null }); }
      run = [];
    };
    for (const s of p) {
      if (onMain.has(s.stopId)) { flush(s); before = s; } else run.push(s);
    }
    flush(null);
  }
  return out;
}

function patternOf(id: string, directionId: number, stops: NowStop[]): Pattern {
  const shape = buildShape(stops.map(s => [s.lon, s.lat] as [number, number]));
  // buildShape keeps every vertex at decimate 0, so each stop is a vertex and its distance along is that vertex's.
  return { id, directionId, shape, stops: stops.map((s, i) => ({ stopId: s.stopId, along: shape.cum[i] })) };
}

function place(samples: PositionSample[], pattern: Pattern) {
  const projected = projectRun(samples, pattern);
  const passages = runStopTimes(projected, pattern, { maxPerpM: NOW_MAX_OFF_LINE_M }).arrivals.flat();
  const newest = samples.at(-1)!;
  const recent = projected.filter(p => p.perpM <= NOW_MAX_OFF_LINE_M && p.t >= newest.t - NOW_RECENT_MIN * 60).map(p => p.along);
  // CIV-4233: a vehicle seen passing a stop in the last NOW_RECENT_MIN minutes is running, never standing, so "standing"
  // and "passed X min ago" can't both be said of one vehicle.
  const passedRecently = passages.some(x => x.t >= newest.t - NOW_RECENT_MIN * 60);
  return { passages, moving: passedRecently || (recent.length >= 2 && Math.max(...recent) - Math.min(...recent) >= NOW_MOVING_M) };
}

export function routeNow(input: {
  snapshots: readonly NowSnapshot[];
  routeIds: readonly string[];
  directions: readonly NowDirection[];
  nowSec: number;
  cutoffs?: Cutoffs;
  /**
   * CIV-4314, CIV-4350: each vehicle's next stop (or the stop it's at) as the Live map's card names it. A vehicle's last
   * stop passed is then the latest one it passed before that stop on its line, so route_now never puts a car behind its
   * own last stop passed, or names one stop as both its last passed and its next.
   */
  nextStopOf?: (vehicleId: string) => string | null | undefined;
}): RouteNow {
  const c = input.cutoffs ?? DEFAULT_CUTOFFS;
  const from = input.nowSec - NOW_WINDOW_MIN * 60;
  const ids = new Set(input.routeIds);
  const snaps = input.snapshots.filter(s => s.capturedAt >= from && s.capturedAt <= input.nowSec).sort((a, b) => a.capturedAt - b.capturedAt);
  const newest = snaps.at(-1) ?? null;
  const ageSec = newest ? input.nowSec - newest.capturedAt : null;
  const stale = ageSec == null || ageSec > LIVE_STALE_SEC;
  const base = { asOf: newest?.capturedAt ?? null, ageSec, stale, windowMin: NOW_WINDOW_MIN, cutoffs: c };
  if (stale || !newest) return { ...base, directions: [] };

  // Each run (a vehicle on one trip) as its samples in time order.
  const runs = new Map<string, { id: string; d: number | null; samples: PositionSample[]; now: boolean }>();
  for (const s of snaps) for (const v of s.vehicles) {
    if (!ids.has(v.r)) continue;
    const key = `${v.id}|${v.tripId ?? ''}`;
    const run = runs.get(key) ?? runs.set(key, { id: v.id, d: v.d, samples: [], now: false }).get(key)!;
    const t = reportedAt(v, s.capturedAt);
    if (!run.samples.length || run.samples[run.samples.length - 1].t < t) run.samples.push({ t, lat: v.lat, lon: v.lon });
    if (v.d != null) run.d = v.d;
    if (s === newest && reportsNow(v, s.capturedAt, input.nowSec)) run.now = true;
  }

  const patterns = input.directions.flatMap(d => d.patterns.map((p, i) => ({ dir: d.directionId, pattern: patternOf(`${d.directionId}-${i}`, d.directionId, p) })));
  const passed = new Map<number, Map<string, Array<{ t: number; vid: string }>>>(input.directions.map(d => [d.directionId, new Map()]));
  const counts = new Map<number, { moving: number; standing: number; ids: string[] }>(input.directions.map(d => [d.directionId, { moving: 0, standing: 0, ids: [] }]));
  type Last = NowDirectionFigures['lastPassedNow'][number] & { along: number };
  const lasts = new Map<number, Last[]>(input.directions.map(d => [d.directionId, []]));
  // #1573: per stop, the latest time a vehicle passed a stop beyond it having passed one before it, without being seen at it.
  const wentPast = new Map<number, Map<string, number>>(input.directions.map(d => [d.directionId, new Map()]));
  const stopNames = new Map(input.directions.flatMap(d => d.patterns.flat().map(s => [s.stopId, s.name] as const)));
  for (const run of runs.values()) {
    // The pattern the vehicle was seen passing most stops on (feeds' direction ids don't always match the timetable's);
    // the feed's own direction only settles a tie, such as a vehicle that has passed no stop yet.
    let best: { dir: number; pattern: Pattern; passages: ReturnType<typeof place>['passages']; moving: boolean } | null = null;
    for (const p of patterns) {
      const r = place(run.samples, p.pattern);
      if (!best || r.passages.length > best.passages.length || (r.passages.length === best.passages.length && p.dir === run.d && best.dir !== run.d)) best = { dir: p.dir, pattern: p.pattern, ...r };
    }
    if (!best || (!best.passages.length && run.d !== best.dir)) continue;
    const at = passed.get(best.dir)!;
    for (const x of best.passages) (at.get(x.stopId) ?? at.set(x.stopId, []).get(x.stopId)!).push({ t: x.t, vid: run.id });
    const alongAt = new Map(best.pattern.stops.map(s => [s.stopId, s.along]));
    const inOrder = [...best.passages].sort((x, y) => x.t - y.t);
    const past = wentPast.get(best.dir)!;
    for (let i = 1; i < inOrder.length; i++) {
      const a = alongAt.get(inOrder[i - 1].stopId)!, b = alongAt.get(inOrder[i].stopId)!;
      for (const s of best.pattern.stops) if (s.along > a && s.along < b && (past.get(s.stopId) ?? -Infinity) < inOrder[i].t) past.set(s.stopId, inOrder[i].t);
    }
    if (run.now) {
      const n = counts.get(best.dir)!; if (best.moving) n.moving++; else n.standing++; n.ids.push(run.id);
      // CIV-3242: its latest stop passed, and how far that stop is from its line's end, to put the line's vehicles in
      // order. Measured back from the end, so branches and short turns that start in different places but end at the same
      // terminal line up (504 trips to Dundas West from Broadview and from Distillery).
      const alongOf = (stopId: string) => best.pattern.stops.find(s => s.stopId === stopId)?.along ?? 0;
      const nextName = input.nextStopOf?.(run.id)?.trim();
      const next = nextName ? best.pattern.stops.find(s => stopNames.get(s.stopId) === nextName) : undefined;
      const before = next ? best.passages.filter(x => alongOf(x.stopId) < next.along) : best.passages;
      const last = before.reduce<(typeof best.passages)[number] | null>((m, x) => (!m || x.t > m.t ? x : m), null);
      const end = best.pattern.stops.at(-1)?.along ?? 0;
      const along = last ? alongOf(last.stopId) - end : -Infinity;
      // CIV-5162 (#1593): the map's next stop can sit several stops past the last one seen passed (TTC 504's 4632: Shaw St
      // passed, King & Bay next, 12 stops on), so the answer says how many stops lie between rather than reading as adjacent.
      // Atlas-Internal#2126: a next stop the matched pattern doesn't have (a Distillery trip's stops, for a car bound for Broadview
      // seen only on the shared part) is counted along a pattern of the same direction that has both stops.
      const betweenOn = (stops: Pattern['stops'], to: { along: number } | undefined, from: { along: number } | undefined) => (to && from ? stops.filter(s => s.along > from.along && s.along < to.along).length : 0);
      const dirId = best.dir;
      const other = nextName && !next && last ? patterns.filter(p => p.dir === dirId).map(p => ({ stops: p.pattern.stops, to: p.pattern.stops.find(s => stopNames.get(s.stopId) === nextName), from: p.pattern.stops.find(s => s.stopId === last.stopId) })).find(p => p.to && p.from && p.to.along > p.from.along) : undefined;
      const between = next && last ? betweenOn(best.pattern.stops, next, { along: alongOf(last.stopId) }) : other ? betweenOn(other.stops, other.to, other.from) : 0;
      lasts.get(best.dir)!.push({ vehicleId: run.id, stop: last ? stopNames.get(last.stopId) ?? null : null, passedAt: last?.t ?? null, moving: best.moving, along, ...(between ? { stopsNotSeenPassed: between } : {}) });
    }
  }

  const directions = input.directions.map((dir): NowDirectionFigures => {
    const at = passed.get(dir.directionId)!;
    const stopInfo = new Map(dir.patterns.flat().map(s => [s.stopId, s]));
    // Each stop's passing times, one per vehicle visit.
    const times = new Map<string, number[]>();
    for (const [stopId, xs] of at) {
      const kept: Array<{ t: number; vid: string }> = [];
      for (const x of xs.sort((a, b) => a.t - b.t)) if (!kept.some(k => k.vid === x.vid && x.t - k.t < SAME_VEHICLE_SEC)) kept.push(x);
      times.set(stopId, kept.map(k => k.t));
    }
    let n = 0, bunched = 0, gapped = 0;
    for (const [stopId, ts] of times) for (let i = 1; i < ts.length; i++) {
      n++;
      const k = gapKind(ts[i] - ts[i - 1], stopInfo.get(stopId)?.scheduledGapMin ?? null, c);
      if (k === 'bunched') bunched++; else if (k === 'gapped') gapped++;
    }
    // Each stop now: bunched (the last two passed close, recently) and the wait since the last vehicle.
    type StopNow = { bunchedMin: number | null; minAgo: number | null; waitMin: number; atLeast: boolean; scheduledGapMin: number | null; wentPast: boolean };
    const past = wentPast.get(dir.directionId)!;
    const now = new Map<string, StopNow>();
    let closest: { stop: string; seconds: number } | null = null;
    // A pattern's first stop is left out: a vehicle waiting at the terminal is seen leaving it only roughly.
    const firsts = new Set(dir.patterns.map(p => p[0].stopId));
    for (const s of stopInfo.values()) {
      if (s.scheduledGapMin == null || firsts.has(s.stopId)) continue; // no service scheduled here this period
      const ts = times.get(s.stopId) ?? [];
      const last = ts.at(-1), prev = ts.at(-2);
      const recentPair = last != null && prev != null && input.nowSec - last <= NOW_RECENT_MIN * 60;
      if (recentPair && (!closest || last! - prev! < closest.seconds)) closest = { stop: s.name, seconds: last! - prev! };
      const bunchedNow = recentPair && gapKind(last! - prev!, s.scheduledGapMin, c) === 'bunched';
      now.set(s.stopId, {
        // Rounded down, so a gap just under the cutoff never reads as the cutoff itself ("2 min" for 1.97).
        bunchedMin: bunchedNow ? Math.floor(((last! - prev!) / 60) * 10) / 10 : null, minAgo: bunchedNow ? roundTenth((input.nowSec - last!) / 60) : null,
        waitMin: roundTenth((input.nowSec - (last ?? from)) / 60), atLeast: last == null, scheduledGapMin: s.scheduledGapMin,
        wentPast: (past.get(s.stopId) ?? -Infinity) > (last ?? -Infinity),
      });
    }
    const isGapped = (x: StopNow) => !x.atLeast && !x.wentPast && isLongGap(x.waitMin, x.scheduledGapMin, c.gappedFactor);
    const stretches = (flag: (x: StopNow) => boolean, make: (run: NowStop[], xs: StopNow[]) => NowStretch) => {
      const out: NowStretch[] = [];
      // A stop shows in one stretch only, though every pattern through a shared trunk finds it: a branch's stretch
      // starts where the trunk's ended.
      const shown = new Set<string>();
      for (const p of dir.patterns) {
        let run: NowStop[] = [];
        const flush = () => {
          if (run.length) { out.push(make(run, run.map(s => now.get(s.stopId)!))); for (const s of run) shown.add(s.stopId); }
          run = [];
        };
        for (const s of p) { const x = now.get(s.stopId); if (x && flag(x) && !shown.has(s.stopId)) run.push(s); else flush(); }
        flush();
      }
      return out;
    };
    const ends = (run: NowStop[]) => ({ fromStop: run[0].name, toStop: run[run.length - 1].name, stops: run.length, stopNames: run.map(s => s.name) });
    const bunchedNow = stretches(x => x.bunchedMin != null, (run, xs) => {
      const k = xs.reduce((m, x) => (x.bunchedMin! < m.bunchedMin! ? x : m));
      return { ...ends(run), minutes: k.bunchedMin!, minAgo: Math.min(...xs.map(x => x.minAgo!)), scheduledGapMin: k.scheduledGapMin };
    });
    const gappedNow = stretches(isGapped, (run, xs) => {
      const k = xs.reduce((m, x) => (x.waitMin > m.waitMin ? x : m));
      return { ...ends(run), minutes: k.waitMin, scheduledGapMin: k.scheduledGapMin };
    });
    const noneSeen = stretches(x => x.atLeast && !x.wentPast, (run, xs) => ({ ...ends(run), minutes: NOW_WINDOW_MIN, scheduledGapMin: xs[0].scheduledGapMin }))
      .map(({ fromStop, toStop, stops, stopNames, scheduledGapMin }) => ({ fromStop, toStop, stops, stopNames, scheduledGapMin }));
    const wentPastNow = stretches(x => x.wentPast, run => ({ ...ends(run), minutes: 0, scheduledGapMin: null }))
      .map(({ fromStop, toStop, stops, stopNames }) => ({ fromStop, toStop, stops, stopNames }));
    // CIV-5277 (Atlas-Internal#1636): a wait since the last vehicle that is already over the gapped cutoff (gappedNow) is a
    // gapped gap however it ends, so the half hour counts it: TTC 7 read gappedShare 0 beside a 20-minute wait on a 10-minute
    // schedule, as only gaps a second vehicle had closed were counted.
    for (const x of now.values()) if (isGapped(x)) { n++; gapped++; }
    const longest = [...now].filter(e => !e[1].atLeast && !e[1].wentPast).reduce<[string, StopNow] | null>((m, e) => (!m || e[1].waitMin > m[1].waitMin ? e : m), null);
    const cnt = counts.get(dir.directionId)!;
    return {
      directionId: dir.directionId,
      direction: dir.label,
      vehiclesNow: cnt.moving,
      standingNow: cnt.standing,
      vehicleIdsNow: cnt.ids,
      lastPassedNow: lasts.get(dir.directionId)!.sort((a, b) => b.along - a.along).map(({ along: _along, ...x }) => x),
      bunchedNow,
      closestNow: closest ? { stop: closest.stop, minutes: Math.floor((closest.seconds / 60) * 10) / 10, seconds: closest.seconds } : null,
      gappedNow,
      noneSeen,
      wentPastNow,
      longestWait: longest ? { stop: stopInfo.get(longest[0])!.name, minutes: longest[1].waitMin, scheduledGapMin: longest[1].scheduledGapMin } : null,
      lastHalfHour: n ? { gaps: n, bunchedShare: round3(bunched / n), gappedShare: round3(gapped / n) } : null,
    };
  });
  return { ...base, directions };
}
