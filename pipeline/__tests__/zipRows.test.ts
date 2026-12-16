import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { zipCsvRows, zipEntry } from '../zipRows.js';
import { zipDir } from './fixtureZip.js';

async function buildZip(): Promise<JSZip> {
  const dir = mkdtempSync(join(tmpdir(), 'zip-rows-'));
  writeFileSync(join(dir, 'agency.txt'), 'agency_id,agency_name\na1,Top Agency\n');
  const zip = await JSZip.loadAsync(await zipDir(dir));
  zip.file('nested/feed/stops.txt', 'stop_id,stop_name\ns1,Main\ns2,Second\n');
  zip.file('nested/agency.txt', 'agency_id,agency_name\na2,Nested Agency\n');
  zip.folder('folder.txt/'); // a folder entry whose name looks like a file
  zip.file('other/folder.txt/inner.txt', 'x\n');
  return JSZip.loadAsync(await zip.generateAsync({ type: 'nodebuffer' }));
}

describe('zipEntry', () => {
  it('prefers the top-level file over a same-named file in a folder', async () => {
    const zip = await buildZip();
    expect(zipEntry(zip, 'agency.txt')?.name).toBe('agency.txt');
  });

  it('finds a file inside a nested folder', async () => {
    const zip = await buildZip();
    expect(zipEntry(zip, 'stops.txt')?.name).toBe('nested/feed/stops.txt');
  });

  it('never returns a folder entry', async () => {
    const zip = await buildZip();
    expect(zipEntry(zip, 'folder.txt')).toBeNull();
  });

  it('is null for a missing file', async () => {
    expect(zipEntry(await buildZip(), 'nope.txt')).toBeNull();
  });
});

describe('zipCsvRows', () => {
  it('reads the top-level file rows', async () => {
    expect(await zipCsvRows(await buildZip(), 'agency.txt')).toEqual([{ agency_id: 'a1', agency_name: 'Top Agency' }]);
  });

  it('reads rows of a file inside a nested folder', async () => {
    expect(await zipCsvRows(await buildZip(), 'stops.txt')).toEqual([
      { stop_id: 's1', stop_name: 'Main' },
      { stop_id: 's2', stop_name: 'Second' },
    ]);
  });

  it('is an empty list for a missing file or a folder entry', async () => {
    const zip = await buildZip();
    expect(await zipCsvRows(zip, 'nope.txt')).toEqual([]);
    expect(await zipCsvRows(zip, 'folder.txt')).toEqual([]);
  });

  it('refuses an entry too large once unzipped', async () => {
    await expect(zipCsvRows(await buildZip(), 'agency.txt', { maxEntryBytes: 5 })).rejects.toThrow(/too large once unzipped/);
  });

  it('refuses a zip whose files together are too large once unzipped, even when the entry read is small', async () => {
    await expect(zipCsvRows(await buildZip(), 'agency.txt', { maxTotalBytes: 10 })).rejects.toThrow(/too large once unzipped/);
  });
});
