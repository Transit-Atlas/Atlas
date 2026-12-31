/** CIV-7788, through the refresh step itself on an in-memory R2: an unchanged agency's feed is recorded, and only one that was accepted. Invented feed. */
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const r2 = vi.hoisted(() => ({ files: new Map<string, string>(), feed: null as Buffer | null, notes: [] as Array<{ slug: string; id: string }> }));
vi.mock('../r2.js', async original => {
  const put = async (key: string, body: string | Buffer) => { r2.files.set(key, String(body)); return key; };
  return {
    ...(await original<object>()), r2Put: put, r2PutBytes: put, r2PutFile: put, r2PutArchive: async (key: string) => key, r2PutArchiveJson: put,
    r2Get: async (key: string) => r2.files.get(key) ?? null, r2GetArchive: async () => null, r2GetArchiveBuffer: async () => null,
    r2List: async () => [], r2ListObjects: async () => [], r2ListOneLevel: async () => ({ folders: [], objects: [] }), r2ListArchive: async () => [], r2ListArchiveObjects: async () => [], r2ListArchiveObjectsLive: async () => [], r2DeleteKeys: async () => 0,
  };
});
vi.mock('../feedPeek.js', async original => ({ ...(await original<object>()), downloadFeed: async () => r2.feed }));
vi.mock('../refresh/state.js', async () => {
  const { summarizeArtifact } = await import('../releaseDiffSummary.js');
  return {
    forceRefresh: false, gateChecked: [], gateFlags: [], gateOverrides: { allow: [], allowDrop: false }, gateRegistry: [], gateRunPeers: [], agencyIdNotes: r2.notes,
    readHiddenPeer: async () => null, readRefreshLive: async (slug: string) => { const map = r2.files.get(`atlas/${slug}.json`); return map ? summarizeArtifact(map, r2.files.get(`atlas/${slug}-stops.json`) ?? null, slug) : null; },
    refreshLiveListed: async () => new Set(r2.files.has('atlas/example.json') ? ['example'] : []),
  };
});
const { refreshAgency } = await import('../refresh/refreshAgency.js');
const { zipContentKey } = await import('../feedPeek.js');
const { stampRebuiltFrom } = await import('../feedRecord.js');

type Agency = Parameters<typeof refreshAgency>[0] & { lastFeedContentKey?: string; refusedFeedSha256?: string; lastProcessConfigKey?: string; feedObtainedAt?: string; overrideNote?: string };
const newAgency = () => ({ slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: 'https://example.com/gtfs.zip', center: [42.29, -83.73], timezone: 'America/Detroit' }) as unknown as Agency;
const refresh = (agency: Agency) => refreshAgency(agency, undefined as never, { log: () => {} } as never);

