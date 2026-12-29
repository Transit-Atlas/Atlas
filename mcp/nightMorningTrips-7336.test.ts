/**
 * CIV-7336 (Atlas-Internal#2308): Calgary's weekday list gave 132 routes "some trips" from 2 to 6 AM and said never to say there is no
 * night service, where nearly all were the morning's first buses. route_frequency already said so; night_service dropped the sentence.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const fig = (shown: string, waitMinutes: number | null, meaning?: string) => ({ hours: '', shown, waitMinutes, ...(meaning ? { meaning } : {}) });
const route = (name: string, night: number | null, overnight: ReturnType<typeof fig>) => ({
  key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], night, figures: { late: fig('every 30 min', 30), overnight },
});
const { periodFigure } = await import('./atlasData/figures');
/** A published row with no Overnight figure (GO LW weekday), as overnightFirst-1581 uses. */
const base = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as object[];
/** route_frequency's own figure for a route with trips in the given hours. */
const real = (departuresByHour: Record<string, number>, last = 1500) => periodFigure({ rows: [{ ...base[0], departuresByHour, departureSpan: { first: 300, last }, tripStartLast: last, fullTripLast: last }] } as never, 'overnight');
const morning = 'None run through the night: the last trip leaves at 12:50 AM (after midnight), and these 3 are morning trips, in the 5 AM hour';
const mixed = 'Of these 13, 8 are the night\'s last, with the last trip leaving at 3:50 AM (after midnight), and 5 are morning trips, in the 5 AM hour';
const list = [
  route('1', null, fig('some trips (3), but no regular frequency', null, morning)),
  route('7', null, fig('some trips (13), but no regular frequency', null, mixed)),
  route('9', null, fig('no service', null)),
];
vi.mock('./toolHelpers', async orig => ({ ...(await orig<typeof import('./toolHelpers')>()), needAgency: async () => ({ slug: 'calgary', name: 'Calgary Transit' }), validThrough: () => '2027-04-17' }));
vi.mock('./atlasData', async orig => ({ ...(await orig<typeof import('./atlasData')>()), routeList: async () => list }));
vi.mock('./tripData', async orig => ({ ...(await orig<typeof import('./tripData')>()), routeTripStarts: async (_slug: string, ids: string[]) => timetable[ids[0]] ?? null }));
/** Starts in the timetable, for a route the list's figures count no trip for. */
const timetable: Record<string, number[]> = {};
const { nightHandlers } = await import('./nightTools');
const { onlyMorningTrips } = await import('./atlasData/figures');
const ask = (args = {}) => nightHandlers.night_service({ agency: 'Calgary', ...args }) as Promise<Record<string, any>>;
const names = (rows: Array<{ route: string }> | undefined) => (rows ?? []).map(r => r.route);

