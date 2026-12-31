import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routeHistory } from './atlasData/history';
import { useStore } from './atlasData/state';
import type { AtlasStore } from '../shared/mcpStore';
import { DAY_BIT } from '../shared/timetable';

// CIV-7489: Winnipeg 72 is on no day of today's schedule; History last holds it for Sep 2019. "Now" was answered with that schedule.
const snap = (label: string, year: number, by: Record<string, number>) => ({ label, year, weekdayHeadwayMin: null, headwayByPeriod: by, v2: { refDate: `${year}0911`, key: '72', rep: { p: by } } });
const history: Record<string, unknown> = { routeShortName: '72', routeName: 'Pembina - Richmond', snapshots: [snap('Sep 2016', 2016, { amPeak: 30 }), snap('Sep 2019', 2019, { amPeak: 15 })] };
const held = history.snapshots;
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
  timetableIndex: async () => ({ referenceDate }), stoppedRoutes: async () => stopped, catalog: async () => agencies, meta: async () => new Map(),
  available: async () => new Set((agencies as Array<{ slug: string }>).map(a => a.slug)),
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
  it('names the days a route runs when it has none on the day asked, a weekday or a weekend (CIV-8084: TTC 984 on Saturdays)', async () => {
    days.Sunday = [['9', '72', 'Pembina']];
    const h = await ask();
    expect(h.comparison.to.says).toMatch(/^Atlas has no weekday figures.*it has Sunday figures.*The last schedule Atlas has for it is from September 2019\.$/);
    const saturday = async () => await routeHistory(agency, '72', 'Saturday', { from_date: 2016, to_date: 'now' }) as any;
    expect((await saturday()).comparison.to.says).toMatch(/^Atlas has no Saturday figures.*it has Sunday figures.*The last schedule Atlas has for it is from September 2019\.$/);
    const ending = (service: string) => ` Say this first. Give any change up to that date, never to now. Don't say the route or its ${service} service has ended: some routes run on a day for only part of the year.`;
    expect((await saturday()).noCurrentSchedule).toBe((await saturday()).comparison.to.says + ending('Saturday'));
    expect(h.noCurrentSchedule).toBe(h.comparison.to.says + ending('weekday'));
    days.Saturday = [['9', '72', 'Pembina']]; useStore(store);
    expect((await saturday()).noCurrentSchedule).toBeUndefined();
  });
  it('says plainly that it has no service that day where its schedule shows it, or only on the date read (CIV-8084)', async () => {
    days.Weekday = [['9', '72', 'Pembina']];
    const ask = async (ordinary: string[]) => {
      useStore({ ...store, ordinaryDays: async () => ({ 72: ordinary }), timetableIndex: async () => ({ referenceDate, datesRead: [{ Weekday: '20261223', Saturday: '20261226', Sunday: '20261227' }], routes: [['9', '72']], trips: [[0, -1, DAY_BIT.Weekday, 0, 480]] }) } as never);
      return (await routeHistory(agency, '72', 'Saturday', { from_date: 2016, to_date: 'now' }) as any).comparison.to.says as string;
    };
    expect(await ask(['Weekday'])).toMatch(/^Route "72" doesn't run on Saturdays at Winnipeg Transit.*from September 2019\.$/);
    expect(await ask(['Weekday', 'Saturday'])).toMatch(/^Route "72" has no service at Winnipeg Transit on Sat, Dec 26.*from September 2019\.$/);
  });
  it('never says a route doesn\'t run on weekdays where only a holiday or break week has none (a school route, CIV-8084)', async () => {
    days.Saturday = [['9', '72', 'Pembina']];
    const ask = async (ordinary: string[]) => {
      useStore({ ...store, ordinaryDays: async () => ({ 72: ordinary }), timetableIndex: async () => ({ referenceDate: '20261223', datesRead: [{ Weekday: '20261223', Saturday: '20261226', Sunday: '20261227' }], routes: [['9', '72']], trips: [[0, -1, DAY_BIT.Saturday, 0, 480]] }) } as never);
      return (await routeHistory(agency, '72', 'Weekday', { from_date: 2016, to_date: 'now' }) as any).comparison.to.says as string;
    };
    expect(await ask(['Weekday', 'Saturday'])).toMatch(/^Atlas has no weekday figures.*has a public holiday.*Never say it doesn't run on weekdays\..*from September 2019\.$/);
    expect(await ask([])).toMatch(/^Atlas has no weekday figures.*Never say it doesn't run on weekdays\./);
    expect(await ask(['Saturday'])).toMatch(/^Route "72" doesn't run on weekdays at Winnipeg Transit/);
  });
  it('names those days too where the number fits another route\'s on weekdays, which is never taken for it (Galveston\'s 1 and 1-3-4-2)', async () => {
    days.Weekday = [['5', '71-72-74', 'Pembina']]; days.Sunday = [['9', '72', 'Pembina']];
    expect((await ask()).comparison.to.says).toMatch(/^Atlas has no weekday figures.*it has Sunday figures.*from September 2019\.$/);
  });
  describe('one held in the last 12 months, in a week with a public holiday (TTC 944)', () => {
    const lately = (label: string, year: number) => { history.snapshots = [snap('Sep 2016', 2016, { amPeak: 30 }), snap(label, year, { amPeak: 15 })]; };
    const holiday = (last: string) => `This route isn't in the week Atlas reads (Dec 21–27), which has a public holiday, so it may still run in an ordinary week. The last schedule Atlas has for it is from ${last}.`;
    beforeEach(() => { referenceDate = '20261223'; });
    afterEach(() => { history.snapshots = held; });
    it('may still run, and is never said to have no current schedule', async () => {
      lately('Nov 2026', 2026);
      const h = await ask();
      expect(h.comparison.to.says).toBe(holiday('November 2026'));
      expect(h.noCurrentSchedule).toBe(`${holiday('November 2026')} Say this first. Give any change up to that date, never to now, and don't say the route has ended.`);
    });
    it('has no current schedule in an ordinary week', async () => {
      lately('Nov 2026', 2026); referenceDate = '20261118';
      expect((await ask()).comparison.to.says).toBe('Atlas has no current schedule for this route. The last one it has is from November 2026.');
    });
    it('counts 12 months back, across a new year', async () => {
      lately('Dec 2025', 2025); expect((await ask()).comparison.to.says).toBe(holiday('December 2025'));
      lately('Nov 2025', 2025); expect((await ask()).comparison.to.says).toContain('no current schedule');
    });
    it('gives only the year of a schedule that names no month', async () => {
      lately('2025', 2025); expect((await ask()).comparison.to.says).toBe(holiday('2025'));
      lately('2024', 2024); expect((await ask()).comparison.to.says).toContain('no current schedule');
    });
    it('leaves Winnipeg 72, last held in 2019, as it was', async () => { expect((await ask()).comparison.to.says).toBe(SAYS); });
    it('still names a route that has its name now (SEPTA 106)', async () => {
      lately('Aug 2026', 2026); days.Weekday = [['9', '105', 'Pembina - Richmond']];
      expect((await ask()).comparison.to.says).toContain('Route 105 has the same name today');
    });
  });
  it('points to the agency whose file has it, and only then (King County Metro\'s streetcars)', async () => {
    const kcm = { slug: 'kingcountymetro', name: 'King County Metro', region: 'US-WA', timezone: 'America/Los_Angeles', lastRefreshedAt: '2026-12-21T09:00:00Z' };
    agencies = [kcm, { ...kcm, slug: 'seattle-streetcar', name: 'Seattle Streetcar' }];
    const own = store.summaries!; let theirs = '72';
    useStore({ ...store, summaries: async (slug: string, day: never) => (slug === 'seattle-streetcar' ? file([['s', theirs, '']]) : own(slug, day)) } as never);
    const says = async () => ((await routeHistory(kcm as never, '72', 'Weekday', { from_date: 2016, to_date: 'now' })) as any).comparison.to.says;
    expect(await says()).toBe(`King County Metro's own file has no route "72" on Weekday. Seattle Streetcar has a route "72": if it's the one meant, call again with that agency. The last schedule Atlas has for it is from September 2019.`);
    theirs = '73'; useStore({ ...store, summaries: async (slug: string, day: never) => (slug === 'seattle-streetcar' ? file([['s', theirs, '']]) : own(slug, day)) } as never);
    expect(await says()).toBe(SAYS);
  });
  it('points Brooklyn\'s Q58 to the Queens file, which has it', async () => {
    const brooklyn = { slug: 'nyct-bus-brooklyn', name: 'NYCT Bus Brooklyn', region: 'US-NY', timezone: 'America/New_York', lastRefreshedAt: '2026-12-21T09:00:00Z' };
    agencies = [brooklyn, { ...brooklyn, slug: 'nyct-bus-queens', name: 'NYCT Bus Queens' }];
    const own = store.summaries!;
    useStore({ ...store, summaries: async (slug: string, day: never) => (slug === 'nyct-bus-queens' ? file([['q', '72', '']]) : own(slug, day)) } as never);
    const h = await routeHistory(brooklyn as never, '72', 'Weekday', { from_date: 2016, to_date: 'now' }) as any;
    expect(h.comparison.to.says).toContain('NYCT Bus Queens has a route "72"');
  });
  it('says where an agency\'s other routes are, never this sentence (Sound Transit\'s ST Express)', async () => {
    const st = { slug: 'soundtransit', name: 'Sound Transit', region: 'US-WA', timezone: 'America/Los_Angeles', lastRefreshedAt: '2026-12-21T09:00:00Z' };
    agencies = [st, { ...st, slug: 'kingcountymetro', name: 'King County Metro' }]; days.Weekday = [['1', '1', 'Line']];
    const h = await routeHistory(st as never, '72', 'Weekday', { from_date: 2016 }) as any;
    expect(h.noCurrentSchedule).toContain("Sound Transit's ST Express buses are in other agencies' schedule files here");
    expect(h.noCurrentSchedule).not.toContain('no current schedule');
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
