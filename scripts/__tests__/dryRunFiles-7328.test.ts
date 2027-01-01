import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { clearUnread, fetchGroups, fetchThenClear, filesOf, keepRun, markUsed, newestOfEach, notFound, saveFiles, sharedRuns, zipListing, type ReadRange } from '../ops/dryRunFiles';

const NAMES = ['ttc.json', 'ttc-north.json', 'cta.json', 'stops-meta/ttc-stops-meta.json', 'build/ttc-day-sunday.json', 'build/ttc-north-day-sunday.json'];
async function zipped(streamFiles: boolean, letter = 'x') {
  const zip = new JSZip();
  for (const n of NAMES) zip.file(n, JSON.stringify({ name: n, pad: letter.repeat(5000) }), { createFolders: false }); // as GitHub's zips: no folder entries
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', streamFiles });
  const asked: Array<[number, number]> = [];
  const read: ReadRange = async (a, b) => { asked.push([a, b]); return bytes.subarray(a, b); };
  return { bytes, asked, read };
}
const NOW = new Date('2026-12-28T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const never = async () => { throw new Error('Linear was asked for nothing'); };

/** A shared folder with one run, last used `days` ago and its one file last read then too. */
async function sharedRun(root: string, run: string, days: number) {
  const { read, bytes } = await zipped(true);
  markUsed(root, run, daysAgo(days));
  await saveFiles(root, run, 'agencies-base', filesOf(await zipListing(read, bytes.length), ['cta']), read);
  const file = join(root, run, 'agencies-base', 'cta.json');
  utimesSync(file, daysAgo(days + 1), daysAgo(days));
  return file;
}
const folder = () => mkdtempSync(join(tmpdir(), 'dry-files-'));

describe('one shared copy of a test rebuild (CIV-7328)', () => {
  it("brings only the asked-for agency's files, whole, and only once", async () => {
    for (const streamFiles of [true, false]) {
      const [root, { read, bytes, asked }] = [folder(), await zipped(streamFiles)];
      const files = filesOf(await zipListing(read, bytes.length), ['ttc']);
      expect(files.map(f => f.name).sort()).toEqual(['build/ttc-day-sunday.json', 'stops-meta/ttc-stops-meta.json', 'ttc.json']);
      markUsed(root, '1');
      expect(await saveFiles(root, '1', 'agencies-base', files, read)).toBe(3);
      for (const f of files) expect(JSON.parse(readFileSync(join(root, '1/agencies-base', f.name), 'utf8')).name).toBe(f.name);
      const before = asked.length;
      expect(await saveFiles(root, '1', 'agencies-base', files, read)).toBe(0);
      expect(asked.length).toBe(before);
    }
  });

  it("brings a second try's files in place of the first's, though their names and sizes are the same (CIV-7801)", async () => {
    const root = folder();
    markUsed(root, '1');
    const save = async (letter: string, slugs: string[]) => {
      const { read, bytes } = await zipped(true, letter);
      return saveFiles(root, '1', 'agencies-base', filesOf(await zipListing(read, bytes.length), slugs), read);
    };
    expect(await save('x', ['cta', 'ttc'])).toBe(4);
    expect(await save('y', ['cta'])).toBe(1);
    const padOf = (name: string) => JSON.parse(readFileSync(join(root, '1/agencies-base', name), 'utf8')).pad[0];
    expect([padOf('cta.json'), padOf('ttc.json')]).toEqual(['y', 'x']);
    expect(await save('y', ['cta'])).toBe(0);
    const [first, second, other] = [{ id: 5, name: 'a-base' }, { id: 9, name: 'a-base' }, { id: 6, name: 'a-change' }];
    expect(newestOfEach([first, second, other])).toEqual([second, other]);
  });

  it('fetches neighbouring files together, and stops on a damaged or unsafe one', async () => {
    const { read, bytes } = await zipped(true);
    const all = await zipListing(read, bytes.length);
    expect(fetchGroups(all).map(g => g.length)).toEqual([6]);
    expect(fetchGroups(filesOf(all, ['ttc', 'cta'])).map(g => g.map(f => f.name))).toEqual([['ttc.json'], ['cta.json', 'stops-meta/ttc-stops-meta.json', 'build/ttc-day-sunday.json']]);
    const root = folder();
    markUsed(root, '1');
    await expect(saveFiles(root, '1', 'a', [{ ...all[0], crc: 1 }], read)).rejects.toThrow(/damaged/);
    await expect(saveFiles(root, '1', 'a', [{ ...all[0], name: '../../out.json' }], read)).rejects.toThrow(/not a safe file name/);
    expect(existsSync(join(root, '1/a/ttc.json'))).toBe(false);
  });

  it('clears a run nobody has read for two days, and no newer one', async () => {
    const root = folder();
    const [old, recent] = [await sharedRun(root, '1', 3), await sharedRun(root, '2', 1)];
    expect((await clearUnread(root, never, NOW)).cleared.map(r => r.run)).toEqual(['1']);
    expect([existsSync(old), existsSync(join(root, '1')), existsSync(recent)]).toEqual([false, false, true]);
  });

  it('counts a read of a file as use, more than once', async () => {
    const root = folder();
    const file = await sharedRun(root, '1', 5);
    for (const read of [1.5, 0.5]) {
      utimesSync(file, daysAgo(read), daysAgo(5));
      expect(sharedRuns(root)[0].lastUsed).toEqual(daysAgo(read));
    }
    expect((await clearUnread(root, never, NOW)).cleared).toEqual([]);
  });

  it('leaves a run kept for an open item alone, and one it cannot check', async () => {
    const root = folder();
    const files = [await sharedRun(root, '1', 9), await sharedRun(root, '2', 9), await sharedRun(root, '3', 9)];
    keepRun(root, '1', 'CIV-1');
    keepRun(root, '2', 'CIV-2');
    keepRun(root, '3', 'CIV-3');
    expect((await clearUnread(root, async () => null, NOW)).kept.map(r => r.run)).toEqual(['1', '2', '3']);
    expect(files.every(f => existsSync(f))).toBe(true);
    // CIV-1 is open, CIV-2 is done, and Linear knows no CIV-3.
    const { cleared, kept } = await clearUnread(root, async () => new Map([['CIV-1', true], ['CIV-2', false]]), NOW);
    expect([cleared.map(r => r.run), kept.map(r => r.run)]).toEqual([['2'], ['1', '3']]);
    expect(files.map(f => existsSync(f))).toEqual([true, false, true]);
    expect(() => keepRun(root, '1', 'my notes')).toThrow(/names a Linear item/);
  });

  it("never touches a chat's own files or folders", async () => {
    const root = folder();
    await sharedRun(root, '1', 9);
    writeFileSync(join(root, '1/agencies-base/count.py'), 'mine');
    mkdirSync(join(root, '77'));
    mkdirSync(join(root, 'notes'));
    for (const f of ['77/a.json', 'notes/n.md']) { writeFileSync(join(root, f), 'mine'); utimesSync(join(root, f), daysAgo(9), daysAgo(9)); }
    const { cleared, left } = await clearUnread(root, never, NOW);
    expect([cleared.map(r => r.run), left]).toEqual([['1'], ['1/agencies-base/count.py']]);
    expect(['1/agencies-base/count.py', '77/a.json', 'notes/n.md'].map(f => existsSync(join(root, f)))).toEqual([true, true, true]);
  });

  it('keeps the saved copy of a run asked for again when GitHub no longer has its files', async () => {
    const root = folder();
    const [asked, other] = [await sharedRun(root, '1', 3), await sharedRun(root, '2', 1)];
    for (const f of [asked, join(root, '1/.used')]) utimesSync(f, new Date(0), new Date(0)); // unread for years, by today's clock
    // The script below goes by today's clock, so the other run's last use does too (CIV-7917).
    const yesterday = new Date(Date.now() - 86_400_000);
    for (const f of [other, join(root, '2/.used')]) utimesSync(f, yesterday, yesterday);
    const bin = folder();
    writeFileSync(join(bin, 'gh'), "#!/bin/sh\nprintf '9\\trebuild-all-agency-json-1-base\\t100\\ttrue\\n'\n", { mode: 0o755 });
    const r = spawnSync(resolve('node_modules/.bin/tsx'), ['scripts/ops/dry-run-files.ts', '1', '--only=cta'], {
      encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ATLAS_DRY_RUN_FILES: root },
    });
    expect(r.stderr).toContain("GitHub has dropped run 1's agencies-base files");
    expect(r.status).not.toBe(0);
    expect([existsSync(asked), existsSync(other)]).toEqual([true, true]);
  }, 30_000);

  it('says so when one build of the two is missing, or an agency is nowhere', async () => {
    const { read, bytes } = await zipped(true);
    const files = await zipListing(read, bytes.length);
    const [base, change] = [{ part: 'agencies-base', files }, { part: 'agencies-change', files }];
    expect(notFound(['ttc'], undefined, [base, change])).toEqual([]);
    expect(notFound(['ttc'], undefined, [change])).toEqual([expect.stringMatching(/^Only the change side of the agencies files is there/)]);
    expect(notFound(['ttc'], 'change', [change])).toEqual([]);
    expect(notFound(['tcc'], undefined, [base, change])).toEqual([expect.stringMatching(/^No file for tcc/)]);
    // A new agency has files on the change side only.
    expect(notFound(['cta'], undefined, [{ part: 'agencies-base', files: filesOf(files, ['ttc']) }, change])).toEqual([]);
  });

  it('finds an agency in a run that has no base and change sides', async () => {
    const { read, bytes } = await zipped(true);
    const one = [{ part: 'agencies', files: await zipListing(read, bytes.length) }];
    expect(notFound(['ttc'], 'change', one)).toEqual([]);
    expect(notFound(['tcc'], 'change', one)).toEqual([expect.stringMatching(/^No file for tcc/)]);
  });

  it('clears old runs after a failed fetch too, so a full disk can empty itself, and still fails', async () => {
    const root = folder();
    const old = await sharedRun(root, '1', 9);
    await expect(fetchThenClear(async () => { throw new Error('ENOSPC'); }, async () => { await clearUnread(root, never, NOW); })).rejects.toThrow('ENOSPC');
    expect(existsSync(old)).toBe(false);
  });

  it('clears what a stopped download left behind', async () => {
    const root = folder();
    await sharedRun(root, '1', 9);
    writeFileSync(join(root, '1/agencies-base/ttc.json.4242.part'), 'half');
    expect((await clearUnread(root, never, NOW)).left).toEqual([]);
    expect(existsSync(join(root, '1'))).toBe(false);
  });
});
