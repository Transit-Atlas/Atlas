import { describe, expect, it } from 'vitest';
import { routeRuns } from '../routeRuns';
import cases from './fixtures/first-bus-6737.json';

/** CIV-6737 (Atlas-Internal#2013): the first bus is the time a trip starts, never a time it passes a stop along the way. Rows from the Dec 2026 release. */
type Rows = Parameters<typeof routeRuns>[0];
const stretch = (first: number, last: number, departuresByHour: Record<string, number>) => ({ main: { departuresByHour, span: { first, last } } });

describe('routeRuns: the first bus (CIV-6737)', () => {
  it('Union City 8: where only some rows have a full-route bus, the earlier trip reads its 7:31 AM start, not 7:48 AM along the line', () => {
    const rows = [
      { directionId: 0, departuresByHour: { 8: 2, 13: 2, 14: 1, 15: 1 }, departureSpan: { first: 483, last: 901, gaps: [[493, 808]] }, tripStartFirst: 451, tripStartLast: 872, fullTripFirst: 782, fullTripLast: 872, stretchMeta: stretch(468, 886, { 7: 2, 13: 2, 14: 2 }) },
      { directionId: 1, departuresByHour: { 13: 2, 15: 2 }, departureSpan: { first: 817, last: 910, gaps: [[827, 900]] }, tripStartFirst: 483, tripStartLast: 901, stretchMeta: stretch(502, 917, { 8: 2, 13: 2, 15: 2 }) },
    ] as unknown as Rows;
    expect(routeRuns(rows, undefined)?.first).toBe(7 * 60 + 31);
  });

  it('Decatur 52: the hour stands, never a later exact time, where trips run in the hour before the first full-route bus', () => {
    // 5:45 AM is a short trip and the first full-route bus is 6:15. The rows can't tell that apart from TTC 25 on a Sunday, whose
    // full-route field misses six normal trips, so the first is left to the hour (the MCP checks it on the timetable, CIV-6783).
    const rows = [
      { directionId: 1, departuresByHour: { 5: 1, 6: 1, 7: 1, 18: 1 }, departureSpan: { first: 357, last: 1122 }, tripStartFirst: 345, tripStartLast: 1095, fullTripFirst: 375, fullTripLast: 1095 },
    ] as unknown as Rows;
    expect(routeRuns(rows, undefined)?.first).toBeUndefined();
    expect(routeRuns(rows, undefined)?.hours[0]).toBe(5);
  });

  // Every route-day that changed in the 10 agencies swept, pinned here because the MCP gate's snapshot holds older data. `was` is a time along the line.
  it.each(cases.cases)('$agency $route $day: the first bus is a trip start', ({ was, first, rows }) => {
    expect(routeRuns(rows as unknown as Rows, undefined)?.first).toBe(first);
    expect(first).toBeLessThan(was);
    expect(rows.flatMap(row => [row.tripStartFirst, (row as { fullTripFirst?: number | null }).fullTripFirst])).toContain(first);
  });
});
