import { describe, it, expect } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { stopOwnTripsFigure } from '../stopOwnReads';
import { stopRowHeadway, type StopBranch } from '../stopRoutes';
import { MIN_SCHEDULE_DEPARTURES } from '../rules/frequency';

// CIV-4832 B (Ryan, 2026-12-09, picked 1): a stop card row reads its own buses at that stop, with a number only at 3 or more.
const row = (trips: number, hw: number | undefined) => ({
  stopOwnDepartures: { s1: { amPeak: trips } },
  ...(hw != null ? { stopOwnPeriodHeadways: { s1: { amPeak: hw } } } : {}),
}) as unknown as ShapeProperties;

describe('stop row from its own buses at the stop (CIV-4832 B)', () => {
  it('reads the own buses at the stop from the settled minimum up', () => {
    expect(stopOwnTripsFigure(row(MIN_SCHEDULE_DEPARTURES, 30), 's1', 'amPeak')).toBe(30);
    expect(stopOwnTripsFigure(row(MIN_SCHEDULE_DEPARTURES - 1, 30), 's1', 'amPeak')).toBeNull();
    expect(stopOwnTripsFigure(row(5, undefined), 's1', 'amPeak')).toBeNull();
  });

  it('still reads the wait of 3 buses over an hour apart: stopThreeTrips turns that row into its trips (CIV-6924)', () => {
    expect(stopOwnTripsFigure(row(3, 81), 's1', 'amPeak')).toBe(81);
  });

  it('leaves data with no own count at the stop, all day and Overnight to the existing rules', () => {
    expect(stopOwnTripsFigure(row(3, 30), 'other', 'amPeak')).toBeUndefined();
    expect(stopOwnTripsFigure(row(3, 30), 's1', 'all')).toBeUndefined();
    expect(stopOwnTripsFigure(row(3, 30), 's1', 'overnight')).toBeUndefined();
  });

  it('never fills a row with too few buses from the stop pooled figure', () => {
    const b = { rKey: 'r', headsign: 'X', directionId: 0, service: { value: 10, byPeriod: { amPeak: 10 } }, rowHeadway: null, ownTripsAtStop: true } as unknown as StopBranch;
    expect(stopRowHeadway(b, 'amPeak')).toBeNull();
    expect(stopRowHeadway({ ...b, rowHeadway: 40 }, 'amPeak')).toBe(40);
  });
});
