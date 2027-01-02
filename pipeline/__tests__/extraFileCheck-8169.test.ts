// CIV-8169, end to end: the refresh step on an in-memory R2, for an agency with an extra timetable file. Invented feeds.
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const r2 = vi.hoisted(() => ({ files: new Map<string, string>(), served: new Map<string, Buffer>(), zips: new Map<string, Buffer>() }));
vi.mock('../r2.js', async original => {
  const put = async (key: string, body: string | Buffer) => { r2.files.set(key, String(body)); if (Buffer.isBuffer(body)) r2.zips.set(key, body); return key; };
  return {
    ...(await original<object>()), r2Put: put, r2PutBytes: put, r2PutFile: put, r2PutArchive: put, r2PutArchiveJson: put,
    r2Get: async (key: string) => r2.files.get(key) ?? null, r2GetArchive: async (key: string) => r2.files.get(key) ?? null, r2GetArchiveBuffer: async (key: string) => r2.zips.get(key) ?? null,
    r2List: async () => [], r2ListObjects: async () => [], r2ListOneLevel: async () => ({ folders: [], objects: [] }), r2ListArchive: async () => [], r2ListArchiveObjects: async () => [], r2DeleteKeys: async () => 0,
  };
});
vi.mock('../feedPeek.js', async original => ({ ...(await original<object>()), downloadFeed: async (url: string) => { const file = r2.served.get(url); if (!file) throw new Error('HTTP 503'); return file; } }));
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
beforeEach(() => { r2.files.clear(); r2.zips.clear(); r2.served.clear(); });
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

const OWN = 'https://example.com/gtfs.zip', RAIL = 'https://example.com/rail.zip';
/** One route every 30 minutes, every day from `start` to `end`, with ids of its own. */
async function feed(start: string, end: string, route = '1'): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [];
  for (const dir of [0, 1]) for (let m = 360; m < 1320; m += 30) {
    trips.push(`r${route},all,${route}-${dir}-${m},${dir},s${route}${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? ['c', 'b', 'a'] : ['a', 'b', 'c']).forEach((stop, i) => times.push(`${route}-${dir}-${m},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop},${i + 1}`));
  }
  const zip = new JSZip();
  const file = (name: string, columns: string, rows: string[]) => zip.file(`${name}.txt`, [columns, ...rows].join('\n'), { date: new Date('2026-09-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', ['x,Example Transit,https://example.com,America/Detroit']);
  file('feed_info', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version', [`Example,https://example.com,en,${start},${end},v${start}`]);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', [`r${route},x,${route},Main,3`]);
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', ['a,A,42.28,-83.74', 'b,B,42.29,-83.73', 'c,C,42.30,-83.72']);
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', [`all,1,1,1,1,1,1,1,${start},${end}`]);
  file('trips', 'route_id,service_id,trip_id,direction_id,shape_id,trip_headsign', trips);
  file('stop_times', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', times);
  const line = [[42.28, -83.74], [42.29, -83.73], [42.30, -83.72]];
  file('shapes', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', [0, 1].flatMap(d => (d ? [...line].reverse() : line).map(([lat, lon], i) => `s${route}${d},${lat},${lon},${i + 1}`)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

type Config = Parameters<typeof refreshAgency>[0];
/** Cut short, as a broken download leaves it: it still starts like a zip. */
const cutOff = (zip: Buffer) => zip.subarray(0, Math.floor(zip.length / 2));
/** The 22 bytes of a zip with nothing in it. */
const EMPTY = Buffer.concat([Buffer.from('PK\x05\x06', 'latin1'), Buffer.alloc(18)]);

/** An agency whose two fall files are on the map, and what one more check makes of a newer main file with this extra one. */
async function withExtra(extra: (good: Buffer) => Buffer) {
  const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: OWN, supplementalFeedUrls: [RAIL], center: [42.29, -83.73], timezone: 'America/Detroit' } as unknown as Config;
  const check = async (ymd: string, own: Buffer, rail: Buffer) => {
    at(ymd);
    r2.served = new Map([[OWN, own], [RAIL, rail]]);
    const log: string[] = [];
    const result = await refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never);
    return { result, log: log.join('') };
  };
  const first = await check('2026-11-16', await feed('20260901', '20261206'), await feed('20260901', '20261206', 'R'));
  expect(first.result.processed, first.log).toBe(true);
  const map = r2.files.get('atlas/example.json'), stops = r2.files.get('atlas/example-stops.json');
  const second = await check('2026-12-07', await feed('20261207', '20270401'), extra(await feed('20261207', '20270401', 'R')));
  return { agency, ...second, kept: r2.files.get('atlas/example.json') === map && r2.files.get('atlas/example-stops.json') === stops };
}

describe('a damaged extra timetable file (CIV-8169)', () => {
  it.each([['cut off', cutOff, /unreadable zip/], ['empty', () => EMPTY, /no stop_times\.txt/]] as const)('%s: the agency keeps its last map and is marked stale, which doesn\'t stop the others', async (_what, damage, why) => {
    const { agency, result, kept } = await withExtra(damage);
    expect(result).toMatchObject({ stale: true, summary: expect.stringMatching(why) });
    expect(result.processed).toBeFalsy();
    expect(agency.feedCheckProblem).toBe('supplemental');
    expect(kept).toBe(true);
  });
  it('a good one is built as before', async () => {
    const { agency, result, kept, log } = await withExtra(good => good);
    expect(result.processed, log).toBe(true);
    expect(agency.feedCheckProblem).toBeUndefined();
    expect(kept).toBe(false);
  });
});
