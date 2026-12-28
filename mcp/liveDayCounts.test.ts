import { describe, expect, it } from 'vitest';
import { agencyDayCounts, daysToSave, usableSavedDays, type DayCountStore, type SavedDays } from './liveDayCounts';
import { liveCoverage } from '../shared/liveCoverage';
import { snapshotsPerDay } from '../shared/liveArchiveDay';
import { dayRecordKey, type DayRecord } from '../shared/liveDayRecord';
import { dayListKey } from '../shared/liveSlotFiles';
import { daysAfter } from '../shared/routeMetrics';
import { LIVE_RAW_KEPT_DAYS } from '../shared/rules/live';

// CIV-6370: a finished day's count is kept, so a run lists only the days after the last one kept. Slot files start 2026-12-27.
const TODAY = '2026-12-30', SLUG = 'burlington';
const at = (day: string, minute: number) => Date.parse(`${day}T00:00:00Z`) / 1000 + minute * 60;
const minutes = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);
const v2Key = (day: string, m: number) => `live/${SLUG}/${day}/${at(day, m)}.json`;
const v1Key = (day: string, m: number) => `positions/${SLUG}/${day}/${at(day, m)}.json`;

// The old recorder first, a day both kinds cover, own files to December 26, then slot files with the days' lists.
const own = [...minutes(600, 700).map(m => v2Key('2026-12-21', m)), ...['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-26'].flatMap(d => minutes(d === '2026-12-23' ? 200 : 1400).map(m => v2Key(d, m)))];
const old = [...minutes(1300).map(m => v1Key('2026-12-20', m)), ...minutes(900).map(m => v1Key('2026-12-21', m))];
const texts: Record<string, string> = Object.fromEntries(([['2026-12-27', 1400], ['2026-12-28', 1390], ['2026-12-29', 1380], ['2026-12-30', 300]] as const)
  .map(([d, n]) => [dayListKey(d), JSON.stringify({ [SLUG]: minutes(n).map(m => [at(d, m), 10]) })]));

function archive(v2s = own, v1s = old) {
  const listed: string[] = [];
  const list = (keys: string[]) => async (prefix: string, startAfter = '') => {
    const found = keys.filter(k => k.startsWith(prefix) && k > startAfter).sort();
    for (let i = 0; i <= Math.floor(Math.max(0, found.length - 1) / 1000); i++) listed.push(prefix);
    return found;
  };
  const store: DayCountStore = { listV1: list(v1s), listV2: list(v2s), getV2: async key => texts[key] ?? null };
  return { store, listed };
}
const counts = (saved: SavedDays | null, a = archive(), today = TODAY) => agencyDayCounts({ slug: SLUG, onRecorder: true, today, saved, store: a.store });
const inOrder = (m: ReadonlyMap<string, number>) => [...m].sort(([a], [b]) => (a < b ? -1 : 1));

