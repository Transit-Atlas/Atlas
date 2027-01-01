// CIV-6242, end to end: the refresh step itself on an in-memory R2, through December 28, January 4 and January 11. Invented feed.
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const { newPeriodCheck } = await import('../refresh/newPeriod.js');

const at = (ymd: string, time = '17:00:00') => { vi.setSystemTime(new Date(`${ymd}T${time}Z`)); vi.stubEnv('ATLAS_RUN_AT', `${ymd}T${time}Z`); };
beforeEach(() => { r2.files.clear(); r2.zips.clear(); });
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

/** Route 1 (and any more `lines`, which stop with the break) every 30 minutes in term and every 2 hours in the break; the file ends with the break, on January 2. */
async function feed(timezone = 'America/Detroit', after: { calendar: string[]; end: string; lines?: number } = { calendar: [], end: '20270102' }): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [];
  for (const [service, every] of [['term', 30], ['break', 120], ['spring', 30]] as const) for (let line = 1; line <= (service === 'spring' ? 1 : after.lines ?? 1); line++) for (const dir of [0, 1]) for (let m = 360; m < 1320; m += every) {
    const id = `${service}-${line}-${dir}-${m}`;
    trips.push(`r${line},${service},${id},${dir},s${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? ['c', 'b', 'a'] : ['a', 'b', 'c']).forEach((stop, i) => times.push(`${id},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop},${i + 1}`));
  }
  const zip = new JSZip();
  const file = (name: string, head: string, rows: string[]) => zip.file(`${name}.txt`, [head, ...rows].join('\n'), { date: new Date('2026-09-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', [`x,Example Transit,https://example.com,${timezone}`]);
  file('feed_info', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version', [`Example,https://example.com,en,20260901,${after.end},fall`]);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', Array.from({ length: after.lines ?? 1 }, (_, i) => `r${i + 1},x,${i + 1},Main,3`));
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', ['a,A,42.28,-83.74', 'b,B,42.29,-83.73', 'c,C,42.30,-83.72']);
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', ['term,1,1,1,1,1,1,1,20260901,20261218', 'break,1,1,1,1,1,1,1,20261219,20270102', ...after.calendar]);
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
  expect(agency).toMatchObject({ lastFeedCheckAt: '20261228', feedObtainedAt: '20261228', expiredFeedCheckCount: 0, feedCheckProblem: 'download', feedRefreshStatus: 'stale', feedRefreshError: 'HTTP 503' });
});

it("a saved copy that changes nothing counts as one failed download, not two", async () => {
  const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Detroit' } as unknown as Parameters<typeof refreshAgency>[0];
  const run = () => refreshAgency(agency, undefined as never, { log: () => {} } as never);
  r2.feed = await feed();
  at('2026-12-28');
  await run();
  r2.feed = null;
  // The file ended the day before, and the week it ended in isn't over.
  at('2027-01-03');
  expect(await run()).toMatchObject({ stale: true, noUsableSource: 'HTTP 503' });
  expect(agency.feedRefreshRetryCount).toBe(1);
  expect(weekdayHeadways()).toEqual([120]);
});

