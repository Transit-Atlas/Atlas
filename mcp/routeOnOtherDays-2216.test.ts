import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { holidayWeekOf } from './atlasData/holidayWeek';
import type { AtlasStore } from '../shared/mcpStore';

// Transit-Atlas/Atlas-Internal#2216 (CIV-7084): Galveston's Downtown runs on Fridays too, but Christmas Day was the Friday of the week read, so
// it had no weekday row, and the answer "It runs on Saturday and Sunday" denied it.
const galveston = { slug: 'galveston', name: 'Island Transit (Galveston)', region: 'Texas' };
const byDay: Record<string, string[]> = { Weekday: ['1'], Saturday: ['Downtown'], Sunday: ['Downtown'] };
const storeOn = (referenceDate: string) => ({
  catalog: async () => [galveston], available: async () => new Set(['galveston']), meta: async () => new Map(),
  summaries: async (_slug: string, day: string) => byDay[day].map(n => ({ key: n, name: n, shortName: n, longName: null, mode: 'Bus', routeIds: [n] })),
  timetableIndex: async () => ({ referenceDate }),
}) as unknown as AtlasStore;
const note = (route: string, day: 'Weekday' | 'Saturday') => data.routeNotFoundNote(galveston as never, route, day, '2027-12-31');

describe('a route Atlas has only on other days (#2216)', () => {
  it('in a holiday week, says what Atlas has and why a route can be missing, never that it runs only then', async () => {
    data.useStore(storeOn('20261223'));
    expect(await note('Downtown', 'Weekday')).toBe('Atlas has no weekday figures for a route matching "Downtown" at Island Transit (Galveston); it has Saturday and Sunday figures: call again with one of those days. The week it reads (Dec 21–27) has a public holiday, so a route that runs on only one weekday can be missing. Never say it doesn\'t run on weekdays.');
    expect(await note('305', 'Weekday')).toMatch(/on any day\..* The week Atlas reads \(Dec 21–27\) has a public holiday, so a route that runs on only one weekday may be missing\.$/);
  });

  it('gives no holiday for a missing Saturday, or in an ordinary week', async () => {
    data.useStore(storeOn('20261223'));
    expect(await note('1', 'Saturday')).not.toMatch(/holiday/);
    data.useStore(storeOn('20261209'));
    expect(await note('Downtown', 'Weekday')).not.toMatch(/holiday/);
    expect(await note('305', 'Weekday')).not.toMatch(/holiday/);
  });

  it('says nothing of a US-only holiday for a Canadian agency', async () => {
    data.useStore({ ...storeOn('20261125'), catalog: async () => [{ ...galveston, region: 'Ontario' }] } as never);
    const canadian = { ...galveston, region: 'Ontario' } as never;
    expect(await data.routeNotFoundNote(canadian, 'Downtown', 'Weekday', '2027-12-31')).not.toMatch(/holiday/);
    expect(await data.routeNotFoundNote(canadian, '305', 'Weekday', '2027-12-31')).not.toMatch(/holiday/);
  });

  it('reads the holiday by the agency\'s own region', () => {
    expect(holidayWeekOf('20261014', 'Ontario')).toBe('Oct 12–18');
    expect(holidayWeekOf('20261209', 'Ontario')).toBeNull();
    // US Thanksgiving is an ordinary Thursday in Canada.
    expect(holidayWeekOf('20261125', 'Texas')).toBe('Nov 23–29');
    expect(holidayWeekOf('20261125', 'Ontario')).toBeNull();
    expect(holidayWeekOf('20261227', 'Texas')).toBe('Dec 21–27');
  });
});
