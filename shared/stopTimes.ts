/**
 * CIV-7262: the one answer to when a run reached, stood at and left a stop in Live. History's delays, the vehicle card,
 * route_now, Speed, trip time and headways all take their stop times from here; only which of the three each reads differs.
 */
import { SEGMENT_DEFAULTS, stopPassages, type Pattern, type Projected, type StopPassage } from './segmentProjection.js';
import { HOLD_DEFAULTS, detectHolds, detectStandStills, type HoldEvent, type StandStill } from './segmentHolds.js';
import { delayStatus } from './liveDelayStatus.js';
import type { OnTimeWindow } from './rules/live.js';

/** The departure moment: the vehicle is this far past the stop. */
export const DEPARTURE_OFFSET_M = 25;

export interface StopTimes {
  /** When its position crossed the stop's point. Standing short of the point can make this late: see arrivedAt. */
  arrive: number | null;
  /** The first spell it stood at the stop (detectHolds), from `after` on when given. */
  stand: HoldEvent | null;
  /** When it was first DEPARTURE_OFFSET_M past the stop; at the line's first stop, past where it last stood there (leftFirstStop). */
  leave: number | null;
}

export interface StopPick {
  /** One unbroken leg of the run (legs split at an off-line report); the whole run when left out. */
  leg?: number;
  /** A stop passed twice (a loop's first and last stop): which time counts. Default: the first. */
  keep?: 'first' | 'last';
  after?: number;
}

export interface RunStopTimes {
  /** Every stop's arrive time, per leg, in pattern order. */
  readonly arrivals: StopPassage[][];
  /** Every stop's leave time, per leg, in pattern order. */
  readonly departures: StopPassage[][];
  readonly stands: HoldEvent[];
  at(stopId: string, pick?: StopPick): StopTimes;
}

/** A value worked out on first use: most callers read only one of the three. */
function once<T>(make: () => T): () => T {
  let value: T | undefined;
  return () => value ??= make();
}

/** Shortest wait counted at a line's first stop (seconds): two reports a minute apart in the same place. */
const FIRST_STOP_WAIT_SEC = 60;
/** From here on (seconds), a wait just past the first stop is a bus waiting for its time; a shorter one can be a red light. */
const FIRST_STOP_LONG_WAIT_SEC = HOLD_DEFAULTS.minSec;

/**
 * CIV-7262 (#2291): a bus that pulls in and parks a little past its line's first stop crosses the departure point before it waits,
 * so its wait counted as part of the trip and an on-time start read early. Where it stood within reach of that stop after
 * crossing, it left when it moved DEPARTURE_OFFSET_M on from the last place it stood; until it is seen there, it hasn't left. First stop only: past any other
 * stop, a bus standing still can be at a red light. It can be here too: a bus that stood at the stop itself and then left started then, and standing
 * further on doesn't move that, unless it left early by its agency's on-time window (`start`) and then waited FIRST_STOP_LONG_WAIT_SEC or more.
 */
