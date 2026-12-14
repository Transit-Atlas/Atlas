// CIV-5348: the sweep's judgment calls, folded into one helper each. Every expected value below is a literal worked out
// from the code as it was before the fold (the callers' pins ran on the old code first), so the one helper must give what
// each copy gave. Item 2 is the one intended change: agencyLayerPrune pads a centre-only agency by the shared pad now.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agency } from '../App';
import type { ShapeProperties } from '../hooks/useIntervalStats';
import type { NearbyRoute } from '../hooks/useNearbyRoutes';
import type { RouteListDisplay } from '../../shared/effectiveHeadway';
import { HEADWAY_NO_SERVICE_FROM } from '../../shared/rules/limits';
import { mergeNearbyRouteReading, type NearbyRouteReading } from '../utils/nearbyRouteMerge';
import { pruneAgencyLayers } from '../hooks/agencyLayerPrune';

const idb = vi.hoisted(() => ({ store: new Map<string, unknown>() }));
vi.mock('../lib/idbCache', () => ({
  idbGet: async (key: string) => idb.store.get(key),
  idbSet: async (key: string, value: unknown) => { idb.store.set(key, structuredClone(value)); },
}));
const lists = vi.hoisted(() => ({ byRoute: {} as Record<string, unknown> }));
vi.mock('../../shared/routeReading', async importOriginal => {
  const real = await importOriginal<typeof import('../../shared/routeReading')>();
  return { ...real, routeReading: (props: ShapeProperties[]) => ({ list: lists.byRoute[props[0].routeId] }) };
});
vi.mock('react', async importOriginal => ({ ...(await importOriginal<typeof import('react')>()), useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn }));

const { useSuggestedRoutes } = await import('../components/Interval/sidebar/useSuggestedRoutes');

const source = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8');
/** The pipeline can't be imported by a src test statically (.vercelignore keeps pipeline/ out of the build's upload). */
const pipeline = (file: string) => import(/* @vite-ignore */ resolve(__dirname, '../../pipeline/service-days', file));

type Cal = { service_id: string; monday: string; tuesday: string; wednesday: string; thursday: string; friday: string; saturday: string; sunday: string; start_date: string; end_date: string };
const cal = (service_id: string, days: string, start_date: string, end_date: string): Cal => {
  const on = (d: string) => (days.includes(d) ? '1' : '0');
  return { service_id, monday: on('mo'), tuesday: on('tu'), wednesday: on('we'), thursday: on('th'), friday: on('fr'), saturday: on('sa'), sunday: on('su'), start_date, end_date };
};
const cd = (service_id: string, date: string, exception_type: string) => ({ service_id, date, exception_type });
const tripsOf = (service_id: string, route_id: string, n: number) => Array.from({ length: n }, () => ({ service_id, route_id }));

