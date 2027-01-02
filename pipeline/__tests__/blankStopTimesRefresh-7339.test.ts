// CIV-7339: a whole refresh says whether an agency's file leaves stop times blank, so Atlas Studio's list of them keeps itself up to date. Invented feeds.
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
const { stampRebuiltFrom } = await import('../feedRecord.js');

/** Each route every 30 minutes, every day; with `blank`, its middle stop has no time; with 'zone', an on-demand zone's row (no stop, no time) ends each trip instead. */
async function feed(routes: string[], lat: number, blank: boolean | 'zone'): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [], stop = (i: number) => `${routes[0]}s${i}`;
  for (const route of routes) for (const dir of [0, 1]) for (let m = 360; m < 1320; m += 30) {
    const id = `${route}-${dir}-${m}`;
    trips.push(`${route},${routes[0]}all,${id},${dir},${routes[0]}sh${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? [2, 1, 0] : [0, 1, 2]).forEach((s, i) => { const t = blank === true && s === 1 ? '' : hhmm(m + i * 10); times.push(`${id},${t},${t},${stop(s)},${i + 1},`); });
    if (blank === 'zone') times.push(`${id},,,,4,zone1`);
  }
  const zip = new JSZip(), line = [0, 1, 2].map(i => [lat + i / 100, -83.74 + i / 100]);
  const file = (name: string, head: string, rows: string[]) => zip.file(`${name}.txt`, [head, ...rows].join('\n'), { date: new Date('2026-12-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', ['x,Example Transit,https://example.com,America/Detroit']);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', routes.map(r => `${r},x,${r},Main,3`));
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', line.map(([y, x], i) => `${stop(i)},Stop ${i},${y},${x}`));
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', [`${routes[0]}all,1,1,1,1,1,1,1,20261001,20270331`]);
  file('trips', 'route_id,service_id,trip_id,direction_id,shape_id,trip_headsign', trips);
  file('stop_times', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence,location_id', times);
  file('shapes', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', [0, 1].flatMap(d => (d ? [...line].reverse() : line).map(([y, x], i) => `${routes[0]}sh${d},${y},${x},${i + 1}`)));
  return zip.generateAsync({ type: 'nodebuffer' });
}
const MAIN = 'https://example.com/main.zip', SECOND = 'https://example.com/second.zip';
const at = (ymd: string) => { vi.setSystemTime(new Date(`${ymd}T17:00:00Z`)); vi.stubEnv('ATLAS_RUN_AT', `${ymd}T17:00:00Z`); };
beforeEach(() => { h.files.clear(); h.feeds.clear(); vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });


async function refreshed(agency: Record<string, unknown>, main: boolean | 'zone', second: boolean) {
  h.feeds.set(MAIN, await feed(['1'], 42.28, main));
  h.feeds.set(SECOND, await feed(['2'], 42.4, second));
  const log: string[] = [];
  expect((await refreshAgency(agency as never, undefined as never, { log: (m: string) => { log.push(m); } } as never)).processed, log.join('')).toBe(true);
  return agency.blankStopTimes;
}
const example = (more = {}) => ({ slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: MAIN, supplementalFeedUrls: [SECOND], center: [42.29, -83.73], timezone: 'America/Detroit', ...more });

it('sets it where either feed leaves times blank, and takes it off once neither does', async () => {
  at('2026-12-28');
  const agency = example();
  expect(await refreshed(agency, true, false)).toBe(true);
  at('2027-01-05');
  expect(await refreshed(agency, false, false)).toBeUndefined();
  expect(agency).not.toHaveProperty('blankStopTimes');
  at('2027-01-06');
  expect(await refreshed(agency, false, true)).toBe(true);
});
it('leaves it off where only an on-demand zone\'s rows, which have no stop, have no time', async () => {
  at('2026-12-28');
  expect(await refreshed(example(), 'zone', false)).toBeUndefined();
});
it('follows a rebuild too, on or off, since the next refresh finds nothing new in the file', () => {
  const agency: { blankStopTimes?: true } = {}, from = { feedQuality: null, configKey: 'k', contentKey: 'c', mapFeed: null, feedVersion: null, fileDate: null };
  stampRebuiltFrom(agency, { ...from, blankStopTimes: true });
  expect(agency.blankStopTimes).toBe(true);
  stampRebuiltFrom(agency, from);
  expect(agency.blankStopTimes).toBe(true);
  stampRebuiltFrom(agency, { ...from, blankStopTimes: false });
  expect(agency).not.toHaveProperty('blankStopTimes');
});
it('leaves it off where Atlas fills the times in', async () => {
  at('2026-12-28');
  expect(await refreshed(example({ preprocess: 'interpolate-untimed-stops' }), true, true)).toBeUndefined();
});
