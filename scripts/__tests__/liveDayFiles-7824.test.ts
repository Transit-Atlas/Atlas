/** CIV-7824: a finished day of Live recordings in one file gives exactly what the hourly packs give, and anything wrong with it means the packs are read. */
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { mapArchiveDay, v2DayKeys, type ArchiveDayStore } from '../../shared/liveArchiveDay';
import { buildHourPack, dayHours, livePackKey } from '../../shared/liveArchivePack';
import { slotFile, slotFileKey } from '../../shared/liveSlotFiles';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION } from '../../shared/liveContract';
import { LIVE_RAW_PREFIXES, livePaceSec } from '../../shared/rules/live';
import { daysToMake, makeDay, type DayFileStore } from '../live/live-day-files';
import { LIVE_DAY_PREFIX, liveDayKey, openDayFile } from '../live/liveDayFile';

const DAY = '2026-11-20', SLUG = 'ttc', PACE = livePaceSec(SLUG), START = dayHours(DAY)[0];
const FAST = 1;

/** The bucket: a day of recordings with gaps and an empty hour, and packs for every hour but one. */
async function bucket() {
  const files = new Map<string, Uint8Array>();
  for (const key of v2DayKeys(SLUG, DAY)) {
    const at = Number(/(\d+)\.json$/.exec(key)![1]);
    if ((at / PACE) % 7 === 3 || Math.floor((at - START) / 3600) === 5) continue;
    const snap = { schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: SLUG, capturedAt: at, sourceTimestamp: at, tripsTimestamp: null, paceSec: PACE, tripsOk: true, headways: {}, records: [{ id: `v${at % 7}`, r: '504', tripId: `t${at}`, d: 0, lat: 43.6, lon: -79.4, brg: 90, t: at - 5, label: null, currentStatus: 2, delay: 0, hs: null, stu: [] }] };
    files.set(key, new Uint8Array(gzipSync(JSON.stringify(snap))));
  }
  for (const [i, h] of dayHours(DAY).entries()) {
    const { pack, snapshots } = await buildHourPack(SLUG, h, PACE, async k => files.get(k) ?? null);
    if (snapshots && i !== 9) files.set(livePackKey(SLUG, h), pack);
  }
  const reads: string[] = [];
  const store: DayFileStore = {
    list: async prefix => [...files.keys()].filter(k => k.startsWith(prefix)),
    async get(key) { reads.push(key); return files.get(key) ?? null; },
    async put(key, body) { if (!files.has(key)) files.set(key, body); },
  };
  const day: ArchiveDayStore = {
    getV2: store.get, listV1: async () => [], getV1: async () => '', getPack: store.get, listV2: store.list,
    async getDay(slug, d) { const b = await store.get(liveDayKey(slug, d)); return b && openDayFile(b, slug, d); },
  };
  const read = async (withDay = true) => { reads.length = 0; const { gets, ...rest } = await mapArchiveDay(SLUG, DAY, '', withDay ? day : { ...day, getDay: undefined }, x => x); return { rest, gets }; };
  return { files, store, reads, read };
}

