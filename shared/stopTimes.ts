/**
 * CIV-7262: the one answer to when a run reached, stood at and left a stop in Live. History's delays, the vehicle card,
 * route_now, Speed, trip time and headways all take their stop times from here; only which of the three each reads differs.
 */
import { SEGMENT_DEFAULTS, stopPassages, type Pattern, type Projected, type StopPassage } from './segmentProjection.js';
import { detectHolds, type HoldEvent } from './segmentHolds.js';

/** The departure moment: the vehicle is this far past the stop. */
export const DEPARTURE_OFFSET_M = 25;

export interface StopTimes {
  /** When its position crossed the stop's point. Standing short of the point can make this late: see arrivedAt. */
  arrive: number | null;
  /** The first spell it stood at the stop (detectHolds), from `after` on when given. */
  stand: HoldEvent | null;
  /** When it was first DEPARTURE_OFFSET_M past the stop. */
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

/** One run's stop times on a pattern, from its projected positions. */
export function runStopTimes(
  projected: Projected[], pattern: Pattern,
  { offsetM = DEPARTURE_OFFSET_M, maxPerpM = SEGMENT_DEFAULTS.maxPerpM }: { offsetM?: number; maxPerpM?: number } = {},
): RunStopTimes {
  const opts = { ...SEGMENT_DEFAULTS, maxPerpM };
  const arrivals = once(() => stopPassages(projected, pattern, opts, 0));
  const departures = once(() => stopPassages(projected, pattern, opts, offsetM));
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
