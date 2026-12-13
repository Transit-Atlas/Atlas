import { describe, expect, it } from 'vitest';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { noTripsAtStopInPeriod } from '../../shared/stopRoutes';
import { keptRowWords } from '../../shared/keptRowWords';
import type { ShapeProperties } from '../../shared/cardTypes';

// CIV-4841: CyRide 2 toward Ontario / California, Late: no bus leaves 5102268 then, one leaves the measuring stop 5103003 at
// 23:01, and the stop card read "1 trip" (the measuring stop's count). The stop-edges file now says 0 there.
describe('a stop with no trips in a period never borrows the measuring stop\'s count (CIV-4841)', () => {
  const deps = new Map<string, number[]>([
    ['5103003', [8 * 60, 12 * 60, 23 * 60 + 1]],
    ['5102268', [8 * 60 + 5, 12 * 60 + 5]],
    ['station', []],
  ]);
  const edges = stopPeriodEdges(deps, '5103003', {}, ['5103003', '5102268', 'station'])!;

  it('writes [0, 0, 0] for the period the stop has no trips in, and nothing where its words match', () => {
    expect(edges['5102268']).toEqual({ late: [0, 0, 0] });
  });
  it('writes nothing for a stop with no departures of its own (a parent station)', () => {
    expect(edges.station).toBeUndefined();
  });
  it('the stop card reads no trips there, not "1 trip"', () => {
    const p = { departuresByHour: { 8: 1, 12: 1, 23: 1 }, departuresInDay: 3, stopPeriodEdges: edges } as unknown as ShapeProperties;
    expect(noTripsAtStopInPeriod(p, '5102268', 'late')).toBe(true);
    expect(keptRowWords(p, 'late', 'NONE', edges['5102268'].late)).toBe('NONE');
    expect(noTripsAtStopInPeriod(p, '5102268', 'amPeak')).toBe(false);
  });
});
