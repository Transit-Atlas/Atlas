/**
 * CIV-6367 (Ryan, 2026-12-17, on Live's All days / Weekdays / Weekends against the map's Weekday / Saturday / Sunday:
 * "Then we need to unify that dont we"): Live's kinds of day are the map's own list (DAY_TYPES), never a copy, with
 * All days in front; Saturday and Sunday are read apart everywhere Live splits by day, and the link carries the map's word.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DAY_TYPES, dayTypeOfDate } from '../../../../shared/rules/days';
import { LIVE_DAYS, LIVE_WEEK_DAY_KEY, adherenceForDay, type AdherenceDays } from '../../../../shared/liveDashboard';
import { LIVE_ROUTE_URL, MAP_URL } from '../../../../shared/urlSchema';
import { DAYS } from '../components/sections/figures';

const ROOT = join(import.meta.dirname, '../../../..');
const filesUnder = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap(name => {
  const rel = join(dir, name);
  return statSync(join(ROOT, rel)).isDirectory() ? (name === '__tests__' ? [] : filesUnder(rel)) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [rel] : [];
});

describe("Live's days are the map's list (CIV-6367)", () => {
  it('reads its kinds of day from DAY_TYPES, All days first', () => {
    expect(LIVE_DAYS).toEqual(['all', ...DAY_TYPES]);
    expect(DAYS.map(([k]) => k)).toEqual(LIVE_DAYS);
    // The labels are the map's own words.
    expect(DAYS.slice(1).map(([, label]) => label)).toEqual([...DAY_TYPES]);
    expect(Object.keys(LIVE_WEEK_DAY_KEY)).toEqual([...DAY_TYPES]);
  });

  it('writes and reads the same day word as the map', () => {
    expect(LIVE_ROUTE_URL.day.key).toBe(MAP_URL.day.key);
    for (const d of DAY_TYPES) expect(LIVE_ROUTE_URL.day.parse(d)).toBe(MAP_URL.day.parse(d));
  });

  it('splits Saturday from Sunday, and reads a file from before through its per-date counts', () => {
    expect(['2026-10-09', '2026-10-10', '2026-10-11'].map(dayTypeOfDate)).toEqual(['Weekday', 'Saturday', 'Sunday']);
    const c = (n: number, late: number) => ({ n, early: 0, onTime: n - late, late, earlyShare: 0, onTimeShare: (n - late) / n, lateShare: late / n, notLateShare: 1 - late / n });
    const all = { overall: c(300, 60), byHour: [{ hour: 8, ...c(300, 60) }], byDate: [{ date: '2026-10-09', ...c(100, 10) }, { date: '2026-10-10', ...c(100, 20) }, { date: '2026-10-11', ...c(100, 30) }], byDirection: { '0': c(300, 60) } };
    const old = { all, weekday: all } as AdherenceDays;
    const sat = adherenceForDay(old, 'Saturday');
    expect(sat.byDate.map(d => d.date)).toEqual(['2026-10-10']);
    expect(sat.overall).toMatchObject({ n: 100, late: 20, lateShare: 0.2 });
    // Hours and directions were kept only as totals: left empty, never the all-days ones.
    expect(sat.byHour).toEqual([]);
    expect(sat.byDirection).toEqual({});
    expect(adherenceForDay({ ...old, sunday: all }, 'Sunday')).toBe(all);
  });

  it('no Live surface keeps a weekend kind of day', () => {
    const files = [...filesUnder('src/apps/live'), 'shared/liveDashboard.ts', 'shared/liveReliability.ts', 'shared/urlSchema.ts', 'mcp/liveTools.ts', 'scripts/live/segment-delay/v3-core.ts', 'scripts/live/segment-delay/v3-weeks.ts'];
    const hits = files.filter(f => /['"]weekend['"]|\bisWeekendDate\b|['"]Weekends['"]/.test(readFileSync(join(ROOT, f), 'utf8').replace(/raw === 'weekend'/g, '')));
    expect(hits).toEqual([]);
  });
});
