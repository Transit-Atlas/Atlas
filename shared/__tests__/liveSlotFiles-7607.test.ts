import { describe, expect, it } from 'vitest';
import { RECORDER_SLUGS } from '../liveArchiveFeeds';
import { mapArchiveDay } from '../liveArchiveDay';
import { buildHourPack, livePackKey, packFrames, unpackFrames } from '../liveArchivePack';
import { dayListJson, dayListKey, inSlotFiles, LIVE_SLOT_FILE_SPANS, LIVE_SLOT_FILE_TRIAL_FROM, readSlotFile, recentSlots, recordedSlots, slotFile, slotFileDays, slotFileKey, throughSlotFiles, writesSlotFile } from '../liveSlotFiles';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION } from '../liveContract';
import { liveSlotKey } from '../liveSlots';
import { latestSnapshot, snapshotsBetween } from '../liveSource';
import { hourTripsJson, hourTripsKey } from '../liveTripsToday';
import { LIVE_RAW_PREFIXES, livePaceSec } from '../rules/live';

const FROM = LIVE_SLOT_FILE_SPANS[0].from, DAY = new Date(FROM * 1000).toISOString().slice(0, 10);
const enc = (x: unknown) => new TextEncoder().encode(typeof x === 'string' ? x : JSON.stringify(x));
const snap = (agency: string, at: number, n = 1) => ({
  schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency, capturedAt: at, sourceTimestamp: at, tripsTimestamp: null, paceSec: 30, tripsOk: false, headways: {},
  records: Array.from({ length: n }, (_, i) => ({ id: `${agency}-${i}`, r: '1', tripId: 't', d: 0, lat: 43, lon: -79, t: at, brg: null, currentStatus: null })), network: null,
});
/** A bucket that says what was asked of it. */
function bucket(files: Record<string, Uint8Array | string>) {
  const asked: string[] = [];
  return { asked, store: async (key: string) => { asked.push(key); return files[key] ?? null; } };
}

describe('one file per slot for every agency (CIV-7607)', () => {
  it('starts at midnight UTC, and is under the raw recordings\' prefix with no agency\'s name', () => {
    expect(FROM % 86_400).toBe(0);
    expect(inSlotFiles(FROM - 1)).toBe(false);
    expect(inSlotFiles(FROM)).toBe(true);
    expect([LIVE_SLOT_FILE_TRIAL_FROM - 1, LIVE_SLOT_FILE_TRIAL_FROM, FROM].map(writesSlotFile)).toEqual([false, true, true]);
    for (const key of [slotFileKey(FROM), dayListKey(DAY)]) expect(LIVE_RAW_PREFIXES.some(p => key.startsWith(p))).toBe(true);
    expect(RECORDER_SLUGS.some(s => ['all', 'days'].includes(s))).toBe(false);
  });

  it('gives back each agency\'s bytes, and tells late, failed and empty apart', () => {
    const file = slotFile(FROM, new Map([['ttc', enc('abc')], ['drt', enc(snap('drt', FROM, 0))]]), ['yrt'], ['grt']);
    const read = readSlotFile(file);
    expect(read.slot).toBe(FROM);
    expect(read.bodies.get('ttc')).toEqual(enc('abc'));
    expect([read.late, read.failed, [...read.bodies.keys()]]).toEqual([['yrt'], ['grt'], ['ttc', 'drt']]);
    expect(() => readSlotFile(file.slice(0, -1))).toThrow('truncated');
    expect(() => readSlotFile(enc('not a slot file'))).toThrow('not a Live slot file');
  });

  it('reads the slot file only after the switch, the agency\'s own file only before it or when it was late', async () => {
    const own = liveSlotKey('yrt', FROM), before = liveSlotKey('ttc', FROM - 30);
    const b = bucket({ [slotFileKey(FROM)]: slotFile(FROM, new Map([['ttc', enc('new')]]), ['yrt'], ['grt']), [own]: 'late', [before]: 'old' });
    const get = throughSlotFiles(b.store);
    expect(await get(liveSlotKey('ttc', FROM))).toEqual(enc('new'));
    expect(await get(before)).toBe('old');
    expect(b.asked).toEqual([slotFileKey(FROM), before]);
    expect(await get(own)).toBe('late');
    b.asked.length = 0;
    expect([await get(liveSlotKey('grt', FROM)), await get(liveSlotKey('drt', FROM)), await get(liveSlotKey('ttc', FROM + 30))]).toEqual([null, null, null]);
    expect(b.asked).toEqual([slotFileKey(FROM), slotFileKey(FROM), slotFileKey(FROM + 30)]);
  });

  it('never leaves one visitor waiting on another\'s read that never ends', async () => {
    const file = slotFile(FROM, new Map([['ttc', enc(snap('ttc', FROM))]]), []);
    let reads = 0;
    // One store for every visitor, as the Workers keep it: the first visitor left, so their read never ends.
    const store = (key: string) => (key !== slotFileKey(FROM) ? Promise.resolve(null) : reads++ ? Promise.resolve(file) : new Promise<never>(() => {}));
    void latestSnapshot(store, 'ttc', FROM + 5, 30);
    expect((await latestSnapshot(store, 'ttc', FROM + 5, 30))?.capturedAt).toBe(FROM);
    expect(reads).toBe(2);
  });

  it('gives Live and the MCP the same snapshots across the switch', async () => {
    const at = (t: number) => enc(snap('ttc', t));
    const files: Record<string, Uint8Array> = {};
    for (const t of [FROM - 60, FROM - 30]) files[liveSlotKey('ttc', t)] = at(t);
    for (const t of [FROM, FROM + 30]) files[slotFileKey(t)] = slotFile(t, new Map([['drt', enc('x')], ['ttc', at(t)]]), []);
    const { store } = bucket(files);
    expect((await snapshotsBetween(store, 'ttc', FROM - 60, FROM + 30, 30)).map(s => s.capturedAt)).toEqual([FROM - 60, FROM - 30, FROM, FROM + 30]);
    expect((await latestSnapshot(store, 'ttc', FROM + 45, 30))?.capturedAt).toBe(FROM + 30);
    expect((await latestSnapshot(store, 'ttc', FROM - 1, 30))?.capturedAt).toBe(FROM - 30);
  });

  it('packs an hour from slot files as it did from single ones, and a day with no pack reads the slot files', async () => {
    const files: Record<string, Uint8Array> = {}, slots = Array.from({ length: 120 }, (_, i) => FROM + i * 30);
    for (const t of slots) files[slotFileKey(t)] = slotFile(t, new Map([['ttc', enc(snap('ttc', t))]]), []);
    const get = throughSlotFiles(bucket(files).store) as (k: string) => Promise<Uint8Array | null>;
    const { pack, snapshots } = await buildHourPack('ttc', FROM, livePaceSec('ttc'), get);
    expect(snapshots).toBe(120);
    expect(pack).toEqual(packFrames(slots.map(t => enc(snap('ttc', t)))));
    expect(unpackFrames(pack)).toHaveLength(120);
    const store = (all: Record<string, Uint8Array>) => ({ getV2: async (k: string) => all[k] ?? null, getPack: async (k: string) => all[k] ?? null, listV2: async () => [], listV1: async () => [], getV1: async () => '' });
    const read = async (all: Record<string, Uint8Array>) => (await mapArchiveDay('ttc', DAY, 'x/', store(all), s => s.ts)).results;
    expect(await read(files)).toEqual(slots);
    expect(await read({ [livePackKey('ttc', FROM)]: pack })).toEqual(slots);
  });
});

