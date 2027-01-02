/**
 * CIV-1840: the same agency read through the disk store and the in-memory store must give equal tool results, so a
 * hosted store (R2) can be swapped in without the answers changing.
 */
import '../src/test/savedReads';
import { NEARBY_SEARCH_METERS } from '../shared/rules/limits';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PERIOD_KEYS } from '../shared/config';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: 's1', stopName: 'Dufferin Station', routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.401, 43.701] }, properties: { stopId: 's2', stopName: 'Dufferin St at Bloor St', routeIds: ['29'] } },
];
const features = [...lineFeatures, ...stopFeatures];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

async function results(data: typeof import('./atlasData')) {
  const a = (await data.findAgency('FX'))!;
  const rows = await data.routeList(a, 'Weekday');
  const r = await data.routeWithRows(a, 'Weekday', data.findRoute(rows, '29')!);
  return {
    agency: a.name,
    available: (await data.availableAgencies()).map(x => x.slug),
    routes: rows.map(x => x.name),
    periods: PERIOD_KEYS.map(k => data.periodFigure(r, k)),
    service: data.serviceSpan(r),
    branches: await data.branchesOf(a, 'Weekday', r),
    meeting: await data.routesMeeting(a, 'Weekday', 'midday', 20),
    byHours: await data.routesByHours(a, 'Weekday', 1320, null),
    near: await data.routesNear(a, 'Dufferin', NEARBY_SEARCH_METERS, async r => r.span),
    stopChoices: await data.stopFrequency(a, 'Dufferin', 'Weekday'),
    stop: await data.stopFrequency(a, 'Dufferin Station', 'Weekday'),
    agenciesNear: await data.agenciesNear('Toronto', 60),
  };
}

describe('Atlas Studio MCP stores (CIV-1840)', () => {
  it('give the same tool results from the disk store and the memory store', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-mcp-'));
    mkdirSync(join(root, 'public/data'), { recursive: true });
    mkdirSync(join(root, 'config/agencies'), { recursive: true });
    mkdirSync(join(root, 'tmp/process-preview/fixture'), { recursive: true });
    writeFileSync(join(root, 'public/data/catalog-public.json'), JSON.stringify({ agencies: [AGENCY] }));
    writeFileSync(join(root, 'config/agencies/fixture.json'), JSON.stringify({ shortName: 'FX' }));
    writeFileSync(join(root, 'tmp/process-preview/fixture/fixture.json'), JSON.stringify({ type: 'FeatureCollection', features }));
    process.env.ATLAS_ROOT = root;
    process.env.ATLAS_MCP_DATA_DIR = join(root, 'nowhere');
    const data = await import('./atlasData');
    const { diskStore } = await import('./diskStore');
    data.useStore(diskStore());
    const fromDisk = await results(data);
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify(features)) } }));
    const fromMemory = await results(data);
    expect(fromMemory).toEqual(fromDisk);
    // The split release: files made from the same data, read back through the split store.
    const { agencyFiles } = await import('./splitBuild');
    const files = new Map<string, unknown>(await agencyFiles(AGENCY));
    files.set(splitPaths.manifest, { releaseId: 'test', builtAt: '', agencies: ['fixture'] });
    files.set(splitPaths.catalog, [AGENCY]);
    files.set(splitPaths.meta, { fixture: { shortName: 'FX', parentAgency: null } });
    // CIV-3289: the release-wide places file, as splitRelease makes it while the route file is loaded.
    files.set(splitPaths.places, { fixture: await data.agencyPlacesOf('fixture') });
    data.useStore(splitStore(async path => (files.has(path) ? JSON.parse(JSON.stringify(files.get(path))) : null)));
    expect(await results(data)).toEqual(fromDisk);
    expect(fromDisk.routes).toEqual(['29']);
    expect(fromDisk.near.routes.length).toBeGreaterThan(0);
    // CIV-2060: a place matching two stop names asks which; one name gives the stop card's routes.
    expect(fromDisk.stopChoices.matched).toBeNull();
    expect('choices' in fromDisk.stopChoices && fromDisk.stopChoices.choices).toEqual(expect.arrayContaining(['Dufferin Station', 'Dufferin St at Bloor St']));
    expect(fromDisk.stop.matched).toBe('Dufferin Station');

  });
});

