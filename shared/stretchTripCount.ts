import { decodeStopRuns } from './stopRuns';
import { directionStretch } from './measuringStop';
import { rowBoardsAt } from './ownDepartures';
import type { ShapeProperties } from './cardTypes';
import type { PeriodKey } from './rules/periods';

const stretchMainOf = (direction: readonly ShapeProperties[]) => direction.find(d => d.stretchRole === 'main' && d.stopOrder?.length) ?? direction.find(d => d.stopOrder?.length);

/** Whether the count at the direction's map stop holds buses that only arrive there in the period (CIV-5837). */
export function countsArrivals(direction: readonly ShapeProperties[], period: PeriodKey): boolean {
  const main = stretchMainOf(direction);
  const ref = main && directionStretch(main)?.refStop;
  return ref != null && direction.some(d => d.arriveOnlyStops?.includes(ref) && (d.stopOwnDepartures?.[ref]?.[period] ?? 0) > 0);
}

/**
 * CIV-6775: whether nobody can board at the stop the direction's stretch is read at (Metro Transit 698; MBTA's Hingham/Hull ferry at Long
 * Wharf). A Shared stretch line read there would describe buses people can only leave.
 */
export function stretchStopOnlyDropsOff(direction: readonly ShapeProperties[]): boolean {
  const main = stretchMainOf(direction);
  const ref = main && directionStretch(main)?.refStop;
  return ref != null && direction.some(d => d.dropOffOnlyStops?.includes(ref));
}

/**
 * CIV-6775 (Strategy, 2026-12-23: "Use the count at the stop on the stretch that all those buses leave from. If the stretch's stops don't
 * agree and you can't tell, that card keeps main's reading"): how many buses run on a direction's shared stretch in a period, for the line that says
 * their trips. `atMapStop` is the count at the map's stop. It stands where no stop of the stretch has more buses over the day;
 * otherwise the stops with the most say it, where they all say the same (Lincoln 52, weekday AM peak: 2 at the map's stop, which 2 of the day's 14
 * buses miss, 3 at the rest). Null where it can't be told: those stops differ, or they count fewer than the map's stop
 * (buses under a sign with no counts of its own), or there are no counts. Buses nobody can board at a stop aren’t counted there (CIV-5837; BC
 * Ferries Southern Gulf Islands at Village Bay, Saturday AM peak: 3 call, 2 leave).
 */
export function stretchTripCount(direction: readonly ShapeProperties[], period: PeriodKey, atMapStop: number): number | null {
  const main = stretchMainOf(direction);
  const ref = main && directionStretch(main)?.refStop;
  if (!main || ref == null) return null;
  const onStretch = decodeStopRuns(main.trunkStopMask);
  const stops = new Set(main.stopOrder!.filter((_, i) => onStretch.length !== main.stopOrder!.length || onStretch[i] === 1));
  // A sign's patterns each carry the whole sign's counts, so a sign counts once at a stop and period.
  const bySign = new Map<string, Record<string, Partial<Record<PeriodKey, number>>>>();
  for (const d of direction) {
    const counts = bySign.get(d.headsign ?? '') ?? {};
    for (const [stop, periods] of Object.entries(d.stopOwnDepartures ?? {})) {
      if (!rowBoardsAt(d, stop)) continue;
      const there = counts[stop] ??= {};
      for (const [key, n] of Object.entries(periods) as Array<[PeriodKey, number]>) there[key] = Math.max(there[key] ?? 0, Number(n) || 0);
    }
    bySign.set(d.headsign ?? '', counts);
  }
  const at = new Map<string, { day: number; now: number }>();
  for (const counts of bySign.values()) {
    for (const [stop, periods] of Object.entries(counts)) {
      const sum = at.get(stop) ?? { day: 0, now: 0 };
      for (const n of Object.values(periods)) sum.day += Number(n) || 0;
      sum.now += Number(periods[period]) || 0;
      at.set(stop, sum);
    }
  }
  const counted = [...stops].flatMap(stop => at.get(stop) ?? []);
  if (counted.length === 0) return null;
  const most = Math.max(...counted.map(c => c.day));
  if (!countsArrivals(direction, period) && (at.get(ref)?.day ?? 0) >= most) return atMapStop;
  const says = new Set(counted.filter(c => c.day === most).map(c => c.now));
  const [only] = says;
  return says.size === 1 && only >= atMapStop ? only : null;
}
