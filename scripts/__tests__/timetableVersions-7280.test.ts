/** CIV-7280: a rebuild saves which timetables it read, and a comparison with others stops. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { intendedFeeds, timetableCheck, timetableUsed, type TimetableReport, type TimetableUsed } from '../../pipeline/timetablesUsed.js';
import { dryRunReports, feedRequests, feedsToRead } from '../ops/cloudJobFeeds.js';

const main: TimetableUsed = { feed: 'wmata', version: '20270630-aa', sha256: 'h1' };
const rail: TimetableUsed = { feed: 'wmata--supplemental-1', version: '20270529-bb', sha256: 'h2' };
const run = (timetables?: TimetableUsed[], sourceKey = 'gtfs/archive/wmata/20270630-aa.zip'): TimetableReport => ({ agencies: [{ slug: 'wmata', status: 'processed', sourceKey, timetables }] });
const ask = (lines: string, ...reports: TimetableReport[]) => feedsToRead(feedRequests(lines), reports).map(f => [f.feed, f.name, f.sha256]);

describe('the timetables a rebuild read', () => {
  it('are named by the archived zip and its hash, or by the hash alone for a file outside the archive', () => {
    expect(timetableUsed('barrie', 'gtfs/archive/barrie/20270101-ab.zip', Buffer.from('x'))).toEqual({ feed: 'barrie', version: '20270101-ab', sha256: '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881' });
    expect(timetableUsed('barrie', null, Buffer.from('x')).version).toBeNull();
  });
});

describe('comparing two rebuilds', () => {
  it('goes ahead when every timetable is the same', () => {
    expect(timetableCheck(run([main, rail]), run([main, rail]))).toEqual({});
  });
  it('stops on a different main or extra timetable, or one read on one side only', () => {
    for (const other of [[{ ...main, version: '20270703-cc', sha256: 'h9' }, rail], [main, { ...rail, version: 'x', sha256: 'h9' }], [main]]) {
      expect(timetableCheck(run([main, rail]), run(other)).error).toMatch(/different timetables for 1 of 1/);
    }
  });
  it('stops on an older run whose main timetable differs, and only warns when it is the same', () => {
    expect(timetableCheck(run(undefined, 'gtfs/archive/wmata/old.zip'), run([main, rail])).error).toMatch(/1 of 1/);
    expect(timetableCheck(run(), run([main, rail]))).toEqual({ warning: expect.stringMatching(/not fully recorded for 1 of 1/) });
    expect(timetableCheck(null, run([main])).warning).toMatch(/not fully recorded/);
  });
  it('lets a feed named as changing on purpose differ, and says what happened to it (CIV-7462)', () => {
    const check = (a: TimetableUsed[], b: TimetableUsed[], ...named: string[]) => timetableCheck(run(a), run(b), false, named);
    expect(check([main], [main, rail], rail.feed)).toEqual({ intended: ['wmata--supplemental-1: read by the change only'] });
    expect(check([main, rail], [main], rail.feed)).toEqual({ intended: ['wmata--supplemental-1: read by the base only'] });
    expect(check([main, rail], [{ ...main, sha256: 'h9' }, rail], 'wmata')).toEqual({ intended: ['wmata: a different timetable on each side'] });
    expect(check([main, rail], [main, rail], rail.feed).intended).toEqual([expect.stringMatching(/the same on both sides/)]);
    expect(check([main], [main], 'barrie')).toEqual({ intended: ['barrie: not read by any agency both sides built'] });
  });
  it('is read from --feed-change by both compare scripts, whose error names it (CIV-7462)', () => {
    expect(intendedFeeds(['--base=x', '--feed-change=wmata--supplemental-1,la-metro'])).toEqual(['wmata--supplemental-1', 'la-metro']);
    expect(intendedFeeds(['--base=x', '--allow-timetable-mismatch'])).toEqual([]);
    for (const script of ['compare-dry-runs', 'diff-period-figures']) expect(readFileSync(`scripts/audit/${script}.ts`, 'utf8'), script).toMatch(/timetableCheck\(.*intendedFeeds\(process\.argv\)\)/);
  });
  it('still stops on a feed that is not named, at the same agency too (CIV-7462)', () => {
    const newMain = { ...main, sha256: 'h9' };
    expect(timetableCheck(run([main]), run([newMain, rail]), false, [rail.feed]).error).toMatch(/1 of 1/);
    expect(timetableCheck(run([main]), run([main, rail]), false, ['wmata']).error).toMatch(/1 of 1/);
    expect(timetableCheck(run([main]), run([main, rail]), false, ['wmata--supplemental-2']).error).toMatch(/feed_change=/);
  });
  it('names the agencies only outside the public logs', () => {
    const different = [run([main]), run([{ ...main, sha256: 'h9' }])] as const;
    expect(timetableCheck(...different, true).error).toMatch(/wmata/);
    expect(timetableCheck(...different, false).error).not.toMatch(/wmata/);
  });
  it('leaves out an agency either side did not build', () => {
    const refused: TimetableReport = { agencies: [{ slug: 'wmata', status: 'refused', timetables: [{ ...main, sha256: 'h9' }] }, { slug: 'a', status: 'processed', timetables: [] }] };
    expect(timetableCheck(refused, { agencies: [...run([main]).agencies!, { slug: 'a', status: 'processed', timetables: [] }] })).toEqual({});
  });
});

describe('the feeds a job reads beside a dry run', () => {
  it("are the run's own versions, its extra feeds included", () => {
    expect(ask('feed=wmata', run([main, rail]), run([main, rail]))).toEqual([['wmata', '20270630-aa', 'h1'], ['wmata--supplemental-1', '20270529-bb', 'h2']]);
    expect(ask('feed=wmata@20270630-aa', run([main, rail]))).toEqual([['wmata', '20270630-aa', 'h1']]);
  });
  it('stop the job on another version, an agency the run did not build, a file outside the archive, or sides that differ', () => {
    expect(() => ask('feed=wmata@20270703-cc', run([main]))).toThrow(/1 named with another version/);
    expect(() => ask('feed=barrie', run([main]))).toThrow(/1 not in the dry run's record/);
    expect(() => ask('feed=wmata', run([{ ...main, version: null }]))).toThrow(/isn't in the archive/);
    expect(() => ask('feed=wmata', run([main]), run([{ ...main, version: 'cc', sha256: 'h9' }]))).toThrow(/different versions/);
  });
  it('read an older run by its main timetable, and take a named extra feed as asked', () => {
    expect(ask('feed=wmata\nfeed=wmata--supplemental-1@20270529-bb', run())).toEqual([['wmata', '20270630-aa', null], ['wmata--supplemental-1', '20270529-bb', null]]);
    expect(() => ask('feed=wmata--supplemental-1', run())).toThrow(/not in the dry run's record/);
  });
  it("are today's or the named ones with no dry run", () => {
    expect(ask('feed=wmata\nfeed=barrie@x')).toEqual([['wmata', null, null], ['barrie', 'x', null]]);
  });
  it("read each side's report, and stop when a run has none", () => {
    expect(dryRunReports('dry-run=77@days\nfeed=a', p => p.includes('report-change'))).toEqual(['tmp/dry-run/77/report-change/derived-reprocess/report.json']);
    expect(() => dryRunReports('dry-run=77\nfeed=a', () => false)).toThrow(/77 has no report/);
    expect(dryRunReports('dry-run=77', () => false)).toEqual([]);
  });
});
