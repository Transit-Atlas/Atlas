import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { ARCHIVE_FOLDERS_LISTED_ALONE, ARCHIVE_LISTING_ENV, ARCHIVE_LISTING_PREFIX, listArchiveOnce } from '../archiveListingPin';
import type { R2ObjectInfo } from '../r2';

const slugs = Array.from({ length: 40 }, (_, i) => `agency${i}`);
const objects: R2ObjectInfo[] = [...slugs.flatMap(s => [1, 2].map(n => ({ key: `${ARCHIVE_LISTING_PREFIX}${s}/${n}.zip`, lastModified: new Date(n), size: n, etag: `${s}${n}` }))), { key: 'gtfs/live/x.zip', lastModified: null, size: 1 }];
const storage = () => vi.fn(async (prefix: string) => objects.filter(o => o.key.startsWith(prefix)));

describe('CIV-7818: a job over many agencies lists the archive once', () => {
  it('gives every agency what its own listing gives, in a few listings', async () => {
    const live = storage(), list = listArchiveOnce(live);
    for (const s of slugs) expect(await list(`${ARCHIVE_LISTING_PREFIX}${s}/`), s).toEqual(await storage()(`${ARCHIVE_LISTING_PREFIX}${s}/`));
    expect(live.mock.calls.map(c => c[0])).toEqual([...slugs.slice(0, ARCHIVE_FOLDERS_LISTED_ALONE).map(s => `${ARCHIVE_LISTING_PREFIX}${s}/`), ARCHIVE_LISTING_PREFIX]);
  });

  it('does the same for several agencies at once, and asks once for a folder asked for twice', async () => {
    const live = storage(), list = listArchiveOnce(live);
    const got = await Promise.all([...slugs, ...slugs].map(s => list(`${ARCHIVE_LISTING_PREFIX}${s}/`)));
    expect(got.every(g => g.length === 2)).toBe(true);
    expect(live).toHaveBeenCalledTimes(ARCHIVE_FOLDERS_LISTED_ALONE + 1);
  });

  it('never answers a folder outside the timetables from it, and forgets a listing that failed', async () => {
    const live = storage(), list = listArchiveOnce(live);
    await list(ARCHIVE_LISTING_PREFIX);
    expect(await list('gtfs/live/')).toHaveLength(1);
    expect(live).toHaveBeenLastCalledWith('gtfs/live/');
    const flaky = vi.fn().mockRejectedValueOnce(new Error('503')).mockResolvedValue([objects[0]]), again = listArchiveOnce(flaky);
    await expect(again(`${ARCHIVE_LISTING_PREFIX}agency0/`)).rejects.toThrow('503');
    expect(await again(`${ARCHIVE_LISTING_PREFIX}agency0/`)).toEqual([objects[0]]);
  });

  it('the check of route cards gives its eight parts one listing', () => {
    const w = load(readFileSync('.github/workflows/card-timetable-check.yml', 'utf8')) as { jobs: Record<string, { steps: Array<{ run?: string; uses?: string; env?: Record<string, string>; with?: Record<string, string> }> }> };
    const pin = w.jobs.plan.steps.find(s => s.run?.includes('pin-archive-listing.ts'))!, file = /--out (\S+)/.exec(pin.run!)![1];
    const up = w.jobs.plan.steps.find(s => s.uses?.startsWith('actions/upload-artifact'))!, down = w.jobs.check.steps.find(s => s.uses?.startsWith('actions/download-artifact'))!;
    expect(up.with!.path).toBe(file);
    expect(down.with!.name).toBe(up.with!.name);
    expect(w.jobs.check.steps.find(s => s.run?.includes('card-timetable.ts'))!.env![ARCHIVE_LISTING_ENV]).toBe(file);
    expect(file.startsWith(`${down.with!.path}/`)).toBe(true);
  });
});
