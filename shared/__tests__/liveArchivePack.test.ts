import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { buildHourPack, dayHours, hourSlotKeys, livePackKey, packFrames, unpackFrames } from '../liveArchivePack';
import { mapArchiveDay, v2DayKeys, type ArchiveDayStore } from '../liveArchiveDay';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION, type LiveSnapshotV2 } from '../liveContract';
import { livePaceSec } from '../rules/live';

const DAY = '2026-11-20';
const DAY_START = Date.parse(`${DAY}T00:00:00Z`) / 1000;
const ON = 'ttc';
const PACE = livePaceSec(ON);

const snap = (at: number): LiveSnapshotV2 => ({
  schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: ON, capturedAt: at, sourceTimestamp: at, tripsTimestamp: null,
  paceSec: PACE, tripsOk: true, headways: {},
  records: [{ id: `v${at % 7}`, r: '504', tripId: `t${at}`, d: 0, lat: 43.6, lon: -79.4, brg: 90, t: at - 5, label: null, currentStatus: 2, delay: at % 120, hs: null, stu: [] }],
});

// A day of single snapshots with gaps (every 7th slot missing), as the recorder leaves them.
const singles: Record<string, Uint8Array> = {};
for (const key of v2DayKeys(ON, DAY)) {
  const at = Number(key.match(/(\d+)\.json$/)![1]);
  if ((at / PACE) % 7 !== 3) singles[key] = new Uint8Array(gzipSync(JSON.stringify(snap(at))));
}
const getSingle = async (key: string) => singles[key] ?? null;

function store(packs: Record<string, Uint8Array> = {}, counts = { v2: 0, pack: 0 }): ArchiveDayStore {
  return {
    async getV2(key) { counts.v2++; return singles[key] ?? null; },
    async listV1() { return []; },
    async getV1() { throw new Error('no v1'); },
    async getPack(key) { counts.pack++; return packs[key] ?? null; },
  };
}
const read = (s: ArchiveDayStore) => mapArchiveDay(ON, DAY, `positions/${ON}/${DAY}/`, s, x => x);