describe('one file for a finished day of Live recordings (CIV-7824)', () => {
  it('gives the same day as the packs, in one read', async () => {
    const b = await bucket(), packs = await b.read(false);
    expect(await makeDay(DAY, [SLUG], b.store, { write: true, level: FAST })).toMatchObject({ files: 1, failed: 0, snapshots: packs.rest.results.length });
    const one = await b.read();
    expect(one.rest).toEqual(packs.rest);
    expect(one.rest.results.length).toBeGreaterThan(1000);
    expect(b.reads).toEqual([liveDayKey(SLUG, DAY)]);
    expect(one.gets).toMatchObject({ dayFiles: 1, packs: 0, singles: 0 });
  });

  it('holds exactly the text the recorder stored', async () => {
    const b = await bucket();
    await makeDay(DAY, [SLUG], b.store, { write: true, level: FAST });
    const file = openDayFile(b.files.get(liveDayKey(SLUG, DAY))!, SLUG, DAY), got: string[] = [];
    for (const h of dayHours(DAY)) for (const body of await file.hour(h)) got.push(Buffer.from(body).toString('utf8'));
    const { gunzipSync } = await import('node:zlib');
    expect(got).toEqual(v2DayKeys(SLUG, DAY).flatMap(k => (b.files.has(k) ? [gunzipSync(b.files.get(k)!).toString('utf8')] : [])));
  });

  it('reads the packs when the file is missing, cut short, another day\'s, or damaged in one hour', async () => {
    const b = await bucket(), want = (await b.read(false)).rest, key = liveDayKey(SLUG, DAY);
    expect((await b.read()).rest).toEqual(want);
    await makeDay(DAY, [SLUG], b.store, { write: true, level: FAST });
    const good = b.files.get(key)!;
    for (const [what, bad] of [['cut short', good.subarray(0, good.length - 9)], ['not one', new Uint8Array([1, 2, 3])], ['damaged', good.map((x, i) => (i === good.length - 200 ? x ^ 0xff : x))]] as const) {
      b.files.set(key, bad);
      expect((await b.read()).rest, what).toEqual(want);
    }
    expect(() => openDayFile(good, SLUG, '2026-11-21')).toThrow("another day's");
  });

  it('writes nothing for a day with a recording it could not read, and never over a file that is there', async () => {
    const b = await bucket(), broken = { ...b.store, get: async (k: string) => { if (k === livePackKey(SLUG, START)) throw new Error('refused'); return b.files.get(k) ?? null; } };
    expect(await makeDay(DAY, [SLUG], broken, { write: true, level: FAST })).toMatchObject({ files: 0, failed: 1 });
    expect(b.files.has(liveDayKey(SLUG, DAY))).toBe(false);
    expect(readFileSync('scripts/live/live-day-files.ts', 'utf8')).toContain("IfNoneMatch: '*'");
  });

  it("reads the slot files for an hour that failed to pack, though the recorder's own lists leave that hour out", async () => {
    // A day in slot files (from 2026-12-27): the recorder writes an hour's list with its pack, so neither is there.
    const day = '2026-12-27', hours = dayHours(day), files = new Map<string, Uint8Array>(), body = (at: number) => new Uint8Array(gzipSync(JSON.stringify({ capturedAt: at })));
    for (let at = hours[4]; at < hours[4] + 600; at += PACE) files.set(slotFileKey(at), slotFile(at, new Map([[SLUG, body(at)]]), []));
    files.set(livePackKey(SLUG, hours[3]), (await buildHourPack(SLUG, hours[3], PACE, async () => body(hours[3]))).pack);
    const store: DayFileStore = { list: async () => [], get: async k => files.get(k) ?? null, put: async (k, b) => { files.set(k, b); } };
    expect(await makeDay(day, [SLUG], store, { write: true, level: FAST })).toMatchObject({ files: 1, failed: 0 });
    expect(await openDayFile(files.get(liveDayKey(SLUG, day))!, SLUG, day).hour(hours[4])).toHaveLength(600 / PACE);
  });

  it('counts a file as saved only when storage gives back the same bytes', async () => {
    const b = await bucket(), lossy = { ...b.store, put: async (k: string, body: Uint8Array) => { b.files.set(k, body.subarray(0, body.length - 1)); } };
    expect(await makeDay(DAY, [SLUG], lossy, { write: true, level: FAST })).toMatchObject({ files: 0, failed: 1 });
  });

  it('makes each finished day with packs and no file, newest first, and not the day under way', async () => {
    const keys = ['2026-11-18', '2026-11-20', '2026-11-19', '2026-11-21'].map(d => livePackKey(SLUG, dayHours(d)[3]));
    const store = { list: async (p: string) => (p === LIVE_DAY_PREFIX ? [liveDayKey(SLUG, '2026-11-19')] : keys.filter(k => k.startsWith(p))) };
    expect([...await daysToMake([SLUG], store, Date.parse('2026-11-21T08:35:00Z') / 1000)]).toEqual([['2026-11-20', [SLUG]], ['2026-11-18', [SLUG]]]);
    expect([...(await daysToMake([SLUG], store, Date.parse('2026-11-21T00:10:00Z') / 1000)).keys()]).toEqual(['2026-11-18']);
  });

  it('is never under a delete rule, and its public workflow names no agency and writes only from main', () => {
    for (const p of LIVE_RAW_PREFIXES) expect(LIVE_DAY_PREFIX.startsWith(p)).toBe(false);
    const code = readFileSync('.github/workflows/live-day-files.yml', 'utf8').replace(/^\s*#.*$/gm, '');
    for (const s of RECORDER_SLUGS) expect(code, s).not.toMatch(new RegExp(`\\b${s}\\b`));
    expect(code).not.toContain('upload-artifact');
    expect(code.match(/github\.ref == 'refs\/heads\/main' && \(inputs\.scheduled \|\| inputs\.mode == 'write'\)/g)).toHaveLength(3);
  });
});
