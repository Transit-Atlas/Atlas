import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { endLine } from '../../shared/count-reads.mjs';
import { jobReadsText } from '../ops/cloudJobData';
import { jobReads, readerLines, readsInLog, type LoggedRun } from '../ops/namedReaders';
import { atlasOps, quarters } from '../ops/r2-ops-check';
import { workerRows, workerStorageQuery } from '../ops/workerStorage';

const DAY = '2026-12-29', at = `${DAY}T10:00:00.1234567Z`;
const said = (read: number, kinds: Record<string, number>, write = 0, list = 0) => endLine('made-up.ts', { read, write, list }, kinds)!;
const run = (id: number, name: string, path = '.github/workflows/made-up.yml', head_branch = 'main'): LoggedRun => ({ id, name, path, head_branch, created_at: at, updated_at: at });
const file = (name: string) => `.github/workflows/${name}.yml`;

describe('who read storage, from the cloud jobs\' own counts (CIV-7818)', () => {
  it('reads the line a script ends with, on that day only', () => {
    const log = [`${at} other text`, `${at} ${said(1_234_567, { 'agency files': 1_234_000, other: 567 }, 1_002, 3)}`, `${at} ${said(5, { other: 5 })}`, `2026-12-28T23:59:59Z ${said(99, { other: 99 })}`].join('\n');
    expect(readsInLog(log, DAY)).toEqual({ read: 1_234_572, write: 1_002, list: 3, kinds: { 'agency files': 1_234_000, other: 572 } });
    expect(readsInLog(`${at} nothing here`, DAY)).toBeNull();
  });

  it('adds up each job\'s runs, counts a log once, and says which it could not read or did not look at', async () => {
    const zip = (line: string) => zipSync({ '0_job.txt': strToU8(`${at} ${line}\n`), 'job/5_step.txt': strToU8(`${at} ${line}\n`) });
    const logs: Record<number, Uint8Array> = { 1: zip(said(100, { 'map tiles': 100 })), 2: zip(said(50, { 'map tiles': 50 }, 0, 12)), 3: zip(said(400, { History: 400 }, 7)), 4: zip('nothing') }, asked: number[] = [];
    const runs = [run(1, 'Small, one title', file('small')), run(2, 'Small, another title', file('small')), run(3, 'Big', file('big')), run(4, 'Quiet'), run(5, 'Lost'), run(6, 'Checks', '.github/workflows/worker-check-tag.yml', 'wcheck/made-up-1')];
    const got = await jobReads(runs, DAY, async id => { asked.push(id); if (!logs[id]) throw new Error('410'); return logs[id]; });
    expect(got).toMatchObject({ jobs: [{ job: 'big.yml', runs: 1, read: 400, write: 7 }, { job: 'small.yml', runs: 2, read: 150 }], unread: 1, checks: 1 });
    expect(asked).not.toContain(6);
    // Out of time: the rest are said to be unread, and the check goes on.
    expect(await jobReads(runs, DAY, async () => logs[1], { forMs: -1 })).toMatchObject({ jobs: [], unread: 5 });
    const lines = readerLines(got, { read: 1_000, write: 27, list: 60, listsIn: { 'atlas-live': 20, atlas: 40 } }, DAY);
    expect(lines[0]).toContain('550 of 1,000 reads (55%)');
    expect(lines).toContain('  400  big.yml, 1 run: History 400; 7 writes, 0 lists');
    // A read, listing or write nobody counted shows up as not named.
    expect(lines).toContain('  Listings: 12 of 60 counted, 48 not named. Most: small.yml 12');
    expect(lines).toContain('    by bucket, as Cloudflare has them: atlas 40, atlas-live 20');
    expect(lines).toContain('  Writes: 7 of 27 counted, 20 not named. Most: big.yml 7');
    expect(lines.some(l => l.startsWith('  450  not named'))).toBe(true);
    expect(lines.join('\n')).toMatch(/1 run's log could not be read/);
    expect(readerLines(got, { read: 500, write: 0, list: 0, listsIn: {} }, DAY).join('\n')).toMatch(/50 more counted than Cloudflare has[^]*Listings: 12 of 0 counted, 12 more than Cloudflare has/);
  });

  it('counts a chat\'s own cloud job, which runs in the code checks\' workflow and says its reads in its own words', async () => {
    const zip = (line: string) => zipSync({ '1_Heavy job.txt': strToU8(`${at} ##[group]Run line=$(curl) || line="R2 reads by this job: unknown"\n${at} cloud job: ${line}${at} ${line}`) });
    const job = (id: number) => run(id, 'Worker checks (cloud)', '.github/workflows/worker-check-tag.yml', `wcheck/job-made-up-${id}`);
    const got = await jobReads([job(1), job(2)], DAY, async id => zip(jobReadsText(id * 1000, 5, { answered: 9, stopped: null, problems: [] })));
    expect(got).toMatchObject({ jobs: [{ job: "The chats' own cloud jobs", runs: 2, read: 3000, list: 10 }], unread: 0, checks: 0 });
    const kinds = jobReadsText(12, 5, undefined, [], undefined, { kinds: { other: 2, 'agency files': 10 }, again: 3 });
    expect(kinds).toContain('Asked for again and answered from memory: 3 files.');
    expect(readsInLog(`${at} ${kinds}`, DAY)).toEqual({ read: 12, write: 0, list: 5, kinds: { 'agency files': 10, other: 2 } });
    // CIV-7901: a branch from before the line was reworded.
    expect(readsInLog(`${at} R2 reads by this job: 17, and 8 listings. From earlier jobs' copy instead: 9 files.`, DAY)).toMatchObject({ read: 17, list: 8 });
  });

  it('counts the timetables saved for a job from a checkout older than the counter, and never twice', () => {
    const saved = ['a', 'b', 'c'].map(slug => `${at} tmp/feeds/${slug}.zip is gtfs/archive/${slug}/20270101-0123456789abcdef.zip`).join('\n');
    const old = `${saved}\n${at} R2 reads by this job: 1, and 0 listings. From earlier jobs' copy instead: 0 files.`;
    expect(readsInLog(old, DAY)).toEqual({ read: 4, write: 0, list: 0, kinds: { 'timetable zips': 3 } });
    expect(readsInLog(saved, '2026-01-01')).toBeNull();
    expect(readsInLog(`${saved}\n${at} Storage reads by cloud-job-feeds.ts: 3 (timetable zips 3); 0 writes, 3 lists`, DAY)).toEqual({ read: 3, write: 0, list: 3, kinds: { 'timetable zips': 3 } });
  });

  it('sets them beside the requests to Atlas\'s own storage, not another project\'s', () => {
    const row = (bucket: string, action: string, requests: number, date = DAY) => ({ date, bucket, action, requests });
    expect(atlasOps([row('atlas', 'GetObject', 5), row('atlas-live', 'HeadObject', 3), row('atlas', 'PutObject', 40), row('atlas', 'ListObjects', 2), row('atlas-live', 'ListObjectsV2', 4), row('atlas', 'DeleteObject', 9), row('made-up', 'GetObject', 100), row('atlas', 'GetObject', 100, '2026-12-28')], DAY)).toEqual({ read: 8, write: 40, list: 6, listsIn: { atlas: 2, 'atlas-live': 4 } });
  });

  it('lists each Worker with what it counted of its own (CIV-7876)', () => {
    // Cloudflare writes whole numbers as text.
    const rows = workerRows({ data: [{ worker: 'made-up', runs: '40', n0: '900', n1: 60, n2: 0, n3: 5, n4: '7' }] });
    const lines = readerLines({ jobs: rows, unread: 0, checks: 0 }, { read: 1_000, write: 7, list: 5, listsIn: {} }, DAY);
    expect(lines).toContain('  960  Worker made-up, 40 records: atlas 900, atlas-live 60; 7 writes, 5 lists');
    expect(lines.find(l => l.includes('not named: '))).toMatch(/^  40  not named: any hosted Worker with no line above, visitors/);
    expect(workerStorageQuery('2026-12-31')).toContain("timestamp >= toDateTime('2026-12-31 00:00:00') AND timestamp < toDateTime('2027-01-01 00:00:00')");
  });

  it('asks for a day\'s runs in quarters that cover it whole', () => {
    expect(quarters(DAY)).toEqual([`${DAY}T00:00:00Z..${DAY}T05:59:59Z`, `${DAY}T06:00:00Z..${DAY}T11:59:59Z`, `${DAY}T12:00:00Z..${DAY}T17:59:59Z`, `${DAY}T18:00:00Z..${DAY}T23:59:59Z`]);
  });
});
