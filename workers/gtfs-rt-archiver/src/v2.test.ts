import { brotliCompressSync } from 'node:zlib';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PACK_FIRST_MINUTE, packRun, recordRun, snapshotFor, writeSnapshot } from './v2';
import { livePackKey, unpackFrames } from '../../../shared/liveArchivePack';
import { hourTripsKey } from '../../../shared/liveTripsToday';
import { fixturePositions, fixtureTrips, FIXTURE_NOW } from '../../../shared/__tests__/fixtures/liveFeeds';
import type { LiveRecorderFeed } from '../../../shared/liveRecorderFeeds';
import { liveRecorderFeed } from '../../../shared/liveRecorderFeeds';
import { parseSnapshot } from '../../../shared/liveSource';
import { dayListKey, LIVE_SLOT_FILE_SPANS, LIVE_SLOT_FILE_WAIT_MS, readSlotFile, slotFile, slotFileKey } from '../../../shared/liveSlotFiles';
import { dayListRunAt, liveSlotKey, PACK_AGENCIES_A_RUN, packGroups } from '../../../shared/liveSlots';

const feed: LiveRecorderFeed = { slug: 'hamilton', positionsUrl: 'https://x/vp', tripsUrl: 'https://x/tu', routeFilterSource: '.+', paceSec: 60 };
const serve = () => vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: unknown) =>
  new Response(new Uint8Array(String(u).endsWith('/vp') ? fixturePositions() : fixtureTrips()).buffer, { status: 200 }));
function bucket() {
  const puts: { key: string; body: ArrayBuffer; meta: unknown }[] = [];
  return { puts, BUCKET: { put: async (key: string, body: ArrayBuffer, meta: unknown) => { puts.push({ key, body, meta }); } } as unknown as R2Bucket };
}

afterEach(() => vi.restoreAllMocks());

