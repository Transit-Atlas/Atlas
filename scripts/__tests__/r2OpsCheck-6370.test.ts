import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { splitPaths } from '../../shared/mcpSplitStore';
import { releaseAgenciesPrefix, releaseMcpPrefix } from '../../shared/rules/paths';
import { bucketLines, busiestHours, findSpikes, hourLines, READ_KINDS, readKindLines, r2OpsIssueBody, likelyJobs, markedSpikes, nameShape, opClass, readNameLines, spikeMarks } from '../ops/r2-ops-check';
import type { DayCount } from '../ops/cloudflareBudget';

const days = (n: number, end: string) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${end}T00:00:00Z`) - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10));

describe('daily R2 operations check (CIV-6370)', () => {
  it('sorts operations into R2 billing classes', () => {
    expect(['PutObject', 'ListObjects', 'CopyObject', 'CompleteMultipartUpload'].map(opClass)).toEqual(['A', 'A', 'A', 'A']);
    expect(['GetObject', 'HeadObject'].map(opClass)).toEqual(['B', 'B']);
    expect(opClass('DeleteObject')).toBe('free');
  });

  it('flags a bucket and class well past its 14 days, by its class floor, and leaves a normal day alone', () => {
    const before = days(15, '2026-12-09').slice(0, 14);
    const rows: DayCount[] = [
      ...before.map(date => ({ date, bucket: 'atlas-archive', action: 'ListObjects', requests: 12_000 })),
      { date: '2026-12-09', bucket: 'atlas-archive', action: 'ListObjects', requests: 80_613 },
      { date: '2026-12-09', bucket: 'atlas-archive', action: 'PutObject', requests: 4 },
      // Under the floor, though 10x its median: says nothing.
      ...before.map(date => ({ date, bucket: 'atlas-staging', action: 'PutObject', requests: 100 })),
      { date: '2026-12-09', bucket: 'atlas-staging', action: 'PutObject', requests: 1_000 },
      // Normal: 1.2x.
      ...before.map(date => ({ date, bucket: 'atlas-live', action: 'GetObject', requests: 600_000 })),
      { date: '2026-12-09', bucket: 'atlas-live', action: 'GetObject', requests: 720_000 },
      { date: '2026-12-09', bucket: 'atlas', action: 'DeleteObject', requests: 900_000 },
    ];
    const spikes = findSpikes(rows, '2026-12-09');
    expect(spikes).toHaveLength(1);
    expect(spikes[0]).toMatchObject({ bucket: 'atlas-archive', cls: 'A', count: 80_617, median: 12_000 });
    expect(spikes[0].actions[0]).toEqual(['ListObjects', 80_613]);
    // A bucket new this fortnight counts its missing days as 0.
    expect(findSpikes([{ date: '2026-12-09', bucket: 'new', action: 'PutObject', requests: 50_000 }], '2026-12-09')).toHaveLength(1);
  });

  it('names the busy hours and the jobs that ran in them', () => {
    expect(busiestHours([{ hour: '05', requests: 50 }, { hour: '06', requests: 40 }, { hour: '12', requests: 5 }, { hour: '13', requests: 5 }])).toEqual(['05', '06']);
    const runs = [
      { name: 'Data: test rebuild (dry run)', created_at: '2026-12-09T04:59:00Z', updated_at: '2026-12-09T06:38:00Z', html_url: 'u1' },
      { name: 'Data: test rebuild (dry run)', created_at: '2026-12-09T05:04:00Z', updated_at: '2026-12-09T06:38:00Z', html_url: 'u2' },
      { name: 'Site: daily deploy', created_at: '2026-12-09T10:06:00Z', updated_at: '2026-12-09T10:19:00Z', html_url: 'u3' },
    ];
    expect(likelyJobs(runs, '2026-12-09', ['05', '06'])).toEqual([{ name: 'Data: test rebuild (dry run)', runs: 2, url: 'u1' }]);
  });

  it('one issue: its marker carries the day, so each new day above normal updates it; the body has no token', () => {
    const marks = spikeMarks('2026-12-09', [{ bucket: 'atlas-archive', cls: 'A' }]);
    const body = r2OpsIssueBody('2026-12-09', [{ bucket: 'atlas-archive', cls: 'A', count: 80_617, median: 12_000, actions: [['ListObjects', 80_613]], hours: ['05'], jobs: [] }]);
    expect(markedSpikes(body)).toEqual(marks);
    expect(markedSpikes('no marker')).toBeNull();
    expect(body).toContain('**atlas-archive, Class A: 80,617** (median 12,000)');
    expect(body).toContain('no Actions run in those hours');
    const src = readFileSync('scripts/ops/r2-ops-check.ts', 'utf8');
    expect(src).not.toMatch(/console\.log\([^)]*TOKEN/);
    const yml = readFileSync('.github/workflows/r2-ops-check.yml', 'utf8');
    expect(yml).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(yml).not.toMatch(/R2_ACCESS_KEY_ID|R2_SECRET/);
  });

  it("prints each Atlas bucket's writes, reads and size for the day, and names no other project's bucket", () => {
    const day = '2026-12-27';
    const rows: DayCount[] = [
      { date: day, bucket: 'atlas-live', action: 'PutObject', requests: 2_880 },
      { date: day, bucket: 'atlas-live', action: 'ListObjects', requests: 20 },
      { date: day, bucket: 'atlas-live', action: 'GetObject', requests: 50_000 },
      { date: day, bucket: 'atlas-live', action: 'DeleteObject', requests: 9_000 },
      { date: '2026-12-26', bucket: 'atlas-live', action: 'PutObject', requests: 41_000 },
      { date: day, bucket: 'other-project', action: 'PutObject', requests: 7 },
    ];
    const stored = [
      { date: day, bucket: 'atlas-live', bytes: 53.1e9 }, { date: '2026-12-20', bucket: 'atlas-live', bytes: 41.6e9 },
      { date: day, bucket: 'atlas-staging', bytes: 2e8 }, { date: day, bucket: 'other-project', bytes: 1e9 },
    ];
    expect(bucketLines(rows, stored, day)).toEqual([
      '  atlas-live: Class A 2,900 (PutObject 2,880, ListObjects 20), Class B 50,000, 53.1 GB (41.6 a week before)',
      '  atlas-staging: Class A 0, Class B 0, 0.2 GB',
    ]);
    expect(bucketLines(rows, [], day)).toEqual(['  atlas-live: Class A 2,900 (PutObject 2,880, ListObjects 20), Class B 50,000, size not given']);
  });

  it("a hand run gives each Atlas bucket's writes and lists by kind and hour, never reads or another project's", () => {
    const at = (bucket: string, action: string, hour: string, requests: number) => ({ bucket, action, hour, requests });
    expect(hourLines([at('atlas-live', 'PutObject', '00', 120), at('atlas-live', 'PutObject', '23', 121), at('atlas-live', 'ListObjects', '11', 1_300),
      at('atlas-live', 'GetObject', '11', 9), at('other-project', 'PutObject', '11', 7)])).toEqual([
      `  atlas-live ListObjects by hour, 00 to 23: ${[...Array(11).fill(0), 1_300, ...Array(12).fill(0)].join(' ')}`,
      `  atlas-live PutObject by hour, 00 to 23: ${[120, ...Array(22).fill(0), 121].join(' ')}`,
    ]);
  });

  it("a hand run splits the main bucket's reads by kind of file and hour, and says what no kind covers", () => {
    const at = (action: string, hour: string, requests: number) => ({ action, hour, requests });
    const none = { runs: [], live: [] };
    const lines = readKindLines([at('GetObject', '00', 100), at('HeadObject', '23', 40), at('ListObjects', '05', 999)],
      { ...none, tiles: [at('GetObject', '00', 30)], mcp: [at('GetObject', '00', 50), at('HeadObject', '23', 10), at('PutObject', '05', 7)], releases: [at('GetObject', '00', 95), at('HeadObject', '23', 10)] });
    const hours = (first: number, last: number) => [first, ...Array<number>(22).fill(0), last].join(' ');
    expect(lines[0]).toBe(`  atlas reads, releases' MCP files: 60; by hour, 00 to 23: ${hours(50, 10)}`);
    expect(lines[1]).toBe(`  atlas reads, map tiles: 30; by hour, 00 to 23: ${hours(30, 0)}`);
    expect(lines[2]).toBe(`  atlas reads, releases' other files (agency files mostly): 15; by hour, 00 to 23: ${hours(15, 0)}`);
    expect(lines.at(-1)).toBe(`  atlas reads, everything else: 35; by hour, 00 to 23: ${hours(5, 30)}`);
    expect(lines).toHaveLength(6);
  });

  it('counts the same kind of file at every agency together, and names the failed reads', () => {
    const mcp = releaseMcpPrefix('release-mv0iozy4'), agencies = releaseAgenciesPrefix('release-mv0iozy4');
    expect(nameShape(`${agencies}/ttc.json`)).toBe(`${agencies}/*.json`);
    expect(nameShape(`${agencies}/york-region-day-weekday.json`)).toBe(`${agencies}/*-day-weekday.json`);
    expect(nameShape(`${mcp}/agencies/ttc/summary-Weekday.json`)).toBe(`${mcp}/agencies/*/summary-Weekday.json`);
    expect(nameShape(`${mcp}/agencies/ttc/rows-0123456789abcdef.pack`)).toBe(`${mcp}/agencies/*/rows-#.pack`);
    expect(nameShape('atlas/ttc-timetable.json')).toBe('atlas/*-timetable.json');
    expect(nameShape('atlas/release.json')).toBe('atlas/release.json');
    expect(nameShape('atlas/hidden-agency.json')).toBe('atlas/*.json');
    expect(nameShape('atlas/runs/123/hidden-agency.json')).toBe('atlas/runs/*/*.json');
    expect(nameShape('atlas/zones/hidden-agency')).toBe('atlas/*/*');
    expect(nameShape('hidden-agency.json')).toBe('*.json');
    // Every path a release can hold, from the code that makes them, and a few it can't: the agency and the route are never said.
    const paths = Object.values(splitPaths).map(path => (typeof path === 'string' ? path : (path as (...of: unknown[]) => string)('secret-agency', 'Weekday', 'secret-route')));
    const said = [...paths.map(path => nameShape(`${mcp}/${path}`)), ...['history/secret-agency/pack.json', 'agencies/secret-agency', 'agencies/stops.json/x', 'new/secret-agency/1.json'].map(path => nameShape(`${mcp}/${path}`)),
      ...['atlas/secret-agency.json', 'history/secret-agency/x.json', 'live/secret-agency', `${agencies}/secret-agency`, 'secret-agency'].map(nameShape)];
    expect(said.filter(name => name.includes('secret'))).toEqual([]);
    expect(nameShape(`${mcp}/${splitPaths.historyIndex('ttc')}`)).toBe(`${mcp}/history/*/index.json`);
    expect(nameShape(`${mcp}/${splitPaths.rankLabels('ttc')}`)).toBe(`${mcp}/rank/labels/*.json`);
    expect(nameShape(`${mcp}/agencies/ttc/timetable/12.json`)).toBe(`${mcp}/agencies/*/timetable/N.json`);
    const read = (name: string, hour: string, requests: number, status = 'success', action = 'GetObject') => ({ name, hour, requests, status, action });
    const lines = readNameLines([read('atlas/ttc-timetable.json', '01', 5), read('atlas/go-timetable.json', '23', 2, 'userError'), read('atlas/release.json', '01', 3), read('atlas/x.json', '01', 9, 'success', 'PutObject')]);
    expect(lines[0]).toBe(`  atlas/*-timetable.json (GetObject): 7 reads of 2 files, 2 failed; by hour, 00 to 23: 0 5 ${Array(21).fill(0).join(' ')} 2; the failed: ${Array(23).fill(0).join(' ')} 2`);
    expect(lines[2]).toBe('  2 kinds of name in all, 10 reads, 2 failed');
    expect(lines).toHaveLength(3);
    expect(lines.join()).not.toMatch(/ttc|go-/); // no agency by name in a public log
  });

  it('CIV-7779: names the folders that hold no agency, and a release only by an id that is a time it could have been built', () => {
    for (const folder of ['live', 'on-demand', 'search', 'upcoming', 'history-v2-shapes']) {
      expect(nameShape(`atlas/${folder}/secret-agency/x.json`)).toBe(`atlas/${folder}/*/*.json`);
      expect(nameShape(`atlas/${folder}/secret-agency.json`)).toBe(`atlas/${folder}/*.json`);
    }
    expect(nameShape('atlas/releases/release-mv0iozy4/release.json')).toBe('atlas/releases/release-mv0iozy4/release.json');
    const tomorrow = `release-${(Date.now() + 86_400_000).toString(36)}`;
    for (const name of ['secret-agency', 'release-ttc', 'release-manifest', 'release-secretagency', 'release-00000001', tomorrow]) expect(nameShape(`atlas/releases/${name}/release.json`)).toBe('atlas/releases/*/release.json');
  });

  it("puts each file in one kind, and a release's tiles and MCP files in its own too", () => {
    const like = (pattern: string) => new RegExp(`^${pattern.split('%').map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    const kindsOf = (key: string) => Object.entries(READ_KINDS).filter(([, [, pattern]]) => like(pattern).test(key)).map(([k]) => k);
    const release = releaseMcpPrefix('release-a1').replace(/\/mcp$/, '');
    expect(kindsOf(`${releaseMcpPrefix('release-a1')}/agencies/ttc/stops.json`)).toEqual(['mcp', 'releases']);
    expect(kindsOf(`${releaseAgenciesPrefix('release-a1')}/ttc.json`)).toEqual(['releases']);
    expect(kindsOf(`${release}/atlas.pmtiles`)).toEqual(['tiles', 'releases']);
    expect(kindsOf('atlas/runs/r1/agencies/ttc.json')).toEqual(['runs']);
    expect(kindsOf('atlas/release.json')).toEqual([]);
  });
});
