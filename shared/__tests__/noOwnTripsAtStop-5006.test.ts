import { describe, it, expect } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { noTripsAtStopInPeriod } from '../stopRoutes';

// CIV-5006 (#1544): Winnipeg BLUE to Downtown at stop 60029 read "16 trips from 6–9 AM": its AM trips start further along the
// route and none pass the stop. Its own buses at the stop (CIV-4832 B) number none, so the row has no trips there.
const row = (own: Partial<Record<string, number>> | undefined) => ({
  stopPeriodHeadways: { s1: { amPeak: 10, midday: 12 } },
  stopPeriodCoverageHeadways: { s1: { amPeak: 10, midday: 12 } },
  ...(own ? { stopOwnDepartures: { s1: own } } : {}),
}) as unknown as ShapeProperties;

describe('a row with no buses of its own at the stop has no trips there (CIV-5006)', () => {
  it('no own buses in the period: no trips at the stop, though the stop pools the direction’s other buses', () => {
    expect(noTripsAtStopInPeriod(row({ midday: 12 }), 's1', 'amPeak')).toBe(true);
    expect(noTripsAtStopInPeriod(row({ amPeak: 0, midday: 12 }), 's1', 'amPeak')).toBe(true);
  });
  it('own buses in the period, or data without own counts, read as before', () => {
    expect(noTripsAtStopInPeriod(row({ midday: 12 }), 's1', 'midday')).toBe(false);
    expect(noTripsAtStopInPeriod(row(undefined), 's1', 'amPeak')).toBe(false);
    expect(noTripsAtStopInPeriod(row({ midday: 12 }), 's1', 'all')).toBe(false);
  });
});
