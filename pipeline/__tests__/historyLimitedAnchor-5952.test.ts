// CIV-5952 (Ryan, 2026-12-15: "This seems so bad. I never approved this. Is this not... providing false info?"; the manager
// picked option 1 under accuracy first): a year whose reading is limited shows "limited", never another period's number.
// The History build used to drop the limited reading as "no weekday headline", so Spokane 124 in 2025 showed January's
// every 24 and King County 9 in 2026 showed November's 29.
import { describe, expect, it } from 'vitest';
import { applyLimitedReadings, buildRouteSnapshots, filterSnapshotsForPublish, joinCandidates, newBuildReport } from '../historyV2Build.js';
import { snapshotValue } from '../../shared/historyV2Reader.js';

const v2 = (refDate: string, h?: number) => ({ refDate, rep: h == null ? { lim: true as const } : { h }, ...(h == null ? { flag: 'limited' as const } : {}) });
const run = (sidecars: Array<{ periodKey: string; v2: ReturnType<typeof v2> }>, opts = {}) => {
  const report = newBuildReport();
  const all = buildRouteSnapshots('spokane', '124', joinCandidates([], sidecars as never), 2026, report, opts);
  // As historyBuildAgencies does: the swap runs on the year's main readings once the publish rules have run.
  const { snapshots, displaced } = applyLimitedReadings('spokane', '124', all.filter(s => !s.scheduleChange), report);
  return { snaps: snapshots, changes: [...all.filter(s => s.scheduleChange), ...displaced], report };
};

describe('a limited reading is never replaced by another period (CIV-5952)', () => {
  it('the year read limited in September shows limited, not January\'s every 24', () => {
    const { snaps, report } = run([{ periodKey: '20250115', v2: v2('20250115', 24) }, { periodKey: '20250905', v2: v2('20250905') }]);
    expect(snaps).toHaveLength(1);
    expect(snaps[0].year).toBe(2025);
    expect(snaps[0].weekdayHeadwayMin).toBeNull();
    expect(snapshotValue(snaps[0] as never, 'weekday')).toEqual({ kind: 'limited' });
    expect(report.limitedYears).toEqual([{ slug: 'spokane', route: '124', year: 2025, refDate: '20250905' }]);
  });

  it('a year with nothing but limited readings stays out, as before', () => {
    const { snaps, report } = run([{ periodKey: '20240205', v2: v2('20240205') }, { periodKey: '20240905', v2: v2('20240905') }]);
    expect(snaps).toEqual([]);
    expect(report.drops.map(d => d.reason)).toEqual(['no weekday headline', 'no weekday headline']);
    expect(report.limitedYears).toEqual([]);
  });

  it('a later plain reading still wins its year over an earlier limited one (the same pick as any year)', () => {
    const { snaps, report } = run([{ periodKey: '20250115', v2: v2('20250115') }, { periodKey: '20250905', v2: v2('20250905', 20) }]);
    expect(snaps.map(s => [s.year, s.weekdayHeadwayMin])).toEqual([[2025, 20]]);
    expect(report.limitedYears).toEqual([]);
  });

  it('every-schedule-change agencies: the anchor reading is limited and the January reading stays a schedule change', () => {
    const { snaps, changes } = run(
      [{ periodKey: '20250115', v2: v2('20250115', 24) }, { periodKey: '20250905', v2: v2('20250905') }],
      { everyScheduleChange: { sinceYear: 2020, anchorMmdd: 901 } },
    );
    expect(snaps.map(s => [s.v2?.refDate, s.weekdayHeadwayMin])).toEqual([['20250905', null]]);
    expect(changes.map(s => [s.v2?.refDate, s.weekdayHeadwayMin])).toEqual([['20250115', 24]]);
  });

  it('every-schedule-change agencies: a limited reading away from the anchor adds no schedule change', () => {
    const { snaps, changes } = run(
      [{ periodKey: '20250115', v2: v2('20250115') }, { periodKey: '20250905', v2: v2('20250905', 20) }],
      { everyScheduleChange: { sinceYear: 2020, anchorMmdd: 901 } },
    );
    expect(snaps.map(s => [s.v2?.refDate, s.weekdayHeadwayMin])).toEqual([['20250905', 20]]);
    expect(changes).toEqual([]);
  });

  it('adds no year or route: a year whose number is never published stays out (verify run 49579989917 added 66 routes)', () => {
    const report = newBuildReport();
    const change = (periodKey: string, headway: number) => ({ periodKey, headway });
    // Spokane 173: the 2026 change file repeats 2018's 30, so the change-only rule leaves 2026 out; its limited sidecar must not bring it back.
    const built = buildRouteSnapshots('spokane', '173', joinCandidates([change('20180915', 30), change('20260601', 30)], [{ periodKey: '20260915', v2: v2('20260915') }] as never), 2026, report);
    expect(built.map(s => [s.year, s.weekdayHeadwayMin, s.v2])).toEqual([[2018, 30, undefined], [2026, 30, undefined]]);
    const published = filterSnapshotsForPublish(built, { materializeAllPeriods: false, keepEveryV2Year: true });
    expect(applyLimitedReadings('spokane', '173', published, report).snapshots.map(s => s.year)).toEqual([2018]);
    expect(report.limitedYears).toEqual([]);
  });

  it('a blank v2 reading with no limited flag is still dropped (nothing invented)', () => {
    const report = newBuildReport();
    const out = buildRouteSnapshots('s', 'D', [{ periodKey: '20250905', v2: { refDate: '20250905', rep: {} } as never }], 2026, report);
    expect(out).toEqual([]);
    expect(report.drops.map(d => d.reason)).toEqual(['no weekday headline']);
  });
});