describe('night_service and the first buses of the morning (CIV-7336)', () => {
  it('lists a route with only morning trips apart, in route_frequency\'s words, never as night service', async () => {
    const r = await ask();
    expect(names(r.routesWithOnlyMorningTrips)).toEqual(['1']);
    expect(r.routesWithOnlyMorningTrips[0].meaning).toBe(morning);
    expect(r.routesWithOnlyMorningTripsNote).toBe("Between 2 and 6 AM, this route runs only the first trips of the morning. It doesn't run through the night: never list it as night service, or count it among the routes that run at night.");
  });
  it('keeps a route with trips of the night among those with some trips, with which are which', async () => {
    const r = await ask();
    expect(names(r.routesWithSomeTripsNoRegularFrequency)).toEqual(['7']);
    expect(r.routesWithSomeTripsNoRegularFrequency[0].meaning).toBe(mixed);
    expect(r.routesNotMeetingGrade).toBe(2);
  });
  it('says no route runs through the night where every route listed is a morning one', async () => {
    const all = list.splice(1, 1);
    try { expect((await ask()).routesWithOnlyMorningTripsNote).toBe('No route at this agency runs through the night on this day. The trips listed are the first of the morning.'); }
    finally { list.splice(1, 0, ...all); }
  });
  it('names a morning-only route apart with not_meeting too, never among the routes that miss the grade (CIV-7341)', async () => {
    const r = await ask({ not_meeting: true });
    expect(r.routesNotMeetingGrade.map((x: { meaning?: string }) => x.meaning)).toEqual([mixed]);
    expect(r.routesWithOnlyMorningTrips.map((x: { meaning?: string }) => x.meaning)).toEqual([morning]);
  });
  it('knows the case from the figure route_frequency makes', () => {
    expect(onlyMorningTrips(fig('some trips (3), but no regular frequency', null, morning))).toBe(true);
    expect(onlyMorningTrips(fig('some trips (13), but no regular frequency', null, mixed))).toBe(false);
    const f = real({ 5: 3, 12: 2, 24: 1 });
    expect(f.meaning, f.shown).toMatch(/morning trip/);
    expect(onlyMorningTrips(f)).toBe(true);
  });
  it('never counts a 4 AM bus among the night\'s last, after the last trip it names (CIV-7098 keeps that hour as 28)', () => {
    const f = real({ 12: 2, 26: 1, 28: 1, 5: 2 }, 26 * 60 + 20);
    expect(f.meaning).toBe("Of these 4, 1 is the night's last, with the last trip leaving at 2:20 AM (after midnight), and 3 are morning trips, from the 4 AM hour");
    // A route still running at 4 AM keeps it as the night's.
    expect(real({ 12: 2, 26: 1, 27: 1, 28: 1, 5: 1 }, 28 * 60 + 10).meaning).toMatch(/^Of these 4, 3 are the night's last, .* and 1 is a morning trip, in the 5 AM hour$/);
  });
  it('lists a route whose only trips then are the morning\'s by the timetable (Kingston 1: 5:30 and 5:52 AM), but not one with a bus of the night', async () => {
    list.push(route('T1', null, fig('no service', null)), route('T2', null, fig('no service', null)));
    Object.assign(timetable, { T1: [330, 352, 700, 1380], T2: [130, 340, 700, 1439] });
    try {
      const r = await ask();
      expect(names(r.routesWithOnlyMorningTrips)).toEqual(['1', 'T1']);
      expect(r.routesWithOnlyMorningTrips[1].meaning).toContain('first trip of the morning, from the published timetable, leaves at 5:30 AM');
      expect(names(r.routesWithSomeTripsNoRegularFrequency)).toContain('T2');
    } finally { list.splice(-2); delete timetable.T1; delete timetable.T2; }
  });
  it('names the line\'s last trip as service gives it, and counts the trips up to it as the night\'s (CIV-7752)', () => {
    const at = (hours: Record<string, number>, rowsLast: number, given: number | null) =>
      periodFigure({ rows: [{ ...base[0], departuresByHour: hours, departureSpan: { first: 300, last: rowsLast }, tripStartLast: rowsLast, fullTripLast: rowsLast }] } as never, 'overnight', null, undefined, null, null, given).meaning;
    // CTA 12 on Saturday: the rows' last is Friday night's 1:22 AM; the line's is 1:18.
    expect(at({ 5: 3, 12: 2, 25: 1 }, 1440 + 82, 1440 + 78)).toBe('None run through the night: the last trip leaves at 1:18 AM (after midnight), and these 3 are morning trips, in the 5 AM hour');
    // Metro-North Hudson on Sunday: its 3:08 AM train is the night's last, not the first of the morning.
    expect(at({ 3: 1, 5: 2, 12: 2, 24: 1 }, 1440 + 5, 1440 + 188)).toBe("Of these 3, 1 is the night's last, with the last trip leaving at 3:08 AM (after midnight), and 2 are morning trips, in the 5 AM hour");
    expect(at({ 5: 3, 12: 2, 25: 1 }, 1440 + 82, null)).toContain('the last trip leaves at 1:22 AM');
    // A route whose last trip is a morning one has no night's last (MBTA 441/442 on weekdays: 5:45 AM).
    expect(at({ 5: 1, 6: 1 }, 345, 345)).toBe('None run through the night: the last trip leaves at 5:45 AM, and these 2 are morning trips, in the 5 AM hour');
    // The count beside it is the sentence's own (LIRR 10 on weekdays: 3 beside 4), and a later last trip adds none to the night's (SEPTA 109).
    const f = periodFigure({ rows: [{ ...base[0], departuresByHour: { 5: 2, 12: 2, 26: 1, 27: 1, 28: 2 }, departureSpan: { first: 300, last: 1464 }, tripStartLast: 1464, fullTripLast: 1464 }] } as never, 'overnight', null, undefined, null, null, 1440 + 189);
    expect(f.meaning).toBe('The last trip leaves at 3:09 AM (after midnight), and these 4 are morning trips, from the 4 AM hour');
    expect(f.shown).toContain('some trips (4)');
    // A bus from before 2 AM counted in the 2 AM hour isn't in the count either (SEPTA T4 on weekdays: 5 beside "these 4").
    const t4 = periodFigure({ rows: [{ ...base[0], departuresByHour: { 5: 4, 12: 2, 26: 1 }, departureSpan: { first: 300, last: 1440 + 298 }, tripStartLast: 1440 + 298, fullTripLast: 1440 + 298 }] } as never, 'overnight', null, undefined, null, null, 1440 + 91);
    expect(t4.meaning).toMatch(/leaves at 1:31 AM \(after midnight\), and these 4 are morning trips/);
    expect(t4.shown).toContain('some trips (4)');
  });
  it('does not call a route morning-only when its last bus leaves after 2 AM (TCAT 17: 2:30 AM)', () => {
    const f = real({ 5: 1, 12: 2 }, 26 * 60 + 30);
    expect(f.meaning).toBe('The last trip leaves at 2:30 AM (after midnight), and this 1 is a morning trip, in the 5 AM hour');
    expect(onlyMorningTrips(f)).toBe(false);
  });
});
