// CIV-7517, end to end: the refresh step builds an agency again when a route two agencies share moves to or from it, even once its file has ended. Invented feed.
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const r2 = vi.hoisted(() => ({ files: new Map<string, string>(), feed: null as Buffer | null, zips: new Map<string, Buffer>() }));
vi.mock('../r2.js', async original => {
  const put = async (key: string, body: string | Buffer) => { r2.files.set(key, String(body)); if (Buffer.isBuffer(body)) r2.zips.set(key, body); return key; };
  return {
    ...(await original<object>()), r2Put: put, r2PutFile: put, r2PutArchive: put, r2PutArchiveJson: put,
    r2Get: async (key: string) => r2.files.get(key) ?? null, r2GetArchive: async (key: string) => r2.files.get(key) ?? null, r2GetArchiveBuffer: async (key: string) => r2.zips.get(key) ?? null,
    r2List: async () => [], r2ListObjects: async () => [], r2ListArchive: async () => [], r2ListArchiveObjects: async () => [], r2ListOneLevel: async () => ({ folders: [], objects: [] }), r2DeleteKeys: async () => 0,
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
const { settleShownOnce } = await import('../refresh/settleShownOnce.js');

const at = (ymd: string, time = '17:00:00') => { vi.setSystemTime(new Date(`${ymd}T${time}Z`)); vi.stubEnv('ATLAS_RUN_AT', `${ymd}T${time}Z`); };
beforeEach(() => { r2.files.clear(); r2.zips.clear(); });
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

const ALL_ROUTES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '138'];
/** Ten routes on streets of their own, every 30 minutes on all days; the file ends on January 2. */
async function feed(ROUTES = ALL_ROUTES): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [];
  for (const route of ROUTES) for (const dir of [0, 1]) for (let m = 360; m < 1320; m += 30) {
    const id = `${route}-${dir}-${m}`;
    trips.push(`r${route},all,${id},${dir},s${route}${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? ['c', 'b', 'a'] : ['a', 'b', 'c']).forEach((stop, i) => times.push(`${id},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop}${route},${i + 1}`));
  }
  const zip = new JSZip();
  const file = (name: string, head: string, rows: string[]) => zip.file(`${name}.txt`, [head, ...rows].join('\n'), { date: new Date('2026-09-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', ['x,Example Transit,https://example.com,America/Los_Angeles']);
  file('feed_info', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version', ['Example,https://example.com,en,20260901,20270102,fall']);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', ROUTES.map(r => `r${r},x,${r},Line ${r},3`));
  const at = (stop: number, route: number) => `${(42.28 + stop / 100).toFixed(2)},${(-83.74 + stop / 100 + route / 20).toFixed(2)}`;
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', ROUTES.flatMap((r, n) => ['a', 'b', 'c'].map((s, i) => `${s}${r},${s}${r},${at(i, n)}`)));
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', ['all,1,1,1,1,1,1,1,20260901,20270102']);
  file('trips', 'route_id,service_id,trip_id,direction_id,shape_id,trip_headsign', trips);
  file('stop_times', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', times);
  file('shapes', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ROUTES.flatMap((r, n) => [0, 1].flatMap(d => (d ? [2, 1, 0] : [0, 1, 2]).map((s, i) => `s${r}${d},${at(s, n)},${i + 1}`))));
  return zip.generateAsync({ type: 'nodebuffer' });
}
const routes = () => [...new Set((JSON.parse(r2.files.get('atlas/example.json')!) as { features: Array<{ properties: { routeShortName?: string } }> }).features.map(f => f.properties.routeShortName).filter(Boolean))].sort();

it('takes the route off an agency whose file has ended, and puts it back, from the file it already published', async () => {
  const log: string[] = [];
  const agency = { slug: 'example', name: 'Example Transit', region: 'California', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Los_Angeles' } as unknown as Parameters<typeof refreshAgency>[0];
  const run = (again?: Buffer) => refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never, undefined, again);
  const file = r2.feed = await feed();
  at('2026-12-07');
  expect((await run()).processed, log.join('')).toBe(true);
  expect(routes()).toEqual([...ALL_ROUTES].sort());
  const history = [...r2.files.keys()].filter(k => k.includes('history')).map(k => [k, r2.files.get(k)]);

  // Its download would now fail: the copy it published is used.
  r2.feed = null;
  at('2027-01-04');
  agency.excludeRouteShortNames = ['138'];
  expect((await run(file)).processed, log.join('')).toBe(true);
  expect(routes()).toEqual(ALL_ROUTES.slice(0, 9));
  expect(agency).toMatchObject({ lastFeedExpiry: '20270102', usualWeekAfterEnd: '20270102', feedRefreshStatus: 'stale' });
  expect(history.map(([k]) => [k, r2.files.get(k!)])).toEqual(history);

  delete agency.excludeRouteShortNames;
  expect((await run(file)).processed, log.join('')).toBe(true);
  expect(routes()).toEqual([...ALL_ROUTES].sort());
});

it('an agency that would lose too much at once keeps its copies, and the run names each route shown twice', async () => {
  const log: string[] = [];
  const shared = ['7', '8', '9'];
  const agency = { slug: 'example', name: 'Example Transit', region: 'California', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Los_Angeles', shownUnder: Object.fromEntries(shared.map(r => [r, 'usual'])) } as unknown as Parameters<typeof refreshAgency>[0];
  const usual = { slug: 'usual' } as unknown as typeof agency;
  const run = (again?: Buffer) => refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never, undefined, again);
  const file = r2.feed = await feed();
  at('2026-12-07');
  expect((await run()).processed, log.join('')).toBe(true);
  const map = r2.files.get('atlas/example.json');
  const settings = structuredClone(agency);

  const result = await settleShownOnce([agency, usual], new Set(['example']), { zipOf: async () => file, todayYmd: () => '20261207', keepLive: async () => false, rebuild: async (_a, zip) => !!(await run(zip)).processed });
  expect(log.join('')).toContain('refused: release diff gate');
  expect(result).toMatchObject({ rebuilt: [], keptLive: [], neither: [] });
  expect(result.toLookAt).toEqual(shared.map(r => expect.stringContaining(`route ${r} (usual and example): shown under usual and example`)));
  expect(r2.files.get('atlas/example.json')).toBe(map);
  expect(agency).toEqual(settings);
});
