/** CIV-7824: a finished day of Live recordings in one file gives exactly what the hourly packs give, and anything wrong with it means the packs are read. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { keySec, mapArchiveDay, snapshotsPerDay, v2DayKeys, type ArchiveDayStore } from '../../shared/liveArchiveDay';
import { buildHourPack, dayHours, livePackKey, packFrames, unpackFrames } from '../../shared/liveArchivePack';
import { slotFile, slotFileKey } from '../../shared/liveSlotFiles';
import { liveSlotKey } from '../../shared/liveSlots';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION } from '../../shared/liveContract';
import { LIVE_RAW_PREFIXES, livePaceSec } from '../../shared/rules/live';
import { daysToMake, makeDay, packGaps, type DayFileStore } from '../live/live-day-files';
import { DAY_RECORD_PREFIX, dayRecordKey, type DayRecord } from '../../shared/liveDayRecord';
import { LIVE_DAY_PREFIX, liveDayKey, makeDayFile, openDayFile } from '../live/liveDayFile';
import { compareDayCounts, compareDayFile, dayIsWhole, dayFilesToRead, filesNotAsChecked, oldDayFileDays } from '../live/live-day-compare';
import type { DayCountStore } from '../../mcp/liveDayCounts';

const DAY = '2026-11-20', SLUG = 'ttc', PACE = livePaceSec(SLUG), START = dayHours(DAY)[0];
const FAST = 1;

/** Storage in memory: never over a file that is there unless told to, and a listing says each file's MD5. */
const memory = (files: Map<string, Uint8Array>): DayFileStore => ({
  list: async prefix => [...files].filter(([k]) => k.startsWith(prefix)).map(([key, b]) => ({ key, md5: createHash('md5').update(b).digest('hex') })),
  folders: async prefix => [...new Set([...files.keys()].filter(k => k.startsWith(prefix) && k.slice(prefix.length).includes('/')).map(k => k.slice(prefix.length).split('/')[0]))],
  get: async key => files.get(key) ?? null,
  async put(key, body, replace) { if (replace || !files.has(key)) files.set(key, body); },
});
const WRITE = { write: true, level: FAST }, done = dayRecordKey(DAY, true), unfinished = dayRecordKey(DAY, false);