function leftFirstStop(legs: StopPassage[][], projected: Projected[], pattern: Pattern, offsetM: number, maxPerpM: number, trip?: TripStartDue): StopPassage[][] {
  const first = pattern.stops[0];
  if (!first || !legs.some(l => l[0]?.stopId === first.stopId)) return legs;
  const near = (along: number) => Math.abs(along - first.along) <= HOLD_DEFAULTS.nearM;
  const waits = detectStandStills(projected, pattern, { ...HOLD_DEFAULTS, minSec: FIRST_STOP_WAIT_SEC, maxPerpM })
    .filter(w => w.stopId === first.stopId && near(w.along));
  if (!waits.length) return legs;
  const pts = projected.filter(p => p.perpM <= maxPerpM);
  /** When it had moved `offsetM` on from where it stood; null: not seen there. */
  const movedOff = (wait: StandStill): number | null => {
    const from = pts.findLast(p => p.t <= wait.end)!;
    const on = pts.findIndex(p => p.t > wait.end && p.along >= from.along + offsetM);
    if (on < 0) return null;
    const a = pts[on - 1], b = pts[on];
    return b.t - a.t <= SEGMENT_DEFAULTS.maxBracketGapSec ? a.t + Math.max(0, (from.along + offsetM - a.along) / (b.along - a.along)) * (b.t - a.t) : wait.end;
  };
  const atStop = (w: StandStill) => w.along < first.along + offsetM;
  return legs.map(leg => {
    const [start, next] = leg;
    if (start?.stopId !== first.stopId) return leg;
    // Until it is out of the stop's reach: a later pass of the same place (a loop) is not this wait. One report away and back is a bad position.
    const gone = pts.find((p, i) => p.t > start.t && !near(p.along) && !(pts[i + 1] && near(pts[i + 1].along)))?.t ?? Infinity;
    const wait = waits.filter(w => w.end > start.t && w.start < gone).at(-1);
    if (!wait) return leg;
    const stood = !atStop(wait) && trip?.stopId === first.stopId ? waits.findLast(w => w.end < wait.start && atStop(w)) : undefined;
    const stoodUntil = stood && (stood.end <= start.t ? start.t : movedOff(stood));
    const short = wait.end - wait.start < FIRST_STOP_LONG_WAIT_SEC;
    const t = stoodUntil != null && (short || delayStatus((stoodUntil - trip!.due) / 60, trip!.window) !== 'early') ? stoodUntil : movedOff(wait);
    if (t == null) return next ? leg : leg.slice(1);
    return t > start.t && (!next || t < next.t) ? [{ ...start, t }, ...leg.slice(1)] : leg;
  });
}

/** When a trip was due to leave its first stop (epoch seconds), and its agency's on-time window. */
export interface TripStartDue { stopId: string; due: number; window?: OnTimeWindow }

export const tripStartDue = (times: readonly { stopId: string; dep: number }[], serviceDayStartSec: number, window?: OnTimeWindow): TripStartDue | undefined =>
  times.length ? { stopId: times[0].stopId, due: serviceDayStartSec + times[0].dep, window } : undefined;

/** One run's stop times on a pattern, from its projected positions. */
export function runStopTimes(
  projected: Projected[], pattern: Pattern,
  { offsetM = DEPARTURE_OFFSET_M, maxPerpM = SEGMENT_DEFAULTS.maxPerpM, start }: {
    offsetM?: number; maxPerpM?: number;
    /** When the trip was due to start: needed to tell a start from a red light just past the first stop. Left out, the last wait there counts. */
    start?: TripStartDue;
  } = {},
): RunStopTimes {
  const opts = { ...SEGMENT_DEFAULTS, maxPerpM };
  const arrivals = once(() => stopPassages(projected, pattern, opts, 0));
  const departures = once(() => leftFirstStop(stopPassages(projected, pattern, opts, offsetM), projected, pattern, offsetM, maxPerpM, start));
  const stands = once(() => detectHolds(projected, pattern));
  const maps = new Map<string, Map<string, number>>();
  const timeAt = (kind: 'arrive' | 'leave', stopId: string, { leg, keep = 'first' }: StopPick): number | null => {
    const key = `${kind}|${leg ?? 'all'}|${keep}`;
    let map = maps.get(key);
    if (!map) {
      const legs = kind === 'arrive' ? arrivals() : departures();
      map = new Map();
      for (const p of leg == null ? legs.flat() : legs[leg] ?? []) if (keep === 'last' || !map.has(p.stopId)) map.set(p.stopId, p.t);
      maps.set(key, map);
    }
    return map.get(stopId) ?? null;
  };
  return {
    get arrivals() { return arrivals(); },
    get departures() { return departures(); },
    get stands() { return stands(); },
    at: (stopId, pick = {}) => ({
      arrive: timeAt('arrive', stopId, pick),
      get stand() { return stands().find(h => h.stopId === stopId && h.start >= (pick.after ?? -Infinity)) ?? null; },
      leave: timeAt('leave', stopId, pick),
    }),
  };
}

/** CIV-4657: when a run arrived at a stretch's last stop: where it stood there before crossing its point, the spell's start; else the crossing. */
export function arrivedAt(standing: readonly HoldEvent[], stopId: string, left: number, crossed: number): number {
  const spell = standing.find(h => h.stopId === stopId && h.start > left && h.start < crossed);
  return spell ? spell.start : crossed;
}
