// CIV-7818: a dry run leaves a whole copy of the live release's agency files, so the next one needs only the newest. The live release
// takes agencies from several releases' folders, and the smallest of those must come from the copy too.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AgencyFilePointer } from '../../shared/agencyReuse';
import { releaseAgenciesPrefix } from '../../shared/rules/paths';
import { DRY_RUN_FILES, type Part, releaseCopy, SHARED_FILES, upToWhole } from '../ops/releaseCopy';

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const folder = (release: string, n: number) => Array.from({ length: n }, (_, i) => `${releaseAgenciesPrefix(release)}/made-up-${i}.json`);
const BIG = folder('release-old', 60), SMALL = folder('release-new', 6);

function bucket() {
  const files = new Map([...BIG, ...SMALL].map(key => [key, `text of ${key}`]));
  return { files, reads: 0, checks: 0 };
}

function dryRun(b: ReturnType<typeof bucket>, parts: Part[] = [], now?: () => number, left: (name: string) => Promise<Part[]> = async () => [...parts], pointer?: () => Promise<AgencyFilePointer>) {
  const dir = mkdtempSync(join(tmpdir(), 'dry-run-copy-'));
  const copy = releaseCopy({
    dir, now, listAfter: 0, carry: true, retryMs: 0, pointer,
    parts: left,
    list: async of => new Map([...b.files].filter(([key]) => key.startsWith(`${of}/`)).map(([key, text]) => [key, { etag: md5(text), written: 1000 }])),
    async written() { b.checks++; return '2000'; },
    async download(key, to) { b.reads++; writeFileSync(to, b.files.get(key)!); return { ETag: `"${md5(b.files.get(key)!)}"` }; },
    live: async () => 'another',
    room: () => 1e12,
  });
  return { dir, copy, async all() { for (const key of [...BIG, ...SMALL]) expect(readFileSync((await copy.file(key))!.file, 'utf8')).toBe(b.files.get(key)); } };
}
/** Packs what a run left with the workflow's own script, and gives it to the next run. */
function shared(dir: string, renewFrom = ''): Part | null {
  const work = mkdtempSync(join(tmpdir(), 'dry-run-share-')), archive = join(work, 'a.tar.zst');
  execFileSync('bash', [resolve('scripts/ops/cloud-job-share.sh'), join(dir, 'new'), archive], { env: { ...process.env, GITHUB_OUTPUT: join(work, 'out'), GITHUB_RUN_ID: md5(dir), CLOUD_JOB_SHARE_FROM: '5', CLOUD_JOB_RENEW_FROM: renewFrom } });
  return existsSync(archive) ? { size: 1, async load(into) { execFileSync('tar', ['-xf', archive, '-C', into]); } } : null;
}

