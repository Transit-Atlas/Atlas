/** CIV-5488: tools that silently skipped part of what was asked. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { liveReader, useLiveReader } from './liveData';
import { LIVE_ARCHIVE_SLUGS } from '../shared/liveAccess';
import { splitTimetable, type Timetable } from '../shared/timetable';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../shared/rules/periods';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { tripHandlers } from './tripTools';
import { PARENT_AGENCIES } from '../shared/parentAgencyList';

type Out = Record<string, any>;
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const lines = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stop = { geometry: { type: 'Point', coordinates: [-79.39, 43.65] }, properties: { stopId: 's0', stopName: 'Yonge St at Finch Ave West', routeIds: ['29'] } };

describe('routes_near with a day and no part of the day', () => {
  it('gives that day, never weekday times', async () => {
    data.useStore(memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null } } as never, files: { ttc: [...lines, stop] as never } }));
    const out = await handlers.routes_near({ agency: 'TTC', place: 'Yonge St at Finch Ave West', day: 'Sunday' }) as Out;
    expect(out.day).toBe('Sunday');
    expect(out.weekdayServiceNote).toBeUndefined();
    expect(out.routes[0].weekdayService).toBeUndefined();
    expect(out.routes[0].service).toBeDefined();
  });
});

describe('list_agencies keeps history and live', () => {
  const [liveA] = LIVE_ARCHIVE_SLUGS;
  const catalog = [
    { slug: liveA, name: 'Alpha Transit', region: 'Ontario', lastFeedExpiry: '20271231', center: [43.65, -79.38] },
    { slug: 'beta-5488', name: 'Beta Bus', region: 'Ontario', lastFeedExpiry: '20271231', center: [43.66, -79.38] },
    { slug: 'far-5488', name: 'Far Transit', region: 'Ontario', lastFeedExpiry: '20271231', center: [49.9, -97.1] },
    { slug: 'lone-5488', name: 'Lone Transit', region: 'British Columbia', lastFeedExpiry: '20271231', center: [49.28, -123.12] },
  ];
  const original = liveReader();
  afterEach(() => useLiveReader(original));
  const use = () => {
    data.useStore({ ...memoryStore({ catalog: catalog as never, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: null, parentAgency: null }])) as never, files: Object.fromEntries(catalog.map(a => [a.slug, []])) as never }), historyYears: async () => ({ 'beta-5488': [2021], 'far-5488': [2020] }) });
    useLiveReader({ ...original, coverage: async () => null as never });
  };

  it('near with history lists only the History agencies near there', async () => {
    use();
    const out = await handlers.list_agencies({ near: 'Alpha Transit', km: 20, history: true }) as Out;
    expect(out.agencies).toEqual(['Beta Bus | Ontario | 1 km | 2021']);
    expect(out.columns).toContain("distance from the centre of Alpha Transit's area");
    expect(out.within).toBe('20 km');
  });

  it('near with live lists only the recorded agencies near there', async () => {
    use();
    const out = await handlers.list_agencies({ near: 'Alpha Transit', km: 20, live: true }) as Out;
    expect(out.liveAgencies).toBe(1);
    expect(out.agencies[0]).toMatch(/^Alpha Transit \| Ontario \| 0 km \| /);
  });

  it('live with history gives both lists', async () => {
    use();
    const out = await handlers.list_agencies({ region: 'Ontario', live: true, history: true }) as Out;
    expect(out.live.liveAgencies).toBe(1);
    expect(out.history.historyAgencies).toBe(2);
  });

  it('says every agency is listed only on the full lists, never near a place or in a region', async () => {
    use();
    const both = async (args: object) => { const { live, history } = await handlers.list_agencies({ live: true, history: true, ...args }) as Out; return { counts: [live.liveAgencies, history.historyAgencies], live: live.note as string, history: history.note as string }; };
    const full = await both({});
    expect(full.counts).toEqual([1, 2]);
    expect(full.live).toMatch(/^This lists every agency Atlas Live records on this server\..* An agency not listed has no Live recordings here\./);
    expect(full.history).toMatch(/^This lists every agency Atlas's History has on this server, .* An agency not listed has no History here\.$/);
    for (const [args, counts] of [[{ near: 'Lone Transit', km: 20 }, [0, 0]], [{ near: 'Alpha Transit', km: 20 }, [1, 1]], [{ region: 'British Columbia' }, [0, 0]], [{ region: 'Ontario' }, [1, 2]]] as const) {
      const some = await both(args);
      expect(some.counts).toEqual(counts);
      expect(some.live).toMatch(/^This lists only the agencies Atlas Live records that match .* Agencies that don't match may have Live recordings: never say an agency has none/);
      expect(some.history).toMatch(/^This lists only the agencies Atlas's History has that match .* Agencies that don't match may have History: never say an agency has none/);
      expect(some.live + some.history).not.toMatch(/every agency Atlas|agency not listed/);
    }
  });
});

describe('trip answers name what they leave out', () => {
  const trip = { agency: 'TTC', from_stop: 'Alpha Loop', to_stop: 'Bravo Loop' };
  const use = () => {
    const at = (id: string, name: string, lon: number) => ({ geometry: { type: 'Point', coordinates: [lon, 43.65] }, properties: { stopId: id, stopName: name, routeIds: ['29'] } });
    const base = memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', lastFeedExpiry: '20271231' }, { slug: 'other-5488', name: 'Other Bus', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null }, 'other-5488': { shortName: null, parentAgency: null } } as never, files: { ttc: [...lines, at('A', 'Alpha Loop', -79.4), at('B', 'Bravo Loop', -79.3)] as never, 'other-5488': [] as never } });
    // Two weekday trips, leaving at 5:00 and 5:30 AM.
    const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A', 'B'], routes: [['29', '29']], headsigns: [], trips: [[0, -1, 1, [0, 300, 300, 1, 320, 320]], [0, -1, 1, [0, 330, 330, 1, 350, 350]]] };
    const { index, shards } = splitTimetable(t);
    // Both agencies have trip times; only the TTC has stops at these places.
    data.useStore({ ...base, timetableIndex: async () => index, timetableShard: async (_slug, n) => shards[n]?.places ?? null });
  };

  it('names an added agency with no trip, but not under a routes filter', async () => {
    use();
    const out = await tripHandlers.combined_frequency({ ...trip, also_agencies: ['Other Bus'] }) as Out;
    expect(out.agenciesWithNoTrip).toContain('Other Bus');
    const filtered = await tripHandlers.trip_time({ ...trip, also_agencies: ['Other Bus'], routes: ['29'] }) as Out;
    expect(filtered.agenciesWithNoTrip).toBeUndefined();
  });

  it('counts 5 AM trips in the all-day combined answer', async () => {
    use();
    const out = await tripHandlers.combined_frequency(trip) as Out;
    expect(out.byWindow).toHaveLength(1);
    expect(out.byWindow[0].window).toMatch(/^Overnight/);
    expect(out.byWindow[0].combined.departures).toBe(2);
  });

  it('names a route in the list that no trip matches', async () => {
    use();
    const out = await tripHandlers.trip_time({ ...trip, routes: ['29', '9999'] }) as Out;
    expect(out.routes).toHaveLength(1);
    expect(out.routesNotServing).toContain('No route 9999 serves both stops');
  });
});

describe('rank_agencies with similar_to and agency', () => {
  it('gives the asked agency its place too', async () => {
    const slugs = ['guelph', 'brampton'];
    const agencies = slugs.map(slug => ({ slug, name: slug, partOf: null, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: 2, kind: 'bus' }));
    const labels = [['1', 'One'], ['2', 'Two']];
    const made: Record<string, unknown> = {
      [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-11', agencies: slugs },
      [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
      [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
      [splitPaths.rankAgencies]: agencies,
      [splitPaths.rankWaits('Weekday')]: Object.fromEntries(slugs.map(s => [s, labels.map(() => PERIOD_KEYS.map(() => 10))])),
      ...Object.fromEntries(slugs.map(s => [splitPaths.rankLabels(s), { Weekday: labels }])),
    };
    data.useStore(splitStore(async path => (made[path] ?? null) as never));
    const out = await handlers.rank_agencies({ period: 'midday', every: 15, similar_to: 'guelph', agency: 'brampton' }) as Out;
    expect(out.askedAgency.agency).toBe('brampton');
  });
});

describe('spans and pages past the end', () => {
  const use = () => data.useStore(memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null } } as never, files: { ttc: lines as never } }));

  it('route_standards says why 1-5 AM can\'t be tested, not that no span was given', async () => {
    use();
    const ask = handlers.route_standards({ agency: 'TTC', every: 30, from_time: '01:00', to_time: '05:00' }) as Promise<Out>;
    expect(await ask.then(() => '', (e: Error) => e.message)).toBe(MCP_ANSWER_NOTES.routeStandardsEarlySpan('1–5 AM'));
  });

  it('route_standards past the end shows none, not "1–1 of 1"', async () => {
    use();
    const out = await handlers.route_standards({ agency: 'TTC', every: 1, periods: ['Midday'], offset: 500 }) as Out;
    expect(out.shown).toBe(`0 of ${out.fail} shown`);
  });
});

describe('list_agencies gives include_parts with Live and History', () => {
  it("lists a parent's feeds under its name", async () => {
    const parent = PARENT_AGENCIES[0];
    const catalog = [
      { slug: 'one-5488', name: 'Feed One', region: 'Ontario', lastFeedExpiry: '20271231' },
      { slug: 'two-5488', name: 'Feed Two', region: 'Ontario', lastFeedExpiry: '20271231' },
    ];
    data.useStore({ ...memoryStore({ catalog: catalog as never, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: null, parentAgency: parent.slug }])) as never, files: Object.fromEntries(catalog.map(a => [a.slug, []])) as never }), historyYears: async () => ({ 'one-5488': [2019, 2021], 'two-5488': [2024] }) });
    const out = await handlers.list_agencies({ history: true, include_parts: true }) as Out;
    expect(out.agencies).toHaveLength(1);
    expect(out.parts[parent.name]).toEqual(['Feed One | 2019–2021', 'Feed Two | 2024']);
  });
});
