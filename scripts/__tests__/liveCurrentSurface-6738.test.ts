import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_SURFACE_URLS, currentSurfaceFeed } from '../live/live-gtfs-for-window';
import { addSurfaceZip } from '../live/live-store-surface-gtfs';

const zip = async (start: string, end: string, version: string) => {
  const z = new JSZip();
  z.file('calendar.txt', `service_id,monday,start_date,end_date\n1,1,${start},${end}\n`);
  z.file('feed_info.txt', `feed_publisher_name,feed_version\nTTC,${version}\n`);
  z.file('trips.txt', 'route_id,service_id,trip_id\n504,1,t1\n');
  return z.generateAsync({ type: 'nodebuffer' });
};

// CIV-6738: S1000544 ended on Dec 19, S1000546 started on Dec 20, and the report failed until someone stored it.
describe('currentSurfaceFeed', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'surface-6738-')); vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

  it("uses the TTC's current timetable for a date no stored one covers", async () => {
    const feed = await currentSurfaceFeed(['2026-12-20'], dir, () => zip('20261220', '20270102', 'S1000546'));
    expect(feed).toMatchObject({ key: 'S1000546', start: '20261220', end: '20270102' });
    expect(basename(feed!.dir)).toBe('2026-12-20-current');
    expect(existsSync(join(feed!.dir, 'trips.txt'))).toBe(true);
    expect(existsSync(join(dir, 'current'))).toBe(false);
  });

  it('leaves the zip it used for the job that stores it, and none when it used none', async () => {
    const body = await zip('20261220', '20270102', 'S1000546'), keep = join(dir, 'keep');
    await currentSurfaceFeed(['2026-12-20'], dir, async () => zip('20261101', '20261219', 'S1000544'), keep);
    expect(existsSync(keep)).toBe(false);
    await currentSurfaceFeed(['2026-12-20'], dir, async () => body, keep);
    expect(readFileSync(join(keep, 'surfacegtfs.zip')).equals(body)).toBe(true);
  });

  it('downloads nothing when every date has a stored timetable', async () => {
    const download = vi.fn();
    expect(await currentSurfaceFeed([], dir, download)).toBeNull();
    expect(download).not.toHaveBeenCalled();
  });

  it('tries the second copy when the first fails or is still the old timetable', async () => {
    const failing = vi.fn(async (url: string) => { if (url === CURRENT_SURFACE_URLS[0]) throw new Error('answered 503'); return zip('20261220', '20270102', 'S1000546'); });
    expect((await currentSurfaceFeed(['2026-12-20'], dir, failing))?.key).toBe('S1000546');
    const old = (url: string) => url === CURRENT_SURFACE_URLS[0] ? zip('20261101', '20261219', 'S1000544') : zip('20261220', '20270102', 'S1000546');
    expect((await currentSurfaceFeed(['2026-12-20'], dir, old))?.key).toBe('S1000546');
  });

  it('gives no timetable, and leaves no folder for the analysis, when neither copy covers the date', async () => {
    expect(await currentSurfaceFeed(['2026-12-20'], dir, () => zip('20261101', '20261219', 'S1000544'))).toBeNull();
    expect(existsSync(join(dir, 'current'))).toBe(false);
    expect(existsSync(join(dir, '2026-11-01-current'))).toBe(false);
  });
});

// CIV-6738 (Ryan, 2026-12-22): the daily job may add a timetable to gtfs/live/ttc-surface/, and never replace or delete one.
describe('addSurfaceZip', () => {
  const answer = (status: number) => Object.assign(new Error(String(status)), { $metadata: { httpStatusCode: status } });
  const r2 = (head: number | null, put: number | null = null) => {
    const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
    return { sent, send: async (command: { constructor: { name: string }; input: object }) => {
      sent.push({ name: command.constructor.name, input: command.input as Record<string, unknown> });
      const fail = command.constructor.name === 'HeadObjectCommand' ? head : put;
      if (fail) throw answer(fail);
    } };
  };

  it('adds a new timetable under its start date with one check and one save, refused by R2 if the key exists', async () => {
    const { sent, send } = r2(404);
    expect(await addSurfaceZip(await zip('20261220', '20270102', 'S1000546'), 'archive', send)).toEqual({ key: 'gtfs/live/ttc-surface/2026-12-20.zip', stored: true });
    expect(sent.map(s => s.name)).toEqual(['HeadObjectCommand', 'PutObjectCommand']);
    expect(sent[1].input).toMatchObject({ Bucket: 'archive', Key: 'gtfs/live/ttc-surface/2026-12-20.zip', IfNoneMatch: '*' });
  });

  it('leaves a stored timetable alone, also when it was stored since the check', async () => {
    const stored = r2(null);
    expect((await addSurfaceZip(await zip('20261220', '20270102', 'S1000546'), 'archive', stored.send)).stored).toBe(false);
    expect(stored.sent.map(s => s.name)).toEqual(['HeadObjectCommand']);
    expect((await addSurfaceZip(await zip('20261220', '20270102', 'S1000546'), 'archive', r2(404, 412).send)).stored).toBe(false);
  });

  it('stops on any other answer: a failed check is never read as "not stored"', async () => {
    const denied = r2(403);
    await expect(addSurfaceZip(await zip('20261220', '20270102', 'S1000546'), 'archive', denied.send)).rejects.toThrow('403');
    expect(denied.sent).toHaveLength(1);
  });

  it('has one write in its file, no delete, no replace option, and no other upload helper', () => {
    const src = readFileSync('scripts/live/live-store-surface-gtfs.ts', 'utf8');
    expect(src.match(/new PutObjectCommand\(/g)).toHaveLength(1);
    expect(src).not.toMatch(/DeleteObject|r2Delete|--replace|r2Put|CopyObject/);
  });
});