describe('an agency\'s own direction settings (CIV-6277)', () => {
  it('reach the hosted reader through the release\'s meta file, so both MCPs name a direction as the route card does', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-mcp-'));
    mkdirSync(join(root, 'public/data'), { recursive: true });
    mkdirSync(join(root, 'config/agencies'), { recursive: true });
    writeFileSync(join(root, 'public/data/catalog-public.json'), JSON.stringify({ agencies: [AGENCY] }));
    writeFileSync(join(root, 'config/agencies/fixture.json'), JSON.stringify({ shortName: 'FX', directionLabels: { 29: { 1: 'Inbound' } }, directionHeadsigns: { 29: { 0: 'The Arc - Massena' } } }));
    process.env.ATLAS_ROOT = root;
    vi.resetModules();
    const { diskStore } = await import('./diskStore');
    const { useStore } = await import('./atlasData');
    const { directionOverridesOf } = await import('./atlasData/catalog');
    const own = { directionLabels: { 1: 'Inbound' }, directionHeadsigns: { 0: 'The Arc - Massena' } };
    const disk = diskStore();
    useStore(disk);
    expect(await directionOverridesOf('fixture', '29')).toEqual(own);
    // The daily deploy writes meta.json from the disk store (splitRelease.ts); the Worker reads it back through splitStore.
    const written = JSON.stringify(Object.fromEntries(await disk.meta()));
    useStore(splitStore(async path => (path === splitPaths.meta ? JSON.parse(written) : null)));
    expect(await directionOverridesOf('fixture', '29')).toEqual(own);
    expect(await directionOverridesOf('fixture', '30')).toEqual({ directionLabels: undefined, directionHeadsigns: undefined });
    expect(readFileSync(join(import.meta.dirname, 'splitRelease.ts'), 'utf8')).toContain('put(splitPaths.meta, Object.fromEntries(meta))');
  });
});

