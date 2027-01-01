/**
 * CIV-7293 (Transit-Atlas/Atlas-Internal#2299): a route with no trip on the day asked, in the week Atlas reads or an ordinary one, doesn't run then,
 * and the answer says so. Where only the date read has none (a holiday Saturday) it names that date, and where Atlas can't tell, today's careful
 * words stay: the timetable index says which date each day was read on (datesRead), and an older one only shows a day was read by its trips.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES as N } from './answerNotes';
import { noServiceThatDay } from './atlasData/noServiceDay';
import { nearSchedule } from './toolHelpers';
import { handlers } from './tools';
import { ordinaryDaysOf, packOrdinaryDays, unpackOrdinaryDays } from '../shared/ordinaryDays';
import type { AtlasStore } from '../shared/mcpStore';
import { memoryStore } from '../shared/mcpMemoryStore';

const [WEEKDAY, SATURDAY, SUNDAY] = [1, 2, 4];
type Route = [id: string, name: string, days: number];
type Counts = [weekday: number, saturday: number, sunday: number];
const stop = { id: 's1', name: 'Transit Center', lat: 44.26, lon: -88.41 };

interface City { name: string; region: string; /** Each route's id, name and the day types it runs on in the week read. */ routes: Route[]; /** Trips in an ordinary week, by line, as the agency's file has them; null in a release without them. */ ordinary: Record<string, Counts> | null; /** Each route's feed, where the agency has two. */ feeds?: number[] }
type Dates = { Weekday: string | null; Saturday: string | null; Sunday: string | null };
const READ: Dates = { Weekday: '20261223', Saturday: '20261226', Sunday: '20261227' };
const VALLEY: City = { name: 'Valley Transit', region: 'Wisconsin', routes: [['11', '11', WEEKDAY], ['1', '1', WEEKDAY | SATURDAY]], ordinary: { 11: [20, 0, 0], 1: [30, 24, 0] } };
// release-my1wkmxm, the week of December 21, 2026: nothing runs on Saturday the 26th, and 46 trips of the 1 do on an ordinary one.
const BELLEVILLE: City = { name: 'Belleville Transit', region: 'Ontario', routes: [['1', '1', WEEKDAY | SUNDAY], ['2', '2', WEEKDAY | SUNDAY]], ordinary: { 1: [60, 46, 38], 2: [72, 52, 44] } };
// The same release: weekdays only, in every week. Its file's lines go by short name ("1"), its route ids don't ("1-DAW").
const DAWSON: City = { name: 'BC Transit (Dawson Creek)', region: 'British Columbia', routes: [['1-DAW', '1', WEEKDAY], ['2-DAW', '2', WEEKDAY]], ordinary: { 1: [10, 0, 0], 2: [10, 0, 0] } };

function use(city: City, { timetable = true, listed = city.routes, stopped = [] as string[], dates = [READ] as Dates[] | null, more = {} as Record<string, unknown> } = {}) {
  const a = { slug: 'fixture', name: city.name, region: city.region };
  const bits: Record<string, number> = { Weekday: WEEKDAY, Saturday: SATURDAY, Sunday: SUNDAY };
  data.useStore({
    catalog: async () => [a], available: async () => new Set([a.slug]), meta: async () => new Map([[a.slug, { shortName: '', parentAgency: null }]]),
    summaries: async (_slug: string, day: string) => listed.filter(([, , days]) => days & bits[day]).map(([id, name]) => ({ key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [id], figures: {}, span: null, bounds: null })),
    routeNames: async () => listed.map(([id, name]) => [id, name, null, 'Bus']),
    stops: async () => [{ ...stop, routeIds: listed.map(([id]) => id) }],
    stoppedRoutes: async () => stopped.map(id => ({ routeId: id, shortName: id, longName: '', routeType: 3, backOn: '2099-01-04' })),
    ordinaryDays: async () => city.ordinary && unpackOrdinaryDays(packOrdinaryDays(ordinaryDaysOf(Object.fromEntries(Object.entries(city.ordinary).map(([line, ordinary]) => [line, { ordinary }]))))),
    timetableIndex: async () => (timetable ? { v: 1, referenceDate: '20261223', days: { Weekday: 'Wednesday', Saturday: null, Sunday: 'Sunday' }, ...(dates ? { datesRead: dates } : {}), ...(city.feeds ? { routeFeeds: city.feeds } : {}), shards: 1, headsigns: [], routes: city.routes.map(([id, name]) => [id, name]), trips: city.routes.flatMap(([, , days], i) => [[i, -1, days, 10, 420, 450, 5], [i, -1, days, 10, 480, 510, 5]]) } : null),
    ...more,
  } as unknown as AtlasStore);
  return a as never;
}
const note = (a: never, route: string, day: 'Weekday' | 'Saturday' | 'Sunday') => data.routeNotFoundNote(a, route, day, '2027-12-31');
const careful = /Atlas has no .* figures for a route matching .* Never say it doesn't run on/;
const nearOn = async (a: never, route: string) => (await data.routesNear(a, 'Transit Center', 400, async () => null, 'Saturday')).routes.find(r => r.route === route) as { service?: unknown };

