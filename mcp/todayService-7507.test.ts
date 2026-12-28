/**
 * CIV-7507: asked "right now" on December 25, the MCP gave Kingston and Ann Arbor their ordinary weekday, though neither had a bus
 * that day. Every tool that takes "now" says first what the date runs.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { nowOf, todayLine, unsureToday } from './todayService';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { AgencyServiceDates, ServiceDateTable } from '../shared/serviceDates';

const row = (route: string, day: string, headway: number) => ({
  geometry: { type: 'LineString', coordinates: [[-76.5, 44.2], [-76.4, 44.3]] as never },
  properties: { routeId: route, routeShortName: route, routeLongName: `Route ${route}`, routeType: 3, day, directionId: 0, headway, headsign: 'Downtown', headwayByPeriod: { midday: headway, amPeak: headway, pmPeak: headway } },
});
const files = { kingston: ['501', '4'].flatMap(r => [row(r, 'Weekday', 15), row(r, 'Saturday', 30), row(r, 'Sunday', 60)]) };
const catalog = [{ slug: 'kingston', name: 'Kingston Transit', region: 'Ontario', lastFeedExpiry: '20271231' }];
const dates = (pattern: AgencyServiceDates['patterns'][number], more: Partial<AgencyServiceDates> = {}): ServiceDateTable =>
  ({ from: '20261224', days: 3, agencies: { kingston: { routes: [['501', ['501']], ['4', ['4']]], patterns: [pattern], dates: [0, 0, 0], ...more } } });
const use = (serviceDates?: ServiceDateTable, more = {}, own: unknown = files) => data.useStore(Object.assign(memoryStore({ catalog: catalog as never, meta: { kingston: { shortName: '', parentAgency: null, timezone: 'America/Toronto' } }, files: own as never, index: [], serviceDates }), more));
const ask = async (tool: string, args: Record<string, unknown> = {}) => (await handlers[tool]({ agency: 'Kingston Transit', ...args })) as Record<string, unknown> & { now?: { used: string; date?: string } };
const route = (more = {}) => ask('route_frequency', { route: '501', from_time: 'now', ...more });

const had = process.env.ATLAS_MCP_NOW_AT;
beforeEach(() => { process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-25T15:00:00Z') / 1000); });
afterEach(() => { if (had == null) delete process.env.ATLAS_MCP_NOW_AT; else process.env.ATLAS_MCP_NOW_AT = had; });

describe('"now" on a date with its own service', () => {
  it('no buses: said first, and the weekday is only the ordinary one', async () => {
    use(dates(null));
    const a = await route();
    expect(a.today).toMatch(/^Kingston Transit's timetable has no buses on Friday, December 25\. Say that first\. The figures here are its ordinary weekday's/);
    expect(a.now!.used).toMatch(/^The ordinary weekday, Midday/);
    expect(a.nowNote).toBeUndefined();
    for (const [tool, args] of [['routes_at_frequency', { period: 'now', every: 15 }], ['buses_needed', { period: 'now' }]] as const) expect((await ask(tool, args)).today, tool).toContain('has no buses on Friday, December 25');
    expect(JSON.stringify(await handlers.compare_agencies({ agencies: ['Kingston Transit'], period: 'now', every: 15 }))).toContain('has no buses on Friday, December 25');
  });
  it('its Sunday: that day\'s own figures', async () => {
    use(dates({ day: 2 }));
    const a = await route();
    expect(a.day).toBe('Sunday');
    expect(a.today).toBe('On Friday, December 25, Kingston Transit runs its Sunday timetable, not its ordinary weekday one. The figures here are the Sunday timetable\'s.');
  });
  it('a weekday-only route when today runs its Sunday: says that before "doesn\'t run on Sundays"', async () => {
    const weekdayOnly = { kingston: [...files.kingston, row('12', 'Weekday', 20)] };
    use(dates({ day: 2 }), {}, weekdayOnly);
    await expect(ask('route_frequency', { route: '12', from_time: 'now' })).rejects.toThrow(/^On Friday, December 25, Kingston Transit runs its Sunday timetable, not its ordinary weekday one\. .*12/);
    await expect(ask('route_frequency', { route: '12', day: 'Sunday' })).rejects.toThrow(/^(?!On Friday)/);
  });
  it('one route changed: both counts for it, nothing for the others, its name for the agency', async () => {
    use(dates({ day: 0, differs: [[0, 82, 360, 1400, 80, 360, 1380]] }));
    expect((await route()).today).toMatch(/^On Friday, December 25 this route's timetable has 82 trips, not the 80 of its ordinary weekday\./);
    const other = await route({ route: '4' });
    expect(other.today).toBeUndefined();
    expect(other.now!.date).toContain('runs the ordinary weekday timetable');
    expect((await ask('routes_at_frequency', { period: 'now', every: 15 })).today).toContain('that date: 501.');
  });
  it('a public holiday the file lists as its ordinary day: Atlas can\'t tell (Votran, December 25, 2026)', async () => {
    use(dates({ day: 0 }));
    const said = "Friday, December 25 is a public holiday, but Kingston Transit's timetable lists its ordinary weekday service, so Atlas can't tell what runs today.";
    const a = await route();
    expect(a.today).toContain(said);
    expect(a.now!.used).toMatch(/^The ordinary weekday/);
    expect((await todayLine(catalog[0], 'Weekday')).today).toBe(`${said} These are its ordinary weekday's figures.`);
    // Another date it keeps ordinary says nothing.
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-24T15:00:00Z') / 1000);
    expect((await route()).today).toBeUndefined();
  });
  it('as many trips as usual at other times: said, with no count', async () => {
    use(dates({ day: 0, differs: [[0, 80, 380, 1400, 80, 360, 1380]] }));
    expect((await route()).today).toMatch(/^On Friday, December 25 this route has its usual number of trips, but at different times\. Say that first\. The figures here are its ordinary weekday's/);
  });
  it('one route out: no trips that date', async () => {
    use(dates({ day: 0, differs: [[0, 0, null, null, 80, 360, 1380]] }));
    expect((await route()).today).toMatch(/^This route has no trips on Friday, December 25\./);
    expect((await ask('routes_at_frequency', { period: 'now', every: 15 })).today).toContain('No trips that date: 501.');
  });
  it('a tool asked for a kind of day, when today is one and Atlas can\'t tell: said with the true reason, and only for that kind', async () => {
    const kingston = catalog[0], told = (day: 'Weekday' | 'Sunday') => todayLine(kingston, day);
    use(dates(null, { dates: [-1, -1, -1], end: '20261220' }));
    expect((await told('Weekday')).today).toBe("The timetable Atlas has for Kingston Transit ended on December 20, so Atlas can't tell what runs today. These are its ordinary weekday's figures.");
    expect(await told('Sunday')).toEqual({});
    use(dates(null, { dates: [-1, -1, -1], start: '20270104' }));
    expect((await told('Weekday')).today).toMatch(/^The timetable Atlas has for Kingston Transit starts on January 4, so/);
    use();
    expect((await told('Weekday')).today).toMatch(/^Atlas has not read which service Kingston Transit runs on Friday, December 25, so/);
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-24T15:00:00Z') / 1000);
    use(dates({ day: 0 }));
    expect(await told('Weekday')).toEqual({});
  });
  it('a route the file has no id for: Atlas can\'t tell on a date that differs, and says nothing on one that doesn\'t', async () => {
    use(dates({ day: 0, differs: [[1, 0, null, null, 80, 360, 1380]] }, { unmatched: ['501'] }));
    expect((await route()).today).toBe("Atlas can't tell which trips this route has on Friday, December 25, because the agency's timetable for that date differs from its ordinary weekday. These are the ordinary weekday's figures.");
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-24T15:00:00Z') / 1000);
    use(dates({ day: 0 }, { unmatched: ['501'] }));
    expect((await route()).today).toBeUndefined();
  });
  it('can\'t tell: says so and why, then the ordinary weekday, never as now\'s', async () => {
    use(dates(null, { dates: [-1, -1, -1], end: '20261220' }));
    expect((await route()).today).toMatch(/^The timetable Atlas has for Kingston Transit ended on December 20, so Atlas can't tell what runs today\. .*ordinary weekday's/);
    use();
    expect((await route()).today).toContain("so Atlas can't tell what runs today");
  });
  it('a table that can\'t be read is no table: the answer still comes, and says Atlas can\'t tell', async () => {
    use(undefined, { serviceDates: async () => { throw new Error('not now'); } });
    expect((await route()).today).toContain("so Atlas can't tell what runs today");
    expect((await todayLine(catalog[0], 'Weekday')).today).toMatch(/^Atlas has not read which service Kingston Transit runs/);
  });
  it('before 6 AM on December 25 says the new date has no buses, and names no next service', async () => {
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-25T10:30:00Z') / 1000);
    // December 24 is the ordinary day, December 25 has nothing.
    use(dates({ day: 0 }, { patterns: [{ day: 0 }, null], dates: [0, 1, 1] }));
    const a = await route(), said = JSON.stringify(a);
    expect(a.today).toBe("Kingston Transit's timetable has no buses on Friday, December 25.");
    expect(a.now!.date).toMatch(/^Thursday, December 24 runs the ordinary weekday/);
    expect(said).not.toContain('The next part of the day is');
    expect(said).not.toContain('newDayHourly');
    // An ordinary Friday morning still names it.
    use(dates({ day: 0 }));
    expect((await route()).today).toMatch(/December 25 is a public holiday/);
  });
  it('a route the file has no id for is one Atlas can\'t tell about on a date that differs, in a list too', async () => {
    use(dates({ day: 2, differs: [[1, 0, null, null, 20, 360, 1200]] }, { unmatched: ['501'] }));
    const { service } = await nowOf(catalog[0]);
    expect(unsureToday(service, ['501'])).toMatch(/^Atlas can't tell which trips this route has on Friday, December 25/);
    expect(unsureToday(service, ['4'])).toBeNull();
  });
  it("route_frequency asked about a weekday says so when today is one and doesn't run it (\"the last bus today\")", async () => {
    use(dates(null));
    expect((await ask('route_frequency', { route: '501' })).today).toMatch(/^Kingston Transit's timetable has no buses on Friday, December 25/);
    // Can't tell: said on a public holiday, and left out of an ordinary day's answer.
    use();
    expect((await ask('route_frequency', { route: '501' })).today).toMatch(/can't tell/);
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-22T15:00:00Z') / 1000);
    expect((await ask('route_frequency', { route: '501' })).today).toBeUndefined();
  });
  it('an ordinary day has no such line', async () => {
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-24T15:00:00Z') / 1000);
    use(dates({ day: 0 }));
    expect((await route()).today).toBeUndefined();
  });
  it('before 6 AM it is the day before\'s service', async () => {
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-26T06:30:00Z') / 1000);
    use(dates(null, { patterns: [null, { day: 1 }], dates: [1, 0, 1] }));
    expect((await route()).today).toContain('Friday, December 25');
  });
});