describe('the days an agency has recordings for (CIV-6370)', () => {
  it('lists everything when nothing is saved, and counts each day', async () => {
    const a = archive(), all = await counts(null, a);
    expect(inOrder(all)).toEqual([['2026-12-20', 1300], ['2026-12-21', 1300], ['2026-12-22', 1400], ['2026-12-23', 200], ['2026-12-24', 1400], ['2026-12-26', 1400],
      ['2026-12-27', 1400], ['2026-12-28', 1390], ['2026-12-29', 1380], ['2026-12-30', 300]]);
    expect(a.listed).toHaveLength(9);
  });

  it('gives the same days and the same coverage from the saved counts, with two listings and the records\' own', async () => {
    const all = await counts(null), a = archive();
    const next = await counts(daysToSave(all, TODAY), a);
    expect(inOrder(next)).toEqual(inOrder(all));
    expect(liveCoverage(SLUG, next, TODAY)).toEqual(liveCoverage(SLUG, all, TODAY));
    expect(a.listed).toEqual([`live/${SLUG}/`, 'day-files-checked/', `positions/${SLUG}/`]);
  });

  it('catches up from any earlier run, days in files of their own included', async () => {
    const all = await counts(null);
    for (const ranOn of ['2026-12-23', '2026-12-25', '2026-12-27', '2026-12-29']) {
      const a = archive(), saved = daysToSave(all, ranOn);
      expect(Object.keys(saved).length).toBeGreaterThan(0);
      expect(inOrder(await counts(saved, a))).toEqual(inOrder(all));
    }
  });

  it('counts a late answer kept in a file of its own that the day\'s list has not got, as a full listing does', async () => {
    const late = [...own, v2Key('2026-12-28', 1395), v2Key('2026-12-30', 301)];
    const all = await counts(null, archive(late));
    expect([all.get('2026-12-28'), all.get('2026-12-30')]).toEqual([1391, 301]);
    for (const ranOn of ['2026-12-28', '2026-12-29']) expect(inOrder(await counts(daysToSave(all, ranOn), archive(late)))).toEqual(inOrder(all));
  });

  // CIV-7845: each day's record, as live-day-files writes it from the same recordings.
  const recorded = (days: Record<string, number[]>): Record<string, string> => Object.fromEntries(Object.entries(days).map(([d, ms]) =>
    [dayRecordKey(d, true), JSON.stringify({ files: { [SLUG]: { bytes: 1, md5: '', snapshots: ms.length, minutes: ms.length, first: at(d, ms[0]) } }, failed: 0, noFile: [] } satisfies DayRecord)]));
  const records = recorded({ '2026-12-21': minutes(600, 700), '2026-12-22': minutes(1400), '2026-12-23': minutes(200), '2026-12-24': minutes(1400), '2026-12-26': minutes(1400) });
  const withRecords = (v2s: string[], more = records) => {
    const a = archive([...v2s, ...Object.keys(more)]), read: string[] = [];
    return { listed: a.listed, read, store: { ...a.store, getV2: async (key: string) => { if (key in more) read.push(key); return more[key] ?? a.store.getV2(key); } } };
  };

  it('gives the same counts from the days\' records as from the recordings, before and after those are deleted (CIV-7845)', async () => {
    const all = await counts(null);
    expect(inOrder(await counts(null, withRecords(own)))).toEqual(inOrder(all));
    expect(inOrder(await counts(null, withRecords([])))).toEqual(inOrder(all)); // the old recorder's part of December 21 included
    expect(inOrder(await counts(null, withRecords(own.filter(k => k.includes('2026-12-24')))))).toEqual(inOrder(all));
    expect(inOrder(await counts(null, archive([])))).not.toEqual(inOrder(all)); // without records they would be missing
  });

  it('still counts a recording that came after the day\'s file was made, and a day whose record has no minutes as it is listed', async () => {
    expect((await counts(null, withRecords([...own, v2Key('2026-12-23', 900)]))).get('2026-12-23')).toBe(201);
    const none = { [dayRecordKey('2026-12-22', true)]: JSON.stringify({ files: { [SLUG]: { bytes: 1, md5: '', snapshots: 9 } }, failed: 0, noFile: [] } satisfies DayRecord) };
    expect(inOrder(await counts(null, withRecords(own, none)))).toEqual(inOrder(await counts(null)));
  });

  it('counts from the record of a day another agency failed on, until the finished one is there', async () => {
    const all = await counts(null), { [dayRecordKey('2026-12-24', true)]: day24, ...rest } = records;
    expect(inOrder(await counts(null, withRecords([], { ...rest, [dayRecordKey('2026-12-24', false)]: day24 })))).toEqual(inOrder(all));
    const both = withRecords([], { ...records, [dayRecordKey('2026-12-24', false)]: 'not read' });
    expect(inOrder(await counts(null, both))).toEqual(inOrder(all));
  });

  it('a record that can\'t be read fails that agency\'s count, never a short one, and not the next agency\'s', async () => {
    const a = withRecords([]), dayRecords = { list: null, days: new Map() };
    let broken = true;
    const store = { ...a.store, getV2: async (key: string) => { if (broken && key in records) throw new Error('500'); return a.store.getV2(key); } };
    const count = () => agencyDayCounts({ slug: SLUG, onRecorder: true, today: TODAY, saved: null, store, dayRecords });
    await expect(count()).rejects.toThrow('500');
    broken = false;
    expect(inOrder(await count())).toEqual(inOrder(await counts(null)));
  });

  it('reads each day\'s record once for every agency together, and only those after the last saved day', async () => {
    const a = withRecords(own), dayRecords = { list: null, days: new Map() };
    for (const slug of [SLUG, 'hamilton', SLUG]) await agencyDayCounts({ slug, onRecorder: true, today: TODAY, saved: { '2026-12-23': 200 }, store: a.store, dayRecords });
    expect(a.read).toEqual([dayRecordKey('2026-12-24', true), dayRecordKey('2026-12-26', true)]);
    expect(a.listed.filter(p => p.startsWith('day-files'))).toHaveLength(1);
  });

  it('keeps neither of the two latest days, which can still gain a file', async () => {
    expect(Object.keys(daysToSave(await counts(null), TODAY)).at(-1)).toBe('2026-12-28');
  });

  it('an agency not on the recorder lists only its files after the last saved day', async () => {
    const a = archive([], old);
    const got = await agencyDayCounts({ slug: SLUG, onRecorder: false, today: TODAY, saved: { '2026-12-20': 1300 }, store: a.store });
    expect(got).toEqual(new Map([['2026-12-20', 1300], ['2026-12-21', 900]]));
    expect(a.listed).toHaveLength(1);
  });

  it('a store that fails still fails the count, never a short one', async () => {
    const a = archive();
    await expect(counts({ '2026-12-20': 1300 }, { ...a, store: { ...a.store, getV2: async () => { throw new Error('500'); } } })).rejects.toThrow('500');
  });
});

describe('which saved counts are used', () => {
  const saved = { '2026-12-20': 1300, '2026-12-28': 1390 };
  it('takes good ones, and lists everything for anything else', () => {
    expect(usableSavedDays({ savedDays: saved }, TODAY)).toEqual(saved);
    for (const bad of [null, {}, { savedDays: null }, { savedDays: [] }, { savedDays: {} }, { savedDays: { x: 1 } }, { savedDays: { ...saved, '2026-12-21': 0 } }, { savedDays: { ...saved, '2026-12-21': '9' } }, { savedDays: { '2026-12-29': 5 } }, 'text'])
      expect(usableSavedDays(bad, TODAY)).toBeNull();
  });
  it('once old recordings are deleted, drops the days the rule has reached', () => {
    const edge = daysAfter(TODAY, -LIVE_RAW_KEPT_DAYS), kept = daysAfter(edge, 1);
    const all = { [daysAfter(edge, -1)]: 1440, [edge]: 1440, [kept]: 1440, ...saved };
    expect(usableSavedDays({ savedDays: all }, TODAY, true)).toEqual({ [kept]: 1440, ...saved });
    expect(usableSavedDays({ savedDays: all }, TODAY, false)).toEqual(all);
    expect(usableSavedDays({ savedDays: { [edge]: 1440 } }, TODAY, true)).toBeNull();
  });
});

it('the days counted from keys are still what snapshotsPerDay gives', async () => {
  const v1Only = await agencyDayCounts({ slug: SLUG, onRecorder: false, today: TODAY, saved: null, store: archive().store });
  expect(v1Only).toEqual(snapshotsPerDay([], old));
});
