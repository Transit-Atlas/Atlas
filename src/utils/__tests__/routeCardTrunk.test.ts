import { describe, it, expect } from 'vitest';
import {
  worstDirectionByHour,
  groupTrunkHeadway,
  shouldShowTrunkSummary,
  trunkSparklineByHour,
  sparklineSourceDirections,
  sharedStopIdsForBranches,
  stretchSharedGap,
  stretchSharedHeadway,
  thinHourHeadway,
} from '../../../shared/routeCardTrunk';
import { buildRouteServiceSummary } from '../../../shared/routeFacts';
import { headwayPeriodShape } from '../../../shared/headwayText';
import { headwayRangeShown } from '../headwayText';
import type { ShapeProperties } from '../../hooks/useIntervalStats';

const hsrWestBranches: ShapeProperties[] = [
  {
    routeId: '1', directionId: 0, tier: '30', headway: 30, routeShortName: '05', routeLongName: 'Delaware',
    headsign: 'HEAD STREET via DOWNTOWN DUNDAS',
    headwayByPeriod: { pmPeak: 30, evening: 30 },
    minStopHeadway: 8,
    minStopHeadwayByPeriod: { pmPeak: 8, evening: 10 },
    stopOrder: ['a', 'm', 'b', 'c', 'd'],
  },
  {
    routeId: '1', directionId: 0, tier: '30', headway: 15, routeShortName: '05', routeLongName: 'Delaware',
    headsign: 'MEADOWLANDS via MCMASTER',
    headwayByPeriod: { pmPeak: 15, evening: 30 },
    minStopHeadway: 8,
    minStopHeadwayByPeriod: { pmPeak: 8, evening: 10 },
    stopOrder: ['x', 'm', 'b', 'c', 'y'],
  },
  {
    routeId: '1', directionId: 0, tier: '30', headway: 30, routeShortName: '05', routeLongName: 'Delaware',
    headsign: 'PIRIE at GOVERNORS',
    headwayByPeriod: { pmPeak: 30, evening: 30 },
    minStopHeadway: 8,
    minStopHeadwayByPeriod: { pmPeak: 8, evening: 10 },
    stopOrder: ['z', 'm', 'b', 'c', 'w'],
  },
];

// CIV-4164/CIV-4165: the trunk value is the main stretch's own (stretchMeta.main), never the branches' waits added up. Fixtures
// whose tests are about something else get the main stretch value the adding used to give.
const withMain = <T extends object>(branches: T[], period: Record<string, number>, extra: Record<string, unknown> = {}): ShapeProperties[] =>
  branches.map(b => ({ ...b, stretchMeta: { main: { stops: 20, refStop: 'm', trips: 60, period, ...extra }, tails: [] } })) as unknown as ShapeProperties[];