const FIXTURE = { slug: 'fixture', name: 'Valley Transit', region: 'Wisconsin' } as unknown as Parameters<typeof noServiceThatDay>[0];
describe('a route with no service on the day asked (#2299)', () => {
  it('says it doesn\'t run then where an ordinary week has none either (Valley Transit 11, Dawson Creek 1)', async () => {
    expect(await note(use(VALLEY), '11', 'Saturday')).toBe(N.routeNoServiceThatDay('11', 'Valley Transit', 'Saturday', ['Weekday'], null));
    const text = await note(use(DAWSON), '1', 'Saturday');
    expect(text).toMatch(/^Route "1" doesn't run on Saturdays at BC Transit \(Dawson Creek\)/);
    expect(text).toMatch(/no Saturday trip of it in the week Atlas reads or in the ordinary weeks Atlas checks after it \(up to 8\)\. Say so plainly, as its current schedule\./);
    expect(text).not.toMatch(/[Nn]ever say/);
  });

  it('names the route it matched when the words typed aren\'t its own name, so no other route is said not to run', async () => {
    const asked = async (typed: string) => note(use({ ...VALLEY, routes: [['11', '11', WEEKDAY], ['1', '1', WEEKDAY | SATURDAY]] }), typed, 'Saturday');
    expect(await asked('Line 11')).toMatch(/^Route "11[^"]*" doesn't run on Saturdays at Valley Transit/);
    expect(await asked('11')).toMatch(/^Route "11" doesn't run on Saturdays at Valley Transit/);
  });

  it('names the date where only the week read has none (Belleville 1, Saturday, December 26)', async () => {
    const text = await note(use(BELLEVILLE), '1', 'Saturday');
    expect(text).toBe(N.routeNoServiceThatDay('1', 'Belleville Transit', 'Saturday', ['Weekday', 'Sunday'], 'Sat, Dec 26'));
    expect(text).toMatch(/no service at Belleville Transit on Sat, Dec 26, the Saturday Atlas reads, but its schedule has trips of it on other Saturdays.*never say it doesn't run on Saturdays/);
  });

  it('names the date really read, when the day came from another week', async () => {
    const text = await note(use(BELLEVILLE, { dates: [{ ...READ, Saturday: '20270102' }] }), '1', 'Saturday');
    expect(text).toBe(N.routeNoServiceThatDay('1', 'Belleville Transit', 'Saturday', ['Weekday', 'Sunday'], 'Sat, Jan 2'));
  });

  it('keeps the careful words for a day with no date, which is no reading of it', async () => {
    const dates = [{ ...READ, Saturday: null }];
    expect(await note(use(BELLEVILLE, { dates }), '1', 'Saturday')).toMatch(careful);
    expect(await note(use(VALLEY, { dates }), '11', 'Saturday')).toMatch(careful);
  });

  it('reads an index with no dates by its trips: another route that day shows it was read, and no date is named', async () => {
    expect(await note(use(VALLEY, { dates: null }), '11', 'Saturday')).toBe(N.routeNoServiceThatDay('11', 'Valley Transit', 'Saturday', ['Weekday'], null));
    expect(await note(use(DAWSON, { dates: null }), '1', 'Saturday')).toMatch(careful);
    expect(await note(use({ ...VALLEY, ordinary: { 11: [20, 9, 0], 1: [30, 24, 0] } }, { dates: null }), '11', 'Saturday')).toMatch(careful);
  });

  it('takes only a route of the same feed as that proof, and each feed\'s own date', async () => {
    const twoFeeds = { ...VALLEY, feeds: [1, 0] };
    expect(await note(use(twoFeeds, { dates: null }), '11', 'Saturday')).toMatch(careful);
    expect(await note(use({ ...VALLEY, feeds: [1, 1] }, { dates: null }), '11', 'Saturday')).toMatch(/doesn't run on Saturdays/);
    expect(await note(use(twoFeeds, { dates: [READ, { ...READ, Saturday: null }] }), '11', 'Saturday')).toMatch(careful);
    expect(await note(use(twoFeeds, { dates: [{ ...READ, Saturday: null }, READ] }), '11', 'Saturday')).toMatch(/doesn't run on Saturdays/);
  });

  it('says the same of a route near a place, and never a plain "no service" for one date', async () => {
    const never = await nearOn(use(VALLEY), '11');
    expect(never.service).toBe(N.nearNoServiceThatDay('Saturday', null));
    expect(nearSchedule(never, 'Saturday', null)).toBe('no service');
    const once = await nearOn(use(BELLEVILLE), '1');
    expect(once.service).toBe(N.nearNoServiceThatDay('Saturday', 'Sat, Dec 26'));
    expect(nearSchedule(once, 'Saturday', null)).toBe(once.service);
  });

  it('keeps the careful words in a release without ordinary weeks, for a line with none, and with no timetable', async () => {
    const unknown = use({ ...BELLEVILLE, ordinary: null });
    expect(await note(unknown, '1', 'Saturday')).toMatch(careful);
    expect((await nearOn(unknown, '1')).service).toBe(N.nearNoHours('Saturday'));
    expect(await note(use({ ...VALLEY, ordinary: { 11: [0, 0, 0], 1: [30, 24, 0] } }), '11', 'Saturday')).toMatch(careful);
    expect(await note(use(VALLEY, { timetable: false }), '11', 'Saturday')).toMatch(careful);
  });

  it('keeps them on a weekday the holiday week hides, which is no one date (#2216)', async () => {
    expect(await note(use({ ...VALLEY, routes: [['D', 'D', SATURDAY], ['1', '1', WEEKDAY]], ordinary: { D: [8, 9, 0], 1: [30, 0, 0] } }), 'D', 'Weekday')).toMatch(careful);
  });

  it('keeps them where the timetable has the route that day under another id (Hamilton 10: 5829, and 5934 on Sundays)', async () => {
    const routes: Route[] = [['5829', '10', WEEKDAY | SATURDAY], ['5934', '10', SUNDAY]];
    const hamilton = { ...VALLEY, routes, ordinary: { 10: [60, 50, 40] as Counts } };
    // As if Sunday's list had missed it: its trips are in the timetable all the same.
    expect(await note(use(hamilton, { listed: [routes[0]] }), '10', 'Sunday')).toMatch(careful);
    use(hamilton);
    expect(await noServiceThatDay(FIXTURE, ['5829'], 'Sunday')).toBeNull();
  });

  it('keeps them where the route runs that day under the day\'s own name, at a stop and near a place too (Votran 61X and "61X SATURDAY")', async () => {
    const votran = { ...VALLEY, routes: [['61x', '61X', WEEKDAY], ['61xs', '61X SATURDAY', SATURDAY], ['1', '1', WEEKDAY | SATURDAY]] as Route[], ordinary: { '61X': [20, 0, 0], '61X SATURDAY': [0, 2, 0], 1: [30, 20, 0] } as Record<string, Counts> };
    const a = use(votran);
    expect(await noServiceThatDay(FIXTURE, ['61x'], 'Saturday')).toBeNull();
    // A day it has no such version for is still said plainly.
    use({ ...votran, routes: [...votran.routes, ['2', '2', SUNDAY]], ordinary: { ...votran.ordinary, 2: [0, 0, 9] } });
    expect(await noServiceThatDay(FIXTURE, ['61x'], 'Sunday')).toEqual({ never: true });
    use(votran);
    expect(JSON.stringify(await nearOn(a, '61X'))).not.toMatch(/none: this route doesn't run/);
    expect(await data.dayNamedRoute(a, ['61X'], 'Saturday')).toMatch(/^61X Saturday/);
  });
  it('keeps them for a route out for a break, or one the timetable has no trips of', async () => {
    const out = use(VALLEY, { stopped: ['11'] });
    expect(await noServiceThatDay(FIXTURE, ['11'], 'Saturday')).toBeNull();
    expect(await note(out, '11', 'Saturday')).toMatch(/isn't running now/);
    use({ ...VALLEY, routes: [VALLEY.routes[1]] }, { listed: VALLEY.routes });
    expect(await noServiceThatDay(FIXTURE, ['11'], 'Saturday')).toBeNull();
  });
});

describe('asked at a stop (stop_frequency)', () => {
  const askAt = async (ordinary: Record<string, Counts> | null) => {
    use({ ...VALLEY, ordinary });
    const { timetableIndex, ordinaryDays } = data.currentStore(), properties = { routeId: '11', routeShortName: '11', routeLongName: 'Oneida', day: 'Weekday', directionId: 0, headsign: 'Downtown', stopOrder: ['s1', 's2'], departuresInDay: 2, departuresByHour: { 7: 1, 8: 1 } };
    const at = (id: string, name: string) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-88.41, 44.26] }, properties: { stopId: id, stopName: name, routeIds: ['11'] } });
    data.useStore({ ...memoryStore({ catalog: [{ slug: 'fixture', name: 'Valley Transit', region: 'Wisconsin', lastFeedExpiry: '20271231' }], meta: { fixture: { shortName: null, parentAgency: null } }, files: { fixture: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties }, at('s1', 'Transit Center'), at('s2', 'Library')] } } as never), timetableIndex, ordinaryDays });
    return await handlers.stop_frequency({ agency: 'fixture', stop: 'Transit Center', route: '11', day: 'Saturday' }) as { noFiguresNote?: string };
  };
  it('says the route doesn\'t run that day, as route_frequency does (Valley Transit 11)', async () => {
    expect((await askAt(VALLEY.ordinary)).noFiguresNote).toBe(N.routeNoServiceThatDay('11', 'Valley Transit', 'Saturday', ['Weekday'], null));
  });
  it('keeps the careful words where Atlas can\'t tell', async () => {
    expect((await askAt(null)).noFiguresNote).not.toMatch(/doesn't run on Saturdays at/);
  });

  // CIV-7507: on Saturday, December 26, 2026 this agency has no buses, and the answer says that first, beside why the route has no figures here.
  it('says what today runs too, and passes no route ids out as fields', async () => {
    const had = process.env.ATLAS_MCP_NOW_AT;
    process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-26T18:00:00Z') / 1000);
    const at = (id: string, name: string, routeIds: string[], lat: number) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-88.41, lat] }, properties: { stopId: id, stopName: name, routeIds } });
    const line = (routeId: string, day: string, stopOrder: string[]) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { routeId, routeShortName: '11', routeLongName: 'Oneida', routeType: 3, day, directionId: 0, headsign: 'Downtown', stopOrder, departuresInDay: 2, departuresByHour: { 7: 1, 8: 1 } } });
    try {
      // Weekdays only; then with a Saturday version, under an id of its own, that doesn't come to this stop.
      for (const more of [[], [line('11-SAT', 'Saturday', ['s2', 's3'])]]) {
        data.useStore(memoryStore({
          catalog: [{ slug: 'fixture', name: 'Valley Transit', region: 'Wisconsin', lastFeedExpiry: '20271231' }], meta: { fixture: { shortName: null, parentAgency: null, timezone: 'America/Chicago' } }, index: [],
          files: { fixture: [line('11', 'Weekday', ['s1', 's2']), ...more, at('s1', 'Transit Center', ['11'], 44.26), at('s2', 'Far End', ['11', '11-SAT'], 44.4), at('s3', 'Farther', ['11-SAT'], 44.5)] },
          serviceDates: { from: '20261226', days: 1, agencies: { fixture: { routes: [], patterns: [null], dates: [0] } } },
        } as never));
        const a = await handlers.stop_frequency({ agency: 'fixture', stop: 'Transit Center', route: '11', day: 'Saturday' }) as Record<string, unknown>;
        expect(a.noFiguresNote).toBeTruthy();
        expect(a.today).toMatch(/^Valley Transit's timetable has no (trips|buses) on Saturday, December 26\./);
        expect(Object.keys(a).filter(k => /^\d+$/.test(k))).toEqual([]);
      }
    } finally { if (had == null) delete process.env.ATLAS_MCP_NOW_AT; else process.env.ATLAS_MCP_NOW_AT = had; }
  });
});

