import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { reprocessArchivePick } from '../archivePick.js';

const at = (iso: string) => new Date(iso);

describe('skipArchiveKeys (TTC fallback, CIV-5776)', () => {
  const older = { key: 'gtfs/archive/ttc/20261221-aaaa.zip', lastModified: at('2026-12-10T00:00:00Z') };
  const bad = { key: 'gtfs/archive/ttc/20270102-fc9e16618325c54d.zip', lastModified: at('2026-12-18T18:44:10Z') };
  const get = async () => null;

  it('reads the newest upload when nothing is skipped', async () => {
    const pick = await reprocessArchivePick([older, bad], {}, '20261220', get);
    expect(pick && 'key' in pick ? pick.key : pick).toBe(bad.key);
  });

  it('never reads a skipped zip; the one before it is read instead', async () => {
    const pick = await reprocessArchivePick([older, bad], { skipArchiveKeys: [{ key: bad.key }] }, '20261220', get);
    expect(pick && 'key' in pick ? pick.key : pick).toBe(older.key);
  });

  it('ttc.json skips the fc9e zip', () => {
    const ttc = JSON.parse(readFileSync(resolve('config/agencies/ttc.json'), 'utf8')) as { skipArchiveKeys?: Array<{ key: string }> };
    expect(ttc.skipArchiveKeys?.map(s => s.key)).toContain(bad.key);
  });
});
