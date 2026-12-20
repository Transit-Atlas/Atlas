/**
 * CIV-6350: Studio's Live run, faster with every result the same. An agency whose newest week can't reach the good-days
 * bar is not analysed (its files are kept either way); the archive fetch skips days before an agency's recordings count;
 * the TTC builds in its own process and hands back what it built.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { acceptStudioLiveBuild, cannotReachGoodDays, goodDaysCeiling, readTtcLaneResult, ttcLaneResult } from '../studioLiveRun';
import { beforeRecordings } from '../live/live-fetch-archive';
import { localServiceStart } from '../../shared/liveAgencyConfig';
import { LIVE_MIN_HEALTHY_DAYS_PER_WEEK } from '../../shared/rules/live';

describe('Studio Live speed-ups (CIV-6350)', () => {
  it('the good-days ceiling counts the full service days since recordings count (GRT on 2026-12-17: 2)', () => {
    expect(goodDaysCeiling('2026-12-15', '2026-12-17')).toBe(2);
    expect(goodDaysCeiling('2026-12-17', '2026-12-17')).toBe(0);
    expect(goodDaysCeiling(null, '2026-12-17')).toBeNull();
    expect(cannotReachGoodDays(2)).toBe(true);
    expect(cannotReachGoodDays(null)).toBe(false);
  });

  it('skips the analysis only when no result could pass: a build below the ceiling is always kept', () => {
    const ceiling = LIVE_MIN_HEALTHY_DAYS_PER_WEEK - 1;
    expect(cannotReachGoodDays(ceiling)).toBe(true);
    for (let thisWeek = 0; thisWeek <= ceiling; thisWeek++) for (const lastWeek of [0, 7]) {
      expect(acceptStudioLiveBuild({ thisWeek, lastWeek }, null)).toBe(false);
      expect(acceptStudioLiveBuild({ thisWeek, lastWeek }, { lastWeekGoodDays: 7 })).toBe(false);
    }
    expect(cannotReachGoodDays(LIVE_MIN_HEALTHY_DAYS_PER_WEEK)).toBe(false);
  });

  it('the fetch skips a day folder only when it ends a whole day before recordings count', () => {
    const from = localServiceStart('2026-12-15', 'America/Toronto', 4);
    expect(beforeRecordings('2026-12-12', from)).toBe(true);
    expect(beforeRecordings('2026-12-13', from)).toBe(true);
    expect(beforeRecordings('2026-12-14', from)).toBe(false);
    expect(beforeRecordings('2026-12-15', from)).toBe(false);
    expect(beforeRecordings('2026-12-01', null)).toBe(false);
  });

  it("the TTC lane's result reads back as it was built, and a missing or failed one is a failure", () => {
    const built = { outDir: '/w/out', feedDirs: ['/w/f1'], routes: new Map([['504', { file: '/w/out/ttc-504-segments.json' }]]) };
    expect(readTtcLaneResult(JSON.stringify(ttcLaneResult(built)))).toEqual({ outDir: '/w/out', feedDirs: ['/w/f1'], routes: [['504', '/w/out/ttc-504-segments.json']] });
    expect(readTtcLaneResult(null)).toMatchObject({ failed: 'analysis' });
    expect(readTtcLaneResult(JSON.stringify({ failed: 'fetch' }))).toMatchObject({ failed: 'fetch' });
  });

  it('the workflow restores the Live refresh cache read-only, into the folder the TTC fetch reads', () => {
    const wf = readFileSync(join(__dirname, '../../.github/workflows/studio-live-refresh.yml'), 'utf8');
    expect(wf).toMatch(/uses: actions\/cache\/restore@[0-9a-f]{40} # v6\n/);
    expect(wf).not.toContain('actions/cache/save');
    expect(wf).toContain('restore-keys: live-report-archive-all-');
    expect(wf).toContain('"$RUNNER_TEMP/studio-live/archive"');
  });
});
