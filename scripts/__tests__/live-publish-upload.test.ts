import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BACKUP_NOTE, backupProblem, checkReportSet, lostTrendWeeks, readReportFolder, savedCopy, wouldGoBackwards, type ReportManifest } from '../live/live-publish-upload';
import { LIVE_TREND_MAX_WEEKS } from '../../shared/rules/live';

const manifest = (over: Partial<ReportManifest> = {}): ReportManifest => ({
  schema: 1, agency: 'ttc', thisWeek: { from: '2026-11-05', to: '2026-11-11' }, lastWeek: { from: '2026-10-29', to: '2026-11-04' }, routes: ['504', '512'], ...over,
});
const set = (m: ReportManifest, extra: Record<string, string> = {}) => new Map(Object.entries({
  'manifest.json': JSON.stringify(m), 'agency.json': '{"status":"ready"}', '504.json': '{"status":"ready"}', '512.json': '{"status":"held"}', ...extra,
}));

describe('live-publish-upload', () => {
  it('accepts a complete report set and lists exactly its files', () => {
    expect(checkReportSet('ttc', set(manifest()))).toEqual({ files: ['504.json', '512.json', 'agency.json', 'manifest.json'] });
  });

  it('refuses anything that is not a complete report set', () => {
    const problem = (texts: Map<string, string>) => (checkReportSet('ttc', texts) as { problem: string }).problem;
    expect(problem(set(manifest(), { '../x.json': '{}' }))).toMatch(/unexpected file name/);
    expect(problem(set(manifest(), { 'notes.txt': 'x' }))).toMatch(/unexpected file name/);
    expect(problem(set(manifest(), { '504.json': '{broken' }))).toMatch(/not valid JSON/);
    expect(problem(set(manifest({ agency: 'stm' })))).toMatch(/is for "stm"/);
    expect(problem(set(manifest({ thisWeek: null })))).toMatch(/no weeks/);
    expect(problem(set(manifest({ routes: [] })))).toMatch(/lists no routes/);
    expect(problem(set(manifest({ routes: ['504', '512', '505'] })))).toMatch(/no file for listed route\(s\): 505/);
    expect(problem(set(manifest(), { '999.json': '{}' }))).toMatch(/does not list: 999.json/);
    const noAgency = set(manifest()); noAgency.delete('agency.json');
    expect(problem(noAgency)).toMatch(/must both be there/);
  });

  it('refuses to replace newer published data with older, and allows the same or newer', () => {
    const published = JSON.stringify(manifest());
    expect(wouldGoBackwards(published, manifest({ thisWeek: { from: '2026-10-08', to: '2026-10-14' } }))).toBe(true);
    expect(wouldGoBackwards(published, manifest())).toBe(false);
    expect(wouldGoBackwards(published, manifest({ thisWeek: { from: '2026-11-12', to: '2026-11-18' } }))).toBe(false);
    expect(wouldGoBackwards(null, manifest())).toBe(false);
  });

  it('restores a backup folder the script made: its note and sub-folders are not part of the set', () => {
    // What a backup looks like on disk: the saved files, plus the BACKUP.json note the script writes beside them.
    const dir = mkdtempSync(join(tmpdir(), 'live-backup-'));
    for (const [name, text] of set(manifest())) writeFileSync(join(dir, name), text);
    writeFileSync(join(dir, BACKUP_NOTE), JSON.stringify({ prefix: 'atlas/live/ttc/', saved: ['504.json'], notPublishedBefore: [] }));
    mkdirSync(join(dir, 'yesterday'));
    writeFileSync(join(dir, 'yesterday', 'agency.json'), '{}');
    const texts = readReportFolder(dir);
    expect([...texts.keys()].sort()).toEqual(['504.json', '512.json', 'agency.json', 'manifest.json']);
    expect(checkReportSet('ttc', texts)).toEqual({ files: ['504.json', '512.json', 'agency.json', 'manifest.json'] });
    // Restoring is older data by definition: the older-data check is what --allow-older is for.
    expect(wouldGoBackwards(JSON.stringify(manifest({ thisWeek: { from: '2026-11-12', to: '2026-11-18' } })), JSON.parse(texts.get('manifest.json')!))).toBe(true);
  });

  it('stops when the published files could not be saved, unless it is said to be the first publish', () => {
    expect(backupProblem([], false)).toMatch(/nothing to save.*--first-publish/);
    expect(backupProblem(['504.json', 'agency.json'], false)).toMatch(/manifest\.json could not be read/);
    expect(backupProblem(['504.json', 'agency.json', 'manifest.json'], false)).toBeNull();
    expect(backupProblem([], true)).toBeNull();
  });

  // CIV-6241: a week is seven dates from its Monday; `week` is what mergeTrend marks it with.
  const week = (monday: string) => ({ week: monday, dates: Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${monday}T12:00:00Z`) + i * 864e5).toISOString().slice(0, 10)), healthyDates: [], bands: {} });
  const route = (...mondays: string[]) => JSON.stringify({ status: 'ready', v3: { trend: mondays.map(week) } });
  it('names a route that would lose published trend weeks, however many new ones it gains (CIV-7821)', () => {
    const published = new Map([['504.json', route('2026-12-14', '2026-12-07')], ['505.json', route('2026-12-14')], ['agency.json', '{}']]);
    const next = (r504: string) => new Map([['504.json', r504], ['505.json', route('2026-12-21', '2026-12-14')], ['999.json', route('2026-12-21')], ['agency.json', '{}']]);
    expect(lostTrendWeeks(published, next(route('2026-12-21', '2026-12-14', '2026-12-07')))).toEqual([]);
    expect(lostTrendWeeks(published, next(route('2026-12-21', '2026-12-14')))).toEqual(['504.json']);
    expect(lostTrendWeeks(published, next('{"status":"held"}'))).toEqual(['504.json']);
    expect(lostTrendWeeks(published, next(JSON.stringify({ status: 'held', trend: [week('2026-12-14'), week('2026-12-07')] })))).toEqual([]);
  });
  it('doesn\'t count the overlapping and short entries the repair drops as lost (CIV-6241)', () => {
    const { week: _, ...whole } = week('2026-12-07'), old = (from: number, to: number) => ({ ...whole, dates: [...whole.dates, ...week('2026-12-14').dates].slice(from, to) });
    const published = new Map([['504.json', JSON.stringify({ v3: { trend: [old(2, 9), whole, old(4, 6)] } })]]);
    expect(lostTrendWeeks(published, new Map([['504.json', route('2026-12-07')]]))).toEqual([]);
    expect(lostTrendWeeks(published, new Map([['504.json', route('2026-12-14')]]))).toEqual(['504.json']);
  });
  it('lets the oldest weeks go once a trend is full', () => {
    const full = (from: number) => route(...Array.from({ length: LIVE_TREND_MAX_WEEKS }, (_, i) => new Date(Date.UTC(2026, 0, 5 + 7 * (from + i))).toISOString().slice(0, 10)));
    expect(lostTrendWeeks(new Map([['1.json', full(0)]]), new Map([['1.json', full(1)]]))).toEqual([]);
    expect(lostTrendWeeks(new Map([['1.json', full(1)]]), new Map([['1.json', full(0)]]))).toEqual(['1.json']);
  });

  it('publishes from the save made just before, unless it is of other files or a report was published since (CIV-7821)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-saved-')), PREFIX = 'atlas/live/ttc/', texts = set(manifest()), files = [...texts.keys(), '505.json'];
    for (const [name, text] of texts) writeFileSync(join(dir, name), text);
    const note = (saved: string[]) => writeFileSync(join(dir, BACKUP_NOTE), JSON.stringify({ prefix: PREFIX, saved, notPublishedBefore: ['505.json'] }));
    note([...texts.keys()]);
    const now = texts.get('manifest.json')!;
    expect(savedCopy(dir, PREFIX, files, now)).toEqual({ published: texts, saved: [...texts.keys()] });
    expect(() => savedCopy(dir, PREFIX, files, JSON.stringify(manifest({ routes: ['504'] })))).toThrow(/published after the save/);
    expect(() => savedCopy(dir, PREFIX, files, null)).toThrow(/published after the save/);
    expect(() => savedCopy(dir, PREFIX, [...files, '7.json'], now)).toThrow(/not a save of the files/);
    expect(() => savedCopy(dir, 'atlas/live/yrt/', files, now)).toThrow(/not a save of the files/);
    note([...texts.keys(), '7.json']);
    expect(() => savedCopy(dir, PREFIX, [...files, '7.json'], now)).toThrow(/lacks 7\.json/);
  });
});
