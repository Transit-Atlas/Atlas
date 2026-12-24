/** Per-segment running-time observations, time bands and the shared median/percentile helpers. Split from segmentDelay.ts (CIV-4113). */
import { averageGap, collapseBunched } from './combinedService.js';
import { TIME_PERIODS, type PeriodKey } from './config.js';
import type { Pattern, StopPassage } from './segmentProjection.js';

export interface SegmentObservation {
  fromStopId: string;
  toStopId: string;
  directionId: number;
  departT: number;
  actualSec: number;
  date: string;
}

/** Consecutive pattern stops passed within one leg -> one observation per stop pair. */
export function segmentObservations(legs: StopPassage[][], pattern: Pattern, date: string): SegmentObservation[] {
  const order = new Map(pattern.stops.map((s, i) => [s.stopId, i]));
  const out: SegmentObservation[] = [];
  for (const passages of legs) {
    for (let k = 0; k < passages.length - 1; k++) {
      const a = passages[k];
      const b = passages[k + 1];
      if (order.get(b.stopId)! !== order.get(a.stopId)! + 1) continue;
      const actualSec = b.t - a.t;
      if (actualSec <= 0) continue;
      out.push({ fromStopId: a.stopId, toStopId: b.stopId, directionId: pattern.directionId, departT: a.t, actualSec, date });
    }
  }
  return out;
}

/** Time bands are Atlas's shared periods (AM Peak 6-9, Midday 9-3, ...), so Live matches the map. */
export type TimeBand = PeriodKey;

export function bandForHour(hour: number): TimeBand {
  // Periods run 6:00 to 30:00 (6 a.m. the next day), as on the map.
  let h = ((hour % 24) + 24) % 24;
  if (h < TIME_PERIODS[0].startHour) h += 24;
  return TIME_PERIODS.find(p => h >= p.startHour && h < p.endHour)?.key ?? 'overnight';
}

/**
 * CIV-4860: the one median, of values already sorted ascending (the mean of the middle two for an even count). Empty input
 * gives undefined (NaN-free callers check length first). median, medianHeadway (shared/routeCardTrunk.ts) and the
 * pipeline's gap readings (pipeline/headway/gaps.ts) all read it.
 */
export function medianOfSorted(sorted: readonly number[]): number {
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

/** A median of waits in whole minutes: an odd count's middle value as it is, an even count's two middle values averaged and rounded. */
export function medianHeadway(values: readonly number[]): number {
  // The mean of the middle two is rounded to a whole minute (an odd count's middle value is kept as it is).
  const value = medianOfSorted([...values].sort((a, b) => a - b));
  return values.length % 2 === 1 ? value : Math.round(value);
}

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  return medianOfSorted([...xs].sort((a, b) => a - b));
}

/** CIV-6859 (Strategy, 2026-12-23): the middle wait between a window's departures, or the average where that is longer, whole; null under two departures. */
export function middleOrAverageWait(inWindow: readonly number[]): number | null {
  const list = collapseBunched(inWindow);
  if (list.length < 2) return null;
  return Math.round(Math.max(median(list.slice(1).map((t, i) => t - list[i]))!, averageGap(list)));
}

/** Nearest-rank percentile (p in 0..1). */
export function percentile(xs: number[], p: number): number | null {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

export function segmentKey(fromStopId: string, toStopId: string): string {
  return `${fromStopId}>${toStopId}`;
}

/** Timetable A->B running time per (schedule key, segment, band): median seconds. */
export type ScheduledRunTimes = Map<string, Map<string, Map<TimeBand, number>>>;

export interface SegmentBandStat {
  trips: number;
  days: number;
  firstDate: string;
  lastDate: string;
  actualMedianSec: number;
  scheduledMedianSec: number;
  /** Median of (actual - scheduled) per pass; positive = loses time. */
  gainedMedianSec: number;
  /** 90th percentile of (actual - scheduled): 1 in 10 passes lose at least this much. */
  gainedP90Sec: number;
}

export interface SegmentStat {
  fromStopId: string;
  toStopId: string;
  directionId: number;
  bands: Partial<Record<TimeBand | 'all', SegmentBandStat>>;
}

/**
 * Per-segment, per-band stats. Each pass is compared with the timetable's
 * A->B time for its date's schedule and band; passes with no timetable
 * counterpart are dropped, not guessed.
 */
export function aggregateSegments(
  observations: SegmentObservation[],
  scheduled: ScheduledRunTimes,
  scheduleKeyForDate: (date: string) => string | null,
  hourOf: (epochSec: number) => number,
): SegmentStat[] {
  type Acc = { actual: number[]; sched: number[]; gained: number[]; days: Set<string> };
  const acc = new Map<string, { directionId: number; from: string; to: string; bands: Map<TimeBand | 'all', Acc> }>();
  for (const o of observations) {
    const sk = scheduleKeyForDate(o.date);
    if (!sk) continue;
    const key = segmentKey(o.fromStopId, o.toStopId);
    const band = bandForHour(hourOf(o.departT));
    const sched = scheduled.get(sk)?.get(key)?.get(band);
    if (sched == null) continue;
    let seg = acc.get(key);
    if (!seg) {
      seg = { directionId: o.directionId, from: o.fromStopId, to: o.toStopId, bands: new Map() };
      acc.set(key, seg);
    }
    for (const b of [band, 'all'] as const) {
      let a = seg.bands.get(b);
      if (!a) { a = { actual: [], sched: [], gained: [], days: new Set() }; seg.bands.set(b, a); }
      a.actual.push(o.actualSec);
      a.sched.push(sched);
      a.gained.push(o.actualSec - sched);
      a.days.add(o.date);
    }
  }
  const out: SegmentStat[] = [];
  for (const seg of acc.values()) {
    const bands: SegmentStat['bands'] = {};
    for (const [b, a] of seg.bands) {
      const days = [...a.days].sort();
      bands[b] = {
        trips: a.actual.length,
        days: days.length,
        firstDate: days[0],
        lastDate: days[days.length - 1],
        actualMedianSec: Math.round(median(a.actual)!),
        scheduledMedianSec: Math.round(median(a.sched)!),
        gainedMedianSec: Math.round(median(a.gained)!),
        gainedP90Sec: Math.round(percentile(a.gained, 0.9)!),
      };
    }
    out.push({ fromStopId: seg.from, toStopId: seg.to, directionId: seg.directionId, bands });
  }
  return out;
}
