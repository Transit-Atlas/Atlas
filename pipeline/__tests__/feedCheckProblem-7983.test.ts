// CIV-7983, end to end: the refresh step on an in-memory R2, and the words its answer leaves on the agency's page. Invented feed.
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agencyDatesText } from '../../shared/agencyPages.js';
import { scheduleEndedLong, withoutLongEnded } from '../../shared/feedAvailability.js';
import { mayHaveNewerFile } from '../../shared/mayHaveNewerFile.js';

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

const OWN = 'https://example.com/gtfs.zip', BACKUP = 'https://mirror.example.com/gtfs.zip';
/** Route 1 every 30 minutes, every day from `start` to `end`; with no lines to draw when `noShapes`. */
async function feed(start: string, end: string, noShapes = false): Promise<Buffer> {
  const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const trips: string[] = [], times: string[] = [];
  for (const dir of [0, 1]) for (let m = 360; m < 1320; m += 30) {
    trips.push(`r1,all,${dir}-${m},${dir},s${dir},${dir ? 'Campus' : 'Downtown'}`);
    (dir ? ['c', 'b', 'a'] : ['a', 'b', 'c']).forEach((stop, i) => times.push(`${dir}-${m},${hhmm(m + i * 10)},${hhmm(m + i * 10)},${stop},${i + 1}`));
  }
  const zip = new JSZip();
  const file = (name: string, columns: string, rows: string[]) => zip.file(`${name}.txt`, [columns, ...rows].join('\n'), { date: new Date('2026-09-01T00:00:00Z') });
  file('agency', 'agency_id,agency_name,agency_url,agency_timezone', ['x,Example Transit,https://example.com,America/Detroit']);
  file('feed_info', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version', [`Example,https://example.com,en,${start},${end},v${start}`]);
  file('routes', 'route_id,agency_id,route_short_name,route_long_name,route_type', ['r1,x,1,Main,3']);
  file('stops', 'stop_id,stop_name,stop_lat,stop_lon', ['a,A,42.28,-83.74', 'b,B,42.29,-83.73', 'c,C,42.30,-83.72']);
  file('calendar', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', [`all,1,1,1,1,1,1,1,${start},${end}`]);
  file('trips', 'route_id,service_id,trip_id,direction_id,shape_id,trip_headsign', noShapes ? trips.map(t => t.replace(/,s[01],/, ',,')) : trips);
  file('stop_times', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence', times);
  const line = [[42.28, -83.74], [42.29, -83.73], [42.30, -83.72]];
  if (!noShapes) file('shapes', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', [0, 1].flatMap(d => (d ? [...line].reverse() : line).map(([lat, lon], i) => `s${d},${lat},${lon},${i + 1}`)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

const NONE_NEWER = 'the agency hasn’t published a newer one yet';
type Config = Parameters<typeof refreshAgency>[0];
/** An agency whose fall file, to December 6, is on the map, and what one more check on a day makes its page say. */
async function shown(more: object = {}) {
  const agency = { slug: 'example', name: 'Example Transit', region: 'Michigan', feedUrl: OWN, center: [42.29, -83.73], timezone: 'America/Detroit', ...more } as unknown as Config;
  const check = async (ymd: string, own: Buffer | null, backup: Buffer | null = null) => {
    at(ymd);
    r2.served = new Map([[OWN, own], [BACKUP, backup]].filter((x): x is [string, Buffer] => !!x[1]));
    const log: string[] = [];
    const result = await refreshAgency(agency, undefined as never, { log: (m: string) => { log.push(m); } } as never);
    const text = agencyDatesText({ lastRefreshedAt: agency.lastRefreshedAt ?? null, validThrough: agency.lastFeedExpiry ?? null, ...(mayHaveNewerFile(agency) ? { mayHaveNewerFile: true } : {}) }, ymd, ymd.replaceAll('-', ''));
    return { result, text, log: log.join('') };
  };
  const fall = await feed('20260901', '20261206');
  const first = await check('2026-11-16', fall);
  expect(first.result.processed, first.log).toBe(true);
  return { agency, check, fall };
}

describe('what a check of an ended schedule lets the agency page say (CIV-7983)', () => {
  it('a failed download gives only the end date, and the words come back once a check reads the same ended file (Savannah)', async () => {
    const { agency, check, fall } = await shown();
    expect((await check('2026-12-14', fall)).text).toContain(`This schedule ended on Dec 6, 2026; ${NONE_NEWER}.`);
    const failed = await check('2026-12-21', null);
    expect(agency.feedCheckProblem).toBe('download');
    expect(failed.text).toContain('This schedule ended on Dec 6, 2026. ');
    expect((await check('2026-12-28', fall)).text).toContain(NONE_NEWER);
    expect(agency.feedCheckProblem).toBeUndefined();
  });

  it('a backup source’s ended file doesn’t stand in for the agency’s own', async () => {
    const { agency, check, fall } = await shown({ feedFallbackUrls: [BACKUP] });
    expect((await check('2026-12-21', null, fall)).text).not.toContain(NONE_NEWER);
    expect(agency.feedCheckProblem).toBe('download');
    // The agency's own file read, and only the backup down: a check that worked.
    expect((await check('2026-12-28', fall, null)).text).toContain(NONE_NEWER);
  });

  it('a file that makes no routes is a failed check (Roswell)', async () => {
    const { agency, check } = await shown();
    const none = await check('2026-12-21', await feed('20261207', '20270401', true));
    expect(none.result.stale, none.log).toBe(true);
    expect(agency.feedCheckProblem).toBe('no-routes');
    expect(none.text).not.toContain(NONE_NEWER);
  });

  it('a newer file that has itself ended gives only the end date, until the agency serves the old one again (Xpress GA)', async () => {
    const { agency, check, fall } = await shown();
    const winter = await feed('20261207', '20270110');
    const seen = await check('2027-01-18', winter);
    expect(agency).toMatchObject({ endedFileSeen: '20270110', lastFeedExpiry: '20261206' });
    expect(seen.text).toContain('This schedule ended on Dec 6, 2026. ');
    // A failed download after it keeps what was seen.
    await check('2027-01-25', null);
    expect(agency.endedFileSeen).toBe('20270110');
    expect((await check('2027-02-01', fall)).text).toContain(NONE_NEWER);
    expect(agency.endedFileSeen).toBeUndefined();
  });

  it('a long-ended map stays hidden when the agency’s newer file ended only days ago: the old routes don’t come back (CIV-8134)', async () => {
    const { agency, check } = await shown();
    const map = r2.files.get('atlas/example.json');
    // December 6 is over 90 days back; the newer file ended two days before the check.
    const seen = await check('2027-04-05', await feed('20261207', '20270403'));
    expect(seen.result, seen.log).toMatchObject({ stale: true });
    expect(agency).toMatchObject({ endedFileSeen: '20270403', lastFeedExpiry: '20261206' });
    expect(r2.files.get('atlas/example.json')).toBe(map);
    expect(scheduleEndedLong(agency as never)).toBe(true);
    expect(withoutLongEnded([agency] as never[])).toEqual([]);
  });

  it('an older ended file isn’t a newer one, and a file that runs clears both', async () => {
    const { agency, check } = await shown();
    expect((await check('2026-12-21', await feed('20260101', '20260831'))).text).toContain(NONE_NEWER);
    await check('2026-12-28', null);
    expect((await check('2026-12-29', await feed('20261207', '20270401'))).result.processed).toBe(true);
    expect(mayHaveNewerFile(agency)).toBe(false);
  });
});