describe('cloud recorder v2 (CIV-2073)', () => {
  it('joins positions to trip updates with Live’s join and keeps every route the filter keeps', async () => {
    serve();
    const snap = await snapshotFor(feed, { BUCKET: bucket().BUCKET }, FIXTURE_NOW);
    expect(snap.records.map(r => r.id)).toEqual(['v1', 'v2', 'v3', 'v4']);
    const [v1, v2, , v4] = snap.records;
    expect(v1).toMatchObject({ label: '0401', delay: 120, tripId: 't1', stu: [['099', FIXTURE_NOW - 10], ['101', FIXTURE_NOW + 60], ['102', null], ['103', FIXTURE_NOW + 300]] });
    // A stop past by the capture time but not by the trip feed's own timestamp is kept (#1673).
    // v2's trip id has no update; the update naming its vehicle is kept apart (its next stop, never its pattern), its delay only by trip id.
    expect(v2).toMatchObject({ delay: null, stu: [], stuV: [[['101', FIXTURE_NOW + 600], ['101', FIXTURE_NOW + 1200], ['103', FIXTURE_NOW + 900]]] });
    // v4 stands at its last stop: the stop stays while its departure is ahead, and its next trip's stops come along.
    expect(v4).toMatchObject({ stu: [['103', FIXTURE_NOW - 120, FIXTURE_NOW + 30]], stuV: [[['102', FIXTURE_NOW + 400]]] });
    // #1753: gaps between successive trips at a stop, ahead of the feed's time.
    expect(snap.headways['01']).toEqual({ gapMin: 19, samples: 2 });
    expect(snap).toMatchObject({ schemaVersion: 'atlas.live.v2', capturedAt: FIXTURE_NOW, tripsOk: true, sourceTimestamp: FIXTURE_NOW });
  });

  it('reads positions alone for a positions-only agency (SF)', async () => {
    const fetch = serve();
    const sf = liveRecorderFeed('sfmta')!;
    expect(sf.tripsUrl).toBeNull();
    expect(sf.paceSec).toBe(90);
    await snapshotFor({ ...sf, apiKey: undefined }, { BUCKET: bucket().BUCKET }, FIXTURE_NOW);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('writes gzip under the slot key, and polls each slot in the minute once', async () => {
    serve();
    const b = bucket();
    const snap = await snapshotFor(feed, b, FIXTURE_NOW);
    await writeSnapshot(b, snap);
    expect(b.puts[0].key).toBe(`live/hamilton/2026-11-18/${FIXTURE_NOW}.json`);
    expect(new Uint8Array(b.puts[0].body).slice(0, 2)).toEqual(new Uint8Array([0x1f, 0x8b]));
    expect(await parseSnapshot(new Uint8Array(b.puts[0].body))).toEqual(snap);
    const b2 = bucket();
    const fast = { ...feed, paceSec: 30 };
    // The run starts at FIXTURE_NOW - 40 (a whole minute): the 30 s feed polls at :00 and :30, the 60 s feed at :00. A clock
    // already past every slot: no waiting.
    const results = await recordRun([fast, feed], b2, (FIXTURE_NOW - 40) * 1000, () => (FIXTURE_NOW + 60) * 1000);
    expect(results.every(r => r.status === 'fulfilled')).toBe(true);
    expect(b2.puts.map(p => p.key.split('/').at(-1)).sort()).toEqual([`${FIXTURE_NOW - 40}.json`, `${FIXTURE_NOW - 40}.json`, `${FIXTURE_NOW - 10}.json`]);
  });
});

describe('cloud recorder step B (CIV-2073)', () => {
  it('records every TTC route with its trip updates, Kingston, MBTA, YRT Viva, DRT 9XX and Brampton 5XX, not STM', async () => {
    const { LIVE_ARCHIVE_SHARDS } = await import('../../../shared/liveArchiveFeeds');
    const { LIVE_TTC_FOLLOWED_ROUTES } = await import('../../../shared/rules/live');
    const v2 = LIVE_ARCHIVE_SHARDS.find(s => s.id === 'live-v2')!;
    // CIV-2897 (Ryan, 2026-11-24): Burlington joins, with its trip updates.
    // CIV-3173 (Ryan, 2026-11-28, "1"): Edmonton, Halifax and Muni join.
    // CIV-4071: Spokane Transit joins, recorder only.
    expect('v2Slugs' in v2 && [...v2.v2Slugs]).toEqual(['hamilton', 'ttc', 'kingston', 'mbta', 'yrt', 'drt', 'brampton', 'burlington', 'edmonton', 'halifax', 'sfmta', 'spokane', 'grt', 'miway']);
    expect(liveRecorderFeed('burlington')!.tripsUrl).not.toBeNull();
    const ttc = liveRecorderFeed('ttc')!;
    expect(ttc.tripsUrl).not.toBeNull();
    // CIV-2939 option 2 (Ryan, 2026-11-25, "1"): every TTC route is kept now, the analysed ones among them; a vehicle with no route is not.
    const keeps = new RegExp(ttc.routeFilterSource);
    expect(LIVE_TTC_FOLLOWED_ROUTES.every(r => keeps.test(r))).toBe(true);
    expect(['502', '29', '1', '5011'].every(r => keeps.test(r))).toBe(true);
    expect(keeps.test('')).toBe(false);
    expect(liveRecorderFeed('mbta')!.tripsUrl).toBeNull();
    expect(liveRecorderFeed('kingston')!.tripsUrl).not.toBeNull();
    // YRT: every Viva route (CIV-2176), with trip updates; DRT: its 9XX routes, with trip updates.
    const viva = new RegExp(liveRecorderFeed('yrt')!.routeFilterSource), drt = liveRecorderFeed('drt')!;
    expect(['601', '60102', '603', '60301', '605', '607'].every(r => viva.test(r)) && !viva.test('6') && !viva.test('98')).toBe(true);
    expect(liveRecorderFeed('yrt')!.tripsUrl).not.toBeNull();
    const nine = new RegExp(drt.routeFilterSource);
    expect([nine.test('900'), nine.test('921'), nine.test('90'), nine.test('9000'), nine.test('401')]).toEqual([true, true, false, false, false]);
    expect(drt.tripsUrl).not.toBeNull();
    const bt = liveRecorderFeed('brampton')!, zum = new RegExp(bt.routeFilterSource);
    expect([zum.test('501'), zum.test('561'), zum.test('5'), zum.test('50'), zum.test('1')]).toEqual([true, true, false, false, false]);
    expect(bt.tripsUrl).not.toBeNull();
  });

  it('CIV-5313: GRT keeps its iXpress 2XX routes and ION 301, from two feed pairs; MiWay its 1XX Express routes', () => {
    const grt = liveRecorderFeed('grt')!, keep = new RegExp(grt.routeFilterSource);
    expect([keep.test('201'), keep.test('206'), keep.test('301'), keep.test('302'), keep.test('20'), keep.test('7')]).toEqual([true, true, true, false, false, false]);
    expect(grt.extraFeeds).toHaveLength(1);
    const miway = new RegExp(liveRecorderFeed('miway')!.routeFilterSource);
    expect([miway.test('101'), miway.test('135'), miway.test('1'), miway.test('17'), miway.test('1010')]).toEqual([true, true, false, false, false]);
  });

  it('CIV-5313: an agency with a second feed pair reads both as one feed', async () => {
    const fetched: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: unknown) => {
      fetched.push(String(u));
      return new Response(new Uint8Array(String(u).includes('/vp') ? fixturePositions(String(u).includes('//y/') ? '-second' : '') : fixtureTrips()).buffer, { status: 200 });
    });
    const one = await snapshotFor(feed, { BUCKET: bucket().BUCKET }, FIXTURE_NOW);
    fetched.length = 0;
    const two = await snapshotFor({ ...feed, extraFeeds: [{ positionsUrl: 'https://y/vp', tripsUrl: 'https://y/tu' }] }, { BUCKET: bucket().BUCKET }, FIXTURE_NOW);
    expect(fetched.sort()).toEqual(['https://x/tu', 'https://x/vp', 'https://y/tu', 'https://y/vp']);
    // The second feed numbers its vehicles as the first does but runs its own trips: all are kept, joined as one feed (Atlas-Internal#1917).
    expect(two.records).toHaveLength(one.records.length * 2);
    expect(two.tripsOk).toBe(true);
  });

  it('a feed whose key is missing fails alone; the other agencies in the run still write', async () => {
    serve();
    const b = bucket();
    const stm = { ...liveRecorderFeed('stm')!, paceSec: 60 };
    const results = await recordRun([stm, feed], { BUCKET: b.BUCKET }, FIXTURE_NOW * 1000 - 60_000, () => FIXTURE_NOW * 1000);
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(b.puts.every(p => p.key.startsWith('live/hamilton/'))).toBe(true);
  });
});

