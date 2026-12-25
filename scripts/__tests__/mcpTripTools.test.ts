import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { splitTimetable, type Timetable } from '../../shared/timetable';
import type { AtlasStore } from '../../shared/mcpStore';
import { TRIP_TIME_ONE_WAY } from '../../mcp/tripTimeText';

// CIV-3205: trip_time and combined_frequency answer from the published timetable through the store, as the hosted server reads it.
const days = { Weekday: '20261202', Saturday: '20261205', Sunday: null };
const timetable: Timetable = {
  v: 1, referenceDate: '20261202', days,
  places: ['A', 'B', 'C'],
  routes: [['r9', '9'], ['r10', '10']],
  headsigns: ['To C'],
  // [route, headsign, dayMask, [place, dep, arr]...]; Weekday = 1, Saturday = 2.
  trips: [
    [0, 0, 1, [0, 600, 600, 1, 620, 620, 2, 640, 640]],
    [0, 0, 1, [0, 610, 610, 2, 655, 655]],
    [1, 0, 3, [0, 610, 610, 2, 630, 630]],
    [1, 0, 1, [2, 700, 700, 0, 720, 720]], // C to A: not a trip from A to C
  ],
};
const { index, shards } = splitTimetable(timetable);
const stops = [
  { id: 'A', name: 'Alpha Station', lat: 43.65, lon: -79.38, routeIds: ['r9', 'r10'] },
  { id: 'C', name: 'Charlie Ave', lat: 43.66, lon: -79.38, routeIds: ['r9', 'r10'] },
  { id: 'B', name: 'Bravo St', lat: 43.655, lon: -79.38, routeIds: ['r9'] },
];

