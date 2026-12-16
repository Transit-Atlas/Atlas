import { describe, it, expect } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { SPARKLINE_HOURS, TIME_PERIODS, periodKeyForHour } from '../../../shared/config';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, directionReadings } from '../../../shared/routeCardRows';
import { directionHourSeries, directionHourTrips, hourChartMaxFreq, routeHourModel } from '../../../shared/hourChartModel';
import { groupTrunkHeadway } from '../../../shared/routeCardTrunk';

// CIV-3515 (OC Transpo 40 southbound, weekday): the hour chart read the branches' waits added up (two every 30 = every 15, 4 an
// hour) beside the card's "Shared stretch every 30" (2 an hour). The chart reads the card's own number for each hour's period.
const meta = {
  main: { stops: 20, refStop: 's', trips: 40, period: { amPeak: 10, midday: 15, pmPeak: 30, evening: 30, late: 109 }, noRegular: [], edge: { late: { until: 1451, every: 30 } } },
  tails: [],
};
// The trunk's own reading per period (CIV-1959 pieceReadings), which the card's Shared stretch line shows: the OC 40 evening trunk is every 30.
const pieceReadings = {
  pieces: [
    { kind: 'trunk', index: 0, stopCount: 4, refStop: 'm', periods: { amPeak: { t: 'reading', v: 10 }, midday: { t: 'reading', v: 15 }, pmPeak: { t: 'reading', v: 30 }, evening: { t: 'reading', v: 30 }, late: { t: 'tail', v: 109, until: 1451, every: 30 } } },
    { kind: 'branch', index: 0, stopCount: 2, refStop: 'd', periods: { amPeak: { t: 'reading', v: 20 }, midday: { t: 'reading', v: 30 }, pmPeak: { t: 'reading', v: 30 }, evening: { t: 'reading', v: 30 }, late: { t: 'tail', v: 94, until: 1466, every: 30 } } },
  ],
};
const branch = (headsign: string, stretchRole: 'main' | 'tail', byPeriod: Partial<Record<string, number>>): ShapeProperties => ({
  routeId: '40', directionId: 1, tier: '30', headway: 30, routeShortName: '40', routeLongName: 'Elmvale',
  headsign, headwayByPeriod: byPeriod, stretchRole, stretchIndex: 0, stretchMeta: meta, pieceReadings,
  stopOrder: stretchRole === 'main' ? ['a', 'm', 'b', 'c'] : ['a', 'm', 'b', 'd'],
} as ShapeProperties);
const directions = [
  branch('Elmvale', 'main', { amPeak: 20, midday: 30, pmPeak: 30, evening: 30, late: 30 }),
  branch('Greenboro', 'tail', { amPeak: 20, midday: 30, pmPeak: 30, evening: 30, late: 30 }),
];

const periods = TIME_PERIODS.map(p => p.key as TimePeriod);
const route = { routeShortName: '40', routeLongName: 'Elmvale', directions };
const groupsFor = (p: TimePeriod) => buildDirectionGroups(route, p);
const readings = directionReadings({ directions, maxHeadway: Infinity, nightView: false, groupsFor });
const sharedIn = readings.headlineIn;
// What the card shows for the shared stretch: its "Shared stretch" line, or, when the main row already reads that number (CIV-995 Q2:
// never twice), the main row's own.
const cardShared = (p: TimePeriod) => {
  const group = buildRouteCardModel({
    ...route, directionGroups: groupsFor(p), period: p, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  }).groups.find(g => g.dirId === 1);
  if (!group) return null;
  if (group.shared) return group.shared.edgeEvery ?? group.shared.headway;
  const main = group.rows.find(r => r.feature.stretchRole === 'main')?.display(null).value;
  return main && !main.isLimited ? main.trunkHeadway ?? main.headway ?? null : null;
};

const lateGroup = () => groupsFor('late').find(g => g.dirId === 1)!;

