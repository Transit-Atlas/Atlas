import { describe, it, expect } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { directionReadings } from '../../../shared/routeCardRows';
import { directionHourSeries, directionHourTrips } from '../../../shared/hourChartModel';

// CIV-5314 (Atlas-Internal#1661): DRT 900 Saturday eastbound has one row, Centennial Circle to Ritson, a tail that covers the main
// stretch. Pickering Parkway's trips join it on the main stretch, so the card reads "Shared stretch every 15" at Dundas @ Jeffery.
// The hour chart (and the MCP's hourly column) read the row's own tail at Rosebank instead: every 30 and 33. A lone row that
// covers the main stretch now reads the card's Shared stretch for each hour of a period the card shows it in, as two rows do.
const meta = {
  main: { stops: 40, refStop: 'jeffery', trips: 66, period: { midday: 15, pmPeak: 15, evening: 30 }, noRegular: [] },
  tails: [{ refStop: 'rosebank', stops: 11, km: 6, trips: 36, period: { midday: 30, pmPeak: 30, evening: 30 } }],
};
const pieceReadings = {
  pieces: [
    { kind: 'trunk', index: 0, stopCount: 40, refStop: 'jeffery', periods: { midday: { t: 'reading', v: 15 }, pmPeak: { t: 'reading', v: 15 }, evening: { t: 'reading', v: 30 } } },
    { kind: 'branch', index: 0, stopCount: 11, refStop: 'rosebank', periods: { midday: { t: 'reading', v: 30 }, pmPeak: { t: 'reading', v: 30 }, evening: { t: 'reading', v: 30 } } },
  ],
};
const lone = {
  routeId: '900', directionId: 0, tier: '15', headway: 15, routeShortName: '900', routeLongName: 'Pulse Highway 2',
  headsign: 'Ritson', headwayByPeriod: { midday: 30, pmPeak: 30, evening: 30 }, headwayByHour: { 15: 30, 16: 33, 17: 34, 18: 27 },
  stretchRole: 'tail', stretchIndex: 0, stretchCovers: ['main', 0], stretchMeta: meta, pieceReadings,
  stopOrder: ['centennial', 'rosebank', 'jeffery', 'ritson'],
} as unknown as ShapeProperties;

const route = { routeShortName: '900', routeLongName: 'Pulse Highway 2', directions: [lone] };
const groupsFor = (p: TimePeriod) => buildDirectionGroups(route, p);
const sharedIn = directionReadings({ directions: [lone], maxHeadway: Infinity, nightView: false, groupsFor }).headlineIn;

describe('a lone row that covers the main stretch reads the Shared stretch by the hour (CIV-5314)', () => {
  it('DRT 900 Saturday eastbound, PM peak: every 15 in each hour, not the Centennial Circle trips alone (30, 33)', () => {
    const group = groupsFor('pmPeak').find(g => g.dirId === 0)!;
    expect(group.realTier).toHaveLength(1);
    const series = directionHourSeries(group, 'pmPeak', [15, 16, 17, 18], sharedIn);
    expect([series[15], series[16]]).not.toEqual([30, 33]);
    expect([series[15], series[16]]).toEqual([15, 15]);
  });

  // Follow-up: 5 PM has one Centennial Circle trip of its own (no gap) but four trips on the shared stretch (5:02, 5:17, 5:32,
  // 5:47), so the bar reads the card's every 15 too, not nothing.
  it('an hour with one trip of the row\'s own but trips on the shared stretch still reads the Shared stretch', () => {
    const main = { ...meta.main, departuresByHour: { 15: 4, 16: 4, 17: 4, 18: 4 } };
    const oneTrip = { ...lone, headwayByHour: { 15: 30, 16: 33, 18: 27 }, departuresByHour: { 15: 2, 16: 2, 17: 1, 18: 3 }, stretchMeta: { ...meta, main } } as unknown as ShapeProperties;
    const r = { routeShortName: '900', routeLongName: 'Pulse Highway 2', directions: [oneTrip] };
    const gf = (p: TimePeriod) => buildDirectionGroups(r, p);
    const si = directionReadings({ directions: [oneTrip], maxHeadway: Infinity, nightView: false, groupsFor: gf }).headlineIn;
    const series = directionHourSeries(gf('pmPeak').find(g => g.dirId === 0)!, 'pmPeak', [15, 16, 17, 18], si);
    expect(series[17]).toBe(15);
  });

  // The published Saturday figures (release-mxp2f3yr). The evening's card line is every 33, set by its slow last hour, and the AM
  // peak's every 30, set by the buses before 7:20; each hour reads its own buses at Jeffery (CIV-4252, CIV-4878, CIV-5406).
  it('each hour reads its own buses on the shared stretch, not the figure for the whole part of the day', () => {
    const main = {
      ...meta.main, period: { amPeak: 30, midday: 15, pmPeak: 15, evening: 39, late: 36 },
      departuresByHour: { 6: 2, 7: 3, 8: 5, 11: 3, 19: 4, 20: 4, 21: 4, 22: 2, 23: 1 },
      hourly: { 6: 30, 7: 15, 8: 10, 11: 15, 19: 15, 20: 15, 21: 15, 22: 36, 23: 36 },
    };
    const drt = {
      ...lone, headwayByPeriod: { amPeak: 30, midday: 30, pmPeak: 30, evening: 33, late: 33 }, stretchMeta: { ...meta, main },
      headwayByHour: { 6: 30, 7: 27, 8: 26, 11: 30, 19: 23, 20: 33, 21: 37, 22: 33 }, departuresByHour: { 6: 2, 7: 2, 8: 2, 11: 1, 19: 2, 20: 2, 21: 2, 22: 2, 23: 1 },
      pieceReadings: { pieces: [
        { ...pieceReadings.pieces[0], periods: { amPeak: { t: 'reading', v: 30 }, midday: { t: 'reading', v: 15 }, evening: { t: 'reading', v: 39 }, late: { t: 'reading', v: 36 } } },
        { ...pieceReadings.pieces[1], periods: { amPeak: { t: 'reading', v: 30 }, midday: { t: 'reading', v: 30 }, evening: { t: 'reading', v: 32 }, late: { t: 'reading', v: 33 } } },
      ] },
    } as unknown as ShapeProperties;
    const r = { routeShortName: '900', routeLongName: 'Pulse Highway 2', directions: [drt] };
    const gf = (p: TimePeriod) => buildDirectionGroups(r, p);
    const si = directionReadings({ directions: [drt], maxHeadway: Infinity, nightView: false, groupsFor: gf }).headlineIn;
    const series = directionHourSeries(gf('evening').find(g => g.dirId === 0)!, 'evening', [6, 7, 8, 11, 19, 20, 21, 22, 23], si);
    // 11 PM has one bus, so no figure (CIV-4882), though the stored value borrows the buses before it.
    expect(series).toEqual({ 6: 30, 7: 15, 8: 10, 11: 15, 19: 15, 20: 15, 21: 15, 22: 36, 23: null });
    expect(directionHourTrips(0, [drt], 23, si)).toBe(1);
    expect(directionHourTrips(0, [{ ...drt, departuresByHour: {} } as unknown as ShapeProperties], 23, si)).toBe(1);
  });
});
