/** CIV-6047: the weekly test rebuild's result line and report, and that its job can't publish or open issues. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import type { Diff } from '../audit/compare-dry-runs';
import { endedBefore, readResult, resultLine, weekSection, withWeek } from '../ops/weeklyRebuildTest';

const diff = (slug: string, kind: Diff['kind'], what = 'x'): Diff => ({ slug, kind, what, where: '63 Weekday dir 0 to Cedarvale', base: '10', change: '20' });
const result = readResult(
  [diff('ttc', 'map colours', 'tier'), diff('ttc', 'card rows'), diff('grt', 'headways'), diff('rtd', 'map colours', 'row'), diff('taft', 'release gate')],
  656,
  [{ slug: 'ttc', status: 'processed' }, { slug: 'taft', status: 'refused', reason: 'source zip service ended 20220101, before today (20261215)' }, { slug: 'waco', status: 'refused', reason: 'release diff gate: line-lost' }],
);
const at = (day: string, before = new Set<string>()) => weekSection(result, { day, commit: '185b18c76ab', releaseId: 'release-mxp2f3yr', before });

describe('the weekly test rebuild (CIV-6047)', () => {
  it('says what would change and who was refused, with ended schedules counted apart', () => {
    expect(resultLine(result)).toBe('3 agencies of 656 would change; 1 map colour would change (1 agency); 2 agencies refused: 1 with an ended schedule, 1 stopped by the release gate.');
    expect(at('2026-12-16')).toContain('- Stopped by the release gate: waco (release diff gate: line-lost)');
    expect(at('2026-12-16')).toContain('| ttc | 63 Weekday dir 0 to Cedarvale | 10 | 20 |');
  });

  it('tells agencies whose figures change from those with only stop or card details', () => {
    expect(at('2026-12-16')).toContain("- A route's frequency, trip count or colour would change at 3 agencies: grt, rtd, ttc\n- Route lines");
    const mixed = readResult([diff('ttc', 'card rows', 'stopLoneInOwn'), diff('ttc', 'headways'), diff('grt', 'card rows', 'stopLoneInOwn, stopTimes'), diff('yrt', 'card rows', 'stopLoneInOwn')], 656, []);
    const text = weekSection(mixed, { day: '2026-12-16', commit: '185b18c76ab', releaseId: 'r', before: new Set() });
    expect(text).toContain("would change at 1 agency: ttc\n- The other 2 change only in stop or card details: stopLoneInOwn (2), stopTimes (1)");
  });

  it('keeps the whole reason the gate gave, and marks one it had to cut', () => {
    const line = (reason: string) => weekSection(readResult([], 656, [{ slug: 'waco', status: 'refused', reason }]), { day: '2026-12-16', commit: '185b18c76ab', releaseId: 'r', before: new Set() });
    expect(line('a'.repeat(500))).toContain(`(${'a'.repeat(500)})`);
    expect(line('a'.repeat(900))).toContain(`${'a'.repeat(600)}...)`);
  });

  it('names an ended schedule as new only when last week did not have it', () => {
    expect(at('2026-12-16')).not.toContain('New this week');
    const last = withWeek('', at('2026-12-16'));
    expect([...endedBefore(last)]).toEqual(['taft']);
    expect(at('2026-12-23', endedBefore(last))).not.toContain('New this week');
    expect(at('2026-12-23', new Set(['leetran']))).toContain('- New this week: taft');
  });

  it('puts the newest week first, replaces a rerun and keeps 12 weeks', () => {
    let report = '';
    for (let week = 1; week <= 14; week++) report = withWeek(report, at(`2027-01-${String(week).padStart(2, '0')}`));
    report = withWeek(report, at('2027-01-14'));
    const days = [...report.matchAll(/^## (.*)$/gm)].map(m => m[1]);
    expect(days).toHaveLength(12);
    expect(days[0]).toBe('2027-01-14');
    expect(days.at(-1)).toBe('2027-01-03');
  });

  it('runs a dry run only, on read-only keys, and opens no issue', () => {
    const text = readFileSync(resolve('.github/workflows/weekly-rebuild-test.yml'), 'utf8');
    const wf = load(text) as { jobs: { build: { with: { mode: string } }; report: { permissions: Record<string, string> } } };
    expect(wf.jobs.build.with.mode).toBe('dry-run');
    expect(wf.jobs.report.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(text).not.toMatch(/secrets\.R2_(ACCESS_KEY_ID|SECRET_ACCESS_KEY)\b/);
    expect(text).not.toMatch(/gh issue|publish-data-release/);
  });
});