describe('item 1: the calendar rows and changes by day build (service-days table and listing end)', () => {
  // Nov 2 2026 is a Monday. WK runs weekdays and WE weekends to Dec 31; BAD has an unreadable date (dropped); IDLE runs on no weekday.
  const calendar = [
    cal('WK', 'mo,tu,we,th,fr', '20261102', '20261231'),
    cal('WE', 'sa,su', '20261102', '20261231'),
    cal('BAD', 'mo', 'x', '20261231'),
    cal('IDLE', '', '20261102', '20261231'),
  ];
  // Two changes on one day (either order), a type 3 and an unreadable date (both ignored), and a removal on Dec 25.
  const calendarDates = [
    cd('WE', '20261124', '1'), cd('WK', '20261124', '2'), cd('WK', '20261126', '2'), cd('WE', '20261126', '1'),
    cd('WE', '20261127', '3'), cd('WE', 'bad', '1'), cd('WK', '20261225', '2'),
  ];
  const trips = [...tripsOf('WK', 'A', 2), ...tripsOf('WK', 'B', 1), ...tripsOf('WE', 'A', 1)];

  it('the service-day table reads the same days, signatures and ranges', async () => {
    const { buildServiceDayTable } = await pipeline('table.ts');
    const table = buildServiceDayTable({ calendar, calendarDates, trips, anchor: '20261109' });
    expect(table.anchor).toBe('20261109');
    expect(table.span).toEqual({ start: '20261102', end: '20261231' });
    expect(table.window).toEqual({ start: '20261102', end: '20261231' });
    expect(table.source).toBe('anchor');
    expect(table.history).toEqual([]);
    expect(table.ranges).toEqual([
      { id: 'WK', start: 20759, end: 20818, flags: [true, true, true, true, true, false, false] },
      { id: 'WE', start: 20759, end: 20818, flags: [false, false, false, false, false, true, true] },
    ]);
    expect(table.days).toHaveLength(60);
    const day = (date: string) => { const d = table.days.find((x: { date: string }) => x.date === date); return [d.day, d.services, d.signature]; };
    expect(day('20261102')).toEqual(['Monday', ['WK'], 'A:2,B:1']);
    expect(day('20261107')).toEqual(['Saturday', ['WE'], 'A:1']);
    expect(day('20261124')).toEqual(['Tuesday', ['WE'], 'A:1']);
    expect(day('20261125')).toEqual(['Wednesday', ['WK'], 'A:2,B:1']);
    expect(day('20261126')).toEqual(['Thursday', ['WE'], 'A:1']);
    expect(day('20261127')).toEqual(['Friday', ['WK'], 'A:2,B:1']);
    expect(day('20261225')).toEqual(['Friday', [], '']);
    expect(day('20261231')).toEqual(['Thursday', ['WK'], 'A:2,B:1']);
  });

  it('the listing end reads the same end date, routes and share', async () => {
    const { findListingEnd } = await pipeline('listingEnd.ts');
    const lcal = [cal('MAIN', 'mo,tu,we,th,fr', '20260801', '20261028'), cal('SAT', 'sa', '20260801', '20261024'), cal('REST', 'mo,tu,we,th,fr', '20260801', '20351231'), cal('BAD', 'mo', '', '20261231')];
    const lcd = [cd('MAIN', '20260907', '2'), cd('SAT', '20261003', '1'), cd('SAT', '20261003', '1'), cd('REST', '20261019', '2'), cd('MAIN', '20261014', '3'), cd('MAIN', 'nope', '1')];
    const ltrips = [...tripsOf('MAIN', 'A', 40), ...tripsOf('MAIN', 'C', 30), ...tripsOf('SAT', 'A', 20), ...tripsOf('REST', 'C', 8)];
    expect(findListingEnd({ calendar: lcal, calendarDates: lcd, trips: ltrips, anchor: '20261028', fileDate: '20260601' }))
      .toEqual({ date: '20261028', endedRoutes: ['A', 'C'], tripShare: 0.9024390243902439 });
  });

  it('the one helper builds the rows and the changes by day', async () => {
    const { calendarRowsAndChanges } = await pipeline('days.ts');
    const { rows, changesByDay } = calendarRowsAndChanges(calendar, calendarDates);
    expect(rows).toEqual([
      { id: 'WK', start: 20759, end: 20818, flags: [true, true, true, true, true, false, false] },
      { id: 'WE', start: 20759, end: 20818, flags: [false, false, false, false, false, true, true] },
      { id: 'IDLE', start: 20759, end: 20818, flags: [false, false, false, false, false, false, false] },
    ]);
    expect([...changesByDay]).toEqual([
      [20781, [{ id: 'WE', add: true }, { id: 'WK', add: false }]],
      [20783, [{ id: 'WK', add: false }, { id: 'WE', add: true }]],
      [20812, [{ id: 'WK', add: false }]],
    ]);
  });

  it('both callers use it and keep no copy of the build', () => {
    for (const file of ['table.ts', 'listingEnd.ts']) {
      const text = source(`pipeline/service-days/${file}`);
      expect(text).toMatch(/calendarRowsAndChanges/);
      expect(text).not.toMatch(/CALENDAR_DAY_FIELDS/);
    }
  });
});

