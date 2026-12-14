import { describe, expect, it } from 'vitest';
import type { AgencyChange, ChangeRecord } from './changeRecord.js';
import { codeTouched, countHolds, countSettingsCommits, isFixPrefix, mergePrefix, parseWeek, previousWeek, rollupRecords, weekContaining } from './weeklyRollup.js';

describe('week bounds in Toronto time (CIV-5570)', () => {
  it('Monday morning rolls up the week that just ended, Monday 00:00 to next Monday 00:00 Toronto (winter, UTC-5)', () => {
    const week = previousWeek(new Date('2026-12-14T12:00:00Z'));
    expect(week.label).toBe('2026-W50');
    expect([week.startDate, week.endDate]).toEqual(['2026-12-07', '2026-12-13']);
    expect(week.start.toISOString()).toBe('2026-12-07T05:00:00.000Z');
    expect(week.end.toISOString()).toBe('2026-12-14T05:00:00.000Z');
  });

  it('Sunday 23:30 Toronto is still the old week, Monday 00:00 Toronto is the new one', () => {
    expect(weekContaining(new Date('2026-12-14T04:59:59Z')).label).toBe('2026-W50');
    expect(weekContaining(new Date('2026-12-14T05:00:00Z')).label).toBe('2026-W51');
  });

  it('follows daylight saving: the week holding the March change is 167 hours, summer weeks start at 04:00 UTC', () => {
    const change = weekContaining(new Date('2026-03-04T12:00:00Z'));
    expect(change.start.toISOString()).toBe('2026-03-02T05:00:00.000Z');
    expect(change.end.toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect((change.end.getTime() - change.start.getTime()) / 3600_000).toBe(167);
  });

  it('reads a week by label or by a date in it, and the year-end week by its ISO year', () => {
    expect(parseWeek('2026-W50').startDate).toBe('2026-12-07');
    expect(parseWeek('2026-12-10').label).toBe('2026-W50');
    expect(parseWeek('2026-W01').startDate).toBe('2025-12-29');
    expect(weekContaining(new Date('2027-01-02T17:00:00Z')).label).toBe('2026-W53');
  });
});

const agency = (slug: string, feedChanged: boolean | null, added: number, removed: number, changed: number): AgencyChange => ({
  slug, lines: { before: 0, after: 0 }, added, removed, renamed: 0, paused: 0, changed: { total: changed, tier: 0, span: 0, shape: 0 }, feedChanged, feed: { before: null, after: null },
});
const record = (at: string, ...agencies: AgencyChange[]): ChangeRecord => ({
  version: 1, at, releases: { from: { id: 'a', generatedAt: null, codeVersion: null }, to: { id: 'b', generatedAt: null, codeVersion: null } }, agencies,
  totals: {} as ChangeRecord['totals'],
});

describe('rollupRecords', () => {
  const week = previousWeek(new Date('2026-12-14T12:00:00Z'));
  const result = rollupRecords([
    record('2026-12-06T23:00:00Z', agency('old', true, 99, 0, 0)), // Sunday 18:00 Toronto, the week before
    record('2026-12-08T10:00:00Z', agency('ttc', false, 0, 0, 6), agency('wsf', true, 0, 26, 11)),
    record('2026-12-10T10:00:00Z', agency('wsf', true, 3, 0, 1), agency('lost', null, 1, 0, 0)),
    record('2026-12-14T05:00:00Z', agency('next', true, 50, 0, 0)), // Monday 00:00 Toronto, the week after
  ], week);

  it('keeps only records inside the week', () => {
    expect(result.releases).toBe(2);
    expect(result.agenciesChanged).toBe(3);
  });

  it('splits schedule changes from Atlas fixes and sums lines, net and changed', () => {
    expect(result.scheduleChanges).toEqual({ agencies: 1, added: 3, removed: 26, changed: 12, net: -23 });
    expect(result.atlasFixes).toEqual({ agencies: 1, added: 0, removed: 0, changed: 6, net: 0 });
    expect(result.unknownCause).toMatchObject({ agencies: 1, added: 1 });
    expect(result.total).toEqual({ added: 4, removed: 26, changed: 18, net: -22 });
  });
});

describe('corrections counting (the study rules)', () => {
  it('reads the fix merges by branch prefix', () => {
    expect(mergePrefix('Merge fix/civ-5535-route-span (CIV-5535: x)')).toBe('fix');
    expect(mergePrefix('Merge data2/civ-1-x')).toBe('data2');
    expect(mergePrefix("Merge remote-tracking branch 'origin/main'")).toBeNull();
    expect(['fix', 'data', 'data3', 'pipeline', 'mcp'].every(p => isFixPrefix(p))).toBe(true);
    expect(['feat', 'ux', 'studio', null].some(p => isFixPrefix(p))).toBe(false);
  });

  it('says whether a merge touches pipeline-side code or the MCP', () => {
    expect(codeTouched(['pipeline/x.ts', 'src/a.tsx'])).toEqual({ pipeline: true, mcp: false });
    expect(codeTouched(['workers/atlas-mcp/a.ts'])).toEqual({ pipeline: false, mcp: true });
  });

  it('counts holds first caught in the week, by check and agency', () => {
    const holds = [
      { slug: 'a', check: 'drop', firstHeld: '2026-12-07' }, { slug: 'a', check: 'line-lost', firstHeld: '2026-12-13' },
      { slug: 'b', check: 'drop', firstHeld: '2026-12-06' }, { slug: 'c', check: 'drop', firstHeld: '2026-12-14' },
    ];
    expect(countHolds(holds, { startDate: '2026-12-07', endDate: '2026-12-13' })).toEqual({ entries: 2, agencies: 1, byCheck: { drop: 1, 'line-lost': 1 } });
  });

  it('counts agency-settings commits without the weekly feed-refresh bot, small and bulk apart', () => {
    const files = (n: number) => Array.from({ length: n }, (_, i) => `config/agencies/a${i}.json`).join('\n');
    const log = `\x1echore: weekly GTFS feed refresh\n${files(300)}\n\x1efix: set ttc place\n${files(2)}\n\x1edata: licences sweep\n${files(40)}\n`;
    expect(countSettingsCommits(log)).toEqual({ commits: 2, small: 1, bulk: 1, files: 2 });
  });
});