describe('a run logs as it goes (#1959)', () => {
  it('says when it starts, and logs each slot the moment it lands, even while another slot never finishes', async () => {
    const lines: string[] = [], errors: string[] = [];
    const out = { log: (l: string) => lines.push(l), error: (l: string) => errors.push(l) };
    // Hamilton's feed answers; Burlington's never does (a run that dies partway leaves that slot unfinished).
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: unknown) => {
      if (String(u).startsWith('https://stuck/')) return new Promise<Response>(() => {});
      return new Response(new Uint8Array(String(u).endsWith('/vp') ? fixturePositions() : fixtureTrips()).buffer, { status: 200 });
    });
    const stuck: LiveRecorderFeed = { ...feed, slug: 'burlington', positionsUrl: 'https://stuck/vp', tripsUrl: null };
    const b = bucket();
    const run = recordRun([feed, stuck], { BUCKET: b.BUCKET }, FIXTURE_NOW * 1000 - 60_000, () => FIXTURE_NOW * 1000, out);
    expect(lines[0]).toBe(`run ${FIXTURE_NOW - 60}: 2 slots (hamilton, burlington)`);
    await vi.waitFor(() => expect(lines).toHaveLength(2));
    expect(lines[1]).toMatch(/^live\/hamilton\/.+: 4 vehicles/);
    expect(errors).toEqual([]);
    void run;
  });

  it('logs a failed slot with its agency straight away, and the run still settles', async () => {
    const lines: string[] = [], errors: string[] = [];
    serve();
    const stm = { ...liveRecorderFeed('stm')!, paceSec: 60 };
    const results = await recordRun([stm, feed], { BUCKET: bucket().BUCKET }, FIXTURE_NOW * 1000 - 60_000, () => FIXTURE_NOW * 1000, { log: l => lines.push(l), error: l => errors.push(l) });
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^Error: stm \d+: Error: stm: STM_API_KEY is not set$/);
    expect(lines.filter(l => l.startsWith('live/hamilton/'))).toHaveLength(1);
  });
});

describe('whole-network vehicle counts (CIV-2939)', () => {
  it('puts the whole feed\'s counts in the snapshot, before the route filter, with no other write', async () => {
    serve();
    const b = bucket();
    const narrow = { ...feed, routeFilterSource: '^no-such-route$' };
    const snap = await snapshotFor(narrow, { BUCKET: b.BUCKET }, FIXTURE_NOW);
    expect(snap.records).toEqual([]);
    expect(snap.network!.onTrip).toBeGreaterThan(0);
    expect(snap.network).toEqual((await snapshotFor(feed, { BUCKET: b.BUCKET }, FIXTURE_NOW)).network);
    await recordRun([narrow], { BUCKET: b.BUCKET }, FIXTURE_NOW * 1000, () => (FIXTURE_NOW + 60) * 1000);
    expect(b.puts.map(p => p.key.split('/')[0])).toEqual(['live']);
  });
});