describe('routeCardTrunk', () => {
  // CIV-4165: was 8 and 10, the branches' waits added up; now the main stretch's value, and none without one.
  it('reads the main stretch\'s value instead of using fastest stop gaps or adding the branches up', () => {
    const rows = withMain(hsrWestBranches, { pmPeak: 9, evening: 12 });
    expect(groupTrunkHeadway(rows, 'pmPeak')).toBe(9);
    expect(groupTrunkHeadway(rows, 'evening')).toBe(12);
    expect(groupTrunkHeadway(hsrWestBranches, 'pmPeak')).toBeNull();
  });

  it('shows trunk summary when trunk beats terminal wait', () => {
    const rows = withMain(hsrWestBranches, { pmPeak: 8, evening: 10 });
    expect(shouldShowTrunkSummary(rows, 'pmPeak')).toBe(true);
    expect(shouldShowTrunkSummary(rows, 'evening')).toBe(true);
    // CIV-4165: no main stretch, no trunk summary.
    expect(shouldShowTrunkSummary(hsrWestBranches, 'pmPeak')).toBe(false);
  });

  it('allows an explicitly coded branch family with two shared stops', () => {
    const branches = withMain(hsrWestBranches.slice(0, 2), { pmPeak: 8 }).map((branch, index) => ({
      ...branch,
      routeVariant: index === 0 ? '47' : '47A',
      stopOrder: index === 0 ? ['a', 'm', 'b'] : ['x', 'm', 'b', 'y'],
    }));
    expect(shouldShowTrunkSummary(branches, 'pmPeak')).toBe(true);
  });

  // #773: the period decides, not the all-day grade. A branch the all-day grade calls infrequent joins the core where it runs
  // regularly in the period, and stays out where it is irregular there (fewer than MIN_SCHEDULE_DEPARTURES of its own).
  it('combines an all-day infrequent branch only where it runs regularly in the period', () => {
    const regular = withMain([
      { ...hsrWestBranches[0], headway: 15, headwayByPeriod: { pmPeak: 15 } },
      { ...hsrWestBranches[1], headway: 15, headwayByPeriod: { pmPeak: 15 }, tier: 'infrequent' },
    ], { pmPeak: 8 });
    expect(groupTrunkHeadway(regular, 'pmPeak')).toBe(8);
    const fewTrips = [
      regular[0],
      { ...regular[1], departuresByHour: { 16: 2 } },
    ] as ShapeProperties[];
    // CIV-4165: the main stretch's value stands whichever branches count (was 15, the regular branch's own wait).
    expect(groupTrunkHeadway(fewTrips, 'pmPeak')).toBe(8);
    expect(shouldShowTrunkSummary(fewTrips, 'pmPeak')).toBe(false);
  });

  it('does not combine drop-off-only branches when tier metadata is numeric', () => {
    const branches = withMain([
      { ...hsrWestBranches[0], headway: 15, headwayByPeriod: { pmPeak: 15 } },
      { ...hsrWestBranches[1], headway: 15, headwayByPeriod: { pmPeak: 15 }, tier: '30', headsign: 'KENNEDY/DROP OFFS ONLY' },
    ], { pmPeak: 15 });
    expect(groupTrunkHeadway(branches, 'pmPeak')).toBe(15);
    // CIV-4165: a drop-off-only branch's main stretch is never read on its own.
    expect(groupTrunkHeadway([branches[1]], 'pmPeak')).toBeNull();
    expect(shouldShowTrunkSummary(branches, 'pmPeak')).toBe(false);
  });

  it('returns shared stops in the first branch order', () => {
    const branches = [
      { ...hsrWestBranches[0], stopOrder: ['a', 'b', 'c', 'd'] },
      { ...hsrWestBranches[1], stopOrder: ['x', 'b', 'c', 'y'] },
    ] as ShapeProperties[];
    expect(sharedStopIdsForBranches(branches)).toEqual(['b', 'c']);
  });

  it('ignores limited branches when finding a shared section', () => {
    const branches = [
      { ...hsrWestBranches[0], stopOrder: ['a', 'b', 'c'] },
      { ...hsrWestBranches[1], stopOrder: ['a', 'b', 'c'], tier: 'span' },
    ] as ShapeProperties[];
    expect(sharedStopIdsForBranches(branches)).toEqual([]);
  });

  it('sparkline at 3 PM uses pmPeak trunk not 30-min terminal', () => {
    const byHour = trunkSparklineByHour(withMain(hsrWestBranches, { pmPeak: 8 }), [15]);
    expect(byHour[15]).toBe(8);
  });

  // CIV-1106: TTC 504 westbound, weekday. Its branches run at 2 AM, none at 3 AM, then again from 4 AM;
  // the Overnight trunk value used to fill all three hours.
  it('leaves an hour no branch runs in empty, and keeps the period value in hours with service', () => {
    const branches = withMain(hsrWestBranches, { pmPeak: 8, overnight: 10 }).map((b, i) => ({
      ...b,
      headwayByHour: { 15: 30, 26: 10, 27: null, 28: i === 0 ? 15 : null },
      departuresByHour: { 15: 2, 26: 5 },
      maxGapByHour: { 15: 30, 26: 15, 27: null, 28: null },
    })) as ShapeProperties[];
    const byHour = trunkSparklineByHour(branches, [15, 26, 27, 28]);
    expect(byHour[15]).toBe(groupTrunkHeadway(branches, 'pmPeak'));
    expect(byHour[26]).toBe(groupTrunkHeadway(branches, 'overnight'));
    expect(byHour[26]).not.toBeNull();
    expect(byHour[27]).toBeNull();
    expect(byHour[28]).toBe(byHour[26]);
  });

  // CIV-1106: TTC 504 eastbound, weekday. At 3 AM the branches have two streetcars between them, not the Overnight
  // trunk's "every 10"; a busy hour and a thin hour close to the period's value keep it.
  it("shows a thin hour's own wait from its departures, never better than they allow", () => {
    const branches = withMain(hsrWestBranches.slice(0, 2), { late: 10, overnight: 10 }).map(b => ({
      ...b,
      headwayByPeriod: { ...b.headwayByPeriod, late: 20, overnight: 20 },
      headwayByHour: { 25: null, 26: 20, 27: null },
      departuresByHour: { 25: 3, 26: 3, 27: 1 },
      maxGapByHour: { 26: 20, 27: null },
    })) as ShapeProperties[];
    const trunk = groupTrunkHeadway(branches, 'overnight');
    expect(trunk).toBe(10);
    const byHour = trunkSparklineByHour(branches, [25, 26, 27]);
    expect(byHour[27]).toBe(30);
    expect(byHour[26]).toBe(trunk);
    expect(byHour[25]).toBe(10);
  });

  // CIV-3853: TTC 123 westbound, weekday midday. Its Long Branch row is a feature with no midday trips of its own while
  // the stretch runs every 10 (6 trips an hour at the main stretch); the rows' own counts (3 + 0) made every midday hour
  // look thin and the chart read 20 beside the card's 10.
  it("doesn't call an hour thin when the main stretch runs more than a few trips in it", () => {
    const thinRows = hsrWestBranches.slice(0, 2).map((b, i) => ({
      ...b,
      headwayByPeriod: { ...b.headwayByPeriod, overnight: 20 },
      headwayByHour: { 27: i === 0 ? 20 : null },
      departuresByHour: { 27: i === 0 ? 3 : 0 },
    })) as ShapeProperties[];
    expect(thinHourHeadway(thinRows, 27, 10)).toBe(20);
    const withStretch = thinRows.map(b => ({ ...b, stretchMeta: { main: { stops: 20, refStop: 's', trips: 60, departuresByHour: { 27: 6 } }, tails: [] } })) as ShapeProperties[];
    expect(thinHourHeadway(withStretch, 27, 10)).toBeNull();
    // A stretch that really is thin in the hour keeps CIV-1106's own wait.
    const thinStretch = thinRows.map(b => ({ ...b, stretchMeta: { main: { stops: 20, refStop: 's', trips: 60, departuresByHour: { 27: 2 } }, tails: [] } })) as ShapeProperties[];
    expect(thinHourHeadway(thinStretch, 27, 10)).toBe(20);
  });

  // CIV-3909 (#2137): SFMTA 38 toward Transit Center, weekday overnight. Two rows every 30 with no Shared stretch line; the
  // main stretch runs 2 trips an hour, so the chart reads 30, not the two rows' waits added up to 15.
  it("reads the main stretch's own trips in the hour where the card has no Shared stretch line", () => {
    const rows = hsrWestBranches.slice(0, 2).map(b => ({
      ...b,
      headwayByPeriod: { ...b.headwayByPeriod, overnight: 30 },
      stretchMeta: { main: { stops: 20, refStop: 's', trips: 8, period: { overnight: 20 }, departuresByHour: { 26: 2, 27: 2 } }, tails: [] },
    })) as ShapeProperties[];
    // CIV-4165: the period value is the main stretch's own (was 15, the rows' waits added up).
    expect(groupTrunkHeadway(rows, 'overnight')).toBe(20);
    const byHour = trunkSparklineByHour(rows, [26, 27, 28]);
    expect(byHour[26]).toBe(30);
    expect(byHour[27]).toBe(30);
    // An hour the stretch has no count for keeps the main stretch's period value (was 15, the branches' added waits).
    expect(byHour[28]).toBe(20);
  });

  it('keeps the period value in a thin hour on data without departure counts', () => {
    const branches = withMain(hsrWestBranches.slice(0, 2), { overnight: 10 }).map(b => ({
      ...b,
      headwayByPeriod: { ...b.headwayByPeriod, overnight: 20 },
      headwayByHour: { 27: null },
      maxGapByHour: { 27: 40 },
    })) as ShapeProperties[];
    expect(trunkSparklineByHour(branches, [27])[27]).toBe(10);
  });

  it('reads headsign-scoped trunk minimum separately from route-wide combined deps', () => {
    const branch = {
      ...hsrWestBranches[0],
      headsignMinStopHeadwayByPeriod: { pmPeak: 12, evening: 15 },
    };
    expect(buildRouteServiceSummary(branch).shared.byHeadsignPeriod?.pmPeak).toBe(12);
    // CIV-4165: one branch with no main stretch has no trunk value (was 30, its own wait); never the headsign minimum.
    expect(groupTrunkHeadway([branch], 'pmPeak')).toBeNull();
  });

  describe('headwayRangeShown', () => {
    it('shows range for a materially better trunk vs destination gap', () => {
      expect(headwayRangeShown(8, 30)).toBe(true);
    });

    it('shows range for a single branch too (#493) -- multi-branch is not required', () => {
      // TTC 94 eastbound: one "Castle Frank" branch, headsignMinStopHeadwayByPeriod already
      // pools the overlapping short-turn's departures regardless of branch count.
      expect(headwayRangeShown(9, 20)).toBe(true);
    });

    it('hides range for a small gap or sub-5 trunk minutes', () => {
      expect(headwayRangeShown(8, 11)).toBe(false);
      expect(headwayRangeShown(3, 9)).toBe(false);
      expect(headwayRangeShown(5, 25)).toBe(false);
    });
  });

  describe('reversed-loop trunk gating (#441)', () => {
    const loopStops = ['s1', 's2', 's3', 's4', 's5', 's6'];
    const reversedLoopBranches: ShapeProperties[] = [
      {
        ...hsrWestBranches[0], routeShortName: '1', headsign: 'Trolley North',
        headway: 20, headwayByPeriod: { pmPeak: 20, evening: 20 },
        minStopHeadway: 8, minStopHeadwayByPeriod: { pmPeak: 8, evening: 8 },
        stopOrder: loopStops,
      },
      {
        ...hsrWestBranches[1], routeShortName: '1', headsign: 'Trolley South',
        headway: 20, headwayByPeriod: { pmPeak: 20, evening: 20 },
        minStopHeadway: 8, minStopHeadwayByPeriod: { pmPeak: 8, evening: 8 },
        stopOrder: [...loopStops].reverse(),
      },
    ] as ShapeProperties[];

    it('hides Combined for the same loop traveled in reverse, despite full stop overlap', () => {
      expect(sharedStopIdsForBranches(reversedLoopBranches).length).toBe(loopStops.length);
      expect(shouldShowTrunkSummary(reversedLoopBranches, 'pmPeak')).toBe(false);
    });

    it('falls back to the ratio check when real stop order is unavailable for a branch', () => {
      // CIV-4165: the trunk value is the main stretch's (every 10, as the two every-20 branches added up used to give).
      const noStopData = withMain(reversedLoopBranches, { pmPeak: 10 }).map(b => ({ ...b, stopOrder: undefined }));
      expect(shouldShowTrunkSummary(noStopData as ShapeProperties[], 'pmPeak')).toBe(true);
    });
  });

  describe('sparklineSourceDirections', () => {
    it('falls back to dir 1 when only dir 1 has hourly data (Anchorage-style)', () => {
      const dirs = [
        { directionId: 1, headwayByHour: { 8: 30, 9: 30 } },
      ] as unknown as ShapeProperties[];
      expect(sparklineSourceDirections(dirs).map(d => d.directionId)).toEqual([1]);
    });

    it('prefers dir 0 when it has hourly data', () => {
      const dirs = [
        { directionId: 0, headwayByHour: { 8: 15 } },
        { directionId: 1, headwayByHour: { 8: 20 } },
      ] as unknown as ShapeProperties[];
      expect(sparklineSourceDirections(dirs).map(d => d.directionId)).toEqual([0]);
    });

    it('skips empty dir 0 series in favor of dir 1', () => {
      const dirs = [
        { directionId: 0, headwayByHour: { 8: null, 9: null } },
        { directionId: 1, headwayByHour: { 8: 30 } },
      ] as unknown as ShapeProperties[];
      expect(sparklineSourceDirections(dirs).map(d => d.directionId)).toEqual([1]);
    });
  });
});