describe('what was recorded, without a listing for each agency (CIV-7607)', () => {
  const hour = (seen?: [number, number][]) => hourTripsJson({ recorded: 1, last: null, trips: new Map() }, seen);
  it('reads the day\'s list, or the saved hours until it is written, with no listing', async () => {
    const none = async () => { throw new Error('listed'); };
    const hours = bucket({ [hourTripsKey('ttc', FROM)]: hour([[FROM, 400], [FROM + 30, 200], [FROM + 60, 5]]), [hourTripsKey('ttc', FROM + 3600)]: hour([[FROM + 3600, 9]]) });
    const got = await recordedSlots('ttc', DAY, none, hours.store);
    expect(got.map(o => [o.key, o.size])).toEqual([[liveSlotKey('ttc', FROM), 400], [liveSlotKey('ttc', FROM + 30), 200], [liveSlotKey('ttc', FROM + 60), 5], [liveSlotKey('ttc', FROM + 3600), 9]]);
    const days = new Map(), day = bucket({ [dayListKey(DAY)]: dayListJson(new Map([['ttc', [[FROM, 400]]], ['drt', []]])) });
    expect(await recordedSlots('ttc', DAY, none, day.store, days)).toEqual([{ key: liveSlotKey('ttc', FROM), size: 400 }]);
    expect(await recordedSlots('drt', DAY, none, day.store, days)).toEqual([]);
    expect(day.asked).toEqual([dayListKey(DAY)]);
  });
  it('lists a day before the switch exactly as before', async () => {
    const b = bucket({}), old = [{ key: liveSlotKey('ttc', FROM - 30), size: 7 }];
    expect(await recordedSlots('ttc', new Date((FROM - 30) * 1000).toISOString().slice(0, 10), async () => old, b.store)).toEqual(old);
    expect(b.asked).toEqual([]);
  });
  it('reads the newest slot files for what no list holds yet', async () => {
    const b = bucket({ [slotFileKey(FROM)]: slotFile(FROM, new Map([['ttc', enc('abc')]]), ['yrt'], ['drt']), [liveSlotKey('yrt', FROM)]: enc('late') });
    const got = await recentSlots([FROM - 30, FROM, FROM + 30], b.store);
    expect([...got]).toEqual([['ttc', [{ key: liveSlotKey('ttc', FROM), size: 3 }]], ['yrt', [{ key: liveSlotKey('yrt', FROM), size: 4 }]]]);
    expect(b.asked.sort()).toEqual([slotFileKey(FROM), slotFileKey(FROM + 30), liveSlotKey('yrt', FROM)].sort());
  });
  it('leaves a saved hour from before the switch as it was', () => {
    expect(hour()).not.toContain('seen');
    expect(slotFileDays(FROM - 1)).toEqual([]);
    expect(slotFileDays(FROM + 86_400)).toHaveLength(2);
  });
});
