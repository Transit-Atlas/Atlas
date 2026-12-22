import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_SURFACE_URLS, currentSurfaceFeed } from '../live/live-gtfs-for-window';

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