describe('worstDirectionByHour', () => {
  const hours = [6, 7, 8, 9, 23];
  const eastbound = { 6: 27, 7: 17, 8: 16, 9: 13, 23: null };
  const westbound = { 6: 27, 7: 15, 8: 14, 9: 14, 23: 28 };

  it('uses the longest headway (fewest trips) of any direction each hour', () => {
    const all = worstDirectionByHour([eastbound, westbound], hours);
    expect(all[7]).toBe(17);
    expect(all[9]).toBe(14);
  });

  it('is not just the first direction', () => {
    const all = worstDirectionByHour([eastbound, westbound], hours);
    expect(all).not.toEqual(eastbound);
    expect(worstDirectionByHour([westbound, eastbound], hours)).toEqual(all);
  });

  it('uses the only running direction when the other has no service that hour', () => {
    expect(worstDirectionByHour([eastbound, westbound], hours)[23]).toBe(28);
  });

  it('returns null for hours with no service in any direction', () => {
    expect(worstDirectionByHour([{ 6: null }, {}], [6])[6]).toBeNull();
    expect(worstDirectionByHour([], [6])[6]).toBeNull();
  });
});

describe('stretchSharedHeadway (CIV-937)', () => {
  // Phoenix 35 northbound, weekday midday: the shared 50 stops every 15, each branch every 30.
  const meta = { main: { stops: 50, refStop: 's', trips: 67, period: { midday: 15, evening: 30 }, noRegular: [] }, tails: [] };
  const row = (headsign: string, stretchRole: 'main' | 'tail', midday: number | undefined): ShapeProperties => ({
    routeId: '35', directionId: 0, tier: '30', headway: 30, routeShortName: '35', routeLongName: '35th Ave', headsign,
    headwayByPeriod: { midday, evening: 30 }, stretchRole, stretchIndex: 0, stretchMeta: meta,
  } as ShapeProperties);
  const branches = [row('Thelda Williams TC', 'main', 30), row('Happy Valley+23rd Av', 'tail', 30)];
  const group = { realTier: branches, directionFeatures: branches };

  it('reads the shared value from stretchMeta.main above two branch rows', () => {
    expect(stretchSharedHeadway(group, 'midday')).toBe(15);
  });

  it('reads it on a direction of tails alone (MARTA 20 eastbound)', () => {
    const tails = [row('Snapfinger Wds Dr', 'tail', 30), row('S DeKalb Transfer', 'tail', 30)];
    expect(stretchSharedHeadway({ realTier: tails, directionFeatures: tails }, 'midday')).toBe(15);
  });

  it('has no 4x limit: a long, fast shared stretch above slow branches still reads (CIV-1143, TTC 52)', () => {
    const slowMeta = { main: { stops: 40, refStop: 's', trips: 90, period: { midday: 6 }, noRegular: [] }, tails: [] };
    const slow = branches.map(b => ({ ...b, headwayByPeriod: { midday: 30 }, stretchMeta: slowMeta }));
    expect(stretchSharedHeadway({ realTier: slow, directionFeatures: slow }, 'midday')).toBe(6);
  });

  it('shows nothing when the shared value is no better than the branches', () => {
    expect(stretchSharedHeadway(group, 'evening')).toBeNull();
  });

  it('reads it above two destinations that share the main stretch with no tail (#1185, TTC 29 southbound)', () => {
    const mains = [row('A', 'main', 30), row('B', 'main', 30)];
    expect(stretchSharedHeadway({ realTier: mains, directionFeatures: mains }, 'midday')).toBe(15);
  });

  it('shows nothing for one row, All day, or data without the value', () => {
    expect(stretchSharedHeadway({ realTier: [branches[0]], directionFeatures: branches }, 'midday')).toBeNull();
    expect(stretchSharedHeadway(group, 'all')).toBeNull();
    const bare = branches.map(b => ({ ...b, stretchMeta: { main: { stops: 50, refStop: 's', trips: 67 }, tails: [] } }));
    expect(stretchSharedHeadway({ realTier: bare, directionFeatures: bare }, 'midday')).toBeNull();
  });

  it('shows nothing when the shared stretch has no regular cadence in the period', () => {
    const noReg = branches.map(b => ({ ...b, stretchMeta: { main: { ...meta.main, noRegular: ['midday' as const] }, tails: [] } }));
    expect(stretchSharedHeadway({ realTier: noReg, directionFeatures: noReg }, 'midday')).toBeNull();
  });
});

