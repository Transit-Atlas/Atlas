import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { clearUnread, fetchGroups, filesOf, keepRun, markUsed, saveFiles, sharedRuns, zipListing, type ReadRange } from '../ops/dryRunFiles';

const NAMES = ['ttc.json', 'ttc-north.json', 'cta.json', 'stops-meta/ttc-stops-meta.json', 'build/ttc-day-sunday.json', 'build/ttc-north-day-sunday.json'];
async function zipped(streamFiles: boolean) {
  const zip = new JSZip();
  for (const n of NAMES) zip.file(n, JSON.stringify({ name: n, pad: 'x'.repeat(5000) }), { createFolders: false }); // as GitHub's zips: no folder entries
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
});