describe('hour chart vs the card\'s Shared stretch (CIV-3515)', () => {
  it('OC 40 southbound at 7 PM: the chart reads every 30 (2 an hour), not the branches added up (every 15)', () => {
    const group = groupsFor('evening').find(g => g.dirId === 1)!;
    // CIV-4165: the trunk value is the main stretch's own (every 30), no longer the branches added up (was 15).
    expect(groupTrunkHeadway(group.realTier, 'evening')).toBe(30);
    expect(cardShared('evening')).toBe(30);
    // CIV-4165: the main stretch (30) no longer beats the branches (30 each), so the bars start from the branches' own hourly bars
    // (real data carries them; this fixture gets one) and the card's line sets the hour.
    const hourly = { ...group, realTier: group.realTier.map(d => ({ ...d, headwayByHour: { 19: 30 } }) as ShapeProperties) };
    expect(directionHourSeries(hourly, 'evening', [19], sharedIn)[19]).toBe(30);
  });

  it('every hour of a multi-branch direction reads the card\'s Shared stretch value for its period, whichever period is selected', () => {
    let checked = 0;
    for (const selected of periods) {
      const group = groupsFor(selected).find(g => g.dirId === 1)!;
      const series = directionHourSeries(group, selected, SPARKLINE_HOURS, sharedIn);
      for (const h of SPARKLINE_HOURS) {
        const pk = periodKeyForHour(h);
        // Only the periods the fixture has trips in (no data, no Shared stretch).
        const shared = pk && pk in meta.main.period ? cardShared(pk as TimePeriod) : null;
        if (shared == null || series[h] == null) continue;
        expect(series[h], `hour ${h}, selected ${selected}`).toBe(shared);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a period with an edge (OC 40 late, "every 30 min until 12:11 AM"): the chart reads 30, and draws no bar once the line has ended', () => {
    const shown = buildRouteCardModel({
      ...route, directionGroups: groupsFor('late'), period: 'late', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    }).groups.find(g => g.dirId === 1)!.shared;
    expect(shown?.edgeText).toBe('every 30 min until 12:11 AM');
    // CIV-4165: the main stretch's late value (109) no longer beats the branches, so the bars start from the branches' own hourly
    // bars and the card's line overrides the hours that have one; the fixture gets the hourly bars real data carries.
    const hourly = { headwayByHour: { 23: 30, 0: 30, 1: 30 } };
    const group = { ...lateGroup(), realTier: lateGroup().realTier.map(d => ({ ...d, ...hourly }) as ShapeProperties) };
    const series = directionHourSeries(group, 'late', [23, 0, 1], sharedIn);
    // 11 PM and the 12 AM hour (it starts before 12:11) read 30; 1 AM starts after the line ends.
    expect(series).toEqual({ 23: 30, 0: 30, 1: null });
  });

  // CIV-4164/CIV-4165: the branches' waits are never added up any more (was 15). The main stretch (every 30) doesn't beat the
  // branches (every 30 each), so without the card's value the chart reads the branches' own hourly bars.
  it('without the card\'s value the chart reads the branches\' own bars, never their waits added up (the fallback)', () => {
    const base = groupsFor('evening').find(g => g.dirId === 1)!;
    const group = { ...base, realTier: base.realTier.map(d => ({ ...d, headwayByHour: { 19: 30 } }) as ShapeProperties) };
    expect(directionHourSeries(group, 'evening', [19])[19]).toBe(30);
  });

  it('#2131: two branches that fail the trunk test still read the card\'s Shared stretch in hours that have a bar (TTC 123 evening: 13, not 25–27)', () => {
    // One branch is span-tier (limited), so the trunk test fails and the chart merges the branches; the card still has a line.
    const hourly = { headwayByHour: { 9: 20, 19: 26 }, departuresByHour: { 9: 5, 19: 5 } };
    const limited = { ...directions[0], ...hourly, tier: 'span' } as ShapeProperties;
    const group = { ...groupsFor('evening').find(g => g.dirId === 1)!, realTier: [limited, { ...directions[1], ...hourly } as ShapeProperties] };
    const stub = (_dir: number, p: string) => (p === 'evening' ? { headway: 13 } : null);
    const merged = directionHourSeries(group, 'evening', [19, 9]);
    expect(merged[19]).not.toBe(13);
    const series = directionHourSeries(group, 'evening', [19, 9], stub);
    expect(series[19]).toBe(13);
    // An hour whose period has no Shared stretch reading keeps the merged bar.
    expect(series[9]).toBe(merged[9]);
  });

  it('#2131: an hour the merged branches draw no bar for stays empty; the Shared stretch never adds one', () => {
    const hourly = { headwayByHour: { 9: 20, 19: 26 }, departuresByHour: { 9: 5, 19: 5 } };
    const limited = { ...directions[0], ...hourly, tier: 'span' } as ShapeProperties;
    const group = { ...groupsFor('evening').find(g => g.dirId === 1)!, realTier: [limited, { ...directions[1], ...hourly } as ShapeProperties] };
    const stub = () => ({ headway: 13 });
    const merged = directionHourSeries(group, 'evening', SPARKLINE_HOURS);
    const series = directionHourSeries(group, 'evening', SPARKLINE_HOURS, stub);
    for (const h of SPARKLINE_HOURS) if (merged[h] == null) expect(series[h], `hour ${h}`).toBeNull();
  });

  // CIV-5314, by Ryan's hour rule (CIV-4252, "one rule everywhere" CIV-4878): the two kinds of branch direction.
  const hourlyMain = { ...meta.main, hourly: { 19: 15, 20: 40, 22: 12 }, departuresByHour: { 19: 4, 20: 2, 22: 1 } };
  const withHours = (d: ShapeProperties) => ({ ...d, stretchMeta: { ...meta, main: hourlyMain }, headwayByHour: { 19: 30, 20: 60, 22: 30 }, departuresByHour: { 19: 2, 20: 1, 22: 2 } }) as unknown as ShapeProperties;
  const evening = () => { const g = groupsFor('evening').find(x => x.dirId === 1)!; return { ...g, realTier: g.realTier.map(withHours) }; };

  it('with a Shared stretch line (CIV-3515), an hour reads its own figure on the shared part; one bus there has none', () => {
    expect(sharedIn(1, 'evening')?.headway).toBe(30);
    expect(directionHourSeries(evening(), 'evening', [19, 20, 22], sharedIn)).toEqual({ 19: 15, 20: 40, 22: null });
    expect(directionHourTrips(1, evening().realTier, 22, sharedIn)).toBe(1);
  });

  it('without a Shared stretch line (CIV-3909), the hour is read as before: never the shared part\'s own figure', () => {
    const before = directionHourSeries(evening(), 'evening', [19, 20, 22], () => null);
    const noFigure = { ...evening(), realTier: evening().realTier.map(d => ({ ...d, stretchMeta: { ...meta, main: { ...hourlyMain, hourly: undefined } } }) as unknown as ShapeProperties) };
    expect(before).toEqual(directionHourSeries(noFigure, 'evening', [19, 20, 22], () => null));
    expect(directionHourTrips(1, evening().realTier, 22, () => null)).toBe(2);
  });

  it('a one-branch direction is left as it was: no shared value is read for it', () => {
    const one = [directions[1]];
    const g = buildDirectionGroups({ directions: one }, 'evening');
    const series = directionHourSeries(g[0], 'evening', [19], directionReadings({ directions: one, maxHeadway: Infinity, nightView: false, groupsFor: p => buildDirectionGroups({ directions: one }, p) }).headlineIn);
    expect(series[19]).toBe(directionHourSeries(g[0], 'evening', [19])[19]);
  });
});

// CIV-3923 (#2142, TTC 131 Northbound, weekday): on PM peak the direction has no row; the card reads its line from the stretch
// ("Shared stretch every 13") and the chart drew no bars. Each hour the main stretch has trips in reads the card's line for its period.
describe('hour chart of a direction with no row in the period (CIV-3923)', () => {
  const departuresByHour = Object.fromEntries([...Array(20)].map((_, i) => [6 + i, 4]));
  const main = {
    routeId: '131', directionId: 0, tier: '15', headway: 13, routeShortName: '131', headsign: 'Old Finch', stretchRole: 'main', stretchIndex: 0,
    headwayByPeriod: { amPeak: 13, midday: 17 },
    headwayByHour: Object.fromEntries([6, 7, 8, 9, 10, 11, 12, 13, 14].map(h => [h, 15])),
    stretchMeta: { main: { stops: 35, refStop: 's', trips: 75, period: { amPeak: 13, midday: 17, pmPeak: 13, evening: 17, late: 21 }, noRegular: [], departuresByHour }, tails: [] },
  } as unknown as ShapeProperties;
  const byPeriod: Record<string, number> = { amPeak: 13, midday: 17, pmPeak: 13, evening: 17, late: 21 };
  const headlineIn = (_dir: number, p: string) => (byPeriod[p] ? { headway: byPeriod[p] } : null);

  it('PM peak, no row: the chart reads the card\'s 13 at 5 PM instead of drawing nothing', () => {
    const series = directionHourSeries({ dirId: 0, realTier: [], span: [], idleStretchFeatures: [main] }, 'pmPeak', SPARKLINE_HOURS, headlineIn);
    expect(series[17]).toBe(13);
    expect(series[20]).toBe(17);
  });

  it('a direction with a row keeps the row\'s own bars', () => {
    const series = directionHourSeries({ dirId: 0, realTier: [main], span: [], idleStretchFeatures: [main] }, 'midday', SPARKLINE_HOURS, headlineIn);
    expect(series[10]).toBe(15);
    expect(series[17]).toBeNull();
  });

  it('an hour the main stretch has no trips in stays empty', () => {
    const series = directionHourSeries({ dirId: 0, realTier: [], span: [], idleStretchFeatures: [main] }, 'pmPeak', [5], headlineIn);
    expect(series[5]).toBeNull();
  });
});

// CIV-3529: the y-axis top is the busiest bar the card or its full-day view draws, never a count no bar shows.
describe('hour chart y-axis top (CIV-3529)', () => {
  it('is the busiest hour of the drawn series: the default chart and each direction', () => {
    for (const period of periods) {
      const model = buildRouteCardModel({ ...route, directionGroups: groupsFor(period), period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
      const m = routeHourModel({ groups: model.displayGroups, directions, primaryMultiBranch: model.primaryMultiBranch, period, hours: SPARKLINE_HOURS, readingOf: g => readings.of(g, period) });
      expect(m.scaleMaxFreq).toBe(hourChartMaxFreq([m.defaultMerged, ...m.perDirection.map(e => e.byHour)], SPARKLINE_HOURS));
    }
  });
});