describe('the pure tool code (CIV-1840)', () => {
  it('imports no file, process or pipeline module, so a Worker can import it', () => {
    const src = readFileSync(join(import.meta.dirname, 'atlasData.ts'), 'utf8');
    const imports = [...src.matchAll(/^(?:import|export)[^'\n]*from '([^']+)'/gm)].map(m => m[1]);
    expect(imports.filter(i => i.startsWith('node:') || /pipeline\/|diskStore|localData/.test(i))).toEqual([]);
  });
});

describe('a parent agency is one entry in the tools (CIV-1963)', () => {
  it('finds MTA New York by name and counts a route in two of its feeds once', async () => {
    const data = await import('./atlasData');
    const feed = (slug: string) => ({ ...AGENCY, slug, name: slug.toUpperCase(), parentAgency: 'mta-new-york' });
    const copy = () => JSON.parse(JSON.stringify(features));
    data.useStore(memoryStore({
      catalog: [feed('nyct-bus-manhattan'), feed('mta-bus-company'), AGENCY],
      meta: { 'nyct-bus-manhattan': { shortName: '', parentAgency: 'MTA New York' }, 'mta-bus-company': { shortName: '', parentAgency: 'MTA New York' }, fixture: { shortName: 'FX', parentAgency: null } },
      files: { 'nyct-bus-manhattan': copy(), 'mta-bus-company': copy(), fixture: copy() },
    }));
    const entry = (await data.findAgencyEntry('MTA New York'))!;
    expect([entry.name, entry.members.map(m => m.slug)]).toEqual(['MTA New York', ['nyct-bus-manhattan', 'mta-bus-company']]);
    const one = await data.routesMeeting((await data.findAgency('FX'))!, 'Weekday', 'midday', 20);
    expect(await data.entryRoutesMeeting(entry, 'Weekday', 'midday', 20)).toEqual(one);
    expect((await data.agenciesNear('Toronto', 60))!.agencies.map(a => a.name)).toEqual(['MTA New York', 'Fixture Transit']);
    // list_agencies: one row for the parent; include_parts also lists its feeds (#1625).
    const { handlers } = await import('./tools');
    const plain = await handlers.list_agencies({ query: 'MTA' }) as { agencies: string[]; parts?: unknown };
    expect([plain.agencies.length, plain.agencies[0].startsWith('MTA New York |'), plain.parts]).toEqual([1, true, undefined]);
    const withParts = await handlers.list_agencies({ query: 'MTA', include_parts: true }) as { parts: Record<string, string[]> };
    expect(withParts.parts['MTA New York'].map(p => p.split(' | ')[0])).toEqual(['NYCT-BUS-MANHATTAN', 'MTA-BUS-COMPANY']);
  });
});

describe('routes_at_frequency counts as the map filter does (CIV-2014, #1643)', () => {
  // Route 29 as recorded, and a copy (929) whose last midday wait breaks the 20 and 30 grades (CIV-238 bits 4 + 8).
  const broken = lineFeatures.map(f => ({ ...f, properties: { ...f.properties, routeId: '929', routeShortName: '929', routeEdgeWaitFailByPeriod: { midday: 12 } } }));
  const files = { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...broken, ...stopFeatures])) };

  it('lists exactly the routes routePassesHeadwayFilter passes, for every period and threshold', async () => {
    const data = await import('./atlasData');
    const { routePassesHeadwayFilter } = await import('../shared/routeHeadwayFilter');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files }));
    const a = (await data.findAgency('FX'))!;
    const routes = await data.routesOn(a, 'Weekday');
    expect(routes.map(r => r.name).sort()).toEqual(['29', '929']);
    for (const period of PERIOD_KEYS) {
      for (const every of [5, 10, 12, 15, 17, 20, 25, 30, 45, 60]) {
        const map = routes.filter(r => routePassesHeadwayFilter(r.rows, period, undefined, every)).map(r => r.name).sort();
        const mcp = (await data.routesMeeting(a, 'Weekday', period, every)).meeting.map(m => m.route).sort();
        expect(mcp, `${period} every ${every}`).toEqual(map);
      }
    }
    // The broken copy keeps its number but is left out where its last wait breaks the grade, as the map hides it.
    expect((await data.routesMeeting(a, 'Weekday', 'midday', 20)).meeting.map(m => m.route)).toEqual(['29']);
    expect((await data.routesMeeting(a, 'Weekday', 'midday', 60)).meeting.map(m => m.route).sort()).toEqual(['29', '929']);
  });

  it('with no route meeting the figure, names the most frequent route running and the counts (CIV-4325, #2218)', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files }));
    const { handlers } = await import('./tools');
    const none = await handlers.routes_at_frequency({ agency: 'FX', period: 'midday', every: 1, day: 'Weekday' }) as { meeting: unknown[]; routesRunningInPeriod: number; mostFrequentRunning?: Array<{ route: string; waitMinutes: number }>; noneMeetingNote?: string };
    expect(none.meeting).toEqual([]);
    expect(none.routesRunningInPeriod).toBeGreaterThan(0);
    const best = (await data.routesMeeting((await data.findAgency('FX'))!, 'Weekday', 'midday', 1)).best;
    expect(none.mostFrequentRunning?.map(r => r.route)).toEqual(best.map(r => r.route));
    expect(none.noneMeetingNote).toMatch(/most frequent route running/);
    const some = await handlers.routes_at_frequency({ agency: 'FX', period: 'midday', every: 60, day: 'Weekday' }) as { mostFrequentRunning?: unknown };
    expect(some.mostFrequentRunning).toBeUndefined();
  });

  it('names the typical-wait basis beside the meeting count, not network_history\'s slowest-wait basis (CIV-5869)', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files }));
    const { handlers } = await import('./tools');
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    const { FIGURE_LABELS } = await import('./toolHelpers');
    const out = await handlers.routes_at_frequency({ agency: 'FX', period: 'midday', every: 60, day: 'Weekday' }) as { figureNote: string };
    expect(out.figureNote).toBe(MCP_ANSWER_NOTES.routesAtFrequencyFigure(FIGURE_LABELS.typical));
    expect(out.figureNote).toMatch(/meeting is counted on that typical-wait basis/);
    expect(out.figureNote).toMatch(/never as the same measure as network_history's slowest-wait counts/);
  });

  it('counts a route as meeting only where its shown figure meets the figure asked (#1952, CIV-4390)', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files }));
    const { handlers } = await import('./tools');
    const a = (await data.findAgency('FX'))!;
    for (const period of PERIOD_KEYS) {
      for (const every of [5, 10, 12, 15, 20, 30, 60]) {
        const res = await handlers.routes_at_frequency({ agency: 'FX', period, every, day: 'Weekday' }) as { meeting: Array<{ route: string; map: { shown: string } }>; shownSlowerThanAsked?: Array<{ route: string; map: { shown: string } }> };
        const filter = (await data.routesMeeting(a, 'Weekday', period, every)).meeting.map(m => m.route).sort();
        for (const m of res.meeting) expect(data.shownMeets(m.map.shown, every), `${period} every ${every} ${m.route} "${m.map.shown}"`).toBe(true);
        for (const m of res.shownSlowerThanAsked ?? []) expect(data.shownMeets(m.map.shown, every)).toBe(false);
        // Nothing the filter passes is lost: each is meeting or listed apart.
        expect([...res.meeting, ...res.shownSlowerThanAsked ?? []].map(m => m.route).sort(), `${period} every ${every}`).toEqual(filter);
        // #1891: where the two differ, the answer gives the count rank_agencies and compare_agencies give, and compare_agencies says why.
        const { routesMeetingOnMap: onMap } = res as { routesMeetingOnMap?: number };
        expect(onMap).toBe(res.shownSlowerThanAsked?.length ? filter.length : undefined);
        const compared = await handlers.compare_agencies({ agencies: ['FX'], period, every, day: 'Weekday' }) as { agencies: Array<{ routesMeeting: number }>; countNote: string };
        expect(compared.agencies[0].routesMeeting).toBe(filter.length);
        expect(compared.countNote).toContain('shownSlowerThanAsked');
      }
    }
  });

  it('ranking reads the same decision from its wait files', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files }));
    const a = (await data.findAgency('FX'))!;
    const summaries = await data.routeList(a, 'Weekday');
    const index = summaries.map(r => {
      const breaks = Object.fromEntries(PERIOD_KEYS.flatMap(k => r.figures[k].filter!.breaks ? [[k, r.figures[k].filter!.breaks]] : []));
      return { route: r.name, name: r.longName, wait: Object.fromEntries(PERIOD_KEYS.map(k => [k, r.figures[k].filter!.wait])), ...(Object.keys(breaks).length ? { breaks } : {}) };
    });
    const waits = data.waitsOf(index);
    const midday = PERIOD_KEYS.indexOf('midday');
    for (const every of [10, 15, 17, 20, 30, 60]) {
      const ranked = summaries.filter((_, i) => data.rankWaitPasses(waits[i][midday], every)).map(r => r.name);
      expect(ranked, `every ${every}`).toEqual(summaries.filter(r => data.figurePasses(r.figures.midday, every)).map(r => r.name));
    }
    // A wait file written before the readings (plain numbers) still counts by its number.
    expect(data.rankWaitPasses(16, 20)).toBe(true);
    expect(data.rankWaitPasses([16, 12], 20)).toBe(false);
  });
});