describe('per-mode counts (CIV-4421)', () => {
  it('splits the on-trip count by mode from the agency\'s Studio file, read once per isolate, and leaves it out without one', async () => {
    const { clearRouteModes } = await import('./routeModes');
    clearRouteModes();
    serve();
    const reads: string[] = [];
    const { entity } = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(fixturePositions());
    const routes = entity.flatMap(e => e.vehicle?.trip?.routeId ?? []);
    // Stored compressed (CIV-7760): read wrong, the count by mode would be lost without a word.
    const packed = brotliCompressSync(JSON.stringify({ routeModes: Object.fromEntries(routes.map(id => [id, 3])) }));
    const file = { httpMetadata: { contentEncoding: 'br' }, arrayBuffer: async () => new Uint8Array(packed).buffer, text: async () => new TextDecoder().decode(packed) };
    // Every route is a bus in this map, so the split holds every on-trip vehicle with a route id.
    const studio = { get: async (key: string) => { reads.push(key); return file; } } as never;
    const snap = await snapshotFor(feed, { BUCKET: bucket().BUCKET, STUDIO_BUCKET: studio }, FIXTURE_NOW);
    expect(snap.network!.byMode!['3']).toBeGreaterThan(0);
    expect(snap.network!.byMode!['3']).toBeLessThanOrEqual(snap.network!.onTrip);
    await snapshotFor(feed, { BUCKET: bucket().BUCKET, STUDIO_BUCKET: studio }, FIXTURE_NOW + 60);
    expect(reads).toEqual([`studio/files/${feed.slug}-vehicles.json`]);
    clearRouteModes();
    expect((await snapshotFor(feed, { BUCKET: bucket().BUCKET }, FIXTURE_NOW)).network).not.toHaveProperty('byMode');
    const missing = { get: async () => null } as never;
    expect((await snapshotFor(feed, { BUCKET: bucket().BUCKET, STUDIO_BUCKET: missing }, FIXTURE_NOW)).network).not.toHaveProperty('byMode');
  });
});

describe('hourly packs (#1815)', () => {
  const feeds: LiveRecorderFeed[] = [{ ...feed, slug: 'hamilton' }, { ...feed, slug: 'ttc', paceSec: 30 }];
  const hourStart = Math.floor(FIXTURE_NOW / 3600) * 3600;
  function packBucket(fail = false) {
    const puts: string[] = [];
    const BUCKET = {
      get: async (key: string) => { if (fail) throw new Error('500'); return key.endsWith('0.json') ? { arrayBuffer: async () => new Uint8Array([7]).buffer } : null; },
      put: async (key: string) => { puts.push(key); },
    } as unknown as R2Bucket;
    return { puts, BUCKET };
  }
  it('packs the hour before from minute 3, one group of agencies a minute', async () => {
    const b = packBucket();
    expect(await packRun(feeds, { BUCKET: b.BUCKET }, (hourStart + 2 * 60) * 1000)).toEqual([]);
    await packRun(feeds, { BUCKET: b.BUCKET }, (hourStart + PACK_FIRST_MINUTE * 60) * 1000);
    // CIV-7762: the TTC has a run of its own.
    expect(b.puts).toEqual([livePackKey('ttc', hourStart - 3600), hourTripsKey('ttc', hourStart - 3600)]);
    await packRun(feeds, { BUCKET: b.BUCKET }, (hourStart + (PACK_FIRST_MINUTE + 1) * 60) * 1000);
    expect(await packRun(feeds, { BUCKET: b.BUCKET }, (hourStart + (PACK_FIRST_MINUTE + 2) * 60) * 1000)).toEqual([]);
    // CIV-5473: each hour's trips are counted from the same recordings and saved beside its pack.
    expect(b.puts).toEqual(['ttc', 'hamilton'].flatMap(slug => [livePackKey(slug, hourStart - 3600), hourTripsKey(slug, hourStart - 3600)]));
  });
  it('writes nothing when a read fails', async () => {
    const b = packBucket(true);
    const results = await packRun([feeds[0], { ...feeds[0], slug: 'drt' }], { BUCKET: b.BUCKET }, (hourStart + PACK_FIRST_MINUTE * 60) * 1000);
    expect(results.map(r => r.status)).toEqual(['rejected', 'rejected']);
    expect(b.puts).toEqual([]);
  });
  it('packs every recorded agency once an hour, whatever their number', async () => {
    const many = Array.from({ length: 2 * PACK_AGENCIES_A_RUN + 1 }, (_, i): LiveRecorderFeed => ({ ...feed, slug: `a${i}` })), b = packBucket();
    for (let m = 0; m < 60; m++) await packRun(many, { BUCKET: b.BUCKET }, (hourStart + m * 60) * 1000);
    expect(b.puts.filter(k => k.startsWith('packs/'))).toEqual(many.map(f => livePackKey(f.slug, hourStart - 3600)));
    const { RECORDER_SLUGS } = await import('../../../shared/liveAccess');
    const groups = packGroups(RECORDER_SLUGS.map(slug => ({ slug }))).map(g => g.map(f => f.slug));
    expect(groups.flat().sort()).toEqual([...RECORDER_SLUGS].sort());
    expect(groups[0]).toEqual(['ttc']);
  });
});