describe('hourly packs of recorded snapshots (#1815)', () => {
  it('covers a day hour by hour with exactly the day’s slot keys', () => {
    expect(dayHours(DAY).flatMap(h => hourSlotKeys(ON, h, PACE))).toEqual(v2DayKeys(ON, DAY));
    expect(livePackKey(ON, DAY_START + 3600)).toBe(`packs/${ON}/${DAY}/${DAY_START + 3600}.bin`);
  });
  it('keeps each snapshot’s stored bytes unchanged, in order', () => {
    const bodies = [new Uint8Array([1, 2, 3]), new Uint8Array([]), new Uint8Array([9])];
    expect(unpackFrames(packFrames(bodies)).map(b => [...b])).toEqual([[1, 2, 3], [], [9]]);
    expect(() => unpackFrames(new Uint8Array([1, 2, 3, 4]))).toThrow();
    expect(() => unpackFrames(packFrames(bodies).subarray(0, 9))).toThrow();
  });
  it('reads exactly the same day from packs as from the single snapshots (two-sided check)', async () => {
    const packs: Record<string, Uint8Array> = {};
    for (const h of dayHours(DAY)) packs[livePackKey(ON, h)] = (await buildHourPack(ON, h, PACE, getSingle)).pack;
    const fromSingles = await read({ ...store(), getPack: undefined });
    const counts = { v2: 0, pack: 0 };
    const fromPacks = await read(store(packs, counts));
    const { gets: packGets, ...packRead } = fromPacks, { gets: singleGets, ...singleRead } = fromSingles;
    expect(packRead).toEqual(singleRead);
    expect(fromSingles.results.length).toBe(Object.keys(singles).length);
    expect(counts).toEqual({ v2: 0, pack: 24 });
    // CIV-6370: the day's R2 reads, counted: 24 packs instead of every slot.
    expect(packGets).toEqual({ dayFiles: 0, packs: 24, noPack: 0, packErrors: 0, singles: 0, v1: 0, lists: 1 });
    expect(singleGets).toMatchObject({ packs: 0, singles: v2DayKeys(ON, DAY).length });
  });
  it('reads an hour with no pack, or a broken one, from its single snapshots', async () => {
    const packs: Record<string, Uint8Array> = {};
    for (const h of dayHours(DAY).slice(0, 12)) packs[livePackKey(ON, h)] = (await buildHourPack(ON, h, PACE, getSingle)).pack;
    packs[livePackKey(ON, dayHours(DAY)[5])] = new Uint8Array([0, 1, 2]);
    const counts = { v2: 0, pack: 0 };
    const { gets, ...got } = await read(store(packs, counts));
    const { gets: _singleGets, ...want } = await read({ ...store(), getPack: undefined });
    expect(got).toEqual(want);
    expect(counts.v2).toBe(13 * hourSlotKeys(ON, DAY_START, PACE).length);
    // CIV-6370: 24 pack reads: 11 good, 12 hours without one and 1 broken (counted as an error), each read as single snapshots.
    expect(gets).toEqual({ dayFiles: 0, packs: 24, noPack: 12, packErrors: 1, singles: counts.v2, v1: 0, lists: 1 });
  });
  it('an hour with no pack reads only the slots the day folder lists, and the day is the same (CIV-6370)', async () => {
    const packs: Record<string, Uint8Array> = {};
    for (const h of dayHours(DAY).slice(0, 12)) packs[livePackKey(ON, h)] = (await buildHourPack(ON, h, PACE, getSingle)).pack;
    const listed: string[] = [];
    const counts = { v2: 0, pack: 0 };
    const listing = { ...store(packs, counts), async listV2(prefix: string) { listed.push(prefix); return Object.keys(singles).filter(k => k.startsWith(prefix)); } };
    const { gets, ...got } = await read(listing);
    const { gets: _all, ...want } = await read({ ...store(), getPack: undefined });
    expect(got).toEqual(want);
    expect(listed).toEqual([`live/${ON}/${DAY}/`]);
    // The 12 hours without a pack read their recorded slots only: the missing every-7th slots are never asked for.
    const recorded = dayHours(DAY).slice(12).flatMap(h => hourSlotKeys(ON, h, PACE)).filter(k => singles[k]).length;
    expect(counts.v2).toBe(recorded);
    expect(gets).toEqual({ dayFiles: 0, packs: 24, noPack: 12, packErrors: 0, singles: recorded, v1: 0, lists: 2 });
  });
  it('asks for nothing from the cutoff on, and what comes before it is the same', async () => {
    const packs: Record<string, Uint8Array> = {};
    for (const h of dayHours(DAY).slice(0, 8)) packs[livePackKey(ON, h)] = (await buildHourPack(ON, h, PACE, getSingle)).pack;
    const before = DAY_START + 9.5 * 3600, asked: number[] = [];
    const s = store(packs);
    const at = (k: string) => Number(k.match(/(\d+)\.\w+$/)![1]);
    const got = await mapArchiveDay(ON, DAY, 'x/', { ...s, getV2: k => { asked.push(at(k)); return s.getV2(k); }, getPack: k => { asked.push(at(k)); return s.getPack!(k); } }, x => x, { before });
    expect(got.results).toEqual((await read({ ...store(), getPack: undefined })).results.filter(x => x.ts < before));
    expect(Math.max(...asked)).toBeLessThan(before);
    expect(got.gets).toEqual({ dayFiles: 0, packs: 10, noPack: 2, packErrors: 0, singles: 1.5 * hourSlotKeys(ON, DAY_START, PACE).length, v1: 0, lists: 1 });
  });
  it('drops what a pack holds from the cutoff on, and reads no older file from then on', async () => {
    const hour = dayHours(DAY)[9], before = hour + 1800, older = [before - 60, before, before + 60];
    const packs = { [livePackKey(ON, hour)]: (await buildHourPack(ON, hour, PACE, getSingle)).pack };
    const got = await mapArchiveDay(ON, DAY, 'x/', { ...store(packs), getV2: async () => null }, x => x, { before });
    expect(got.results.length).toBeGreaterThan(0);
    expect(got.results).toEqual((await read({ ...store(), getPack: undefined })).results.filter(x => x.ts >= hour && x.ts < before));
    // An agency's older files, in a day with no newer recording.
    const asked: number[] = [], sec = (k: string) => Number(k.match(/(\d+)\.json$/)![1]);
    const v1 = await mapArchiveDay(ON, DAY, 'x/', { ...store(), getV2: async () => null, listV1: async () => older.map(t => `x/${t}.json`), getV1: async k => { asked.push(sec(k)); return JSON.stringify({ ts: sec(k), vehicles: [] }); } }, x => x, { before });
    expect([asked, v1.results.map(x => x.ts), v1.fromV1]).toEqual([[before - 60], [before - 60], 1]);
  });
  it('asks for nothing still to come', async () => {
    vi.useFakeTimers({ now: (DAY_START + 2 * 3600 + 60) * 1000 });
    try {
      const counts = { v2: 0, pack: 0 };
      await read(store({}, counts));
      expect(counts).toEqual({ v2: 2 * hourSlotKeys(ON, DAY_START, PACE).length + 60 / PACE + 1, pack: 3 });
    } finally { vi.useRealTimers(); }
  });
  it('a day folder that cannot be listed reads every slot as before', async () => {
    const counts = { v2: 0, pack: 0 };
    const broken = { ...store({}, counts), async listV2(): Promise<string[]> { throw new Error('500'); } };
    const { gets: _g, ...got } = await read(broken);
    const { gets: _w, ...want } = await read({ ...store(), getPack: undefined });
    expect(got).toEqual(want);
    expect(counts.v2).toBe(v2DayKeys(ON, DAY).length);
  });
  it('writes no pack when a read fails', async () => {
    await expect(buildHourPack(ON, DAY_START, PACE, async () => { throw new Error('500'); })).rejects.toThrow();
  });
});