// CIV-3865 (Ryan, 2026-12-02, "1": the card adds a Shared stretch line; "hwy does it not already"): two things kept the line
// off where the hour chart already showed the branches together.
describe('stretchSharedHeadway: the Shared stretch line where the chart shows it (CIV-3865)', () => {
  const row = (headsign: string, stretchRole: 'main' | 'tail', pm: number | undefined, meta: object, extra: Partial<ShapeProperties> = {}): ShapeProperties => ({
    routeId: '40', directionId: 1, tier: '60', headway: 30, routeShortName: '40', routeLongName: 'St-Laurent - Greenboro', headsign,
    headwayByPeriod: { pmPeak: pm }, stretchRole, stretchIndex: 0, stretchMeta: meta, ...extra,
  } as ShapeProperties);

  it('reads an uneven stretch by its usual wait, not its one long gap (OC Transpo 40 weekday PM peak)', () => {
    // Every 15 at St-Laurent/Belfast but for one 32 min gap; each branch about every 30.
    const meta = { main: { stops: 7, refStop: '347', trips: 63, period: { pmPeak: 32 }, noRegular: [] }, tails: [{ refStop: '6932', period: { pmPeak: 30 }, noRegular: [] }] };
    const gap = { pmPeak: { every: 15, gap: 32 } };
    const rows = [row('Greenboro', 'tail', 30, meta), row('Elmvale', 'main', 31, meta, { stretchPeriodGap: gap })];
    const group = { realTier: rows, directionFeatures: rows };
    expect(stretchSharedHeadway(group, 'pmPeak')).toBe(15);
    // The line keeps the gap in its words, so it never reads steadier than the stretch runs.
    expect(stretchSharedGap(group, 'pmPeak', 15)).toEqual({ every: 15, gap: 32 });
    expect(stretchSharedGap(group, 'pmPeak', 32)).toBeUndefined();
  });

  it('names both of a stretch\'s two long waits on the line\'s own number, which stays (CIV-5037)', () => {
    const meta = { main: { stops: 7, refStop: '347', trips: 63, period: { pmPeak: 40 }, noRegular: [] }, tails: [{ refStop: '6932', period: { pmPeak: 30 }, noRegular: [] }] };
    const rows = [row('Greenboro', 'tail', 30, meta), row('Elmvale', 'main', 31, meta, { stretchPeriodTwoGaps: { pmPeak: { every: 15, gaps: [32, 40] } } })];
    const group = { realTier: rows, directionFeatures: rows };
    const plain = [rows[0], { ...rows[1], stretchPeriodTwoGaps: undefined }];
    expect(stretchSharedHeadway(group, 'pmPeak')).toBe(stretchSharedHeadway({ realTier: plain, directionFeatures: plain }, 'pmPeak'));
    const words = stretchSharedGap(group, 'pmPeak', 15);
    expect(words && headwayPeriodShape(words)).toBe('every 15 min, with gaps of 32 and 40 min');
    // CIV-6793: a line reading the longer of the two names them the same way; any other number names none.
    expect(stretchSharedGap(group, 'pmPeak', 40)).toEqual(words);
    expect(stretchSharedGap(group, 'pmPeak', 32)).toBeUndefined();
  });

  it('leaves a row with no number of its own out of the comparison (TTC 927 weekday AM peak)', () => {
    // Two rows every 10 and a third pattern with too few trips for a number, on a stretch every 5.
    const meta = { main: { stops: 20, refStop: 's', trips: 120, period: { pmPeak: 5 }, noRegular: [] }, tails: [] };
    const rows = [row('Steeles', 'main', 10, meta), row('Humber College', 'tail', 10, meta), row('Steeles via Humber', 'tail', undefined, meta)];
    expect(stretchSharedHeadway({ realTier: rows, directionFeatures: rows }, 'pmPeak')).toBe(5);
  });

  it('still shows nothing when the stretch is no better than the rows', () => {
    const meta = { main: { stops: 20, refStop: 's', trips: 40, period: { pmPeak: 30 }, noRegular: [] }, tails: [] };
    const rows = [row('A', 'main', 30, meta), row('B', 'tail', 30, meta, { stretchPeriodGap: { pmPeak: { every: 28, gap: 32 } } })];
    expect(stretchSharedHeadway({ realTier: rows, directionFeatures: rows }, 'pmPeak')).toBeNull();
  });
});
