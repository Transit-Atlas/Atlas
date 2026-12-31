/**
 * CIV-7398: the trip days saved with the old start times are replaced once, each with a checked copy kept, and never by a day
 * nobody compared or one that lost trips without a reason.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { S3Client } from '@aws-sdk/client-s3';
import { tripRecordKey, type TripRecordDay } from '../../shared/liveTripRecord';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { codeOf, compare, compareDay, copy, COPIES_PREFIX, oldDays, replace, restore, s3Store, SAVED_BEFORE, type Store } from '../live/live-trip-replace';

const trip = (route: string, tripId: string, start = 100, vehicleId = `v${tripId}`) => ({ route, tripId, directionId: 0, vehicleId, stops: [['A', start, 0], ['B', start + 60, 0], ['C', start + 120, 0]] as [string, number, number][] });
const day = (date: string, trips: ReturnType<typeof trip>[], unmatched: TripRecordDay['unmatched'] = []): TripRecordDay => ({ schema: 1, agency: 'made-up', date, trips, unmatched });
const D1 = '2026-12-17', D2 = '2026-12-18', K1 = tripRecordKey('made-up', D1), K2 = tripRecordKey('made-up', D2);

let files: Map<string, { body: Uint8Array; at: number }>, dir: string, said: string[];
const say = (l: string) => { said.push(l); };
const tag = (b: Uint8Array) => `"${createHash('md5').update(b).digest('hex')}"`;
const store: Store = {
  list: async p => [...files].filter(([k]) => k.startsWith(p)).map(([key, f]) => ({ key, etag: tag(f.body), at: f.at })),
  etag: async k => (files.has(k) ? tag(files.get(k)!.body) : null),
  get: async k => files.get(k)!.body,
  copy: async (from, to) => { files.set(to, { body: files.get(from)!.body, at: SAVED_BEFORE + 1 }); },
  put: async (k, body, was) => { if (tag(files.get(k)!.body) !== was) throw new Error('changed meanwhile'); files.set(k, { body, at: SAVED_BEFORE + 1 }); },
};
const saved = (d: TripRecordDay, at = SAVED_BEFORE - 1) => files.set(tripRecordKey('made-up', d.date), { body: gzipSync(JSON.stringify(d)), at });
const fresh = (...ds: TripRecordDay[]) => {
  for (const d of ds) { mkdirSync(join(dir, 'trips/made-up'), { recursive: true }); writeFileSync(join(dir, tripRecordKey('made-up', d.date)), gzipSync(JSON.stringify(d))); }
  return codeOf(new Map(ds.map(d => [d.date, d])), ds.map(d => d.date));
};
const read = (k: string) => JSON.parse(gunzipSync(files.get(k)!.body).toString()) as TripRecordDay;
const run = (code: string, smaller: string[] = []) => replace(store, 'made-up', dir, code, new Set(smaller), say);

const was1 = day(D1, [trip('1', 'a'), trip('1', 'b')]), was2 = day(D2, [trip('1', 'c')]);
const now1 = day(D1, [trip('1', 'a', 130), trip('1', 'b'), trip('2', 'n')]), now2 = day(D2, [trip('1', 'c', 90)]);
beforeEach(() => { files = new Map(); said = []; dir = mkdtempSync(join(tmpdir(), 'replace-')); saved(was1); saved(was2); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('comparing a saved day with the new one', () => {
  it('counts trips and routes added, and starts that moved', () => {
    expect(compareDay(was1, now1)).toMatchObject({ trips: [2, 3], added: 1, gone: 0, routes: [1, 2], routesAdded: 1, routesGone: 0, routesChanged: 2, startsMoved: 1, startsLater: 1, middleMove: 30, stopTimes: [6, 9], smaller: false });
  });
  it('is smaller when one route lost a trip, even if the day has more', () => {
    const c = compareDay(was1, day(D1, [trip('1', 'a'), trip('2', 'n'), trip('2', 'm')]));
    expect(c).toMatchObject({ gone: 1, smaller: true, fewer: [{ place: 1, by: 1 }] });
  });
  it('is smaller when a trip was swapped for another, or a trip kept lost its stops', () => {
    expect(compareDay(was1, day(D1, [trip('1', 'a'), trip('1', 'x')]))).toMatchObject({ gone: 1, added: 1, fewer: [], smaller: true });
    expect(compareDay(was1, day(D1, [trip('1', 'a'), { ...trip('1', 'b'), stops: [['A', 100, 0]] }]))).toMatchObject({ gone: 0, smaller: true });
    // Another trip's gain, or a new trip, hides nothing.
    const long = (t: ReturnType<typeof trip>, n: number) => ({ ...t, stops: Array.from({ length: n }, (_, i) => [`s${i}`, 100 + i, 0] as [string, number, number]) });
    expect(compareDay(day(D1, [long(trip('1', 'a'), 30), long(trip('1', 'b'), 3)]), day(D1, [long(trip('1', 'a'), 3), long(trip('1', 'b'), 30)]))).toMatchObject({ shorter: 1, stopTimesLost: 27, smaller: true });
    expect(compareDay(day(D1, [long(trip('1', 'a'), 30)]), day(D1, [long(trip('1', 'a'), 1), long(trip('1', 'n'), 40)]))).toMatchObject({ shorter: 1, smaller: true });
    // The second run of one trip is held against the second.
    expect(compareDay(day(D1, [long(trip('1', 'a'), 5), long(trip('1', 'a', 900), 5)]), day(D1, [long(trip('1', 'a'), 9), long(trip('1', 'a', 900), 1)]))).toMatchObject({ shorter: 1, smaller: true });
  });
  it('is smaller when a stop was swapped or doubled, a bus number went, or an extra run hides a cut one', () => {
    const with3 = (stops: string[]) => ({ ...trip('1', 'a'), stops: stops.map((s, i) => [s, 100 + i, 0] as [string, number, number]) });
    for (const stops of [['A', 'B', 'X'], ['A', 'B', 'B']]) expect(compareDay(day(D1, [with3(['A', 'B', 'C'])]), day(D1, [with3(stops)]))).toMatchObject({ shorter: 1, stopTimesLost: 1, smaller: true });
    expect(compareDay(was1, day(D1, [trip('1', 'a'), { ...trip('1', 'b'), vehicleId: null as never }]))).toMatchObject({ busGone: 1, smaller: true });
    expect(compareDay(day(D1, [trip('1', 'a', 900, 'v2')]), day(D1, [trip('1', 'a', 100, 'v1'), { ...trip('1', 'a', 900, 'v2'), stops: [['A', 900, 0]] }]))).toMatchObject({ added: 1, shorter: 1, stopTimesLost: 2, smaller: true });
    expect(compareDay(day(D1, [trip('1', 'a', 900, 'v2')]), day(D1, [trip('1', 'a', 100, 'v1'), trip('1', 'a', 900, 'v2')])).smaller).toBe(false);
  });
  it('is smaller when a run without a timetable trip is gone, but not when it found its trip', () => {
    const lone = [{ route: '1', tripId: 'u', vehicleId: 'v', firstT: 1, lastT: 2 }];
    expect(compareDay(day(D1, [], lone), day(D1, []))).toMatchObject({ runsGone: 1, smaller: true });
    expect(compareDay(day(D1, [], lone), day(D1, [trip('1', 'u')]))).toMatchObject({ runsGone: 0, smaller: false });
    expect(compareDay(day(D1, [], [{ ...lone[0], lastT: 900 }]), day(D1, [], lone))).toMatchObject({ runsGone: 0, runsShorter: 1, smaller: true });
    // Two runs under one id, or a run beside a trip of that id: the id is still there, and one of them isn't.
    expect(compareDay(day(D1, [], [...lone, ...lone]), day(D1, [], lone))).toMatchObject({ runsGone: 1, smaller: true });
    expect(compareDay(day(D1, [trip('1', 'u')], lone), day(D1, [trip('1', 'u')]))).toMatchObject({ runsGone: 1, smaller: true });
    expect(compareDay(day(D1, [trip('1', 'u')], lone), day(D1, [trip('1', 'u')], lone))).toMatchObject({ gone: 0, runsGone: 0, smaller: false });
  });
  it('says where each trip that is gone went', () => {
    const was = day(D1, [trip('1', 'a'), trip('1', 'a', 500), trip('1', 'b'), trip('1', 'c'), trip('1', 'd', 100, 'bus'), trip('1', 'e')]);
    const now = day(D1, [trip('1', 'a'), trip('1', 'x', 100, 'bus')], [{ route: '1', tripId: 'b', vehicleId: 'vb', firstT: 1, lastT: 2 }]);
    expect(compareDay(was, now, new Map([[D2, day(D2, [trip('1', 'c')])]])).why).toEqual({ secondCopy: 1, noTimetableTrip: 1, otherDay: 1, busOnOtherTrip: 1, notFound: 1, shortNotFound: 0 });
  });
  it('calls a trip moved to another day only where the same bus is on it at the same time', () => {
    const was = day(D1, [trip('1', 'a'), trip('1', 'b'), trip('1', 'c', 1000)]), now = day(D1, []);
    // a: another bus runs that number the next day. b: the same bus does, but later. c: the same run, now saved a day on.
    const next = day(D2, [trip('1', 'a', 100, 'another bus'), trip('1', 'b', 86_500), trip('1', 'c', 1010)]);
    expect(compareDay(was, now, new Map([[D2, next]])).why).toMatchObject({ otherDay: 1, notFound: 2 });
  });
  it('names no agency, route or trip in what it prints', async () => {
    saved(day(D1, [trip('route-made', 'trip-made')])); fresh(day(D1, []), now2);
    await compare(store, 'made-up', dir, say);
    expect(said.join('\n')).not.toMatch(/made/);
    expect(said[0]).toContain('SMALLER: #1 -1');
  });
});

describe('replacing the days', () => {
  it('leaves alone a day saved after the start times were right', async () => {
    saved(was2, SAVED_BEFORE + 5);
    expect((await oldDays(store, 'made-up')).map(o => o.date)).toEqual([D1]);
  });
  it('keeps a copy outside the trip record, replaces every day, and puts them back on request', async () => {
    const code = fresh(now1, now2), before = [files.get(K1)!.body, files.get(K2)!.body];
    await copy(store, 'made-up', say);
    await run(code);
    expect([read(K1), read(K2)]).toEqual([now1, now2]);
    expect(COPIES_PREFIX.startsWith('trips/')).toBe(false);
    await restore(store, 'made-up', say);
    expect([files.get(K1)!.body, files.get(K2)!.body]).toEqual(before);
  });
  it.each([
    ['no copy was made', async () => run(fresh(now1, now2)), 'no checked copy'],
    ['the days are not the compared ones', async () => { await copy(store, 'made-up', say); fresh(now1, now2); await run('other'); }, 'not the ones that were compared'],
    ['a later day got smaller', async () => { await copy(store, 'made-up', say); await run(fresh(now1, day(D2, []))); }, `${D2} gets smaller`],
    ['a day has no new file', async () => { await copy(store, 'made-up', say); await run(codeOf(new Map([[D1, now1]]), [D1, D2]) + (fresh(now1) && '')); }, `${D2} has no new file`],
  ])('replaces nothing when %s', async (_, go, words) => {
    await expect(go()).rejects.toThrow(words);
    expect([read(K1), read(K2)]).toEqual([was1, was2]);
  });
  it('replaces a smaller day once it is named', async () => {
    const code = fresh(now1, day(D2, []));
    await copy(store, 'made-up', say);
    await run(code, [D2]);
    expect(read(K2).trips).toEqual([]);
  });
  it('never writes, copies or counts a held day, and its code is only for the same held days', async () => {
    const all = fresh(now1, now2), held = new Set([D1]), before = files.get(K1);
    // The held day would lose a trip and has no copy: neither stops the others.
    fresh(day(D1, [trip('1', 'a')]), now2);
    await compare(store, 'made-up', dir, say, held);
    expect(said).toContain(`1 days held: ${D1}`);
    expect(said.some(l => l.startsWith(`${D1}:`))).toBe(false);
    const code = codeOf(new Map([[D2, now2]]), [D2]);
    expect(said.at(-1)).toContain(`code ${code}`);
    await copy(store, 'made-up', say, held);
    await expect(replace(store, 'made-up', dir, all, new Set(), say, held)).rejects.toThrow('not the ones that were compared');
    await expect(replace(store, 'made-up', dir, code, new Set(), say)).rejects.toThrow('not the ones that were compared');
    await replace(store, 'made-up', dir, code, new Set(), say, held);
    expect(files.get(K1)).toBe(before);
    expect(read(K2)).toEqual(now2);
    expect([...files.keys()].filter(k => k.startsWith(COPIES_PREFIX) && k.includes(D1))).toEqual([]);
  });
  it('stops when a held day is not one of the old days', async () => {
    fresh(now1, now2);
    await expect(copy(store, 'made-up', say, new Set(['2026-12-26']))).rejects.toThrow("can't be held");
    expect([...files.keys()].filter(k => k.startsWith(COPIES_PREFIX))).toEqual([]);
  });
  it('puts the old file back when the new one was not saved whole', async () => {
    const code = fresh(now1, now2);
    await copy(store, 'made-up', say);
    const bad = { ...store, put: async (k: string) => { files.set(k, { body: Buffer.from('half'), at: SAVED_BEFORE + 1 }); } };
    await expect(replace(bad, 'made-up', dir, code, new Set(), say)).rejects.toThrow('its old file is back');
    expect(read(K1)).toEqual(was1);
  });
  it('stops when an earlier copy is not the saved file', async () => {
    files.set(COPIES_PREFIX + K1.slice('trips/'.length), { body: gzipSync('{}'), at: 1 });
    await expect(copy(store, 'made-up', say)).rejects.toThrow('is not the saved file');
  });
});

describe('start to finish through the storage calls the job makes', () => {
  /** A bucket that answers the five commands as R2 does: a put with the wrong If-Match is refused, and a missing key is a 404. */
  const calls: string[] = [];
  const client = { send: async (c: { constructor: { name: string }; input: { Key: string; Prefix: string; Body: Uint8Array; IfMatch?: string; CopySource: string } }) => {
    const { Key, Prefix, Body, IfMatch, CopySource } = c.input, name = c.constructor.name.replace('Command', '');
    calls.push(name);
    const missing = () => Object.assign(new Error('404'), { $metadata: { httpStatusCode: 404 } });
    if (name === 'ListObjectsV2') return { Contents: [...files].filter(([k]) => k.startsWith(Prefix)).map(([k, f]) => ({ Key: k, ETag: tag(f.body), LastModified: new Date(f.at) })) };
    if (name === 'CopyObject') { await store.copy(CopySource.replace(/^[^/]+\//, ''), Key); return {}; }
    if (!files.has(Key)) throw missing();
    if (name === 'HeadObject') return { ETag: tag(files.get(Key)!.body) };
    if (name === 'GetObject') return { Body: { transformToByteArray: async () => files.get(Key)!.body } };
    if (name === 'PutObject') { if (IfMatch !== tag(files.get(Key)!.body)) throw new Error('412'); files.set(Key, { body: Body, at: SAVED_BEFORE + 1 }); return {}; }
    throw new Error(name);
  } } as unknown as S3Client;

  it('copies, replaces, restores byte for byte, can replace again, and never touches another day or agency', async () => {
    const real = s3Store(client), code = fresh(now1, now2), other = tripRecordKey('made-up-2', D1), newer = tripRecordKey('made-up', '2026-12-26');
    saved(day('2026-12-26', [trip('1', 'z')]), SAVED_BEFORE + 1);
    files.set(other, { body: gzipSync('{}'), at: 1 });
    const before = new Map([...files].map(([k, f]) => [k, f.body])), now = () => new Map([...files].filter(([k]) => k.startsWith('trips/')).map(([k, f]) => [k, f.body]));
    await compare(real, 'made-up', dir, say);
    expect(new Set(calls)).toEqual(new Set(['ListObjectsV2', 'GetObject'])); // comparing only reads
    expect(said.at(-1)).toContain(`code ${code}`);
    await copy(real, 'made-up', say);
    await replace(real, 'made-up', dir, code, new Set(), say);
    expect([read(K1), read(K2)]).toEqual([now1, now2]);
    expect(await oldDays(real, 'made-up')).toEqual([]); // a second run finds nothing to do
    await restore(real, 'made-up', say);
    expect(now()).toEqual(before);
    await replace(real, 'made-up', dir, code, new Set(), say);
    expect([read(K1), read(K2)]).toEqual([now1, now2]);
    expect([files.get(other)!.body, files.get(newer)!.body]).toEqual([before.get(other), before.get(newer)]);
    expect(calls.some(c => c.startsWith('Delete'))).toBe(false);
  });
  it('says so when there is no copy to put back', async () => {
    await expect(restore(s3Store(client), 'made-up', say)).rejects.toThrow('no copies');
  });
});

describe('the workflow', () => {
  const code = readFileSync('.github/workflows/live-trip-replace.yml', 'utf8').replace(/^\s*#.*$/gm, '');
  it('has the write keys only for a run that writes, from main', () => {
    expect(code).toContain("R2_ACCESS_KEY_ID: ${{ github.ref == 'refs/heads/main' && inputs.mode != 'compare' && secrets.R2_ACCESS_KEY_ID || secrets.R2_RO_ACCESS_KEY_ID }}");
    expect(code.match(/secrets\.R2_ACCESS_KEY_ID/g)).toHaveLength(1);
    expect(code).toContain("inputs.mode != 'compare' && 'live-trip-record'");
  });
  it('names no agency, uploads nothing, and puts no input into a command', () => {
    for (const s of RECORDER_SLUGS) expect(code, s).not.toMatch(new RegExp(`\\b${s}\\b`));
    expect(code).not.toContain('upload-artifact');
    for (const block of code.split(/\n\s+run: /).slice(1)) expect(block.split(/\n\s+- name:/)[0]).not.toContain('${{ inputs.');
  });
  it('gives the held days to every step that reads or writes them, and not to the step that picks which days are built', () => {
    expect(code).toContain('HOLD: ${{ inputs.hold }}');
    const calls = code.split('\n').filter(l => l.includes('live-trip-replace.ts '));
    expect(calls.filter(l => l.includes('--hold "$HOLD"'))).toHaveLength(3);
    expect(calls.filter(l => !l.includes('--hold'))).toEqual([expect.stringContaining('live-trip-replace.ts days "$N"')]);
  });
  it('the days are built whether saved or not, and that build uploads nothing', () => {
    const sh = readFileSync('scripts/live/live-trip-record.sh', 'utf8');
    expect(sh).toContain('${TRIP_RECORD_AGAIN:+--again true}');
    expect(sh.indexOf('[ -z "${TRIP_RECORD_AGAIN:-}" ] || exit 0')).toBeLessThan(sh.indexOf('step upload'));
    expect(readFileSync('scripts/live/live-trip-record.ts', 'utf8')).toContain('args.again ? null : liveArchiveClient()');
  });
});