describe('list_agencies near measures to where an agency runs (CIV-3289)', () => {
  // A corridor whose area centre is 70 km from the city it serves (Hudson Link: centre at Poughkeepsie, stops in White Plains).
  const corridor = { slug: 'corridor', name: 'Corridor Link', region: 'New York', lastFeedExpiry: '20271231', center: [41.73, -73.94] as [number, number] };
  const line = { geometry: { type: 'LineString', coordinates: [[-74.15, 41.08], [-73.77, 41.03]] }, properties: { routeId: 'H1', routeShortName: 'H1', day: 'Weekday', headway: 30, tier: '30' } };
  const stop = { geometry: { type: 'Point', coordinates: [-73.77, 41.03] as [number, number] }, properties: { stopId: 'wp', stopName: 'White Plains TransCenter', routeIds: ['H1'] } };

  it('lists an agency whose stops are near the city though its centre is far', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [corridor], meta: { corridor: { shortName: 'CL', parentAgency: null } }, files: { corridor: JSON.parse(JSON.stringify([line, stop])) } }));
    const res = await data.agenciesNear('White Plains, New York', 20);
    expect(res?.agencies.map(a => a.name)).toEqual(['Corridor Link']);
    expect(res?.agencies[0].km).toBeLessThanOrEqual(1);
  });

  // CIV-4786: "METRA" is Muscogee County's own name and "Metra" is Metra (Chicago)'s; a casing that settles neither
  // keeps the first match but says the other agency the name also matches.
  it('measures an exact-case agency name from that agency, and notes the other match on a tie', async () => {
    const data = await import('./atlasData');
    const chicago = { ...AGENCY, slug: 'metra', name: 'Metra (Chicago)', cities: [] as string[], center: [41.878, -87.63] as [number, number] };
    const muscogee = { ...AGENCY, slug: 'muscogee-county', name: 'METRA', cities: [] as string[], center: [32.46, -84.93] as [number, number] };
    data.useStore(memoryStore({ catalog: [chicago, muscogee], files: {} }));
    const upper = await data.agenciesNear('METRA', 60);
    expect(upper?.near).toBe('METRA');
    expect(upper?.agencies.map(a => a.name)).toEqual(['METRA']);
    expect(upper?.note).toBeUndefined();
    expect((await data.agenciesNear('Metra', 60))?.near).toBe('Metra (Chicago)');
    const tied = await data.agenciesNear('metra', 60);
    expect(tied?.near).toBe('Metra (Chicago)');
    expect(tied?.note).toBe('"metra" also matches the agency METRA; to measure from its area instead, give its full name.');
  });

  it('reads the split release places file, and falls back to the centre on a release built before it', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [corridor], meta: { corridor: { shortName: 'CL', parentAgency: null } }, files: { corridor: JSON.parse(JSON.stringify([line, stop])) } }));
    const places = { corridor: await data.agencyPlacesOf('corridor') };
    const base = new Map<string, unknown>([
      [splitPaths.manifest, { releaseId: 'test', builtAt: '', agencies: ['corridor'] }],
      [splitPaths.catalog, [corridor]],
      [splitPaths.meta, { corridor: { shortName: 'CL', parentAgency: null } }],
    ]);
    const withPlaces = new Map([...base, [splitPaths.places, places]]);
    data.useStore(splitStore(async path => (withPlaces.has(path) ? JSON.parse(JSON.stringify(withPlaces.get(path))) : null)));
    expect((await data.agenciesNear('White Plains, New York', 20))?.agencies.map(a => a.name)).toEqual(['Corridor Link']);
    data.useStore(splitStore(async path => (base.has(path) ? JSON.parse(JSON.stringify(base.get(path))) : null)));
    expect((await data.agenciesNear('White Plains, New York', 20))?.agencies).toEqual([]);
  });

  // CIV-5169 (Atlas-Internal#1600): the places file kept one point per 5 km cell, so Hamilton Street Railway read 3 km from the
  // city of Hamilton (its nearest stop: 0.02 km) and Burlington Transit, 1.4 km off, closer. The grid is now about 1 km, and
  // list_agencies near still reads one places file a call, never an agency's own files (the hosted Worker's subrequest cap).
  it('puts the agency with a stop at the city first, from the places file alone', async () => {
    const data = await import('./atlasData');
    const { placesNamed } = await import('./places');
    const city = placesNamed('Hamilton, Ontario')[0];
    const pt = (id: string, lat: number, lon: number) => ({ geometry: { type: 'Point', coordinates: [lon, lat] as [number, number] }, properties: { stopId: id, stopName: id, routeIds: ['H1'] } });
    const route = (lat: number, lon: number) => ({ ...line, geometry: { type: 'LineString', coordinates: [[lon, lat], [lon + 0.0002, lat]] } });
    // HSR: its first stop 3 km north in the same old 5 km cell, then one at the city. Burlington: its nearest stop 1.4 km off.
    const hsr = { ...corridor, slug: 'hsr', name: 'Hamilton Street Railway', region: 'Ontario', center: [city.lat, city.lon] as [number, number] };
    const burl = { ...corridor, slug: 'burl', name: 'Burlington Transit', region: 'Ontario', center: [city.lat + 0.07, city.lon + 0.05] as [number, number] };
    const files = {
      hsr: JSON.parse(JSON.stringify([route(city.lat + 0.027, city.lon), pt('n', city.lat + 0.027, city.lon), pt('c', city.lat, city.lon)])),
      burl: JSON.parse(JSON.stringify([route(city.lat + 0.0126, city.lon), pt('b', city.lat + 0.0126, city.lon)])),
    };
    const meta = { hsr: { shortName: 'HSR', parentAgency: null }, burl: { shortName: 'BT', parentAgency: null } };
    data.useStore(memoryStore({ catalog: [hsr, burl], meta, files }));
    const places = { hsr: await data.agencyPlacesOf('hsr'), burl: await data.agencyPlacesOf('burl') };
    const split = new Map<string, unknown>([
      [splitPaths.manifest, { releaseId: 'test', builtAt: '', agencies: ['hsr', 'burl'] }],
      [splitPaths.catalog, [hsr, burl]], [splitPaths.meta, meta], [splitPaths.places, places],
    ]);
    const read: string[] = [];
    data.useStore(splitStore(async path => { read.push(path); return split.has(path) ? JSON.parse(JSON.stringify(split.get(path))) : null; }));
    const res = await data.agenciesNear('Hamilton, Ontario', 20);
    expect(res?.agencies.map(a => [a.name, a.km])).toEqual([['Hamilton Street Railway', 0], ['Burlington Transit', 1]]);
    // Guard: no agency's own files are read for a near list, whatever the radius holds.
    expect(read.filter(p => p.startsWith('agencies/'))).toEqual([]);
  });

  it('finds towns of 20,000 to 49,999 (Poughkeepsie, Eureka)', async () => {
    const { placesNamed } = await import('./places');
    expect(placesNamed('Poughkeepsie, New York')[0]).toMatchObject({ name: 'Poughkeepsie', region: 'New York' });
    expect(placesNamed('Eureka, California')[0]).toMatchObject({ name: 'Eureka', region: 'California' });
    // A larger place of the same name still comes first.
    expect(placesNamed('Arlington')[0].population).toBeGreaterThanOrEqual(50_000);
  });
});