describe('each dry run leaves a whole copy (CIV-7818)', () => {
  it('reads each file from storage once, in the smallest folder too', async () => {
    const b = bucket(), first = dryRun(b);
    await first.all();
    expect(b.reads).toBe(66);
    await dryRun(b, [shared(first.dir)!]).all();
    expect(b.reads).toBe(66);
  });

  it('passes on what it was given, so the third run needs only the newest copy', async () => {
    const b = bucket(), first = dryRun(b);
    await first.all();
    const part = shared(first.dir)!;
    // A map update changes a few agencies: their files are in a new folder.
    for (const key of folder('release-newest', 8)) { b.files.set(key, `text of ${key}`); BIG.push(key); }
    const second = dryRun(b, [part]);
    await second.all();
    expect(b.reads).toBe(74);
    await dryRun(b, [shared(second.dir)!]).all();
    expect(b.reads).toBe(74);
  });

  it('leaves nothing new when it read nothing new', async () => {
    const b = bucket(), first = dryRun(b);
    await first.all();
    const second = dryRun(b, [shared(first.dir)!]);
    await second.all();
    expect(shared(second.dir)).toBeNull();
  });

  // A copy is gone after 7 days: on December 30 every run used one from December 28, and none left it again.
  it('leaves the copy again when it was given a whole one, and not when it was given little', async () => {
    const b = bucket(), first = dryRun(b);
    await first.all();
    const second = dryRun(b, [shared(first.dir)!]);
    await second.all();
    expect(shared(second.dir, String(b.files.size + 1))).toBeNull();
    const again = shared(second.dir, String(b.files.size))!, before = b.reads;
    await dryRun(b, [again]).all();
    expect(b.reads).toBe(before);
  });

  // On December 30 the live release still took six agencies from an old release's folder, and that brought its 4,384 files along.
  it('passes on only what the live release reads from each folder, and everything when it cannot be read', async () => {
    const b = bucket(), first = dryRun(b), name = (key: string) => key.slice(key.lastIndexOf('/') + 1, -'.json'.length);
    await first.all();
    const part = shared(first.dir)!, taken = BIG.slice(6, 9);
    const live: AgencyFilePointer = { releaseId: 'release-new', agencyPrefix: releaseAgenciesPrefix('release-new'), agencyReuse: Object.fromEntries(taken.map(key => [name(key), 'release-old'])) };
    const passedOn = async (pointer: () => Promise<AgencyFilePointer>) => {
      const run = dryRun(b, [part], undefined, undefined, pointer);
      await run.all();
      const kept = readFileSync(join(run.dir, 'new', 'carried.jsonl'), 'utf8').trim().split('\n').map(line => (JSON.parse(line) as { key: string }).key);
      return { kept: kept.sort(), problems: run.copy.counts().problems.join() };
    };
    expect(await passedOn(async () => live)).toEqual({ kept: [...taken, ...SMALL].sort(), problems: '' });
    const unread = await passedOn(async () => { throw new Error('503'); });
    expect(unread.kept).toHaveLength(b.files.size);
    expect(unread.problems).toContain('the live release not read');
  });

  it("a cloud job reads agency files from a dry run's copy, and goes on without one", async () => {
    const b = bucket(), first = dryRun(b);
    await first.all();
    const part = shared(first.dir)!, before = b.reads, asked: string[] = [];
    const none = async () => { throw Object.assign(new Error(), { name: 'NoneKept' }); };
    const with1 = dryRun(b, [], undefined, async name => { asked.push(name); return name === DRY_RUN_FILES ? [part] : none(); });
    await with1.all();
    expect(b.reads).toBe(before);
    expect(asked).toEqual([DRY_RUN_FILES]);
    await dryRun(b, [], undefined, async name => (name === SHARED_FILES ? [part] : none())).all();
    expect(b.reads).toBe(before);
  });

  it('takes no copy older than the newest whole one', () => {
    const sizes = (...of: number[]) => upToWhole(of.map(size => ({ size }))).map(p => p.size);
    expect(sizes(287, 287, 280)).toEqual([287]);
    expect(sizes(3, 9, 260, 287)).toEqual([3, 9, 260]);
    expect(sizes()).toEqual([]);
  });

  it("asks once whether a release's agency files are whole, however long the run", async () => {
    let clock = 1e6;
    const b = bucket(), run = dryRun(b, [], () => clock);
    await run.all();
    clock += 3_600_000;
    await run.all();
    expect(b.checks).toBe(new Set([...BIG, ...SMALL].map(key => key.slice(0, key.lastIndexOf('/')))).size);
  });

  it('reads a damaged file from storage, says so, and passes on the right one', async () => {
    const b = bucket(), first = dryRun(b);
    await first.all();
    writeFileSync(join(first.dir, 'new', md5(b.files.get(SMALL[0])!)), 'damaged');
    const second = dryRun(b, [shared(first.dir)!]), before = b.reads;
    await second.all();
    expect(b.reads).toBe(before + 1);
    expect(second.copy.counts().problems.join()).toContain('damaged');
    expect(readFileSync(join(second.dir, 'new', md5(b.files.get(SMALL[0])!)), 'utf8')).toBe(b.files.get(SMALL[0]));
  });
});