/** Route 1 both ways every 30 minutes. `lat` and `type` change only the stops' places or the mode: same dates, version and week of trips, so nothing but the contents tells the files apart. */
async function feed({ lat = 42.30, type = 3, second = false } = {}): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [];
  for (const dir of [0, 1]) for (let m = 360; m < 1320; m += 30) {
    trips.push(`r1,all,t${dir}-${m},${dir},s${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? ['c', 'b', 'a'] : ['a', 'b', 'c']).forEach((stop, i) => times.push(`t${dir}-${m},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop},${i + 1}`));
  }
  const zip = new JSZip();
  const file = (name: string, head: string, rows: string[]) => zip.file(`${name}.txt`, [head, ...rows].join('\n'), { date: new Date('2026-09-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', ['x,Example Transit,https://example.com,America/Detroit', ...(second ? ['y,Other Transit,https://example.com,America/Detroit'] : [])]);
  file('feed_info', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version', ['Example,https://example.com,en,20260901,20270630,fall']);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', [`r1,x,1,Main,${type}`, ...(second ? ['r2,y,2,Other,3'] : [])]);
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', ['a,A,42.28,-83.74', 'b,B,42.29,-83.73', `c,C,${lat},-83.72`]);
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', ['all,1,1,1,1,1,1,1,20260901,20270630']);
  file('trips', 'route_id,service_id,trip_id,direction_id,shape_id,trip_headsign', trips);
  file('stop_times', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', times);
  const line = [[42.28, -83.74], [42.29, -83.73], [42.30, -83.72]];
  file('shapes', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', [0, 1].flatMap(d => (d ? [...line].reverse() : line).map(([lat, lon], i) => `s${d},${lat},${lon},${i + 1}`)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

const MOVED_STOP = { lat: 42.301 }, REFUSED = { type: 4 };

beforeEach(() => { r2.files.clear(); r2.notes.length = 0; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-07T17:00:00Z')); vi.stubEnv('ATLAS_RUN_AT', '2026-10-07T17:00:00Z'); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

/** An agency whose map is `built`, with no feed on record: neither its contents nor its archived zip, as the 73 were. */
async function onShow(built: Buffer, settings = {}): Promise<Agency> {
  const agency = Object.assign(newAgency(), settings);
  r2.feed = built;
  expect(await refresh(agency)).toMatchObject({ processed: true });
  delete agency.lastFeedContentKey;
  delete (agency as { lastRawArchiveKey?: string }).lastRawArchiveKey;
  return agency;
}

describe('an agency with no feed on record', () => {
  it('is still skipped when its file is unchanged, and the feed is now recorded', async () => {
    const same = await feed(), agency = await onShow(same), files = new Map(r2.files);
    expect((await refresh(agency)).summary).toContain('skipped (same schedule period');
    expect(agency.lastFeedContentKey).toBe(zipContentKey(same));
    expect(r2.files).toEqual(files);
    expect((await refresh(agency)).summary).toContain('skipped (same feed contents');
  });

  it('is processed, as a new file, when only its stops changed under the same dates', async () => {
    const agency = await onShow(await feed()), corrected = await feed(MOVED_STOP);
    Object.assign(agency, { feedObtainedAt: '20260901', overrideNote: 'About the old file' });
    r2.feed = corrected;
    expect((await refresh(agency)).processed).toBe(true);
    expect(agency).toMatchObject({ lastFeedContentKey: zipContentKey(corrected), feedObtainedAt: '20261007' });
    expect(agency.overrideNote).toBeUndefined();
  });

  it('gets no record from a changed file the checks refuse', async () => {
    const accepted = await feed(), agency = await onShow(accepted), files = r2.files.get('atlas/example.json');
    r2.feed = await feed(REFUSED);
    const result = await refresh(agency);
    expect(result.processed).toBeFalsy();
    expect(result.summary).toContain('refused');
    expect(agency.lastFeedContentKey).toBe(zipContentKey(accepted));
    expect(agency.refusedFeedSha256).toBeTruthy();
    expect(r2.files.get('atlas/example.json')).toBe(files);
  });

  it('reports an agency id its settings leave out once, though the step starts again', async () => {
    const agency = await onShow(await feed(), { agencyId: 'x' });
    r2.feed = await feed({ ...MOVED_STOP, second: true });
    await refresh(agency);
    expect(r2.notes.filter(note => note.id === 'y')).toHaveLength(1);
  });

  it('is processed too when the record is of a rebuild that never went live', async () => {
    const agency = await onShow(await feed()), unpublished = await feed(MOVED_STOP);
    agency.lastFeedContentKey = zipContentKey(unpublished)!;
    r2.feed = unpublished;
    expect((await refresh(agency)).processed).toBe(true);
  });

  it('is left as it is when its map names no feed', async () => {
    const same = await feed(), agency = await onShow(same);
    const { builtFrom: _, ...unnamed } = JSON.parse(r2.files.get('atlas/example.json')!) as { builtFrom?: unknown };
    r2.files.set('atlas/example.json', JSON.stringify(unnamed));
    expect((await refresh(agency)).summary).toContain('skipped');
    expect(agency.lastFeedContentKey).toBeUndefined();
  });
});

describe('a rebuild', () => {
  const settings = (agency: Agency) => ({ feedQuality: undefined, configKey: agency.lastProcessConfigKey!, mapFeed: null as string | null, feedVersion: 'fall', fileDate: '20260915' });

  it('from an older saved file records that file, so the next refresh processes the newer one', async () => {
    const older = await feed(), newer = await feed(MOVED_STOP), agency = await onShow(older);
    agency.lastFeedContentKey = zipContentKey(newer)!;
    stampRebuiltFrom(agency, { ...settings(agency), contentKey: zipContentKey(older) });
    expect(agency.lastFeedContentKey).toBe(zipContentKey(older));
    r2.feed = newer;
    expect((await refresh(agency)).processed).toBe(true);
    expect(agency.lastFeedContentKey).toBe(zipContentKey(newer));
  });

  it.each(['recorded', 'only on show'])('from a newer saved file than the one %s brings its own date and drops the note about the old one', async where => {
    const old = await feed(), agency = await onShow(old), newer = await feed(MOVED_STOP), oldKey = zipContentKey(old)!;
    Object.assign(agency, { ...(where === 'recorded' ? { lastFeedContentKey: oldKey } : {}), feedObtainedAt: '20260901', overrideNote: 'About the old file' });
    stampRebuiltFrom(agency, { ...settings(agency), mapFeed: where === 'recorded' ? null : oldKey, contentKey: zipContentKey(newer) });
    expect(agency).toMatchObject({ lastFeedContentKey: zipContentKey(newer), feedObtainedAt: '20260915' });
    expect(agency.overrideNote).toBeUndefined();
  });

  it('from the last accepted file leaves a refused one refused', async () => {
    const accepted = await feed(), agency = await onShow(accepted);
    r2.feed = await feed(REFUSED);
    await refresh(agency);
    const refused = agency.refusedFeedSha256;
    stampRebuiltFrom(agency, { ...settings(agency), contentKey: zipContentKey(accepted) });
    expect(agency.refusedFeedSha256).toBe(refused);
    expect((await refresh(agency)).summary).toContain('refused');
    expect(agency.lastFeedContentKey).toBe(zipContentKey(accepted));
  });
});