describe('list_agencies with no filter counts what the Agencies page counts (#2070)', () => {
  it('gives the whole count, then how many this server answers for and why the rest are left out', async () => {
    const data = await import('./atlasData');
    const { agencyCount } = await import('../shared/agencyGroups');
    const copy = () => JSON.parse(JSON.stringify(features));
    const feed = (slug: string, parentAgency?: string) => ({ ...AGENCY, slug, name: slug.toUpperCase(), ...(parentAgency ? { parentAgency } : {}) });
    // Two MTA feeds (one agency), one left out by its data terms (wmata), one with no schedules here (nofiles), and fixture.
    const catalog = [feed('nyct-bus-manhattan', 'mta-new-york'), feed('mta-bus-company', 'mta-new-york'), feed('wmata'), feed('nofiles'), AGENCY];
    data.useStore(memoryStore({ catalog, files: { 'nyct-bus-manhattan': copy(), 'mta-bus-company': copy(), wmata: copy(), fixture: copy() } }));
    const { handlers } = await import('./tools');
    const res = await handlers.list_agencies({}) as { agencies: number; answeredHere?: number; notAnsweredHere?: string };
    expect(res.agencies).toBe(agencyCount(catalog));
    expect(res.agencies).toBe(4);
    expect(res.answeredHere).toBe(2);
    expect(res.notAnsweredHere).toBe("This server answers for 2 of them: 1 left out because their data terms don't allow Atlas to serve their data to other tools (the Atlas map still shows them); 1 with no schedules on this server.");
  });

  it('says nothing more when it answers for every agency', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], files: { fixture: JSON.parse(JSON.stringify(features)) } }));
    const { handlers } = await import('./tools');
    // CIV-4790: besides the count it gives the site's own totals (totalsSharesRanks-4790.test.ts); no answeredHere or why-fields about the count.
    const { totals, ...rest } = await handlers.list_agencies({}) as { totals: unknown } & Record<string, unknown>;
    expect(rest).toEqual({ agencies: 1, note: 'Filter by name or city, region or country to list them.' });
    expect(totals).toBeDefined();
  });
});
