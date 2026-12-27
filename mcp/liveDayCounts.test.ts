import { describe, expect, it } from 'vitest';
import { agencyDayCounts, daysToSave, usableSavedDays, type DayCountStore, type SavedDays } from './liveDayCounts';
import { liveCoverage } from '../shared/liveCoverage';
import { snapshotsPerDay } from '../shared/liveArchiveDay';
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
    expect(a.listed).toHaveLength(8);
  });

  it('gives the same days and the same coverage from the saved counts, with two listings', async () => {
    const all = await counts(null), a = archive();
    const next = await counts(daysToSave(all, TODAY), a);
    expect(inOrder(next)).toEqual(inOrder(all));
    expect(liveCoverage(SLUG, next, TODAY)).toEqual(liveCoverage(SLUG, all, TODAY));
    expect(a.listed).toEqual([`live/${SLUG}/`, `positions/${SLUG}/`]);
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