describe('every agency on the Live map is recorded (CIV-3173)', () => {
  it('records each agency Live polls, with its own feed and pace', async () => {
    const { LIVE_POLLING_ROUTES } = await import('../../../shared/livePollingConfig');
    const { RECORDER_SLUGS } = await import('../../../shared/liveAccess');
    for (const slug of ['burlington', 'edmonton', 'halifax', 'sfmta', 'yrt']) {
      expect(LIVE_POLLING_ROUTES.some(r => r.slug === slug)).toBe(true);
      expect(RECORDER_SLUGS).toContain(slug);
      const f = liveRecorderFeed(slug)!;
      expect(f.positionsUrl).toMatch(/^https:\/\//);
    }
    expect(liveRecorderFeed('edmonton')!.tripsUrl).not.toBeNull();
    expect(liveRecorderFeed('halifax')!.tripsUrl).not.toBeNull();
  });

  it('keeps Muni inside 511\'s limit of about 60 requests an hour per key', () => {
    const sf = liveRecorderFeed('sfmta')!;
    expect(sf.tripsUrl).toBeNull();
    expect(sf.apiKey?.env).toBe('MUNI_511_API_KEY');
    const readsPerHour = (3600 / sf.paceSec) * (sf.tripsUrl ? 2 : 1);
    expect(readsPerHour).toBeLessThanOrEqual(60);
  });
});

describe('Spokane Transit on the recorder (CIV-4071)', () => {
  it('records every STA route with its trip updates, without putting Spokane on the Live map', async () => {
    const { LIVE_POLLING_ROUTES } = await import('../../../shared/livePollingConfig');
    const { RECORDER_SLUGS } = await import('../../../shared/liveAccess');
    const { LIVE_MAP_ARCHIVE_FEEDS } = await import('../../../shared/liveArchiveFeeds');
    expect(RECORDER_SLUGS).toContain('spokane');
    const f = liveRecorderFeed('spokane')!;
    expect(f.positionsUrl).toBe('https://gtfsbridge.spokanetransit.com/realtime/vehicle/VehiclePositions.pb');
    expect(f.tripsUrl).toBe('https://gtfsbridge.spokanetransit.com/realtime/TripUpdate/TripUpdates.pb');
    expect(f.apiKey).toBeUndefined();
    const re = new RegExp(f.routeFilterSource);
    for (const r of ['1', '4', '9', '66', 'CL']) expect(re.test(r)).toBe(true);
    expect(LIVE_POLLING_ROUTES.some(r => r.slug === 'spokane')).toBe(false);
    expect(LIVE_MAP_ARCHIVE_FEEDS.some(x => x.slug === 'spokane')).toBe(false);
  });
});

// CIV-5746 (Atlas-Internal#1804): GRT's bare vehiclepositions froze on 2026-02-17 and kept serving Feb 16's trips; a frozen
// message is left out at the slot, so a dead endpoint records nothing instead of trips no timetable has.
describe('frozen feeds are left out (CIV-5746)', () => {
  it('drops a message whose header is older than FEED_AGE_LIMITS_SEC.stale, keeps a fresh or untimed one', async () => {
    const { freshMessages } = await import('./v2');
    const { FEED_AGE_LIMITS_SEC } = await import('../../../shared/rules/live');
    const slot = 1797200000;
    const frozen = { header: { timestamp: 1771300787 }, entity: [{}] };
    const fresh = { header: { timestamp: slot - 30 }, entity: [{}] };
    const edge = { header: { timestamp: slot - FEED_AGE_LIMITS_SEC.stale }, entity: [] };
    const untimed = { entity: [] };
    expect(freshMessages([frozen, fresh, edge, untimed], slot)).toEqual([fresh, edge, untimed]);
  });
});

describe('one file per slot for every agency (CIV-7607)', () => {
  const FROM = LIVE_SLOT_FILE_SPANS[0].from;
  const feeds = ['hamilton', 'ttc', 'drt'].map(slug => ({ ...feed, slug, positionsUrl: `https://${slug}/vp`, tripsUrl: null }));
  const quiet = { log: () => {}, error: () => {} };
  /** A bucket that keeps what is put in it; `failPuts` writes fail first. */
  function kept(failPuts = 0) {
    const files = new Map<string, Uint8Array>(), puts: string[] = [];
    const BUCKET = {
      put: async (key: string, body: ArrayBuffer | Uint8Array | string) => { puts.push(key); if (failPuts-- > 0) throw new Error('500'); files.set(key, typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body)); },
      get: async (key: string) => { const f = files.get(key); return f ? { arrayBuffer: async () => f.slice().buffer } : null; },
    } as unknown as R2Bucket;
    return { files, puts, BUCKET };
  }
  const answer = (over: Record<string, () => Promise<Response>> = {}) => vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: unknown) =>
    over[new URL(String(u)).hostname]?.() ?? new Response(new Uint8Array(fixturePositions()).buffer, { status: 200 }));
  const run = (b: ReturnType<typeof kept>, at: number, fs = feeds) => recordRun(fs, { BUCKET: b.BUCKET }, at * 1000, () => (at + 60) * 1000, quiet);

  /** Waits for real work (gzip, a feed being asked) that a faked clock doesn't move, however busy the machine; says what never came. */
  const until = async (what: string, ready: () => boolean) => {
    const end = performance.now() + 15_000;
    while (!ready()) {
      if (performance.now() > end) throw new Error(`waited 15 s for ${what}`);
      await new Promise(resolve => setImmediate(resolve));
    }
    await new Promise(resolve => setImmediate(resolve)); // what follows it in the recorder has run
  };
  /** Counts the snapshots the recorder has finished zipping. */
  function zipping() {
    const own = Response.prototype.arrayBuffer, count = { done: 0 };
    vi.spyOn(Response.prototype, 'arrayBuffer').mockImplementation(async function (this: Response) {
      const body = await own.call(this), [a, b] = new Uint8Array(body);
      if (a === 0x1f && b === 0x8b) count.done++;
      return body;
    });
    return count;
  }

  it('writes one file a slot, each agency\'s snapshot as its own file held it', async () => {
    answer();
    const b = kept(), before = kept();
    expect((await run(b, FROM)).every(r => r.status === 'fulfilled')).toBe(true);
    expect(b.puts).toEqual([slotFileKey(FROM)]);
    // The minute before the switch the recorder writes both, with the same bytes.
    await run(before, FROM - 60);
    expect(before.puts.sort()).toEqual([slotFileKey(FROM - 60), ...feeds.map(f => liveSlotKey(f.slug, FROM - 60))].sort());
    const both = readSlotFile(before.files.get(slotFileKey(FROM - 60))!);
    for (const f of feeds) expect(both.bodies.get(f.slug)).toEqual(before.files.get(liveSlotKey(f.slug, FROM - 60)));
  });

  it('puts each agency only in the slots of its own pace', async () => {
    answer();
    const b = kept();
    await run(b, FROM, [{ ...feeds[0], paceSec: 60 }, { ...feeds[1], paceSec: 30 }, { ...feeds[2], paceSec: 90 }]);
    await run(b, FROM + 60, [{ ...feeds[0], paceSec: 60 }, { ...feeds[1], paceSec: 30 }, { ...feeds[2], paceSec: 90 }]);
    expect([0, 30, 60, 90].map(s => [...readSlotFile(b.files.get(slotFileKey(FROM + s))!).bodies.keys()].sort())).toEqual([['drt', 'hamilton', 'ttc'], ['ttc'], ['hamilton', 'ttc'], ['drt', 'ttc']]);
  });

  it('a feed that fails is named and loses nobody else', async () => {
    answer({ ttc: async () => new Response('', { status: 404 }) });
    const b = kept(), results = await run(b, FROM);
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    const file = readSlotFile(b.files.get(slotFileKey(FROM))!);
    expect([[...file.bodies.keys()].sort(), file.failed, file.late]).toEqual([['drt', 'hamilton'], ['ttc'], []]);
    expect(b.puts).toHaveLength(1);
  });

  it('saves no file when every feed fails, so a build that reads nothing never looks like it records', async () => {
    const down = async () => new Response('', { status: 404 });
    answer({ hamilton: down, ttc: down, drt: down });
    const b = kept();
    expect((await run(b, FROM)).every(r => r.status === 'rejected')).toBe(true);
    expect(b.puts).toEqual([]);
  });

  it('still saves a file that names them when every feed is late', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const land: (() => void)[] = [];
      const slow = () => new Promise<Response>(resolve => { land.push(() => resolve(new Response(new Uint8Array(fixturePositions()).buffer, { status: 200 }))); });
      answer({ hamilton: slow, ttc: slow, drt: slow });
      const b = kept(), done = run(b, FROM);
      await vi.advanceTimersByTimeAsync(0);
      await until('all three feeds to be asked', () => land.length === 3);
      await vi.advanceTimersByTimeAsync(LIVE_SLOT_FILE_WAIT_MS);
      const file = readSlotFile(b.files.get(slotFileKey(FROM))!);
      expect([file.bodies.size, [...file.late].sort(), file.failed]).toEqual([0, ['drt', 'hamilton', 'ttc'], []]);
      land.forEach(f => f());
      vi.useRealTimers();
      await done;
      expect(b.puts.slice(1).sort()).toEqual(feeds.map(f => liveSlotKey(f.slug, FROM)).sort());
    } finally { vi.useRealTimers(); }
  }, 20_000);

  it('a slow agency gets its own file, and the slot\'s file goes without it after the wait', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let land: (() => void) | undefined;
      const zipped = zipping();
      answer({ ttc: () => new Promise(resolve => { land = () => resolve(new Response(new Uint8Array(fixturePositions()).buffer, { status: 200 })); }) });
      const b = kept(), done = run(b, FROM);
      await vi.advanceTimersByTimeAsync(0);
      await until('the other two agencies to be ready', () => zipped.done === 2 && !!land);
      await vi.advanceTimersByTimeAsync(LIVE_SLOT_FILE_WAIT_MS - 1);
      expect(b.puts).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(b.puts).toEqual([slotFileKey(FROM)]);
      expect(readSlotFile(b.files.get(slotFileKey(FROM))!).late).toEqual(['ttc']);
      land!();
      vi.useRealTimers();
      expect((await done).every(r => r.status === 'fulfilled')).toBe(true);
      expect(b.puts).toEqual([slotFileKey(FROM), liveSlotKey('ttc', FROM)]);
    } finally { vi.useRealTimers(); }
  }, 20_000);

  it('tries the slot\'s write twice, and says so for every agency when both fail', async () => {
    answer();
    const once = kept(1), twice = kept(2);
    expect((await run(once, FROM)).every(r => r.status === 'fulfilled')).toBe(true);
    expect(once.files.has(slotFileKey(FROM))).toBe(true);
    expect((await run(twice, FROM)).every(r => r.status === 'rejected')).toBe(true);
  });

  it('reads each slot file once for every agency it packs, tries a failed read again, and loses only the agency whose own file fails (CIV-7762)', async () => {
    answer();
    const b = kept(), at60 = feeds.map(f => ({ ...f, paceSec: 60 }));
    for (const at of [FROM, FROM + 60]) await run(b, at, at60);
    // drt answered late in the second slot: its recording is in a file of its own.
    const second = readSlotFile(b.files.get(slotFileKey(FROM + 60))!), late = second.bodies.get('drt')!;
    second.bodies.delete('drt');
    b.files.set(slotFileKey(FROM + 60), slotFile(FROM + 60, second.bodies, ['drt']));
    b.files.set(liveSlotKey('drt', FROM + 60), late);
    const packed = async (failing: string, times: number) => {
      const reads: string[] = [], puts = new Map<string, Uint8Array>(); let left = times;
      const BUCKET = {
        get: async (key: string) => { reads.push(key); if (key === failing && left-- > 0) throw new Error('500'); return (b.BUCKET as unknown as { get(k: string): Promise<unknown> }).get(key); },
        put: async (key: string, body: Uint8Array) => { puts.set(key, body); },
      } as unknown as R2Bucket;
      const results = await packRun(at60, { BUCKET }, (FROM + 3600 + (PACK_FIRST_MINUTE + 1) * 60) * 1000);
      return { reads, puts, status: results.map(r => r.status), packs: [...puts].filter(([k]) => k.startsWith('packs/')).map(([k, v]) => [k, unpackFrames(v).length]) };
    };
    // The second run's agencies: the TTC is packed in the first.
    const shared = at60.filter(f => f.slug !== 'ttc'), all = shared.map(f => [livePackKey(f.slug, FROM), 2]);
    const well = await packed('', 0);
    expect(well.reads).toHaveLength(60 + 1);
    expect(new Set(well.reads).size).toBe(61);
    expect(well.packs).toEqual(all);
    const again = await packed(slotFileKey(FROM), 1);
    expect([again.reads.length, again.packs]).toEqual([62, all]);
    expect((await packed(slotFileKey(FROM), 2)).packs).toEqual([]);
    const stored = (slug: string) => [readSlotFile(b.files.get(slotFileKey(FROM))!).bodies.get(slug)!, slug === 'drt' ? late : second.bodies.get(slug)!];
    for (const f of shared) expect(unpackFrames(well.puts.get(livePackKey(f.slug, FROM))!).map(x => [...x])).toEqual(stored(f.slug).map(x => [...x]));
    const own = await packed(liveSlotKey('drt', FROM + 60), 2);
    expect(own.packs).toEqual(all.filter(([k]) => k !== livePackKey('drt', FROM)));
    expect(own.status.filter(x => x === 'rejected')).toHaveLength(1);
  });

  it('packs agencies of different paces in one run, each at its own slots (CIV-7762)', async () => {
    answer();
    const b = kept(), mixed = [{ ...feeds[0], paceSec: 60 }, { ...feeds[2], paceSec: 30 }];
    await run(b, FROM, mixed);
    expect((await packRun(mixed, { BUCKET: b.BUCKET }, (FROM + 3600 + PACK_FIRST_MINUTE * 60) * 1000)).map(r => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(mixed.map(f => unpackFrames(b.files.get(livePackKey(f.slug, FROM))!).length)).toEqual([1, 2]);
    const seen = (slug: string) => JSON.parse(new TextDecoder().decode(b.files.get(hourTripsKey(slug, FROM))!)).seen.map((s: number[]) => s[0] - FROM);
    expect([seen('hamilton'), seen('drt')]).toEqual([[0], [0, 30]]);
  });

  it('packs the hour and counts its trips from slot files, saves what was recorded, then the day\'s list', async () => {
    answer();
    const b = kept(), two = [{ ...feeds[0], paceSec: 60 }, { ...feeds[1], paceSec: 60 }];
    for (const at of [FROM, FROM + 60, FROM + 23 * 3600]) await run(b, at, two);
    const pack = (at: number) => packRun(two, { BUCKET: b.BUCKET }, at * 1000);
    for (const i of [0, 1]) for (const h of [1, 24]) expect((await pack(FROM + h * 3600 + (PACK_FIRST_MINUTE + i) * 60)).map(r => r.status)).toEqual(['fulfilled']);
    const size = readSlotFile(b.files.get(slotFileKey(FROM))!).bodies.get('ttc')!.length;
    expect(b.files.has(livePackKey('ttc', FROM))).toBe(true);
    const saved = JSON.parse(new TextDecoder().decode(b.files.get(hourTripsKey('ttc', FROM))!));
    expect(saved.seen.map((s: number[]) => s[0])).toEqual([FROM, FROM + 60]);
    expect(saved.seen[0][1]).toBe(size);
    // Only at the start of the UTC day, with two free minutes after the last packing run (runs 0 and 1 here).
    expect(dayListRunAt(packGroups(two).length)).toBe(4);
    expect(await pack(FROM + 2 * 3600 + (PACK_FIRST_MINUTE + dayListRunAt(2)) * 60)).toEqual([]);
    expect((await pack(FROM + 86_400 + (PACK_FIRST_MINUTE + dayListRunAt(2)) * 60)).map(r => r.status)).toEqual(['fulfilled']);
    const day = JSON.parse(new TextDecoder().decode(b.files.get(dayListKey(new Date(FROM * 1000).toISOString().slice(0, 10)))!));
    expect(Object.fromEntries(Object.entries(day).map(([s, x]) => [s, (x as number[][]).map(y => y[0] - FROM)]))).toEqual({ hamilton: [0, 60, 82_800], ttc: [0, 60, 82_800] });
  });
});