describe('an agency with no route at all that day (Belleville, Saturday, December 26)', () => {
  let ask: (tool: 'service_amounts' | 'routes_at_frequency') => Promise<Record<string, unknown>>;
  beforeEach(() => { ask = tool => handlers[tool]({ agency: 'fixture', day: 'Saturday', period: 'midday', every: 15 }) as Promise<Record<string, unknown>>; });

  it('says so in service_amounts and routes_at_frequency, which gave 0 with no word of why', async () => {
    use(BELLEVILLE);
    for (const tool of ['service_amounts', 'routes_at_frequency'] as const) {
      const out = await ask(tool);
      expect(out.answer, tool).toBe(N.agencyNoServiceThatDay('Belleville Transit', 'Saturday', 'Sat, Dec 26'));
      expect(out, tool).not.toHaveProperty('answerMustCover');
    }
    use(DAWSON);
    expect((await ask('service_amounts')).answer).toBe(N.agencyNoServiceThatDay('BC Transit (Dawson Creek)', 'Saturday', null));
  });

  it('adds nothing where Atlas can\'t tell why', async () => {
    use({ ...BELLEVILLE, ordinary: null });
    for (const tool of ['service_amounts', 'routes_at_frequency'] as const) expect(await ask(tool), tool).not.toHaveProperty('answer');
    expect(await ask('routes_at_frequency')).toHaveProperty('answerMustCover');
    // An index with no dates, and a day with none: nothing shows the day was read.
    for (const dates of [null, [{ ...READ, Saturday: null }]]) {
      for (const city of [BELLEVILLE, DAWSON]) { use(city, { dates }); expect(await ask('service_amounts')).not.toHaveProperty('answer'); }
    }
    // One of two feeds not read that day.
    use({ ...DAWSON, feeds: [0, 1] }, { dates: [READ, { ...READ, Saturday: null }] });
    expect(await ask('service_amounts')).not.toHaveProperty('answer');
  });

  it('buses_needed says it too, and keeps its own words for a route that runs that day in another part of it', async () => {
    const groups = [{ routes: ['11'], scheduled: 1, implied: 1 }], other = [{ routes: ['1'], scheduled: 1, implied: 1 }];
    const vehicles = async () => ({ feed: 'f', referenceDate: '20261223', periods: { amPeak: [...groups, ...other] }, days: { Saturday: { midday: other }, Sunday: {} } });
    const ask = async (city: City, route: string) => {
      use(city, { more: { vehicles } });
      return (await handlers.buses_needed({ agency: city.name, route, period: 'am peak', day: 'Saturday' }) as { answer: string }).answer;
    };
    expect(await ask(VALLEY, '11')).toBe(N.routeNoServiceThatDay('11', 'Valley Transit', 'Saturday', ['Weekday'], null));
    expect(await ask(VALLEY, '1')).toMatch(/never say it doesn't run then/);
  });
});