const recordOf = (files: Map<string, Uint8Array>, day: string) => JSON.parse(new TextDecoder().decode(files.get(dayRecordKey(day, true)))) as DayRecord;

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
  const store: DayFileStore = { ...memory(files), async get(key) { reads.push(key); return files.get(key) ?? null; } };
  const day: ArchiveDayStore = {
    getV2: store.get, listV1: async () => [], getV1: async () => '', getPack: store.get, listV2: async p => (await store.list(p)).map(o => o.key),
    async getDay(slug, d) { const b = await store.get(liveDayKey(slug, d)); return b && openDayFile(b, slug, d); },
  };
  const read = async (withDay = true) => { reads.length = 0; const { gets, ...rest } = await mapArchiveDay(SLUG, DAY, '', withDay ? day : { ...day, getDay: undefined }, x => x); return { rest, gets }; };
  return { files, store, reads, read, day };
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

  it('writes down the minutes recorded, as a listing of the recordings counts them (CIV-7845)', async () => {
    const b = await bucket();
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const keys = [...b.files.keys()].filter(k => k.startsWith(`live/${SLUG}/${DAY}/`)), { minutes, first } = recordOf(b.files, DAY).files[SLUG];
    expect(minutes).toBe(snapshotsPerDay(keys, []).get(DAY));
    expect(first).toBe(Math.min(...keys.map(keySec)));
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

  it('writes nothing for a day with a recording it could not read, and the next run makes it', async () => {
    const b = await bucket(), broken = { ...b.store, get: async (k: string) => { if (k === livePackKey(SLUG, START)) throw new Error('refused'); return b.files.get(k) ?? null; } };
    expect(await makeDay(DAY, [SLUG], broken, WRITE)).toMatchObject({ files: 0, failed: 1 });
    expect([b.files.has(liveDayKey(SLUG, DAY)), b.files.has(done), b.files.has(unfinished)]).toEqual([false, false, true]);
    expect(await makeDay(DAY, [SLUG], b.store, WRITE)).toMatchObject({ files: 1, failed: 0 });
    expect(b.files.has(done)).toBe(true);
  });

  it('a file storage gave back wrong is not counted as saved, and the next run replaces it', async () => {
    const b = await bucket(), want = (await b.read(false)).rest, key = liveDayKey(SLUG, DAY);
    const lossy = { ...b.store, put: async (k: string, body: Uint8Array) => { b.files.set(k, k === key ? body.subarray(0, body.length - 1) : body); } };
    expect(await makeDay(DAY, [SLUG], lossy, WRITE)).toMatchObject({ files: 0, failed: 1 });
    expect([b.files.has(key), b.files.has(done)]).toEqual([true, false]);
    expect([...await daysToMake(b.store, Date.parse('2026-11-21T08:35:00Z') / 1000)]).toEqual([[DAY, [SLUG]]]);
    expect(await makeDay(DAY, [SLUG], b.store, WRITE)).toMatchObject({ files: 1, failed: 0 });
    expect((await b.read()).rest).toEqual(want);
    expect((await daysToMake(b.store, Date.parse('2026-11-21T08:35:00Z') / 1000)).size).toBe(0);
  });

  it('never replaces a file that holds a recording the new one lacks', async () => {
    const b = await bucket(), key = liveDayKey(SLUG, DAY);
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const good = b.files.get(key)!;
    // The run stopped before its record; since then an hour's pack and its recordings went.
    b.files.delete(done);
    for (const k of [...b.files.keys()]) { const at = Number(/(\d+)\.(json|bin)$/.exec(k)?.[1]); if (at >= START && at < START + 3600) b.files.delete(k); }
    expect(await makeDay(DAY, [SLUG], b.store, WRITE)).toMatchObject({ files: 0, failed: 1 });
    expect(b.files.get(key)).toBe(good);
  });

  it('adds what a pack lacks, and passes over a damaged pack where the recordings are there', async () => {
    const b = await bucket(), want = (await b.read(false)).rest, [h0, h1] = [livePackKey(SLUG, START), livePackKey(SLUG, START + 3600)];
    b.files.set(h0, packFrames(unpackFrames(b.files.get(h0)!).slice(0, -5)));
    b.files.set(h1, b.files.get(h1)!.slice(0, -5));
    expect(await makeDay(DAY, [SLUG], b.store, WRITE)).toMatchObject({ files: 1, failed: 0, added: 5, unpacked: 2 }); // hour 9 has no pack either
    expect(recordOf(b.files, DAY).files[SLUG].damagedPacks).toEqual([START + 3600]);
    expect((await b.read()).rest).toEqual(want);
  });

  it('makes no file when a pack and its recordings hold two versions of one moment', async () => {
    const b = await bucket(), [first, ...rest] = v2DayKeys(SLUG, DAY).filter(k => b.files.has(k));
    expect(rest.length).toBeGreaterThan(0);
    b.files.set(first, new Uint8Array(gzipSync('{"other":1}')));
    expect(await makeDay(DAY, [SLUG], b.store, WRITE)).toMatchObject({ files: 0, failed: 1 });
  });

  it('takes an hour with no pack at whatever pace it was recorded', async () => {
    const b = await bucket(), hour9 = START + 9 * 3600, key = liveSlotKey(SLUG, hour9 + 7);
    b.files.set(key, new Uint8Array(gzipSync('{"capturedAt":1}')));
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const got = await openDayFile(b.files.get(liveDayKey(SLUG, DAY))!, SLUG, DAY).hour(hour9);
    expect(got).toHaveLength([...b.files.keys()].filter(k => k.startsWith(`live/${SLUG}/`) && Number(/(\d+)\.json$/.exec(k)![1]) >= hour9 && Number(/(\d+)\.json$/.exec(k)![1]) < hour9 + 3600).length);
  });

  it('keeps a recording whose compression is broken as it is stored, and a reader counts it as unreadable from both', async () => {
    const b = await bucket(), key = v2DayKeys(SLUG, DAY).find(k => b.files.has(k))!, bad = b.files.get(key)!.slice(0, 40), h0 = livePackKey(SLUG, START);
    b.files.set(key, bad);
    b.files.set(h0, packFrames([bad, ...unpackFrames(b.files.get(h0)!).slice(1)]));
    const packs = await b.read(false);
    expect(packs.rest.failed).toBe(1);
    expect(await makeDay(DAY, [SLUG], b.store, WRITE)).toMatchObject({ files: 1, failed: 0 });
    expect((await b.read()).rest).toEqual(packs.rest);
  });

  it('refuses a file with any one byte of its header changed', async () => {
    const b = await bucket();
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const good = b.files.get(liveDayKey(SLUG, DAY))!, end = 24 + Buffer.from(good).readUInt32BE(4);
    for (let i = 0; i < end; i++) expect(() => openDayFile(good.map((x, j) => (j === i ? x ^ 1 : x)), SLUG, DAY), String(i)).toThrow();
  });

  describe('a day in slot files (from 2026-12-27)', () => {
    const day = '2026-12-27', hours = dayHours(day), now = Date.parse('2026-12-28T08:35:00Z') / 1000;
    const body = (at: number, slug = SLUG) => new Uint8Array(gzipSync(JSON.stringify({ capturedAt: at, slug })));

    it("reads an hour that failed to pack, a late recording's own file, and an agency with no pack all day, though the recorder's own lists leave them out", async () => {
      const files = new Map<string, Uint8Array>();
      for (let at = hours[4]; at < hours[4] + 600; at += PACE) files.set(slotFileKey(at), slotFile(at, new Map([[SLUG, body(at)], ['other', body(at, 'other')]]), []));
      files.set(slotFileKey(hours[5]), slotFile(hours[5], new Map(), [SLUG, 'other'])); // both late; only one came
      files.set(liveSlotKey(SLUG, hours[5]), body(hours[5]));
      files.set(livePackKey(SLUG, hours[3]), (await buildHourPack(SLUG, hours[3], PACE, async () => body(hours[3]))).pack);
      expect([...await daysToMake(memory(files), now)]).toEqual([[day, [SLUG]]]);
      expect(await makeDay(day, [SLUG], memory(files), WRITE)).toMatchObject({ files: 2, failed: 0, unpacked: 3 });
      const file = openDayFile(files.get(liveDayKey(SLUG, day))!, SLUG, day);
      expect([(await file.hour(hours[4])).length, (await file.hour(hours[5])).length]).toEqual([600 / PACE, 1]);
      expect(openDayFile(files.get(liveDayKey('other', day))!, 'other', day).snapshots).toBe(600 / PACE);
    });

    it('takes a recording in a file of its own when its slot file was never saved, for an agency with nothing else too', async () => {
      const files = new Map([[slotFileKey(hours[4]), slotFile(hours[4], new Map([[SLUG, body(hours[4])]]), [])], [liveSlotKey(SLUG, hours[4] + PACE), body(hours[4] + PACE)], [liveSlotKey('other', hours[7]), body(hours[7], 'other')]]);
      expect(await makeDay(day, [], memory(files), WRITE)).toMatchObject({ files: 2, failed: 0, snapshots: 3 });
      expect(await openDayFile(files.get(liveDayKey(SLUG, day))!, SLUG, day).hour(hours[4])).toHaveLength(2);
    });

    it('a damaged slot file fails only an agency whose pack has no copy of that slot', async () => {
      const files = new Map<string, Uint8Array>(), at = [hours[4], hours[4] + PACE];
      for (const t of at) files.set(slotFileKey(t), slotFile(t, new Map([[SLUG, body(t)], ['other', body(t, 'other')]]), []));
      files.set(livePackKey(SLUG, hours[4]), packFrames(at.map(t => body(t))));
      files.set(slotFileKey(at[1]), new Uint8Array(5));
      expect(await makeDay(day, [SLUG], memory(files), WRITE)).toMatchObject({ files: 1, failed: 1 });
      expect(openDayFile(files.get(liveDayKey(SLUG, day))!, SLUG, day).snapshots).toBe(2);
      expect(files.has(dayRecordKey(day, true))).toBe(false);
      // The unfinished day's record still says what the checked file holds, the damaged slot's recording from the pack included (CIV-7845).
      const { files: checked } = JSON.parse(new TextDecoder().decode(files.get(dayRecordKey(day, false)))) as DayRecord;
      expect(Object.keys(checked)).toEqual([SLUG]);
      expect(checked[SLUG]).toMatchObject({ first: at[0], minutes: snapshotsPerDay(at.map(t => liveSlotKey(SLUG, t)), []).get(day) });
    });

    it('is made though nothing in it was packed', async () => {
      const files = new Map([[slotFileKey(hours[4]), slotFile(hours[4], new Map([[SLUG, body(hours[4])]]), [])]]);
      expect([...await daysToMake(memory(files), now)]).toEqual([[day, []]]);
      expect(await makeDay(day, [], memory(files), WRITE)).toMatchObject({ files: 1, failed: 0, unpacked: 1 });
      expect((await daysToMake(memory(files), now)).size).toBe(0);
    });
  });

  it("names in the day's record an agency with recordings and no pack, which gets no file", async () => {
    const b = await bucket();
    b.files.set(liveSlotKey('other', START), new Uint8Array(1));
    expect(await makeDay(DAY, [SLUG], b.store, WRITE)).toMatchObject({ files: 1, failed: 0 });
    expect(recordOf(b.files, DAY).noFile).toEqual(['other']);
    expect(Object.keys(recordOf(b.files, DAY).files)).toEqual([SLUG]);
  });

  it('makes each finished day with packs that is not done, newest first, and not the day under way', async () => {
    const files = new Map(['2026-11-18', '2026-11-20', '2026-11-19', '2026-11-21'].map(d => [livePackKey(SLUG, dayHours(d)[3]), new Uint8Array(1)]));
    files.set(dayRecordKey('2026-11-19', true), new Uint8Array(1)).set(dayRecordKey('2026-11-18', false), new Uint8Array(1));
    expect([...await daysToMake(memory(files), Date.parse('2026-11-21T08:35:00Z') / 1000)]).toEqual([['2026-11-20', [SLUG]], ['2026-11-18', [SLUG]]]);
    expect([...(await daysToMake(memory(files), Date.parse('2026-11-21T00:10:00Z') / 1000)).keys()]).toEqual(['2026-11-18']);
  });

  it('counts the hours and whole days with no pack, from the first pack to the last finished day, and the days before any', async () => {
    const at = (d: string, hs: number[]) => hs.map(h => livePackKey(SLUG, dayHours(d)[h])), all = [...Array(24).keys()];
    // Packs begin at hour 20 on the 18th; the 19th has none; the 20th lacks two hours; the 21st is under way.
    const keys = [...at('2026-11-18', [20, 21, 22, 23]), ...at('2026-11-20', all.filter(h => h !== 4 && h !== 5)), ...at('2026-11-21', [0]), liveSlotKey(SLUG, dayHours('2026-11-17')[0]), 'live/days/2026-12-27.json'];
    expect(await packGaps(memory(new Map(keys.map(k => [k, new Uint8Array(1)]))), Date.parse('2026-11-21T08:35:00Z') / 1000)).toEqual({ hours: 26, days: 1, neverPacked: 1 });
  });

  it('is never under a delete rule, and its public workflow names no agency and writes only from main', () => {
    for (const p of LIVE_RAW_PREFIXES) for (const ours of [LIVE_DAY_PREFIX, DAY_RECORD_PREFIX]) expect(ours.startsWith(p)).toBe(false);
    const code = readFileSync('.github/workflows/live-day-files.yml', 'utf8').replace(/^\s*#.*$/gm, '');
    for (const s of RECORDER_SLUGS) expect(code, s).not.toMatch(new RegExp(`\\b${s}\\b`));
    expect(code).not.toContain('upload-artifact');
    expect(code.match(/github\.ref == 'refs\/heads\/main' && \(inputs\.scheduled \|\| inputs\.mode == 'write'\)/g)).toHaveLength(3);
  });
});

describe('old days compared with their packs and recordings (CIV-7845)', () => {
  const counts = (files: Map<string, Uint8Array>): DayCountStore => {
    const list = async (prefix: string, after = '') => [...files.keys()].filter(k => k.startsWith(prefix) && k > after).sort();
    return { listV1: list, listV2: list, getV2: async key => (files.has(key) ? new TextDecoder().decode(files.get(key)) : null) };
  };
  const minutesCompared = async (files: Map<string, Uint8Array>, record: DayRecord) => compareDayCounts([SLUG], new Map([[DAY, record]]), '2026-11-23', () => counts(files));

  it('a whole file gives every snapshot and every minute', async () => {
    const b = await bucket();
    await makeDay(DAY, [SLUG], b.store, WRITE);
    expect(await compareDayFile(SLUG, DAY, '', b.day)).toEqual({ same: recordOf(b.files, DAY).files[SLUG].snapshots, more: 0, lost: 0, reordered: false, notFromFile: false, unread: false });
    expect(await minutesCompared(b.files, recordOf(b.files, DAY))).toEqual({ same: 1, more: 0, fewer: 0, short: 0, noFile: 0 });
  });

  it('counts what a file lacks, and what only it has', async () => {
    const b = await bucket(), short = async (drop: number) => {
      const { file } = await makeDayFile(SLUG, DAY, async h => { const p = b.files.get(livePackKey(SLUG, h)); return p ? unpackFrames(p).slice(h === START ? drop : 0) : []; }, FAST);
      b.files.set(liveDayKey(SLUG, DAY), file);
    };
    await short(3);
    // Hour 9 has recordings and no pack, so this file lacks that whole hour too.
    const hour9 = [...b.files.keys()].filter(k => k.startsWith('live/') && keySec(k) >= START + 9 * 3600 && keySec(k) < START + 10 * 3600).length;
    expect(await compareDayFile(SLUG, DAY, '', b.day)).toMatchObject({ more: 0, lost: 3 + hour9 });
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const first = livePackKey(SLUG, START);
    b.files.set(first, packFrames(unpackFrames(b.files.get(first)!).slice(2)));
    expect(await compareDayFile(SLUG, DAY, '', b.day)).toMatchObject({ more: 2, lost: 0, notFromFile: false });
  });

  it('says when the packs were read and not the file, which would always agree', async () => {
    const b = await bucket();
    expect(await compareDayFile(SLUG, DAY, '', b.day)).toMatchObject({ lost: 0, notFromFile: true });
  });

  it("proves nothing when a pack can't be read, or nothing was there to compare with", async () => {
    const b = await bucket();
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const refused = { ...b.day, getPack: async (key: string) => { if (key === livePackKey(SLUG, START)) throw new Error('refused'); return b.store.get(key); } };
    expect(await compareDayFile(SLUG, DAY, '', refused)).toMatchObject({ lost: 0, unread: true });
    const gone = await compareDayFile(SLUG, DAY, '', { ...b.day, getPack: async () => null, listV2: async () => [] });
    expect(gone).toMatchObject({ same: 0, lost: 0 });
    const whole = { same: 5, more: 1, lost: 0, reordered: false, notFromFile: false, unread: false };
    expect([whole, { ...whole, same: 0 }, { ...whole, lost: 1 }, { ...whole, reordered: true }, { ...whole, notFromFile: true }, { ...whole, unread: true }].map(dayIsWhole)).toEqual([true, false, false, false, false, false]);
  });

  it('finds a day file that is gone or changed since it was checked, and one short of a recording in a minute that has another', async () => {
    const b = await bucket();
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const record = recordOf(b.files, DAY), records = new Map([[DAY, record]]), md5s = async () => new Map((await b.store.list(LIVE_DAY_PREFIX)).map(o => [o.key, o.md5]));
    expect(filesNotAsChecked(records, await md5s())).toBe(0);
    const key = liveDayKey(SLUG, DAY), bytes = Uint8Array.from(b.files.get(key)!);
    bytes[bytes.length - 9] ^= 1;
    b.files.set(key, bytes);
    expect(filesNotAsChecked(records, await md5s())).toBe(1);
    b.files.delete(key);
    expect(filesNotAsChecked(records, await md5s())).toBe(1);
    const entry = record.files[SLUG];
    expect(await minutesCompared(b.files, { ...record, files: { [SLUG]: { ...entry, snapshots: entry.snapshots - 1 } } })).toMatchObject({ same: 1, short: 1 });
  });

  it("counts a day whose record has fewer minutes, and one with recordings and no file", async () => {
    const b = await bucket();
    await makeDay(DAY, [SLUG], b.store, WRITE);
    const record = recordOf(b.files, DAY), entry = record.files[SLUG];
    expect(await minutesCompared(b.files, { ...record, files: { [SLUG]: { ...entry, minutes: entry.minutes! - 1 } } })).toMatchObject({ fewer: 1, same: 0 });
    expect(await minutesCompared(b.files, { ...record, files: {} })).toMatchObject({ noFile: 1, same: 0 });
  });

  it('takes the oldest day recorded from its first hour, and a part day only where there is no other', () => {
    const entry = (day: string, hour: number) => ({ bytes: 1, md5: '', snapshots: 1, minutes: 1, first: dayHours(day)[hour] });
    const record = (files: DayRecord['files']): DayRecord => ({ files, failed: 0, noFile: [] });
    const days = new Map([['2026-11-19', record({ a: entry('2026-11-19', 14) })], ['2026-11-20', record({ a: entry('2026-11-20', 0), b: entry('2026-11-20', 9) })], ['2026-11-21', record({ a: entry('2026-11-21', 0) })]]);
    expect(oldDayFileDays(days)).toEqual(new Map([['a', '2026-11-20'], ['b', '2026-11-20']]));
    expect(dayFilesToRead(days)).toEqual([['a', '2026-11-20'], ['a', '2026-11-21'], ['b', '2026-11-20']]);
  });
});
