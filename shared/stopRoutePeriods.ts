import { MINUTES_PER_DAY, PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey } from './config';
import { DAY_TYPES, type DayType } from './dayTypes';

/**
 * CIV-1052: which periods each route stops at a stop in, per day type, so the stop card can say
 * "No trips from {range}" only where the schedule proves the route has none. One number per
 * route on the stop point (`routePeriodBits`, parallel to `routeIds`): bit day * 6 + period, in
 * DAY_TYPES and PERIOD_KEYS order (Weekday amPeak is bit 0, Sunday overnight bit 17).
 */

export function stopRoutePeriodBit(day: DayType, period: PeriodKey): number {
  return 1 << (DAY_TYPES.indexOf(day) * PERIOD_KEYS.length + PERIOD_KEYS.indexOf(period));
}

/** The day's bits for every period a visit between these minutes (inclusive) can fall in; an early time can also be the night before (02:00 as 26:00). */
export function stopRoutePeriodBitsForSpan(day: DayType, start: number, end: number): number {
  let bits = 0;
  for (const key of PERIOD_KEYS) {
    const { start: ps, end: pe } = PERIOD_MINUTES[key];
    for (const shift of [0, MINUTES_PER_DAY, -MINUTES_PER_DAY]) {
      if (start + shift < pe && end + shift >= ps) bits |= stopRoutePeriodBit(day, key);
    }
  }
  return bits;
}

/**
 * Whether the routes' stop points prove no trip in the period: false when any bit is set, true when every
 * value is known and none is set, null when any value is missing (data from before the field: no claim).
 */
export function noTripsInPeriod(values: ReadonlyArray<number | null | undefined>, day: DayType, period: PeriodKey): boolean | null {
  if (values.length === 0 || values.some(v => typeof v !== 'number')) return null;
  const bit = stopRoutePeriodBit(day, period);
  return !values.some(v => ((v as number) & bit) !== 0);
}

/**
 * CIV-7880 (Strategy, December 28, 2026): "Near you lists a route only where at least one of its trips stops within 200 m in that part of the
 * day." Whether a route stops at a stop then, by the stop point's mark for it; over the whole day, in any part of it. With no mark it isn't
 * known, so it counts as stopping. NYC Subway 4 at Bleecker St: late at night only. For any list of routes near a place (the app, Atlas Studio).
 */
export function routeStopsHereThen(mark: number | null | undefined, day: DayType, period: PeriodKey | 'all'): boolean {
  return (period === 'all' ? PERIOD_KEYS : [period]).some(part => noTripsInPeriod([mark], day, part) !== true);
}

/**
 * CIV-1052, CIV-5730: each route's routePeriodBits across a stop and its siblings (undefined where a point has none), the
 * buildStopRoutes input that lists a route with trips here but no number. The app's stop card and the MCP both read it here.
 */
export function stopRoutePeriodBits(points: ReadonlyArray<{ routeIds?: unknown; routePeriodBits?: unknown }>): Map<string, Array<number | undefined>> {
  const byRoute = new Map<string, Array<number | undefined>>();
  for (const p of points) {
    const rids: string[] = Array.isArray(p.routeIds) ? p.routeIds.map(String) : [];
    const bits: unknown[] | undefined = Array.isArray(p.routePeriodBits) ? p.routePeriodBits : undefined;
    rids.forEach((rid, i) => {
      const list = byRoute.get(rid) ?? [];
      list.push(typeof bits?.[i] === 'number' ? bits[i] as number : undefined);
      byRoute.set(rid, list);
    });
  }
  return byRoute;
}