describe('item 2: one getAgencyBbox with the shared pad', () => {
  const agency = (slug: string, center: [number, number], bbox?: [number, number, number, number]) => ({ slug, name: slug, center, url: '', ...(bbox && { bbox }) }) as unknown as Agency;
  const layer = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection;

  it('a drawn bbox is kept; a centre is padded by the shared 0.4 / 0.5', async () => {
    const { getAgencyBbox } = await import('../utils/agencyBbox');
    expect(getAgencyBbox(agency('A', [40, -100]))).toEqual([39.6, -100.5, 40.4, -99.5]);
    expect(getAgencyBbox(agency('B', [45, -100], [39, -101, 46, -99]))).toEqual([39, -101, 46, -99]);
  });

  it('useAgencyData re-exports the same helper', async () => {
    const { getAgencyBbox } = await import('../utils/agencyBbox');
    const data = await import('../hooks/useAgencyData');
    expect(data.getAgencyBbox).toBe(getAgencyBbox);
  });

  it('the prune pads a centre-only agency by the shared pad (the one intended change from 0.35 / 0.45)', () => {
    const a = agency('A', [40, -100]);
    const b = agency('B', [45, -100], [39, -101, 46, -99]);
    const layers = { A: layer, B: layer };
    const prune = (bounds: { s: number; w: number; n: number; e: number }) => pruneAgencyLayers(layers, [a, b], bounds, new Set(), 1)?.dropped;
    // North edge 40.4 (it was 40.35): a viewport from 40.39 up now keeps A.
    expect(prune({ s: 40.39, n: 41, w: -100.2, e: -99.8 })).toEqual(['B']);
    expect(prune({ s: 40.41, n: 41, w: -100.2, e: -99.8 })).toEqual(['A']);
    // East edge -99.5 (it was -99.55).
    expect(prune({ s: 39.9, n: 40.1, w: -99.51, e: -99 })).toEqual(['B']);
    expect(prune({ s: 39.9, n: 40.1, w: -99.49, e: -99 })).toEqual(['A']);
  });

  it('both files import the helper and neither keeps its own pad', () => {
    expect(source('src/hooks/agencyLayerPrune.ts')).toMatch(/from '\.\.\/utils\/agencyBbox'/);
    expect(source('src/hooks/agencyLayerPrune.ts')).not.toMatch(/0\.35|0\.45|function getAgencyBbox/);
    expect(source('src/hooks/useAgencyData.ts')).toMatch(/from '\.\.\/utils\/agencyBbox'/);
    expect(source('src/hooks/useAgencyData.ts')).not.toMatch(/AGENCY_BBOX_PAD|function getAgencyBbox/);
    expect(source('src/utils/agencyBbox.ts')).toMatch(/import \{ AGENCY_BBOX_PAD \} from '\.\.\/\.\.\/shared\/rules\/limits'/);
  });
});

