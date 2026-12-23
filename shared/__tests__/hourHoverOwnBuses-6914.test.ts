import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { routeCardRowValue } from '../routeCardRowValue';

// CIV-6914: hovering a chart hour on SEPTA 57 northbound turned the Fern Rock row from "every 61 min" to "every 15 min", the
// Shared stretch's figure. Figures cut from release-mxyshaqh: weekday, measured at stop 17626.
const hours = Object.fromEntries(Array.from({ length: 19 }, (_, i) => [i + 6, 4]));
const main = {
  stops: 127, refStop: '17626', trips: 76, departuresByHour: hours,
  hourly: Object.fromEntries(Object.keys(hours).map(h => [h, 15])),
  rows: { longestGap: {}, cadence: { amPeak: 15, midday: 15, pmPeak: 15, evening: 20, late: 30 }, consistent: ['amPeak', 'midday', 'pmPeak', 'evening', 'late'], hourly: Object.fromEntries(Object.keys(hours).map(h => [h, 15])) },
};
const row = (over: Record<string, unknown> = {}) => readCardAtMapStop({
  stretchRole: 'main', tier: '15', headwayByPeriod: { midday: 61 }, departuresByHour: Object.fromEntries(Object.keys(hours).map(h => [h, 1])),
  stopOwnDepartures: { 17626: { amPeak: 3, midday: 6, pmPeak: 2, evening: 4, late: 1 } },
  stopOwnPeriodHeadways: { 17626: { amPeak: 60, midday: 61, evening: 61 } },
  stretchMeta: { main, tails: [] }, ...over,
} as unknown as ShapeProperties);
const at = (d: ShapeProperties, hoveredHour: number | null) =>
  routeCardRowValue(d, { period: 'midday', hoveredHour, stretchMode: true, noRegularService: false, maxHeadway: Infinity });

describe('a hovered hour never puts the shared stretch’s figure on a destination row (CIV-6914)', () => {
  it('keeps the row’s own buses’ wait, for that hour’s part of the day', () => {
    expect(at(row(), null).headway).toBe(61);
    expect(at(row(), 12).headway).toBe(61);
    expect(at(row(), 7).headway).toBe(60);
  });
  it('reads trips and hours where too few of its own buses run then for a number', () => {
    const v = at(row(), 16);
    expect(v.headway).toBeUndefined();
    expect(v.edgeText).toMatch(/trip/);
  });
  it('reads Irregular where the row has no buses of its own then', () => {
    const v = at(row({ noOwnServiceByPeriod: ['late'] }), 23);
    expect(v).toMatchObject({ rowNoRegular: true, isLimited: true });
    expect(v.headway).toBeUndefined();
    expect(v.edgeText).toBeUndefined();
  });
  it('still reads the hour’s own figure where every bus on the stretch is the row’s', () => {
    expect(at(row({ stopOwnDepartures: { 17626: { midday: 24 } } }), 12).headway).toBe(15);
  });
});
