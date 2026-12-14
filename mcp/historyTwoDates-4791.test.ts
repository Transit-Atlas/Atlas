import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { routeHistory } from './atlasData/history';
import { useStore } from './atlasData/state';
import { changeOf, parseAskedDate } from './atlasData/historyDates';
import type { AtlasStore } from '../shared/mcpStore';

// CIV-4791 (Ryan, 2026-12-09: "between x and x how much did frequency on x route change"): route_history takes two dates.
const snap = (label: string, year: number, refDate: string | null, by: Record<string, number>) => ({
  label, year, weekdayHeadwayMin: null, headwayByPeriod: by, ...(refDate ? { v2: { refDate, key: '29', rep: { p: by } } } : {}),
});
const route = {
  routeShortName: '29', routeName: 'Dufferin',
  snapshots: [
    snap('Oct 2019', 2019, '20191016', { amPeak: 8, midday: 7, pmPeak: 8, evening: 8, lateNight: 8 }),
    snap('Oct 2021', 2021, '20211020', { amPeak: 8, midday: 8, pmPeak: 8, evening: 8, lateNight: 10 }),
    snap('Oct 2023', 2023, null, { evening: 12 }),
  ],
};
// Older (v1) schedules kept only when the route changed: Brampton 1 has Oct 2016, Oct 2017 (evening only) and Nov 2020 (evening only), nothing for 2019.
const v1 = (label: string, year: number, by: Record<string, number | null>) => ({ label, year, weekdayHeadwayMin: null, headwayByPeriod: by });
const brampton = { routeShortName: '1', routeName: 'Queen', snapshots: [
  v1('Oct 2016', 2016, { amPeak: 20, midday: 30, pmPeak: 20, evening: 20, lateNight: 30 }), v1('Oct 2017', 2017, { evening: 18 }), v1('Nov 2020', 2020, { evening: 21 }),
] };
// TTC 29 as stored: 2019 one number (8), now a range (first number the main stretch 8, second the slowest wait 16).
const ttc29 = { routeShortName: '29', routeName: 'Dufferin', snapshots: [
  { ...snap('Oct 2019', 2019, '20191023', { amPeak: 8 }) },
  { ...snap('Nov 2026', 2026, '20261104', { amPeak: 16 }), trunkHeadwayByPeriod: { amPeak: 8 } },
] };
const store = { historyIndex: async (s: string) => s === 'brampton' ? [['1', 'Queen']] : s === 'ttc29' ? [['29', 'Dufferin']] : s === 'ttc' ? [['29', 'Dufferin']] : null, historyRoute: async (slug: string) => slug === 'brampton' ? brampton : slug === 'ttc29' ? ttc29 : route } as unknown as AtlasStore;
const ttc = { slug: 'ttc', name: 'TTC' } as never;