describe('item 3: the faster row gives the number, limited and irregular hold only while no row has one', () => {
  const stop = { stopName: 'Far stop', distanceMeters: 180 };
  const row = (headway: number | null, extra: Partial<NearbyRoute> = {}): NearbyRoute => ({
    rKey: 'ttc::504', routeShortName: '504', displayShortName: null, routeLongName: null, agencyName: 'TTC', agencySlug: 'ttc',
    headway, limited: false, tier: null, nearestStopName: 'King St West at Bathurst St', distanceMeters: 120, ...extra,
  });
  const reading = (headway: number | null, extra: Partial<NearbyRouteReading> = {}): NearbyRouteReading => ({ headway, limited: false, ...extra });

  describe('Nearby routes (the null check)', () => {
    it('both numbered: the faster gives everything, a tie or slower row leaves the first', () => {
      const first = row(12, { sharedHeadway: 10, edgeText: 'until 9 PM', colorHeadway: 15 });
      expect(mergeNearbyRouteReading(first, reading(6, { sharedHeadway: 4, wideRange: true, edgeText: 'from 7 AM' }), stop))
        .toMatchObject({ headway: 6, sharedHeadway: 4, wideRange: true, edgeText: 'from 7 AM', colorHeadway: undefined, limited: false, noRegular: false });
      expect(mergeNearbyRouteReading(first, reading(12, { edgeText: 'from 7 AM' }), stop)).toMatchObject({ headway: 12, edgeText: 'until 9 PM', colorHeadway: 15, limited: false, noRegular: false });
      expect(mergeNearbyRouteReading(first, reading(20, { edgeText: 'from 7 AM' }), stop)).toMatchObject({ headway: 12, edgeText: 'until 9 PM', colorHeadway: 15 });
    });
    it('one numbered: the number wins and the words drop', () => {
      expect(mergeNearbyRouteReading(row(null, { limited: true, noRegular: true }), reading(15, { edgeText: 'from 7 AM' }), stop))
        .toMatchObject({ headway: 15, edgeText: 'from 7 AM', limited: false, noRegular: false });
      expect(mergeNearbyRouteReading(row(15, { edgeText: 'until 9 PM' }), reading(null, { limited: true, noRegular: true }), stop))
        .toMatchObject({ headway: 15, edgeText: 'until 9 PM', limited: false, noRegular: false });
    });
    it('neither numbered: limited holds', () => {
      expect(mergeNearbyRouteReading(row(null), reading(null, { limited: true }), stop)).toMatchObject({ headway: null, limited: true, noRegular: false });
      expect(mergeNearbyRouteReading(row(null, { limited: true }), reading(null), stop)).toMatchObject({ headway: null, limited: true, noRegular: false });
    });
    it('neither numbered: irregular holds', () => {
      expect(mergeNearbyRouteReading(row(null), reading(null, { noRegular: true }), stop)).toMatchObject({ headway: null, limited: false, noRegular: true });
      expect(mergeNearbyRouteReading(row(null, { noRegular: true }), reading(null), stop)).toMatchObject({ headway: null, limited: false, noRegular: true });
      expect(mergeNearbyRouteReading(row(null, { limited: true }), reading(null, { noRegular: true }), stop)).toMatchObject({ limited: true, noRegular: true });
    });
  });

  describe('search suggestions (the HEADWAY_NO_SERVICE_FROM check)', () => {
    // Two routes of one short name fold into one suggestion; each route's reading is the canned one.
    // Named as a hook (it calls one) so the hooks lint rule reads it right; React state isn't used, so it runs outside React.
    const useMergedSuggestion = (first: RouteListDisplay, second: RouteListDisplay) => {
      lists.byRoute = { a: first, b: second };
      const feature = (routeId: string) => ({
        type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
        properties: { routeId, routeShortName: '10', routeLongName: 'Ten', agencyName: 'Demo', day: 'Weekday' },
      });
      const layers = { demo: { type: 'FeatureCollection', features: [feature('a'), feature('b')] } as GeoJSON.FeatureCollection };
      const { notableRoutes } = useSuggestedRoutes({
        nonCorridorLayers: layers, searchFocused: true, drawnAgencySlugs: ['demo'], currentDay: 'Weekday', period: 'midday',
        recentlyViewed: [], compareActive: false, compareSideB: null,
      });
      expect(notableRoutes).toHaveLength(1);
      return notableRoutes[0];
    };

    it('both numbered: the faster gives everything, a tie or slower row leaves the first', () => {
      const first = { headway: 12, limited: false, sharedHeadway: 10, edgeText: 'until 9 PM', colorHeadway: 15 };
      expect(useMergedSuggestion(first, { headway: 6, limited: false, sharedHeadway: 4, wideRange: true, edgeText: 'from 7 AM' }))
        .toMatchObject({ headway: 6, sharedHeadway: 4, wideRange: true, edgeText: 'from 7 AM', colorHeadway: undefined, limited: false, noRegular: false });
      expect(useMergedSuggestion(first, { headway: 12, limited: false, edgeText: 'from 7 AM' })).toMatchObject({ headway: 12, edgeText: 'until 9 PM', colorHeadway: 15, limited: false, noRegular: false });
      expect(useMergedSuggestion(first, { headway: 20, limited: false, edgeText: 'from 7 AM' })).toMatchObject({ headway: 12, edgeText: 'until 9 PM', colorHeadway: 15 });
    });
    it('one numbered: the number wins and the words drop', () => {
      expect(useMergedSuggestion({ headway: null, limited: true, noRegular: true }, { headway: 15, limited: false, edgeText: 'from 7 AM' }))
        .toMatchObject({ headway: 15, edgeText: 'from 7 AM', limited: false, noRegular: false });
      expect(useMergedSuggestion({ headway: 15, limited: false, edgeText: 'until 9 PM' }, { headway: null, limited: true, noRegular: true }))
        .toMatchObject({ headway: 15, edgeText: 'until 9 PM', limited: false, noRegular: false });
    });
    it('neither numbered: limited holds, as the no-service number', () => {
      expect(useMergedSuggestion({ headway: null, limited: false }, { headway: null, limited: true })).toMatchObject({ headway: HEADWAY_NO_SERVICE_FROM, limited: true, noRegular: false });
      expect(useMergedSuggestion({ headway: null, limited: true }, { headway: null, limited: false })).toMatchObject({ headway: HEADWAY_NO_SERVICE_FROM, limited: true, noRegular: false });
    });
    it('neither numbered: irregular holds', () => {
      expect(useMergedSuggestion({ headway: null, limited: false, noRegular: true }, { headway: null, limited: false })).toMatchObject({ headway: HEADWAY_NO_SERVICE_FROM, limited: false, noRegular: true });
      expect(useMergedSuggestion({ headway: null, limited: false }, { headway: null, limited: false, noRegular: true })).toMatchObject({ headway: HEADWAY_NO_SERVICE_FROM, limited: false, noRegular: true });
    });
  });

  it('the rule is written once, with each caller passing its own number check', async () => {
    const { foldFasterRow } = await import('../utils/fasterRowRule');
    const present = (h: number | null) => h != null;
    const below = (h: number) => h < HEADWAY_NO_SERVICE_FROM;
    expect(foldFasterRow(12, 6, present)).toEqual({ takesReading: true, holdsWords: false });
    expect(foldFasterRow(6, 6, present)).toEqual({ takesReading: false, holdsWords: false });
    expect(foldFasterRow(6, 12, present)).toEqual({ takesReading: false, holdsWords: false });
    expect(foldFasterRow<number | null>(null, 15, present)).toEqual({ takesReading: true, holdsWords: false });
    expect(foldFasterRow<number | null>(15, null, present)).toEqual({ takesReading: false, holdsWords: false });
    expect(foldFasterRow<number | null>(null, null, present)).toEqual({ takesReading: false, holdsWords: true });
    expect(foldFasterRow(15, 998, below)).toEqual({ takesReading: false, holdsWords: false });
    expect(foldFasterRow(HEADWAY_NO_SERVICE_FROM, 15, below)).toEqual({ takesReading: true, holdsWords: false });
    expect(foldFasterRow(15, HEADWAY_NO_SERVICE_FROM, below)).toEqual({ takesReading: false, holdsWords: false });
    expect(foldFasterRow(HEADWAY_NO_SERVICE_FROM, HEADWAY_NO_SERVICE_FROM, below)).toEqual({ takesReading: false, holdsWords: true });
    for (const file of ['src/utils/nearbyRouteMerge.ts', 'src/components/Interval/sidebar/useSuggestedRoutes.ts']) {
      expect(source(file)).toMatch(/foldFasterRow\(/);
    }
    expect(source('src/components/Interval/sidebar/useSuggestedRoutes.ts')).toMatch(/h < HEADWAY_NO_SERVICE_FROM/);
    expect(source('src/components/Interval/sidebar/useSuggestedRoutes.ts')).not.toMatch(/existing\.headway >= HEADWAY_NO_SERVICE_FROM/);
  });
});

describe('item 4: one upper-middle median', () => {
  it('odd, even and empty lists', async () => {
    const { upperMedian } = await import('../utils/upperMedian');
    expect(upperMedian([5, 1, 3])).toBe(3);
    expect(upperMedian([4, 1, 3, 2])).toBe(3);
    expect(upperMedian([10, 20])).toBe(20);
    expect(upperMedian([7])).toBe(7);
    expect(upperMedian([])).toBe(0);
    const list = [9, 2, 4];
    upperMedian(list);
    expect(list).toEqual([9, 2, 4]);
  });
  it('servicePatterns imports it and keeps no copy; the shared averaging median is not used there', () => {
    const text = source('src/utils/servicePatterns.ts');
    expect(text).toMatch(/import \{ upperMedian \} from '\.\/upperMedian'/);
    expect(text).not.toMatch(/(function|const) median\b|segmentStats/);
  });
  // CIV-5631 (accuracy first, DECISIONS 2026-12-14): the gaps chart reads the timetable's gap with the one median instead.
  it('the gaps chart reads the one median (CIV-5631)', () => {
    const text = source('src/components/charts/GapsChart.tsx');
    expect(text).toMatch(/import \{ median \} from '\.\.\/\.\.\/\.\.\/shared\/segmentStats'/);
    expect(text).not.toMatch(/upperMedian/);
  });
});

describe('item 5: one cache-fetch-store helper for the geo worker', () => {
  const posted: Array<Record<string, unknown>> = [];
  let handler: (e: { data: Record<string, unknown> }) => Promise<void>;
  const fetched: string[] = [];
  const answers: Record<string, { ok: boolean; status: number; body?: unknown }> = {};

  beforeEach(async () => {
    idb.store.clear();
    posted.length = 0;
    fetched.length = 0;
    vi.stubGlobal('self', {
      addEventListener: (_type: string, fn: typeof handler) => { handler = fn; },
      postMessage: (message: Record<string, unknown>) => { posted.push(message); },
    });
    vi.stubGlobal('fetch', async (url: string, init: { cache: string; signal?: unknown }) => {
      fetched.push(`${url} ${init.cache} ${init.signal ? 'signal' : 'no-signal'}`);
      const a = answers[url];
      return { ok: a.ok, status: a.status, json: async () => structuredClone(a.body) };
    });
    vi.resetModules();
    await import('../lib/geoWorker');
  });
  afterEach(() => vi.unstubAllGlobals());

  const fc = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { routeId: 'r1' } }] });
  const sentProps = (m: Record<string, unknown>) => ((m.data as GeoJSON.FeatureCollection).features[0].properties) as Record<string, unknown>;
  const storedProps = (key: string) => ((idb.store.get(key) as GeoJSON.FeatureCollection).features[0].properties) as Record<string, unknown>;

  it('the message handler tags the agency name, stores the tagged copy, and sends it', async () => {
    answers['https://x.test/a.json?v=w1'] = { ok: true, status: 200, body: fc() };
    await handler({ data: { type: 'geo', slug: 'a', url: 'https://x.test/a.json', name: 'Agency A', weekVer: 'w1' } });
    expect(fetched).toEqual(['https://x.test/a.json?v=w1 default signal']);
    expect(storedProps('a-w1')).toEqual({ routeId: 'r1', agencyName: 'Agency A' });
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ slug: 'a', type: 'geo', success: true, normalized: true, part: 0, parts: 1 });
    expect(sentProps(posted[0])).toMatchObject({ routeId: 'r1', agencyName: 'Agency A' });
  });

  it('corridors are tagged with the agency slug and stored under their own key', async () => {
    answers['https://x.test/c.json?v=w1'] = { ok: true, status: 200, body: fc() };
    await handler({ data: { type: 'corridors', slug: 'a', url: 'https://x.test/c.json', name: 'Agency A', weekVer: 'w1' } });
    expect(storedProps('a-corridors-w1')).toEqual({ routeId: 'r1', agencySlug: 'a' });
    expect(posted[0]).toMatchObject({ slug: 'a', type: 'corridors', success: true, normalized: false });
  });

  it('a stored copy is sent as it is, with no fetch', async () => {
    idb.store.set('a-w1', fc());
    await handler({ data: { type: 'geo', slug: 'a', url: 'https://x.test/a.json', name: 'Agency A', weekVer: 'w1' } });
    expect(fetched).toEqual([]);
    expect(sentProps(posted[0]).agencyName).toBeUndefined();
  });

  it('a missing file answers with its status and stores nothing', async () => {
    answers['https://x.test/gone.json?v=w1'] = { ok: false, status: 404 };
    await handler({ data: { type: 'geo', slug: 'a', url: 'https://x.test/gone.json', name: 'Agency A', weekVer: 'w1' } });
    expect(posted).toEqual([{ slug: 'a', type: 'geo', success: false, error: 'HTTP 404', status: 404 }]);
    expect(idb.store.size).toBe(0);
  });

  it('a url that already carries a version is fetched as it is', async () => {
    answers['https://x.test/r.json?v=7'] = { ok: true, status: 200, body: fc() };
    await handler({ data: { type: 'geo', slug: 'a', url: 'https://x.test/r.json?v=7', name: 'Agency A', weekVer: 'w1' } });
    expect(fetched).toEqual(['https://x.test/r.json?v=7 default signal']);
  });

  it('a day file is stored as published (no tag), and its answer is tagged', async () => {
    answers['https://x.test/d.json?v=w1'] = { ok: true, status: 200, body: fc() };
    await handler({ data: { type: 'geo-days', slug: 'a', key: 'k', name: 'Agency A', weekVer: 'w1', parts: [['https://x.test/d.json', 'weekday']] } });
    expect(storedProps('a-day-weekday-w1')).toEqual({ routeId: 'r1' });
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ slug: 'a', key: 'k', type: 'geo', success: true, normalized: true });
    expect(sentProps(posted[0])).toMatchObject({ routeId: 'r1', agencyName: 'Agency A' });
  });

  it('a missing day file answers with its status and the key', async () => {
    answers['https://x.test/nod.json?v=w1'] = { ok: false, status: 500 };
    await handler({ data: { type: 'geo-days', slug: 'a', key: 'k', name: 'Agency A', weekVer: 'w1', parts: [['https://x.test/nod.json', 'weekday']] } });
    expect(posted).toEqual([{ slug: 'a', key: 'k', type: 'geo', success: false, error: 'HTTP 500', status: 500 }]);
  });

  it('the helper keeps the 60 s timeout once, and the worker keeps no fetch of its own', async () => {
    expect(source('src/lib/cachedFetch.ts').match(/60_000/g)).toHaveLength(1);
    const worker = source('src/lib/geoWorker.ts');
    expect(worker).toMatch(/readCachedOrFetch/);
    expect(worker).not.toMatch(/60_000|idbGet|idbSet|fetch\(|function readFile/);
  });
});