// CIV-8073: the same where the file runs on (Savannah: its site answers with a bot check page, and its file runs to April).
describe('a failed download on January 4 where the map\'s own file still runs', () => {
  const term = { calendar: ['spring,1,1,1,1,1,1,1,20270103,20270404'], end: '20270404' };
  async function start(after: Parameters<typeof feed>[1]) {
    const log: string[] = [];
    const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Detroit' } as unknown as Parameters<typeof refreshAgency>[0];
    const run = () => refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never);
    r2.feed = await feed(undefined, after);
    at('2026-12-28');
    await run();
    expect(map().unusualWeek, log.join('')).toBeTruthy();
    expect(weekdayHeadways()).toEqual([120]);
    r2.feed = null;
    return { agency, run, log };
  }

  it('the map is built again for this week, and every date still says when the file was read', async () => {
    const { agency, run, log } = await start(term);
    at('2027-01-04', '06:00:00');
    const result = await run();
    expect(result, log.join('')).toMatchObject({ processed: true, savedCopy: { reason: 'HTTP 503', ended: false, expiry: '20270404' } });
    expect(map().unusualWeek).toBeUndefined();
    expect(weekdayHeadways()).toEqual([30]);
    expect(agency).toMatchObject({ lastFeedCheckAt: '20261228', feedObtainedAt: '20261228', feedCheckProblem: 'download', feedRefreshStatus: 'stale', feedRefreshError: 'HTTP 503', feedRefreshRetryCount: 1 });
    expect(agency).toMatchObject({ lastRefreshedAt: '2026-12-28', copyBuiltAt: '2027-01-04' });
    expect(agency.usualWeekAfterEnd).toBeUndefined();

    // Once: the map is an ordinary week now, so the next failed download keeps it.
    const before = new Map(r2.files);
    at('2027-01-11');
    expect(await run()).toMatchObject({ stale: true, noUsableSource: 'HTTP 503' });
    expect(r2.files).toEqual(before);

    // The day the download works again, a newer file is taken as usual, and every date moves.
    r2.feed = await feed(undefined, { calendar: ['spring,1,1,1,1,1,1,1,20270103,20270601'], end: '20270601' });
    at('2027-01-12');
    expect(await run(), log.join('')).toMatchObject({ processed: true });
    expect(agency).toMatchObject({ lastFeedExpiry: '20270601', lastRefreshedAt: '2027-01-12', lastFeedCheckAt: '20270112', feedObtainedAt: '20270112', feedRefreshStatus: 'current' });
    expect(agency.feedCheckProblem).toBeUndefined();
    expect(agency.copyBuiltAt).toBeUndefined();
  });
  it('the next file is compared with the week this build shows, not the holiday week the old one did', async () => {
    const { agency, run } = await start(term);
    at('2027-01-04');
    await run();
    // The same file again, so no new schedule has started: a cut must not go through as one (CIV-5219).
    const same = r2.zips.get(`gtfs/archive/example/${agency.lastRawArchiveKey}.zip`)!;
    at('2027-01-11');
    expect(await newPeriodCheck(agency, same, '20270111', () => {})).toBeNull();
    expect(await newPeriodCheck({ ...agency, copyBuiltAt: undefined }, same, '20270111', () => {})).not.toBeNull();
  });
  it('nothing moves while the holiday week runs', async () => {
    const { run } = await start(term);
    const before = new Map(r2.files);
    at('2027-01-02');
    expect(await run()).toMatchObject({ stale: true, noUsableSource: 'HTTP 503' });
    expect(r2.files).toEqual(before);
  });
  it('a break that goes on past January 4 still shows', async () => {
    const { run } = await start({ calendar: ['break,1,1,1,1,1,1,1,20270103,20270117', 'spring,1,1,1,1,1,1,1,20270118,20270404'], end: '20270404' });
    at('2027-01-04');
    await run();
    expect(map().unusualWeek).toBeTruthy();
    expect(weekdayHeadways()).toEqual([120]);
  });
  it('the release check still decides: a week that loses five of its six routes is refused, and the map stays', async () => {
    const { agency, run, log } = await start({ ...term, lines: 6 });
    const before = new Map(r2.files);
    at('2027-01-04');
    expect(await run(), log.join('')).toMatchObject({ refused: true, savedCopy: { reason: 'HTTP 503' } });
    expect(r2.files).toEqual(before);
    expect(agency).toMatchObject({ lastFeedCheckAt: '20261228', feedCheckProblem: 'download', feedRefreshStatus: 'stale', feedRefreshError: 'HTTP 503' });
    // No newer file is being held.
    expect(agency.refusedFeedSha256).toBeUndefined();
    expect(agency.refusedSince).toBeUndefined();
  });
  it('a map whose newer file was refused stays, with its hold', async () => {
    const { agency, run } = await start(term);
    Object.assign(agency, { refusedFeedSha256: 'abc', refusedSince: '20261229' });
    const before = new Map(r2.files);
    at('2027-01-04');
    expect(await run()).toMatchObject({ stale: true });
    expect(r2.files).toEqual(before);
    expect(agency).toMatchObject({ refusedFeedSha256: 'abc', refusedSince: '20261229' });
  });
});
