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
let agencies: unknown[];
beforeEach(() => { days = { Weekday: [['1', '60', 'Pembina']], Saturday: [], Sunday: [] }; referenceDate = '20261118'; stopped = []; broken = false; agencies = [agency]; useStore(store); });
const store = {
  historyIndex: async () => [['72', 'Pembina - Richmond']], historyRoute: async () => history,
  summaries: async (_: string, day: string) => { if (broken) throw new Error('no file'); return file(days[day] ?? []); },
  timetableIndex: async () => ({ referenceDate }), stoppedRoutes: async () => stopped, catalog: async () => agencies,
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
  it('names the days a route runs when it has none on weekdays, asked about weekdays only', async () => {
    days.Sunday = [['9', '72', 'Pembina']];
    const h = await ask();
    expect(h.comparison.to.says).toMatch(/^Atlas has no weekday figures.*it has Sunday figures.*The last schedule Atlas has for it is from September 2019\.$/);
    expect(((await routeHistory(agency, '72', 'Saturday', { from_date: 2016 })) as any).noCurrentSchedule).toBeUndefined();
  });
  it('never says it of a route in another agency\'s file (Sound Transit\'s ST Express)', async () => {
    const st = { slug: 'soundtransit', name: 'Sound Transit', region: 'US-WA', timezone: 'America/Los_Angeles', lastRefreshedAt: '2026-12-21T09:00:00Z' };
    agencies = [st, { ...st, slug: 'kingcountymetro', name: 'King County Metro' }]; days.Weekday = [['1', '1', 'Line']];
    const h = await routeHistory(st as never, '72', 'Weekday', { from_date: 2016 }) as any;
    expect(h.noCurrentSchedule).toBeUndefined();
  });
  it('never says it of a route today writes another way', async () => {
    for (const written of ['072', 'Route 72', '7-2']) { days.Weekday = [['9', written, 'Pembina']]; useStore(store); await never(); }
  });
  it('never says it of a route found by its id', async () => { days.Weekday = [['72', 'Blue', 'Pembina']]; await never(); });
  it('never says it of a route that is today\'s under its very name, with no number (LA Metro J Line, 910/950)', async () => { days.Weekday = [['9', '', 'PEMBINA - RICHMOND']]; await never(); });
  it('names a route of today with the same name, and never joins the two (Kitsap 4, now 104)', async () => {
    days.Weekday = [['9', '104', 'PEMBINA - RICHMOND']];
    const says = "Atlas has no current schedule under this number. The last one it has is from September 2019. Route 104 has the same name today, but Atlas can't tell whether it's the same route.";
    const h = await ask();
    expect(h.comparison.to.says).toBe(says);
    expect(h.noCurrentSchedule).toBe(`${says} Never join the two into one history or give a change between them. Say this first. Give any change up to that date, never to now, and don't say the route has ended.`);
  });
  it('names every route that shares it, in order, but not a name most of the network has (LA Metro\'s "Metro Local Line")', async () => {
    const named = (n: number) => Array.from({ length: n }, (_, i): [string, string, string] => [`k${i}`, String(12 - i), 'Pembina - Richmond']);
    days.Weekday = named(3); days.Saturday = named(3);
    expect((await ask()).comparison.to.says).toContain("Routes 10, 11 and 12 have the same name today, but Atlas can't tell whether any of them is the same route.");
    days.Weekday = named(5); days.Saturday = []; useStore(store);
    expect((await ask()).comparison.to.says).toBe(SAYS);
  });
  it('says when a route out for a break is back', async () => {
    stopped = [{ routeId: '9', shortName: '72', longName: '', routeType: 3, backOn: '2099-01-04' }];
    const h = await ask();
    expect(h.comparison.to.says).toMatch(/Not running, back Jan 4.*never say the route has ended.*The last schedule Atlas has for it is from September 2019\.$/);
    expect(h.noCurrentSchedule).toContain('never to now');
  });
  it('never says it where Atlas lists no routes for the agency at all', async () => { days.Weekday = []; await never(); });
  it('never says it when today\'s routes can\'t be read', async () => { broken = true; await never(); });
});