async function withStore(timetableToo: boolean) {
  const data = await import('../../mcp/atlasData');
  const { memoryStore } = await import('../../shared/mcpMemoryStore');
  const base = memoryStore({ catalog: [{ slug: 'fx', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fx: { shortName: 'FX', parentAgency: null } }, files: { fx: [] } });
  const store: AtlasStore = timetableToo
    ? { ...base, stops: async () => stops, timetableIndex: async slug => (slug === 'fx' ? index : null), timetableShard: async (slug, n) => (slug === 'fx' ? shards[n].places : null) }
    : { ...base, stops: async () => stops };
  data.useStore(store);
  return (await import('../../mcp/tools')).handlers;
}

describe('trip_time and combined_frequency from the timetable (CIV-3205)', () => {
  it('trip_time gives each route between the stops, fastest first, and only trips that go from the first to the second', async () => {
    const h = await withStore(true);
    const res = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Alpha', to_stop: 'Charlie', day: 'Weekday' }) as { routes: Array<{ route: string; trips: number; typicalMinutes: number; shortest: number; longest: number }>; scheduleRead: string; answer?: string };
    expect(res.answer).toBeUndefined();
    expect(res.scheduleRead).toBe('20261202');
    expect(res.routes).toEqual([
      expect.objectContaining({ route: '10', trips: 1, typicalMinutes: 20 }),
      expect.objectContaining({ route: '9', trips: 2, shortest: 40, longest: 45 }),
    ]);
  });
  it('trip_time keeps to the routes named and to the day type', async () => {
    const h = await withStore(true);
    const only9 = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Alpha', to_stop: 'Charlie', day: 'Weekday', routes: ['9'] }) as { routes: Array<{ route: string }> };
    expect(only9.routes.map(r => r.route)).toEqual(['9']);
    const sat = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Alpha', to_stop: 'Charlie', day: 'Saturday' }) as { routes: Array<{ route: string }> };
    expect(sat.routes.map(r => r.route)).toEqual(['10']);
  });
  it('says one call covers one direction, in the description and in every answer (CIV-4326, #2222)', async () => {
    const h = await withStore(true);
    const { TOOLS } = await import('../../mcp/toolDefs');
    expect(TOOLS.find(t => t.name === 'trip_time')?.description).toContain(TRIP_TIME_ONE_WAY);
    const there = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Alpha', to_stop: 'Charlie', day: 'Weekday' }) as { note: string };
    const back = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Bravo', to_stop: 'Alpha', day: 'Weekday' }) as { note: string };
    expect(there.note).toContain(TRIP_TIME_ONE_WAY);
    expect(back.note).toContain(TRIP_TIME_ONE_WAY);
  });
  it('says there is no direct trip the other way round', async () => {
    const h = await withStore(true);
    const res = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Bravo', to_stop: 'Alpha', day: 'Weekday' }) as { answer?: string; routes: unknown[] };
    expect(res.routes).toEqual([]);
    expect(res.answer).toMatch(/No scheduled trip/);
  });
  it('retries with every word of a name when the phrase finds no trip (CIV-4379: Calgary Brentwood Station)', async () => {
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    const base = memoryStore({ catalog: [{ slug: 'fx', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fx: { shortName: 'FX', parentAgency: null } }, files: { fx: [] } });
    // "Alpha Station" as a phrase finds only the bus stop at B, with no trip from C; by its words it also finds A, which route 10 reaches.
    const renamed = [{ ...stops[0], name: 'Alpha LRT Station' }, stops[1], { ...stops[2], name: 'S. of Alpha Station' }];
    data.useStore({ ...base, stops: async () => renamed, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places });
    const h = (await import('../../mcp/tools')).handlers;
    const res = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Charlie Ave', to_stop: 'Alpha Station', day: 'Weekday' }) as { answer?: string; to: string[] };
    expect(res.answer ?? '').not.toMatch(/No scheduled trip/);
    expect(res.to).toContain('Alpha LRT Station');
  });

  it('names the stops it read when no trip joins them (#2244, CIV-4382)', async () => {
    const h = await withStore(true);
    for (const tool of ['trip_time', 'combined_frequency'] as const) {
      const res = await h[tool]({ agency: 'Fixture Transit', from_stop: 'Bravo', to_stop: 'Alpha', day: 'Weekday' }) as { answer?: string; from: string[]; to: string[] };
      expect(res.answer, tool).toMatch(/No scheduled trip/);
      expect([res.from, res.to], tool).toEqual([['Bravo St'], ['Alpha Station']]);
    }
  });
  // CIV-4736: asked with no stops, it asks for them instead of 'No stop matching ""'.
  it('combined_frequency with no stops asks for the two stops', async () => {
    const h = await withStore(true);
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    expect(await h.combined_frequency({ agency: 'Fixture Transit' })).toMatchObject({ combined: null, note: MCP_ANSWER_NOTES.giveTwoStops });
    expect(await h.combined_frequency({ agency: 'Fixture Transit', from_stop: 'Alpha' })).toMatchObject({ combined: null });
  });
  it('combined_frequency counts the routes together, with departures in the same minute as one', async () => {
    const h = await withStore(true);
    const res = await h.combined_frequency({ agency: 'Fixture Transit', from_stop: 'Alpha', to_stop: 'Charlie', day: 'Weekday', from_time: '10:00', to_time: '11:00' }) as { routes: string[]; byWindow: Array<{ combined: { trips: number; departures: number }; eachRoute: Record<string, { trips: number }> }>; leaveTogether: Array<{ tripsListed: number; departuresCountedAsOne: number; departures: number }> };
    expect(res.routes.sort()).toEqual(['10', '9']);
    expect(res.byWindow[0].combined.departures).toBe(2); // 10:00, and 10:10 on both routes
    // #2026: the counts add up: every route's trips, less those counted as one, is the combined departures.
    const listed = Object.values(res.byWindow[0].eachRoute).reduce((sum, r) => sum + r.trips, 0);
    expect(res.byWindow[0].combined.trips).toBe(listed);
    expect(res.leaveTogether).toEqual([expect.objectContaining({ tripsListed: listed, departuresCountedAsOne: 1, departures: 2 })]);
  });
  it('says Atlas has no trip times for an agency with no timetable, rather than no trip', async () => {
    const h = await withStore(false);
    const res = await h.trip_time({ agency: 'Fixture Transit', from_stop: 'Alpha', to_stop: 'Charlie', day: 'Weekday' }) as { answer?: string; noTimetable?: string };
    expect(res.noTimetable).toMatch(/no trip times yet for/);
    expect(res.answer).toBeUndefined();
  });
});

describe('trip answers name routes as the map does (CIV-3507)', () => {
  it('reads each route\'s long name and labels it with routeLabels, not the feed\'s code', async () => {
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    const { routeLabels } = await import('../../shared/format');
    const base = memoryStore({ catalog: [{ slug: 'fx', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fx: { shortName: 'FX', parentAgency: null } }, files: { fx: [] } });
    const labels = { Weekday: [['9', 'BATHURST'], ['10', null]], Saturday: [['10', 'VIVA BLUE']] } as const;
    data.useStore({ ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places, rankLabels: async () => labels as never });
    const { handlers } = await import('../../mcp/tools');
    const res = await handlers.combined_frequency({ agency: 'Fixture Transit', from_stop: 'Alpha', to_stop: 'Charlie', day: 'Weekday', from_time: '10:00', to_time: '11:00' }) as { routes: string[] };
    const nine = routeLabels({ shortName: '9', longName: 'BATHURST', agencySlug: 'fx', agencyName: 'Fixture Transit' }).text;
    const ten = routeLabels({ shortName: '10', longName: 'VIVA BLUE', agencySlug: 'fx', agencyName: 'Fixture Transit' }).text;
    expect(nine).not.toBe('9');
    expect(ten).not.toBe('10');
    expect(res.routes.sort()).toEqual([ten, nine].sort());
  });
});

describe('stop_frequency\'s every-route reading from the timetable (CIV-3264, #1971)', () => {
  it('gives every departure from the stop with a later stop to go to, on the day type, with its destinations', async () => {
    await withStore(true);
    const trips = await import('../../mcp/tripData');
    const res = await trips.departuresAtStop('fx', 'Alpha Station', 'Weekday');
    // From A: 9 at 10:00 and 10:10, 10 at 10:10; the 10 that ends at A (C to A) doesn't leave from it.
    // #2184: the feed's "To C" reads "C", through the cards' cleanup with the departure's own route.
    // #1686 (CIV-5404): with each route's own starts, so the every-route reading can be held to the best route's.
    // CIV-7045: and each trip's route and destination, so a count over both directions can be split.
    expect(res).toEqual([{ towards: ['C'], starts: [600, 610, 610], byRoute: new Map([['9', [600, 610]], ['10', [610]]]), trips: expect.any(Array) }]);
    expect(res?.[0].trips?.map(t => [t.route, t.start, t.towards]).sort()).toEqual([['10', 610, 'C'], ['9', 600, 'C'], ['9', 610, 'C']]);
    const sat = await trips.departuresAtStop('fx', 'Alpha Station', 'Saturday');
    expect(sat?.[0].starts).toEqual([610]);
  });
  it('reads them together by the combined_frequency rule, per part of the day', async () => {
    await withStore(true);
    const trips = await import('../../mcp/tripData');
    const all = trips.allRoutesReading((await trips.departuresAtStop('fx', 'Alpha Station', 'Weekday'))!);
    const [midday] = Object.entries(all.stops[0].periods);
    expect(midday[0]).toMatch(/^Midday/);
    expect((midday[1] as { departures: number }).departures).toBe(2); // 10:10 on both routes counts once
  });
  it('with a route asked for, reads only that route (#2228)', async () => {
    await withStore(true);
    const trips = await import('../../mcp/tripData');
    expect((await trips.departuresAtStop('fx', 'Alpha Station', 'Weekday', null, ['r9']))?.[0].starts).toEqual([600, 610]);
    expect((await trips.departuresAtStop('fx', 'Alpha Station', 'Weekday', null, ['r10']))?.[0].starts).toEqual([610]);
  });
  it('says the reading is only this route when a route is asked for, every route otherwise (#2228)', async () => {
    await withStore(true);
    const trips = await import('../../mcp/tripData');
    const deps = (await trips.departuresAtStop('fx', 'Alpha Station', 'Weekday'))!;
    expect(trips.allRoutesReading(deps, true).rule).toMatch(/^Only this route, /);
    expect(trips.allRoutesReading(deps, true).rule).not.toMatch(/Every route/);
    expect(trips.allRoutesReading(deps).rule).toMatch(/^Every route leaving this stop together, /);
  });
  it('puts a one-route reading under thisRoute, never the every-route key (#2300)', async () => {
    const trips = await import('../../mcp/tripData');
    expect(trips.stopReadingKey(true)).toBe('thisRoute');
    expect(trips.stopReadingKey(false)).toBe('allRoutes');
    // Guard: the handler names the key only through stopReadingKey, never a hand-typed allRoutes.
    const src = readFileSync(join(import.meta.dirname, '../../mcp/tools.ts'), 'utf8');
    const handler = src.slice(src.indexOf('stop_frequency: async'), src.indexOf('route_history: async'));
    expect(handler).toMatch(/\[trips\.stopReadingKey\(oneRoute\)\]: reading/);
    expect(handler).not.toMatch(/\ballRoutes\b/);
  });
  it('reads only the routes of the stops matched, not every platform under their station (#2227)', async () => {
    // A streetcar platform and a subway platform share parent station A; the subway (r10) doesn't stop at the streetcar one.
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    const base = memoryStore({ catalog: [{ slug: 'fx', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fx: { shortName: 'FX', parentAgency: null } }, files: { fx: [] } });
    const platforms = [
      { id: 'A-car', name: 'Alpha Streetcar Platform', lat: 43.65, lon: -79.38, routeIds: ['r9'], parent: 'A' },
      { id: 'A-sub', name: 'Alpha Subway Platform', lat: 43.65, lon: -79.38, routeIds: ['r10'], parent: 'A' },
    ];
    data.useStore({ ...base, stops: async () => platforms, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places });
    const trips = await import('../../mcp/tripData');
    expect((await trips.departuresAtStop('fx', 'Alpha Streetcar Platform', 'Weekday'))?.[0].starts).toEqual([600, 610]);
    expect((await trips.departuresAtStop('fx', 'Alpha Subway Platform', 'Weekday'))?.[0].starts).toEqual([610]);
  });
  it('reads one bay of a station with several, not both directions pooled (CIV-4513, #2315)', async () => {
    // TTC Ossington: route 63 leaves Bay 2 northbound and Bay 1 southbound, both under the station; one bay is one direction.
    const { buildTimetable } = await import('../../pipeline/timetable');
    const all = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
    const st = (trip: string, stop: string, seq: number, time: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time });
    const north = ['10:00', '10:10', '10:20'], south = ['10:05', '10:15', '10:25'];
    const gtfs = {
      routes: [{ route_id: 'r63', route_short_name: '63' }],
      trips: [...north.map((_, i) => ({ trip_id: `n${i}`, route_id: 'r63', service_id: 's', trip_headsign: 'North to Eglinton' })), ...south.map((_, i) => ({ trip_id: `s${i}`, route_id: 'r63', service_id: 's', trip_headsign: 'South to Liberty Village' }))],
      stops: [{ stop_id: 'OS', stop_name: 'Ossington Station' }, { stop_id: 'OS1', stop_name: 'Ossington Station - Bay 1', parent_station: 'OS' }, { stop_id: 'OS2', stop_name: 'Ossington Station - Bay 2', parent_station: 'OS' }, { stop_id: 'N', stop_name: 'North' }, { stop_id: 'S', stop_name: 'South' }],
      stopTimes: [...north.flatMap((t, i) => [st(`n${i}`, 'OS2', 1, `${t}:00`), st(`n${i}`, 'N', 2, '11:00:00')]), ...south.flatMap((t, i) => [st(`s${i}`, 'OS1', 1, `${t}:00`), st(`s${i}`, 'S', 2, '11:00:00')])],
      calendar: [{ service_id: 's', ...all, start_date: '20260101', end_date: '20271231' }],
      calendarDates: [],
    } as unknown as import('../../types/gtfs').GtfsData;
    const built = buildTimetable(gtfs);
    expect(Object.keys(built.childStops ?? {}).sort()).toEqual(['OS1', 'OS2']);
    const split = splitTimetable(built);
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    const base = memoryStore({ catalog: [{ slug: 'fx', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fx: { shortName: 'FX', parentAgency: null } }, files: { fx: [] } });
    const bays = [
      { id: 'OS1', name: 'Ossington Station - Bay 1', lat: 43.66, lon: -79.43, routeIds: ['r63'], parent: 'OS' },
      { id: 'OS2', name: 'Ossington Station - Bay 2', lat: 43.66, lon: -79.43, routeIds: ['r63'], parent: 'OS' },
    ];
    data.useStore({ ...base, stops: async () => bays, timetableIndex: async () => split.index, timetableShard: async (_s, n) => split.shards[n].places });
    const trips = await import('../../mcp/tripData');
    const bay2 = (await trips.departuresAtStop('fx', 'Ossington Station - Bay 2', 'Weekday'))!;
    expect(bay2.map(s => s.starts)).toEqual([[600, 610, 620]]);
    expect(bay2[0].towards.join(' ')).not.toMatch(/Liberty/);
    expect((await trips.departuresAtStop('fx', '', 'Weekday', 'OS1'))?.map(s => s.starts)).toEqual([[605, 615, 625]]);
    // A timetable built before child stops still reads the station, as before.
    const old = splitTimetable({ ...built, childStops: undefined });
    data.useStore({ ...base, stops: async () => bays, timetableIndex: async () => old.index, timetableShard: async (_s, n) => old.shards[n].places });
    expect((await trips.departuresAtStop('fx', 'Ossington Station - Bay 2', 'Weekday'))?.map(s => s.starts)).toEqual([[600, 605, 610, 615, 620, 625]]);
  });
  it('is null where the agency has no timetable yet, so the answer says Atlas has no departure times', async () => {
    await withStore(false);
    const trips = await import('../../mcp/tripData');
    expect(await trips.departuresAtStop('fx', 'Alpha Station', 'Weekday')).toBeNull();
  });
});

describe('a place named only in one of the agency\'s feeds (CIV-3205)', () => {
  it('reads the other feed from its stops a short walk away, as the local tool read each schedule file', async () => {
    // Rail (feed 1) names the stations; the bus feed (0) names its stops by street, a few metres off.
    const two: Timetable = {
      v: 1, referenceDate: '20261202', days, places: ['RA', 'RC', 'bA', 'bC'],
      routes: [['bus', '20'], ['rail', 'Red']], routeFeeds: [0, 1], headsigns: [],
      trips: [[1, -1, 1, [0, 600, 600, 1, 610, 610]], [0, -1, 1, [2, 600, 600, 3, 625, 625]]],
    };
    const split = splitTimetable(two);
    const twoStops = [
      { id: 'RA', name: 'Alpha Station', lat: 43.65, lon: -79.38, routeIds: ['rail'] },
      { id: 'RC', name: 'Charlie Station', lat: 43.66, lon: -79.38, routeIds: ['rail'] },
      { id: 'bA', name: 'Main / 1st', lat: 43.6501, lon: -79.3801, routeIds: ['bus'] },
      { id: 'bC', name: 'Main / 9th', lat: 43.6601, lon: -79.3801, routeIds: ['bus'] },
    ];
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    const base = memoryStore({ catalog: [{ slug: 'fx', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fx: { shortName: 'FX', parentAgency: null } }, files: { fx: [] } });
    data.useStore({ ...base, stops: async () => twoStops, timetableIndex: async () => split.index, timetableShard: async (_s, n) => split.shards[n].places });
    const { handlers } = await import('../../mcp/tools');
    const res = await handlers.trip_time({ agency: 'Fixture Transit', from_stop: 'Alpha Station', to_stop: 'Charlie Station', day: 'Weekday' }) as { routes: Array<{ route: string; typicalMinutes: number }> };
    expect(res.routes.map(r => [r.route, r.typicalMinutes])).toEqual([['Red', 10], ['20', 25]]);
  });
});
