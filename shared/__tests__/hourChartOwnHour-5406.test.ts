import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { directionHourSeries, sparklineHeadwayByHour } from '../hourChartModel';

// CIV-5406 (#1611): Ryan's hour rule (CIV-4252, CIV-4878: "An hour's figure is the middle gap between that hour's departures, or
// its average gap if that is longer", for every hour figure, the card's chart and the MCP's hourly column included). TTC 505
// westbound, weekday AM peak, release-mxlfarou: graded every 10 (uneven, #1142), stored hours 10 / 5 / 5; the chart and the MCP
// drew 10 / 10 / 10 because #91 lifted any hour under three quarters of its period's value to the period's value.
const ttc505West = {
  routeId: '505', routeShortName: '505', directionId: 1, day: 'Weekday', headsign: 'Dundas West Station', tier: '10',
  headway: 10, headwayByPeriod: { amPeak: 10, midday: 10, pmPeak: 10 },
  departuresByHour: { 6: 6, 7: 13, 8: 11 }, headwayByHour: { 6: 10, 7: 5, 8: 5 },
} as unknown as ShapeProperties;

describe('the hour chart reads each hour\'s own figure (CIV-5406)', () => {
  it('TTC 505 westbound AM peak: 10, 5, 5, not the period\'s 10 three times', () => {
    expect(sparklineHeadwayByHour([ttc505West], [6, 7, 8])).toEqual({ 6: 10, 7: 5, 8: 5 });
    expect(directionHourSeries({ dirId: 1, realTier: [ttc505West], span: [] }, 'amPeak', [6, 7, 8])).toEqual({ 6: 10, 7: 5, 8: 5 });
  });
});
