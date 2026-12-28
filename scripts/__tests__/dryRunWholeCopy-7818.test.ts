// CIV-7818: a dry run leaves a whole copy of the live release's agency files, so the next one needs only the newest. The live release
// takes agencies from several releases' folders, and the smallest of those must come from the copy too.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { releaseAgenciesPrefix } from '../../shared/rules/paths';
import { type Part, releaseCopy } from '../ops/releaseCopy';

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const folder = (release: string, n: number) => Array.from({ length: n }, (_, i) => `${releaseAgenciesPrefix(release)}/made-up-${i}.json`);
const BIG = folder('release-old', 60), SMALL = folder('release-new', 6);

function bucket() {
  const files = new Map([...BIG, ...SMALL].map(key => [key, `text of ${key}`]));
  return { files, reads: 0, checks: 0 };
}

function dryRun(b: ReturnType<typeof bucket>, parts: Part[] = [], now?: () => number) {
  const dir = mkdtempSync(join(tmpdir(), 'dry-run-copy-'));
  const copy = releaseCopy({
    dir, now, listAfter: 0, carry: true, retryMs: 0,
    parts: async () => [...parts],
    list: async of => new Map([...b.files].filter(([key]) => key.startsWith(`${of}/`)).map(([key, text]) => [key, { etag: md5(text), written: 1000 }])),
    async written() { b.checks++; return '2000'; },
    async download(key, to) { b.reads++; writeFileSync(to, b.files.get(key)!); return { ETag: `"${md5(b.files.get(key)!)}"` }; },
    live: async () => 'another',
    room: () => 1e12,
  });
  return { dir, copy, async all() { for (const key of [...BIG, ...SMALL]) expect(readFileSync((await copy.file(key))!.file, 'utf8')).toBe(b.files.get(key)); } };
}
/** Packs what a run left with the workflow's own script, and gives it to the next run. */
function shared(dir: string): Part | null {
  const work = mkdtempSync(join(tmpdir(), 'dry-run-share-')), archive = join(work, 'a.tar.zst');
  execFileSync('bash', [resolve('scripts/ops/cloud-job-share.sh'), join(dir, 'new'), archive], { env: { ...process.env, GITHUB_OUTPUT: join(work, 'out'), GITHUB_RUN_ID: md5(dir), CLOUD_JOB_SHARE_FROM: '5' } });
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
