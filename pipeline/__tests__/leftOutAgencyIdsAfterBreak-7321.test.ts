// CIV-7321 with CIV-6242: the Monday after a break, one refresh step puts the usual week back and compares the file's agency ids. Invented feed.
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgencyIdNote } from '../leftOutAgencyIds.js';

const r2 = vi.hoisted(() => ({ files: new Map<string, string>(), archive: new Map<string, Buffer>(), feed: null as Buffer | null, notes: [] as AgencyIdNote[] }));
vi.mock('../r2.js', async original => {
  const put = async (key: string, body: string | Buffer) => { r2.files.set(key, String(body)); return key; };
  return {
    ...(await original<object>()), r2Put: put, r2PutBytes: put, r2PutFile: put, r2PutArchiveJson: put,
    r2PutArchive: async (key: string, body: Buffer) => { r2.archive.set(key, body); return key; },
    r2Get: async (key: string) => r2.files.get(key) ?? null, r2GetArchive: async (key: string) => r2.files.get(key) ?? null, r2GetArchiveBuffer: async (key: string) => r2.archive.get(key) ?? null,
    r2List: async () => [], r2ListObjects: async () => [], r2ListOneLevel: async () => ({ folders: [], objects: [] }), r2ListArchive: async () => [], r2ListArchiveObjects: async () => [], r2DeleteKeys: async () => 0,
  };
});
vi.mock('../feedPeek.js', async original => ({ ...(await original<object>()), downloadFeed: async () => { if (!r2.feed) throw new Error('HTTP 503'); return r2.feed; } }));
vi.mock('../refresh/state.js', async () => {
  const { summarizeArtifact } = await import('../releaseDiffSummary.js');
  return {
    agencyIdNotes: r2.notes, forceRefresh: false, gateChecked: [], gateFlags: [], gateOverrides: { allow: [], allowDrop: false }, gateRegistry: [], gateRunPeers: [],
    readHiddenPeer: async () => null, readRefreshLive: async (slug: string) => { const map = r2.files.get(`atlas/${slug}.json`); return map ? summarizeArtifact(map, r2.files.get(`atlas/${slug}-stops.json`) ?? null, slug) : null; },
    refreshLiveListed: async () => new Set([...r2.files.keys()].flatMap(key => /^atlas\/([^/]+)\.json$/.exec(key)?.[1] ?? [])),
  };
});
const { refreshAgency } = await import('../refresh/refreshAgency.js');

const at = (ymd: string) => { vi.setSystemTime(new Date(`${ymd}T17:00:00Z`)); vi.stubEnv('ATLAS_RUN_AT', `${ymd}T17:00:00Z`); };
beforeEach(() => { r2.files.clear(); r2.archive.clear(); r2.notes.length = 0; vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

/** Agency x's route 1 every 30 minutes in term and every 2 hours in the break; the file ends with the break, on January 2. Agency y has `otherRoutes` routes. */
async function feed(otherRoutes: number): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [];
  for (const [service, every] of [['term', 30], ['break', 120]] as const) for (const dir of [0, 1]) for (let m = 360; m < 1320; m += every) {
    const id = `${service}-${dir}-${m}`;
    trips.push(`r1,${service},${id},${dir},s${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? ['c', 'b', 'a'] : ['a', 'b', 'c']).forEach((stop, i) => times.push(`${id},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop},${i + 1}`));
  }
  const zip = new JSZip();
  const file = (name: string, head: string, rows: string[]) => zip.file(`${name}.txt`, [head, ...rows].join('\n'), { date: new Date('2026-09-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', ['x,Example Transit,https://example.com,America/Detroit', 'y,Other Transit,https://example.com,America/Detroit']);
  file('feed_info', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version', ['Example,https://example.com,en,20260901,20270102,fall']);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', ['r1,x,1,Main,3', ...Array.from({ length: otherRoutes }, (_, i) => `y${i},y,9${i},Other,3`)]);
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

/** The agency on its break map, built December 28, with agency y's one route reported then and its issue made. */
async function onBreakMap() {
  const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Detroit', agencyId: 'x' } as unknown as Parameters<typeof refreshAgency>[0];
  const log: string[] = [];
  const run = async () => { r2.notes.length = 0; const result = await refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never); return { ...result, notes: r2.notes.map(n => `${n.id} ${n.text}`) }; };
  at('2026-12-28');
  r2.feed = await feed(1);
  const first = await run();
  expect(first.processed, log.join('')).toBe(true);
  expect(first.notes).toEqual(['y not in the config, 1 route']);
  expect(map().unusualWeek).toBeTruthy();
  agency.otherAgencyIdRoutes = { y: 1 };
  at('2027-01-04');
  return { agency, run, log };
}

it('the same ended file downloaded again puts the usual week back and reports no id twice', async () => {
  const { agency, run, log } = await onBreakMap();
  const result = await run();
  expect(result.processed, log.join('')).toBe(true);
  expect(map().unusualWeek).toBeUndefined();
  expect(weekdayHeadways()).toEqual([30]);
  expect(result.notes).toEqual([]);
  expect(agency.otherAgencyIdRoutes).toEqual({ y: 1 });
});

it('a failed download reads the archived file for the usual week, and leaves the ids as a newer file had them', async () => {
  const { agency, run, log } = await onBreakMap();
  // A newer file, seen since, had two more routes for y: the archived one is older, so it says nothing about them.
  agency.otherAgencyIdRoutes = { y: 3 };
  r2.feed = null;
  const result = await run();
  expect(result.processed, log.join('')).toBe(true);
  expect(map().unusualWeek).toBeUndefined();
  expect(weekdayHeadways()).toEqual([30]);
  expect(result.notes).toEqual([]);
  expect(agency.otherAgencyIdRoutes).toEqual({ y: 3 });
});
