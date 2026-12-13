import { describe, it, expect } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { directionReadings } from '../../../shared/routeCardRows';
import { directionHourSeries } from '../../../shared/hourChartModel';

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
});
