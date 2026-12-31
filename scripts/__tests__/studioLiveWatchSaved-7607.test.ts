import { describe, expect, it } from 'vitest';
import { healthRows, listedDays, savedMinutes, serviceDayMinutes, thinRecorderDays, watchFolders, withSavedMinutes } from '../studioLiveWatch';
import { wholeInSlotFiles } from '../../shared/liveSlotFiles';
import { daysAfter } from '../../shared/routeMetrics';

const TZ = 'America/Toronto', LAST = '2026-12-30', SLUG = 'ttc';
const needsListing = (d: string) => !wholeInSlotFiles(d);
/** One recording a minute from Dec 10 to Dec 31 09:00 UTC, but for a gap on Dec 20 and nothing at all on Dec 22's service day. */
const recorded = (() => {
  const keys: string[] = [], at = (s: string) => Date.parse(s) / 1000;
  for (let t = at('2026-12-10T09:00:00Z'); t < at('2026-12-31T09:00:00Z'); t += 60) {
    if (t >= at('2026-12-20T15:00:00Z') && t < at('2026-12-20T20:00:00Z')) continue;
    if (t >= at('2026-12-22T09:00:00Z') && t < at('2026-12-23T09:00:00Z')) continue;
    keys.push(`v2/${SLUG}/${new Date(t * 1000).toISOString().slice(0, 10)}/${t}.json`);
  }
  return keys;
})();
const inFolders = (folders: readonly string[]) => recorded.filter(k => folders.includes(k.split('/')[2]));
const minutesFrom = (folders: readonly string[], lastDay = LAST) => serviceDayMinutes(inFolders(folders), TZ, 4, lastDay);
const fresh = minutesFrom(watchFolders(LAST));
/** What the run of the day before saved. */
const yesterday = daysAfter(LAST, -1);
const file = JSON.parse(JSON.stringify({ slug: SLUG, rows: healthRows(minutesFrom(watchFolders(yesterday), yesterday), new Map(), yesterday) }));
const old = listedDays(LAST, needsListing);

describe('CIV-7607: the daily watch reads the minutes it saved instead of listing old days again', () => {
  it('lists nothing when the day before saved every old day, and gives the same minutes and verdict', () => {
    const saved = savedMinutes(file, SLUG, old);
    expect([...saved.keys()]).toEqual(old);
    const folders = watchFolders(LAST, saved);
    expect(folders.filter(needsListing)).toEqual([]);
    const got = withSavedMinutes(minutesFrom(folders), saved);
    const byDate = (m: Map<string, number>) => [...m].sort();
    expect(byDate(got)).toEqual(byDate(fresh));
    expect(got.has('2026-12-22')).toBe(false);
    expect(got.get('2026-12-20')).toBe(1440 - 300);
    const quiet = (m: Map<string, number>) => thinRecorderDays(new Map([[SLUG, new Map([...m].filter(([d]) => d !== LAST))]]), () => LAST);
    expect(quiet(got)).toEqual([SLUG]);
    expect(quiet(got)).toEqual(quiet(fresh));
    expect(thinRecorderDays(new Map([[SLUG, got]]), () => LAST)).toEqual(thinRecorderDays(new Map([[SLUG, fresh]]), () => LAST));
  });

  it('lists only the folders of a day with no saved row, and gives the same minutes', () => {
    const without = { ...file, rows: file.rows.filter((r: { date: string }) => r.date !== '2026-12-19') };
    const saved = savedMinutes(without, SLUG, old), folders = watchFolders(LAST, saved);
    expect(folders.filter(needsListing)).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
    expect([...withSavedMinutes(minutesFrom(folders), saved)].sort()).toEqual([...fresh].sort());
  });

  it('lists every day as before when the file is missing, damaged or another feed\'s', () => {
    for (const f of [null, 'x', [], {}, { slug: SLUG }, { slug: SLUG, rows: 'x' }, { ...file, slug: 'other' }, { slug: SLUG, rows: [null, {}, { date: old[0] }, { date: old[0], minutes: '900' }, { date: old[0], minutes: -1 }, { date: old[0], minutes: 1501 }, { date: old[0], minutes: null }] }]) {
      const saved = savedMinutes(f, SLUG, old);
      expect(saved.size).toBe(0);
      expect(watchFolders(LAST, saved)).toEqual(watchFolders(LAST));
    }
  });

  it('never takes the last day from the file, and needs no file once every day is in slot files', () => {
    expect(old).not.toContain(LAST);
    expect(listedDays('2026-12-20', needsListing)).not.toContain('2026-12-20');
    expect(listedDays('2027-01-10', needsListing)).toEqual(['2026-12-27']);
    expect(listedDays('2027-01-11', needsListing)).toEqual([]);
  });
});
