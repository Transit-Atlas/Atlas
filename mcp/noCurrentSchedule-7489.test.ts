import { beforeEach, describe, expect, it } from 'vitest';
import { routeHistory } from './atlasData/history';
import { useStore } from './atlasData/state';
import type { AtlasStore } from '../shared/mcpStore';

// CIV-7489: Winnipeg 72 is on no day of today's schedule; History last holds it for Sep 2019. "Now" was answered with that schedule.
const snap = (label: string, year: number, by: Record<string, number>) => ({ label, year, weekdayHeadwayMin: null, headwayByPeriod: by, v2: { refDate: `${year}0911`, key: '72', rep: { p: by } } });
const history: Record<string, unknown> = { routeShortName: '72', routeName: 'Pembina - Richmond', snapshots: [snap('Sep 2016', 2016, { amPeak: 30 }), snap('Sep 2019', 2019, { amPeak: 15 })] };
const file = (names: Array<[string, string, string]>) => names.map(([key, shortName, longName]) => ({ key, shortName, longName, name: shortName, mode: 'bus', routeIds: [key], figures: {} }));
const agency = { slug: 'winnipeg', name: 'Winnipeg Transit', region: 'CA-MB', timezone: 'America/Winnipeg', lastRefreshedAt: '2026-12-21T09:00:00Z' } as never;

let days: Record<string, Array<[string, string, string]>>;
let referenceDate: string;
let stopped: unknown[];
let broken: boolean;
beforeEach(() => { days = { Weekday: [['1', '60', 'Pembina']], Saturday: [], Sunday: [] }; referenceDate = '20261118'; stopped = []; broken = false; useStore(store); });
const store = {
  historyIndex: async () => [['72', 'Pembina - Richmond']], historyRoute: async () => history,
  summaries: async (_: string, day: string) => { if (broken) throw new Error('no file'); return file(days[day] ?? []); },
  timetableIndex: async () => ({ referenceDate }), stoppedRoutes: async () => stopped, catalog: async () => [agency],
} as unknown as AtlasStore;
const ask = async (dates = { from_date: 2016, to_date: 'now' } as object) => await routeHistory(agency, '72', 'Weekday', dates) as any;
const SAYS = 'Atlas has no current schedule for this route. The last one it has is from September 2019.';

describe('a route with no current schedule (CIV-7489)', () => {
  it('says so, and gives the change up to its last schedule, never to now', async () => {
    const h = await ask();
    expect(h.noCurrentSchedule).toBe(`${SAYS} Say this first. Give any change up to that date, never to now, and don't say the route has ended.`);
    expect(h.comparison.to).toMatchObject({ says: SAYS, schedule: 'Sep 2019', scheduleDate: '2019-09-11', match: 'nearest Atlas has' });
    expect(h.comparison.byPartOfDay[0]).toMatchObject({ from: 'every 30 min', to: 'every 15 min' });
  });
  it('says so with no dates asked too', async () => { expect((await ask({})).noCurrentSchedule).toContain(SAYS); });
  it('adds that a route can be missing where the week read has a public holiday', async () => {
    referenceDate = '20261223';
    expect((await ask()).noCurrentSchedule).toContain('has a public holiday, so a route that runs on only one weekday may be missing. Say this first.');
  });

  const never = async () => { const h = await ask(); expect(h.comparison.to.schedule).toBe('Sep 2019'); expect(h.noCurrentSchedule).toBeUndefined(); expect(h.comparison.to.says).not.toContain('no current schedule'); };
  it('never says it of a route that runs on a weekend', async () => { days.Sunday = [['9', '72', 'Pembina']]; await never(); });
  it('never says it of a route today writes another way', async () => {
    for (const written of ['072', 'Route 72', '7-2']) { days.Weekday = [['9', written, 'Pembina']]; useStore(store); await never(); }
  });
  it('never says it of a route found by its id', async () => { days.Weekday = [['72', 'Blue', 'Pembina']]; await never(); });
  it('never says it where a route of today has the same long name (LA Metro J Line, 910/950)', async () => { days.Weekday = [['9', '910', 'PEMBINA - RICHMOND']]; await never(); });
  it('never says it of a route out for a break', async () => { stopped = [{ routeId: '9', shortName: '72', longName: '', routeType: 3, backOn: '2099-01-04' }]; await never(); });
  it('never says it when today\'s routes can\'t be read', async () => { broken = true; await never(); });
});
