/**
 * CIV-7262: the one answer to when a run reached, stood at and left a stop in Live. History's delays, the vehicle card,
 * route_now, Speed, trip time and headways all take their stop times from here; only which of the three each reads differs.
 */
import { SEGMENT_DEFAULTS, stopPassages, type Pattern, type Projected, type StopPassage } from './segmentProjection.js';
import { HOLD_DEFAULTS, detectHolds, detectStandStills, type HoldEvent } from './segmentHolds.js';

/** The departure moment: the vehicle is this far past the stop. */
export const DEPARTURE_OFFSET_M = 25;

export interface StopTimes {
  /** When its position crossed the stop's point. Standing short of the point can make this late: see arrivedAt. */
  arrive: number | null;
  /** The first spell it stood at the stop (detectHolds), from `after` on when given. */
  stand: HoldEvent | null;
  /** When it was first DEPARTURE_OFFSET_M past the stop; at the line's first stop, past where it parked beyond it (leftFirstStop). */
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

/**
 * CIV-7262 (#2291): a bus that pulls in and parks a little past its line's first stop crosses the departure point before it waits,
 * so its wait counted as part of the trip and an on-time start read early. Where it stood still there (Live's own limits for a stand,
 * HOLD_DEFAULTS), it left when it moved DEPARTURE_OFFSET_M on from the last place it stood; until it is seen there, it hasn't left.
 * A bus that stood at the stop itself (two reports in a row in one place) left when it crossed that point after its last stand there,
 * early or not: standing further on can be a red light (Strategy, 2026-12-26). First stop only, for the same reason.
 */
function leftFirstStop(legs: StopPassage[][], projected: Projected[], pattern: Pattern, offsetM: number, maxPerpM: number): StopPassage[][] {
  const first = pattern.stops[0];
  if (!first || !legs.some(l => l[0]?.stopId === first.stopId)) return legs;
  const near = (along: number) => Math.abs(along - first.along) <= HOLD_DEFAULTS.nearM;
  const pts = projected.filter(p => p.perpM <= maxPerpM);
  const atStop = (p: Projected) => near(p.along) && p.along < first.along + offsetM;
  /** The report that ends each stand at the stop itself: the second of two in a row in one place. */
  const stands = pts.filter((q, i) => {
    const p = pts[i - 1];
    return p != null && atStop(p) && atStop(q) && Math.abs(q.along - p.along) <= HOLD_DEFAULTS.stillM && q.t - p.t <= HOLD_DEFAULTS.maxGapSec;
  });
  // Study only: START_FIX=60, near or 60near times the readings kept for CIV-7581: a wait from 60 seconds, a stop under 25 m on as still waiting, or both.
  const study = process.env.START_FIX ?? '1';
  const parked = detectStandStills(projected, pattern, { ...HOLD_DEFAULTS, ...(study.startsWith('60') ? { minSec: 60 } : {}), maxPerpM }).filter(w => w.stopId === first.stopId && near(w.along))
    .map(w => ({ start: w.start, last: pts.findLast(p => p.t <= w.end)! })).filter(w => !atStop(w.last));
  /** When it was `offsetM` past `from`, after `stood`; null: not seen there. One report away and back is a bad position, not a move. */
  const movedOff = (stood: number, from: number): number | null => {
    const out = from + offsetM, past = (p: Projected | undefined) => p != null && p.along >= out;
    const on = pts.findIndex((p, i) => p.t > stood && past(p) && (!pts[i + 1] || past(pts[i + 1])));
    if (on < 0) return null;
    const a = pts[on - 1], b = pts[on];
    return b.t - a.t <= SEGMENT_DEFAULTS.maxBracketGapSec ? a.t + Math.max(0, (out - a.along) / (b.along - a.along)) * (b.t - a.t) : stood;
  };
  return legs.map(leg => {
    const [start, next] = leg;
    if (start?.stopId !== first.stopId) return leg;
    // Until it is out of the stop's reach: a later pass of the same place (a loop) is not this wait. One report away and back is a bad position.
    const gone = pts.find((p, i) => p.t > start.t && !near(p.along) && !(pts[i + 1] && near(pts[i + 1].along)))?.t ?? Infinity;
    const later = parked.findLast(w => w.last.t > start.t && w.start < gone), last = stands.findLast(q => q.t < gone);
    const stand = study.endsWith('near') && last && later && later.last.t > last.t && later.last.along - last.along < offsetM ? undefined : last, wait = stand ? undefined : later;
    if (stand ? stand.t <= start.t : !wait) return leg;
    const t = stand ? movedOff(stand.t, first.along) : movedOff(wait!.last.t, wait!.last.along);
    if (t == null) return next ? leg : leg.slice(1);
    return t > start.t && (!next || t < next.t) ? [{ ...start, t }, ...leg.slice(1)] : leg;
  });
}

/** One run's stop times on a pattern, from its projected positions. */
export function runStopTimes(
  projected: Projected[], pattern: Pattern,
  { offsetM = DEPARTURE_OFFSET_M, maxPerpM = SEGMENT_DEFAULTS.maxPerpM }: { offsetM?: number; maxPerpM?: number } = {},
): RunStopTimes {
  const opts = { ...SEGMENT_DEFAULTS, maxPerpM };
  const arrivals = once(() => stopPassages(projected, pattern, opts, 0));
  const departures = once(() => {
    // Study only: START_FIX=0 times it as the live site does today.
    const legs = stopPassages(projected, pattern, opts, offsetM);
    return process.env.START_FIX === '0' ? legs : leftFirstStop(legs, projected, pattern, offsetM, maxPerpM);
  });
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
