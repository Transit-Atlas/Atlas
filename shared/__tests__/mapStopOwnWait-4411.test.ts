import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { rowOwnPeriodNumber } from '../rowTrips';
import { rowStretchTripShare } from '../stretchCard';

// CIV-4411: the route card reads each row at its map stop (readCardAtMapStop), which swaps in the stretch's waits and trips.
// CIV-4280's own-wait rule must still read the row's own (NJT 165 Saturday morning to Westwood: own every 30, stretch every 10).
describe('own-wait inputs survive the map-stop read (CIV-4411)', () => {
  const row = {
    stretchRole: 'main',
    headwayByPeriod: { amPeak: 30 },
    departuresByHour: { 7: 2, 8: 2 },
    stretchMeta: {
      main: {
        stops: 20, refStop: 'a', trips: 40,
        departuresByHour: { 6: 4, 7: 6, 8: 6 },
        rows: { cadence: { amPeak: 10 } },
      },
      tails: [],
    },
  } as unknown as ShapeProperties;

  it('keeps the row own number and trip share after the stretch figures are swapped in', () => {
    const read = readCardAtMapStop(row);
    expect(read.headwayByPeriod?.amPeak).toBe(10);
    expect(rowOwnPeriodNumber(read, 'amPeak')).toBe(30);
    const share = rowStretchTripShare(read, 'amPeak');
    expect(share).toBe(rowStretchTripShare(row, 'amPeak'));
    expect(share).toBeLessThan(1);
  });
});