describe('route_history from_date and to_date (CIV-4791)', () => {
  useStore(store);

  it('reads years, months, dates and "now"', () => {
    expect(parseAskedDate(2019)).toEqual({ kind: 'year', year: 2019 });
    expect(parseAskedDate('fall 2019')).toEqual({ kind: 'year', year: 2019 });
    expect(parseAskedDate('Sep 2016')).toEqual({ kind: 'month', year: 2016, month: 9 });
    expect(parseAskedDate('2019-10-21')).toEqual({ kind: 'day', ymd: '2019-10-21' });
    expect(parseAskedDate(undefined)).toEqual({ kind: 'now' });
    expect(parseAskedDate('last spring')).toBeNull();
  });

  it('names each schedule by its exact date, with the change per part of the day', async () => {
    const h = await routeHistory(ttc, '29', 'Weekday', { from_date: 2019, to_date: 2021 }) as { comparison: ReturnType<typeof Object> & Record<string, any> };
    const c = h.comparison;
    expect(c.from).toMatchObject({ schedule: 'Oct 2019', scheduleDate: '2019-10-16', match: 'in the year asked' });
    expect(c.to).toMatchObject({ scheduleDate: '2021-10-20' });
    const midday = c.byPartOfDay.find((r: any) => r.partOfDay === 'Midday');
    expect(midday).toMatchObject({ from: 'every 7 min', to: 'every 8 min', changeMinutes: 1, direction: 'less often' });
    expect(c.byPartOfDay.find((r: any) => r.partOfDay === 'AM peak')).toMatchObject({ changeMinutes: 0, direction: 'same' });
  });

  it('says when the date is not the one asked and when a schedule is partial', async () => {
    const h = await routeHistory(ttc, '29', 'Weekday', { from_date: '2019-10-21', to_date: 2022 }) as any;
    expect(h.comparison.from.match).toBe('nearest Atlas has');
    expect(h.comparison.from.says).toContain('no schedule for exactly that');
    expect(h.comparison.to.schedule).toBe('Oct 2021');
    expect(h.comparison.to.match).toBe('nearest Atlas has');
    const part = await routeHistory(ttc, '29', 'Weekday', { from_date: 2019, to_date: 2023 }) as any;
    expect(part.comparison.to.partial).toContain('no figure for AM peak');
    expect(part.comparison.to.scheduleDate).toContain('2023-10 (Atlas holds the month only');
    expect(part.comparison.byPartOfDay.find((r: any) => r.partOfDay === 'AM peak')).toMatchObject({ to: null, direction: 'no comparison', changeMinutes: null });
  });

  it('labels more often, less often, same, and service added or ended', () => {
    const c = (minutes: number | null, none = false) => ({ text: '', minutes, none, doubtful: false });
    expect(changeOf(c(10), c(6))).toMatchObject({ changeMinutes: -4, direction: 'more often' });
    expect(changeOf(c(6), c(10))).toMatchObject({ changeMinutes: 4, direction: 'less often' });
    expect(changeOf(c(6), c(6)).direction).toBe('same');
    expect(changeOf(c(null, true), c(6)).direction).toBe('service added');
    expect(changeOf(c(6), c(null, true)).direction).toBe('service ended');
  });

  it('carries a year with no schedule kept, naming where each figure comes from (Brampton 1, 2019)', async () => {
    const h = await routeHistory({ slug: 'brampton', name: 'Brampton Transit' } as never, '1', 'Weekday', { from_date: 2019 }) as any;
    expect(h.comparison.from.match).toBe('carried from earlier schedules');
    expect(h.comparison.from.says).toContain('no schedule kept for 2019');
    const rows = h.comparison.byPartOfDay;
    expect(rows.find((r: any) => r.partOfDay === 'Evening')).toMatchObject({ from: 'every 18 min', fromCarriedFrom: 'Oct 2017' });
    expect(rows.find((r: any) => r.partOfDay === 'AM peak')).toMatchObject({ from: 'every 20 min', fromCarriedFrom: 'Oct 2016' });
  });

  it('says plainly when only one side stores a main stretch (TTC 29: every 8 in 2019, every 8–16 now)', async () => {
    const h = await routeHistory({ slug: 'ttc29', name: 'TTC' } as never, '29', 'Weekday', { from_date: 2019, to_date: 'now' }) as any;
    const am = h.comparison.byPartOfDay.find((r: any) => r.partOfDay === 'AM peak');
    expect(am).toMatchObject({ from: 'every 8 min', to: 'every 8–16 min', changeMinutes: null, direction: 'not comparable', mainStretchMinutes: { from: 8, to: 8 } });
    expect(am.change).toContain('main stretch every 8 min in both');
    expect(am.measuresDiffer).toContain('may have run every 16 min too');
  });

  it('without dates the answer is the schedules alone', async () => {
    expect(await routeHistory(ttc, '29', 'Weekday')).not.toHaveProperty('comparison');
  });

  it('an agency with no History says so plainly and points to route_frequency', async () => {
    expect(await routeHistory({ slug: 'oc', name: 'OC Transpo' } as never, '6', 'Weekday', { from_date: 2019 })).toBeNull();
    expect(MCP_ANSWER_NOTES.noHistoryAgency('OC Transpo')).toContain('Atlas has no History for OC Transpo');
    expect(MCP_ANSWER_NOTES.noHistoryAgency('OC Transpo')).toContain('route_frequency');
    expect((readFileSync('mcp/tools.ts', 'utf8') + readFileSync('mcp/routeSpanTools.ts', 'utf8'))).toContain("useInstead: { tool: 'route_frequency'");
  });

  it('explains the ranges in its own note', () => {
    expect(MCP_ANSWER_NOTES.historyRange).toContain('every 8–16 min');
    expect((readFileSync('mcp/tools.ts', 'utf8') + readFileSync('mcp/routeSpanTools.ts', 'utf8'))).toContain('historyRange: MCP_ANSWER_NOTES.historyRange');
  });
});
