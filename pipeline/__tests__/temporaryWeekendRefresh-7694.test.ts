// CIV-7694: a whole refresh puts a temporary weekend timetable on the agency's entry, with the lines a second feed brings. Invented feeds.
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ files: new Map<string, string>(), feeds: new Map<string, Buffer>() }));
// Real storage can't be reached whatever keys or settings this Mac or a cloud job has loaded.
for (const key of ['MCP_LIVE_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_ACCOUNT_ID', 'R2_ARCHIVE_BUCKET_NAME', 'R2_BUCKET_NAME', 'R2_PUBLIC_URL', 'R2_SECRET_ACCESS_KEY', 'ATLAS_STORE_COMPRESSED']) vi.stubEnv(key, '');
vi.mock('../r2.js', async original => {
  const put = async (key: string, body: string | Buffer) => { h.files.set(key, String(body)); return key; };
  return {
    ...(await original<object>()), getR2Client: () => { throw new Error('no R2 in this test'); }, r2Put: put, r2PutBytes: put, r2PutFile: put, r2PutArchiveJson: put, r2PutArchive: async (key: string) => key,
    r2Get: async (key: string) => h.files.get(key) ?? null, r2GetArchive: async (key: string) => h.files.get(key) ?? null, r2GetArchiveBuffer: async () => null,
    r2List: async () => [], r2ListObjects: async () => [], r2ListOneLevel: async () => ({ folders: [], objects: [] }), r2ListArchive: async () => [], r2ListArchiveObjects: async () => [], r2ListArchiveObjectsLive: async () => [], r2DeleteKeys: async () => 0,
  };
});
vi.mock('../feedPeek.js', async original => ({ ...(await original<object>()), downloadFeed: async (url: string) => { const feed = h.feeds.get(url); if (!feed) throw new Error(`no feed for ${url}`); return feed; } }));
vi.mock('../refresh/state.js', () => ({
  agencyIdNotes: [], forceRefresh: true, gateChecked: [], gateFlags: [], gateOverrides: { allow: [], allowDrop: false }, gateRegistry: [], gateRunPeers: [],
  readHiddenPeer: async () => null, readRefreshLive: async () => null, refreshLiveListed: async () => new Set<string>(),
}));
const { refreshAgency } = await import('../refresh/refreshAgency.js');

/** Each route every 30 minutes all week, and on weekends from December 19 to January 3 every `breakEvery`. */
async function feed(routes: string[], breakEvery: number, lat: number): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [], stop = (i: number) => `${routes[0]}s${i}`;
  for (const route of routes) for (const [service, every] of [['week', 30], ['fall', 30], ['break', breakEvery], ['winter', 30]] as const) for (const dir of [0, 1]) for (let m = 360; m < 1320; m += every) {
    const id = `${route}-${service}-${dir}-${m}`;
    trips.push(`${route},${routes[0]}${service},${id},${dir},${routes[0]}sh${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? [2, 1, 0] : [0, 1, 2]).forEach((s, i) => times.push(`${id},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop(s)},${i + 1}`));
  }
  const zip = new JSZip(), line = [0, 1, 2].map(i => [lat + i / 100, -83.74 + i / 100]);
  const file = (name: string, head: string, rows: string[]) => zip.file(`${name}.txt`, [head, ...rows].join('\n'), { date: new Date('2026-12-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', ['x,Example Transit,https://example.com,America/Detroit']);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', routes.map(r => `${r},x,${r},Main,3`));
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', line.map(([y, x], i) => `${stop(i)},Stop ${i},${y},${x}`));
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', [`${routes[0]}week,1,1,1,1,1,0,0,20261001,20270331`, `${routes[0]}fall,0,0,0,0,0,1,1,20261001,20261218`, `${routes[0]}break,0,0,0,0,0,1,1,20261219,20270103`, `${routes[0]}winter,0,0,0,0,0,1,1,20270104,20270331`]);
  file('trips', 'route_id,service_id,trip_id,direction_id,shape_id,trip_headsign', trips);
  file('stop_times', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', times);
  file('shapes', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', [0, 1].flatMap(d => (d ? [...line].reverse() : line).map(([y, x], i) => `${routes[0]}sh${d},${y},${x},${i + 1}`)));
  return zip.generateAsync({ type: 'nodebuffer' });
}
const MAIN = 'https://example.com/main.zip', SECOND = 'https://example.com/second.zip';
const at = (ymd: string) => { vi.setSystemTime(new Date(`${ymd}T17:00:00Z`)); vi.stubEnv('ATLAS_RUN_AT', `${ymd}T17:00:00Z`); };
beforeEach(() => { h.files.clear(); h.feeds.clear(); vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it('marks the weekend from the lines of a second feed, and takes the mark off once the usual timetable is back', async () => {
  // Line 1 keeps its usual weekend; 2 and 3, from the second feed, run less: two of three, so only with the second feed's lines is it half.
  h.feeds.set(MAIN, await feed(['1'], 30, 42.28));
  h.feeds.set(SECOND, await feed(['2', '3'], 120, 42.4));
  const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: MAIN, supplementalFeedUrls: [SECOND], center: [42.29, -83.73], timezone: 'America/Detroit' } as unknown as Parameters<typeof refreshAgency>[0];
  const log: string[] = [], run = async () => { log.length = 0; return refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never); };
  at('2026-12-28');
  expect((await run()).processed, log.join('')).toBe(true);
  expect(agency.temporaryWeekend).toEqual({ Saturday: '2027-01-03', Sunday: '2027-01-03' });
  expect(agency.temporaryService).toBeUndefined();
  at('2027-01-05');
  expect((await run()).processed, log.join('')).toBe(true);
  expect(agency.temporaryWeekend).toBeUndefined();
});
