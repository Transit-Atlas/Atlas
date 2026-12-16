import { describe, expect, it } from 'vitest';
import { SPARKLINE_HOURS } from '../../../shared/config';
import { hourBarEmphasis, hourChartLitPeriod, hourChartMaxFreq, stableBranchColors, stackHeadway } from '../../../shared/hourChartModel';
import type { ShapeProperties } from '../../hooks/useIntervalStats';

// CIV-1011 #10: one model for the route card's chart and every chart of its full-day view.
describe('hour chart model', () => {
  it('scale: the busiest hour of every series, never below the route floor', () => {
    expect(hourChartMaxFreq([{ 7: 20, 8: 10 }, { 7: 5 }], SPARKLINE_HOURS)).toBe(1 / 5);
    expect(hourChartMaxFreq([{ 7: 20 }], SPARKLINE_HOURS, 1 / 4)).toBe(1 / 4);
    expect(hourChartMaxFreq([{ 7: 20 }], SPARKLINE_HOURS, undefined)).toBe(1 / 20);
    expect(hourChartMaxFreq([{ 7: null, 8: 0, 9: undefined }], SPARKLINE_HOURS)).toBe(0);
  });

  it('emphasis: full in the selected period or with none selected, the lit band next, else faded', () => {
    expect(hourBarEmphasis(7, null, null)).toBe('active');
    expect(hourBarEmphasis(7, 'amPeak', null)).toBe('active');
    expect(hourBarEmphasis(12, 'amPeak', 'midday')).toBe('lit');
    expect(hourBarEmphasis(12, 'amPeak', null)).toBe('dim');
    expect(hourBarEmphasis(17, 'amPeak', 'midday')).toBe('dim');
  });

  it('lit band: the hovered period, else the selected one when it has bars (CIV-933)', () => {
    expect(hourChartLitPeriod('pmPeak', 'amPeak', { 7: 10 }, SPARKLINE_HOURS)).toBe('pmPeak');
    expect(hourChartLitPeriod(null, 'amPeak', { 7: 10 }, SPARKLINE_HOURS)).toBe('amPeak');
    expect(hourChartLitPeriod(null, 'midday', { 7: 10 }, SPARKLINE_HOURS)).toBeNull();
    expect(hourChartLitPeriod(null, null, { 7: 10 }, SPARKLINE_HOURS)).toBeNull();
  });
});

// CIV-3615: a branch stack's bar is the direction's trips in the hour at its main stretch, never the branches' waits
// added up (two every-16 branches are not 7.5 an hour if the stretch counts 8) nor the rows' end-stop counts summed.
describe('stackHeadway (CIV-3615)', () => {
  const main = (departuresByHour?: Record<number, number>) => ({ stretchMeta: { main: { stops: 10, refStop: 's', trips: 0, departuresByHour }, tails: [] } });
  const row = (headway: number, departures: number, meta = main({ 9: 8 })) =>
    ({ headwayByHour: { 9: headway }, departuresByHour: { 9: departures }, ...meta }) as unknown as ShapeProperties;
  const seg = [{}, {}];

  it('reads the main stretch count for the hour', () => {
    // TTC 29 northbound 9 AM: two branches every 16, each row counting 8 at their shared end stop.
    expect(stackHeadway([row(16, 8), row(16, 8)], seg, 9)).toBe(60 / 8);
  });

  it('is null with no segment, no count for the hour, or data without the counts', () => {
    expect(stackHeadway([row(16, 8)], [], 9)).toBeNull();
    expect(stackHeadway([row(16, 8)], seg, 10)).toBeNull();
    expect(stackHeadway([row(16, 8, main(undefined)), row(16, 8, main(undefined))], seg, 9)).toBeNull();
    expect(stackHeadway([row(16, 8, {} as never)], seg, 9)).toBeNull();
  });
});

describe('stableBranchColors (Compare, CIV-844)', () => {
  const f = (headsign: string, directionId: number, day = 'Weekday'): GeoJSON.Feature => ({ type: 'Feature', geometry: null as never, properties: { routeShortName: '504', headsign, directionId, dayType: day } });
  const features = [f('Roncesvalles and Queen', 1), f('Dundas West', 1), f('Dufferin Gate', 1), f('Dundas West', 1, 'Saturday'), f('Dufferin Gate', 1, 'Saturday'), f('Broadview', 0)];
  it('gives a destination the same colour whichever day the card shows', () => {
    const colorOf = stableBranchColors(features, '504')!;
    const dundas = colorOf({ headsign: 'Dundas West', directionId: 1 } as never, 0);
    expect(colorOf({ headsign: 'Dundas West', directionId: 1 } as never, 1)).toBe(dundas);
    expect(colorOf({ headsign: 'Dufferin Gate', directionId: 1 } as never, 0)).not.toBe(dundas);
    expect(colorOf({ headsign: 'Roncesvalles and Queen', directionId: 1 } as never, 0)).not.toBe(dundas);
  });
  it('orders each direction on its own and leaves unknown names to the stack', () => {
    const colorOf = stableBranchColors(features, '504')!;
    expect(colorOf({ headsign: 'Broadview', directionId: 0 } as never, 3)).toBe(colorOf({ headsign: 'Dufferin Gate', directionId: 1 } as never, 0));
    expect(colorOf({ headsign: 'Nowhere', directionId: 1 } as never, 0)).toBeUndefined();
    expect(stableBranchColors(undefined, '504')).toBeUndefined();
  });
});
