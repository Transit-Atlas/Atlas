// CIV-6242, end to end: the refresh step itself on an in-memory R2, through December 28, January 4 and January 11. Invented feed.
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const r2 = vi.hoisted(() => ({ files: new Map<string, string>(), feed: null as Buffer | null, zips: new Map<string, Buffer>() }));
vi.mock('../r2.js', async original => {
  const put = async (key: string, body: string | Buffer) => { r2.files.set(key, String(body)); if (Buffer.isBuffer(body)) r2.zips.set(key, body); return key; };
  return {
    ...(await original<object>()), r2Put: put, r2PutBytes: put, r2PutFile: put, r2PutArchive: put, r2PutArchiveJson: put,
    r2Get: async (key: string) => r2.files.get(key) ?? null, r2GetArchive: async (key: string) => r2.files.get(key) ?? null, r2GetArchiveBuffer: async (key: string) => r2.zips.get(key) ?? null,
    r2List: async () => [], r2ListObjects: async () => [], r2ListOneLevel: async () => ({ folders: [], objects: [] }), r2ListArchive: async () => [], r2ListArchiveObjects: async () => [], r2DeleteKeys: async () => 0,
  };
});
vi.mock('../feedPeek.js', async original => ({ ...(await original<object>()), downloadFeed: async () => { if (!r2.feed) throw new Error('HTTP 503'); return r2.feed; } }));
vi.mock('../refresh/state.js', async () => {
  const { summarizeArtifact } = await import('../releaseDiffSummary.js');
  return {
    forceRefresh: false, gateChecked: [], gateFlags: [], gateOverrides: { allow: [], allowDrop: false }, gateRegistry: [], gateRunPeers: [],
    readHiddenPeer: async () => null, readRefreshLive: async (slug: string) => { const map = r2.files.get(`atlas/${slug}.json`); return map ? summarizeArtifact(map, r2.files.get(`atlas/${slug}-stops.json`) ?? null, slug) : null; },
    refreshLiveListed: async () => new Set([...r2.files.keys()].flatMap(key => /^atlas\/([^/]+)\.json$/.exec(key)?.[1] ?? [])),
  };
});
const { refreshAgency } = await import('../refresh/refreshAgency.js');

const at = (ymd: string, time = '17:00:00') => { vi.setSystemTime(new Date(`${ymd}T${time}Z`)); vi.stubEnv('ATLAS_RUN_AT', `${ymd}T${time}Z`); };
beforeEach(() => { r2.files.clear(); r2.zips.clear(); });
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

/** Route 1 every 30 minutes in term and every 2 hours in the break; the file ends with the break, on January 2. */
async function feed(timezone = 'America/Detroit'): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [];
  for (const [service, every] of [['term', 30], ['break', 120]] as const) for (const dir of [0, 1]) for (let m = 360; m < 1320; m += every) {
    const id = `${service}-${dir}-${m}`;
    trips.push(`r1,${service},${id},${dir},s${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? ['c', 'b', 'a'] : ['a', 'b', 'c']).forEach((stop, i) => times.push(`${id},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop},${i + 1}`));
  }
  const zip = new JSZip();
  const file = (name: string, head: string, rows: string[]) => zip.file(`${name}.txt`, [head, ...rows].join('\n'), { date: new Date('2026-09-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', [`x,Example Transit,https://example.com,${timezone}`]);
  file('feed_info', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version', ['Example,https://example.com,en,20260901,20270102,fall']);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', ['r1,x,1,Main,3']);
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', ['a,A,42.28,-83.74', 'b,B,42.29,-83.73', 'c,C,42.30,-83.72']);
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', ['term,1,1,1,1,1,1,1,20260901,20261218', 'break,1,1,1,1,1,1,1,20261219,20270102']);
  file('trips', 'route_id,service_id,trip_id,direction_id,shape_id,trip_headsign', trips);
  file('stop_times', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', times);
  const line = [[42.28, -83.74], [42.29, -83.73], [42.30, -83.72]];
  file('shapes', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', [0, 1].flatMap(d => (d ? [...line].reverse() : line).map(([lat, lon], i) => `s${d},${lat},${lon},${i + 1}`)));
  return zip.generateAsync({ type: 'nodebuffer' });
}
const map = () => JSON.parse(r2.files.get('atlas/example.json')!) as { unusualWeek?: string; features: Array<{ properties: { day?: string; headway?: number; routeId?: string; stopId?: string } }> };
const weekdayHeadways = () => [...new Set(map().features.filter(f => f.properties.day === 'Weekday' && f.properties.routeId && !f.properties.stopId).map(f => f.properties.headway))];

it('a break week stays through its week, gives way to the usual week once its file has ended, and is then left alone', async () => {
  const log: string[] = [];
  const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Detroit' } as unknown as Parameters<typeof refreshAgency>[0];
  const run = () => refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never);
  r2.feed = await feed();

  at('2026-12-28');
  expect((await run()).processed, log.join('')).toBe(true);
  expect(map().unusualWeek).toBeTruthy();
  expect(weekdayHeadways()).toEqual([120]);

  // The download fails on January 4 and the archive has no copy: the break week stays, and the run has it to list.
  const kept = r2.feed;
  at('2027-01-04');
  r2.feed = null;
  r2.zips.clear();
  expect((await run()).stale).toBe(true);
  expect(map().unusualWeek).toBeTruthy();

  r2.feed = kept;
  expect((await run()).processed, log.join('')).toBe(true);
  expect(map().unusualWeek).toBeUndefined();
  expect(weekdayHeadways()).toEqual([30]);
  expect(agency).toMatchObject({ lastFeedExpiry: '20270102', usualWeekAfterEnd: '20270102', feedRefreshStatus: 'stale' });

  const before = new Map(r2.files);
  at('2027-01-11');
  expect((await run()).stale).toBe(true);
  expect(r2.files).toEqual(before);
});

it('an agency where it is still Sunday when the Monday refresh starts (06:00 UTC) gets its usual week back that day too', async () => {
  const log: string[] = [];
  const agency = { slug: 'example', name: 'Example Transit', region: 'California', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Los_Angeles' } as unknown as Parameters<typeof refreshAgency>[0];
  const run = () => refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never);
  // The file's own zone, which a refresh keeps on the agency: with Detroit's, it would already be Monday there.
  r2.feed = await feed('America/Los_Angeles');
  at('2026-12-28');
  await run();
  expect(weekdayHeadways()).toEqual([120]);
  at('2027-01-04', '06:00:00');
  expect(agency.timezone).toBe('America/Los_Angeles');
  expect((await run()).processed, log.join('')).toBe(true);
  expect(map().unusualWeek).toBeUndefined();
  expect(weekdayHeadways()).toEqual([30]);
});

it("a failed download on January 4 reads the map's own file from the archive, at the address the refresh saved it to", async () => {
  const log: string[] = [];
  const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Detroit' } as unknown as Parameters<typeof refreshAgency>[0];
  const run = () => refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never);
  r2.feed = await feed();
  at('2026-12-28');
  await run();
  expect(map().unusualWeek).toBeTruthy();
  expect([...r2.zips.keys()]).toEqual([`gtfs/archive/example/${agency.lastRawArchiveKey}.zip`]);

  at('2027-01-04');
  r2.feed = null;
  expect((await run()).processed, log.join('')).toBe(true);
  expect(map().unusualWeek).toBeUndefined();
  expect(weekdayHeadways()).toEqual([30]);
});
