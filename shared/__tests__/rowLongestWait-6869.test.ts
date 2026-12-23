import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { routeCardRowValue } from '../routeCardRowValue';
import { rowLongestWait } from '../rowLongestWait';

// CIV-6869: TTC 123 to Kipling via East Mall, weekday 6-9 AM: its own 13 buses come every 14 min (longest 15), on a stretch where
// three branches together come every 6 (longest 8). The line said "every 14 min" with a longest wait of 8.
const spread = (low: number, typical: number, high: number, buses: number) => ({ amPeak: { low, typical, high, buses } });
const stretch = { stops: 12, refStop: 'dundas', trips: 33, departuresByHour: { 6: 11, 7: 11, 8: 11 }, rows: { cadence: { amPeak: 6 }, longestGap: { amPeak: 8 }, consistent: ['amPeak'], gapSpread: spread(4, 6, 8, 33) } };
const row = (own: ReturnType<typeof spread> | undefined, count = 13) => readCardAtMapStop({
  stretchRole: 'main', headwayByPeriod: { amPeak: 14 }, maxGapByPeriod: { amPeak: 15 }, headwayByPeriodSustained: { amPeak: true }, departuresByHour: { 6: 5, 7: 4, 8: 4 },
  stopOwnDepartures: { dundas: { amPeak: count } }, stopOwnPeriodHeadways: { dundas: { amPeak: 14 } }, ...(own ? { periodGapSpread: own } : {}),
  stretchMeta: { main: stretch, tails: [] },
} as unknown as ShapeProperties);
const shown = (d: ShapeProperties) => routeCardRowValue(d, { period: 'amPeak', hoveredHour: null, stretchMode: true, noRegularService: false, maxHeadway: Infinity });

describe('a card row gives the longest wait of the buses its figure is read from (CIV-6869)', () => {
  it('its own, where the row shows its own buses, never the shared stretch\'s', () => {
    const d = row(spread(11, 14, 15, 13)), v = shown(d);
    expect(v).toMatchObject({ shownHeadway: 14, ownBuses: true });
    expect(rowLongestWait(d, 'amPeak', v)).toBe(15);
  });
  it('the stretch\'s, where the row shows the stretch\'s figure', () => {
    const d = row(spread(4, 6, 9, 33), 33), v = shown(d);
    expect(v.ownBuses).toBeUndefined();
    expect(rowLongestWait(d, 'amPeak', v)).toBe(8);
  });
  it('is never shorter than the figure shown: none is given instead', () => {
    expect(rowLongestWait(row(spread(5, 9, 12, 13)), 'amPeak', { shownHeadway: 14, ownBuses: true, rowNoRegular: false })).toBeNull();
    expect(rowLongestWait(row(undefined), 'amPeak', { shownHeadway: 14, rowNoRegular: false })).toBeNull();
    for (const every of [6, 8, 9, 14, 15, 16]) {
      for (const ownBuses of [true, undefined] as const) {
        const longest = rowLongestWait(row(spread(11, 14, 15, 13)), 'amPeak', { shownHeadway: every, ownBuses, rowNoRegular: false });
        if (longest != null) expect(longest).toBeGreaterThanOrEqual(every);
      }
    }
  });
});

describe('a line that reads Irregular gives the longest wait between its own trips, or none (CIV-6884)', () => {
  const irregular = { shownHeadway: undefined, rowNoRegular: true, edgeText: undefined, headwayLabel: undefined };
  it('none with no spread of its own, never the stretch\'s (TTC 25A weekday midday: 10 min, the 25B\'s buses)', () => {
    const d = row(undefined, 0);
    expect(d.periodGapSpread?.amPeak?.high).toBe(8);
    expect(rowLongestWait(d, 'amPeak', irregular)).toBeNull();
  });
  it('the gap between its two trips', () => {
    expect(rowLongestWait(row(spread(95, 95, 95, 2), 2), 'amPeak', irregular)).toBe(95);
  });
  it('the stretch\'s, where every bus on it is the line\'s own and the line publishes no spread (STL 903 weekday AM peak: 2 of 2)', () => {
    expect(rowLongestWait(row(undefined, 33), 'amPeak', irregular)).toBe(8);
    expect(rowLongestWait(row(undefined, 32), 'amPeak', irregular)).toBeNull();
  });
  it('the spread it already has, where the row was never read at a stretch', () => {
    const d = readCardAtMapStop({ periodGapSpread: spread(20, 45, 70, 4) } as unknown as ShapeProperties);
    expect(d.stretchRowPeriods).toBeUndefined();
    expect(rowLongestWait(d, 'amPeak', irregular)).toBe(70);
  });
  it('is unchanged where the line says when its buses run instead', () => {
    expect(rowLongestWait(row(spread(3, 14, 40, 13)), 'amPeak', { ...irregular, edgeText: 'every 30 min until 8 AM' })).toBe(8);
  });
});
