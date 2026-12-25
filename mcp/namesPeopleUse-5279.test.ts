/**
 * CIV-5279: about 100 names people really use were tried on the hosted MCP. The worst were answered for something else without
 * saying so; they are here with names that were right and must stay right. The agencies' other names come from their real configs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';
import * as data from './atlasData';
import { routesBeginning } from './atlasData/routes';
import { serverHandlers } from './serverTools';

const root = join(import.meta.dirname, '..');
type Config = { shortName?: string; searchAliases?: string[]; formerNames?: string[]; fullNames?: string[]; cities?: string[]; region?: string };
const config = (slug: string) => JSON.parse(readFileSync(join(root, 'config/agencies', `${slug}.json`), 'utf8')) as Config;
/** Slug, the name Atlas shows, weekday rail routes, and its weekday routes as [number, name]. */
const AGENCIES: Array<[string, string, number, Array<[string, string | null]>]> = [
  ['mbta', 'Massachusetts Bay Transportation Authority', 5, [['Red', 'Red Line'], ['B', 'Green Line B'], ['C', 'Green Line C'], ['1', 'Harvard - Nubian']]],
  ['port-authority-pa', 'Pittsburgh Regional Transit', 3, [['BLUE', 'Blue Line - Overbrook']]],
  ['norwalk-transit-district', 'Norwalk Transit District', 0, [['11', 'Main Avenue']]],
  ['ontario-northland', 'Ontario Northland', 0, [['400', 'Toronto - Cochrane']]],
  ['via', 'VIA Metropolitan Transit (San Antonio)', 0, [['100', 'Primo']]],
  ['lawrence-ku', 'Lawrence Transit / KU on Wheels', 0, [['1', 'Downtown']]],
  ['lavta', 'Livermore Amador Valley Transit Authority', 0, [['10R', 'Rapid']]],
  ['cta', 'Chicago Transit Authority (CTA)', 8, [['Blue', 'Blue Line'], ['60', 'Blue Island']]],
  ['septa', 'SEPTA (Philadelphia)', 2, [['L', 'Market-Frankford Line'], ['B1', 'Broad Street Line Local']]],
  ['octranspo', 'OC Transpo (Ottawa)', 2, [['1', "Blair ↔ Tunney's Pasture"], ['2', 'Bayview ↔ Limebank'], ['10', 'Hurdman']]],
  ['translink', 'TransLink (Vancouver)', 3, [['', 'Expo Line'], ['', 'Canada Line'], ['099', 'Commercial-Broadway/UBC (B-Line)']]],
  ['ttc', 'Toronto Transit Commission (TTC)', 4, [['1', 'Yonge-University'], ['504', 'King'], ['36', 'Finch West'], ['6', 'Finch West Line'], ['501', 'Queen']]],
  ['path', 'PATH (Port Authority Trans-Hudson)', 4, [['HOB-33', 'Hoboken - 33rd Street']]],
  ['sfmta', 'SFMTA - Muni', 7, [['N', 'Judah']]],
  ['go', 'GO Transit', 7, [['LW', 'Lakeshore West'], ['18', 'Lakeshore West']]],
  ['upexpress', 'UP Express', 1, [['UP', 'Union Pearson']]],
  ['sudbury', 'Greater Sudbury Transit', 0, [['1', 'Main Line']]],
  ['bart', 'BART (Bay Area Rapid Transit)', 5, [['Red-N', 'Richmond']]],
  ['wmata', 'WMATA (Washington, DC)', 6, [['RED', 'Metrorail Red Line']]],
  ['embark', 'Embark (Oklahoma City)', 0, [['1', 'North']]],
];
const catalog = AGENCIES.map(([slug, name]) => { const c = config(slug); return { slug, name, region: c.region ?? '', cities: c.cities ?? [], lastFeedExpiry: '20991231', center: [40, -80] as [number, number] }; });
const feature = JSON.parse(readFileSync(join(root, 'src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')).features[0] as { properties: Record<string, unknown> };
const files = Object.fromEntries(AGENCIES.map(([slug, , , routes]) => [slug, routes.map(([short, long], i) => ({
  geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...feature.properties, routeId: `${slug}-${i}`, routeShortName: short, routeLongName: long, day: 'Weekday' },
}))]));
beforeEach(() => data.useStore({
  ...memoryStore({ catalog, files, meta: Object.fromEntries(AGENCIES.map(([slug]) => { const c = config(slug); return [slug, { shortName: c.shortName ?? '', parentAgency: null, searchAliases: c.searchAliases, formerNames: c.formerNames, fullNames: c.fullNames }]; })) } as never),
  rankAgencies: async () => AGENCIES.map(([slug, name, rail, routes]) => ({ slug, name, region: '', country: null, partOf: null, railRoutes: rail, weekdayRoutes: Math.max(rail + (rail === 1 || slug === 'path' ? 0 : 1), routes.length), kind: rail ? 'rail' : 'bus' })),
  routeNameText: async () => Object.fromEntries(AGENCIES.map(([slug, , , routes]) => [slug, routes.map(([s, l]) => `${[s, l].filter(Boolean).join(' ')}\t${[s, l].filter(Boolean).join(' ')}`).join('\n')])),
} as never));

/** The agencies a name means, by slug: one, or each of those it asks about. */
const meant = async (name: string) => (await data.findAgency(name).then(a => (a ? [a] : []), e => { if (e instanceof data.AgencyChoiceError) return e.candidates; throw e; })).map(a => a.slug).sort();
const call = async (tool: string, args: Record<string, unknown>) => await (serverHandlers as Record<string, (a: Record<string, unknown>) => unknown>)[tool](args) as Record<string, unknown> & { matches: Array<{ agency: string; route: string; routes?: Array<{ route: string }> }> };

describe('names that were answered for something else (CIV-5279)', () => {
  it.each([
    ['the T', ['mbta', 'port-authority-pa']], ['the L', ['cta']], ['the El', ['cta', 'septa']], ['Wheels', ['lavta', 'lawrence-ku']], // Norwalk's is Wheels too, but its data terms keep it out of these answers
    ['Skytrain', ['translink']], ['the Muni', ['sfmta']], ['PATH train', ['path']],
  ])('%s means %j', async (name, slugs) => { expect(await meant(name)).toEqual(slugs); });

  it('VIA Rail is not San Antonio\'s VIA, and says so', async () => {
    expect(await data.findAgency('VIA Rail')).toBeNull();
    expect((await data.noAgencyMatching('VIA Rail')).message).toContain(MCP_ANSWER_NOTES.noAgencyOfMode('VIA Rail', 'VIA Metropolitan Transit (San Antonio)', null));
    await expect(call('route_frequency', { agency: 'VIA Rail', route: '100' })).rejects.toThrow(/none of the mode asked for/);
  });
  it('DC Metro says why Atlas leaves WMATA out', async () => {
    await expect(data.findAgency('DC Metro')).rejects.toThrow(/WMATA/);
  });
  it('an agency found by a place it serves is named as such; one found by its own name is not', async () => {
    expect(await call('find_route', { agency: 'Cochrane' })).toMatchObject({ agencyReadAsPlaceNote: MCP_ANSWER_NOTES.agencyReadAsPlace('Cochrane', 'Ontario Northland', 'Cochrane, Ontario') });
    for (const agency of ['Ontario Northland', 'OC Transpo', 'the L', 'GOVA']) expect(await call('find_route', { agency })).not.toHaveProperty('agencyReadAsPlaceNote');
  });
  it.each(['the T', 'Wheels'])('%s asks which agency, in a tool too', async agency => {
    await expect(call('route_frequency', { agency, route: 'no such route' })).rejects.toThrow(/matches several agencies/);
  });
  it("the MBTA's Green Line asks which branch, in every tool that takes a route", async () => {
    const res = await call('route_frequency', { agency: 'MBTA', route: 'Green Line' });
    expect(res.matches.map(m => m.route).sort()).toEqual(['B', 'C']);
    expect(res.note).toBe(MCP_ANSWER_NOTES.routeNameBegins('Green Line'));
    expect(res).not.toHaveProperty('periods');
  });
  it.each([['Confederation Line', '1'], ['O-Train Trillium Line', '2']])("OC Transpo's %s is route %s", async (name, route) => {
    const res = await call('route_frequency', { agency: 'OC Transpo', route: name });
    expect(res.route).toBe(route);
    expect(res.sharedNameNote).toBe(MCP_ANSWER_NOTES.routeNickname(name, 'OC Transpo (Ottawa)', route));
    expect((await call('find_route', { agency: 'OC Transpo', route: name })).matches[0].routes!.map(r => r.route)).toEqual([route]);
  });
});

describe('a route asked with no agency (CIV-5279)', () => {
  it.each([
    ['lakeshore west', 'GO Transit'], ['99 B-Line', 'TransLink (Vancouver)'], ['99', 'TransLink (Vancouver)'], ['the L train', 'SEPTA (Philadelphia)'],
    ['Yonge line', 'Toronto Transit Commission (TTC)'], ['Broad Street Line', 'SEPTA (Philadelphia)'], ['King streetcar', 'Toronto Transit Commission (TTC)'],
    ['Green Line', 'Massachusetts Bay Transportation Authority'], ['Trillium Line', 'OC Transpo (Ottawa)'], ['UP Express', 'UP Express'],
  ])('%s lists %s', async (route, agency) => { expect((await call('find_route', { route })).matches.map(m => m.agency)).toContain(agency); });
  it('Line 1 lists every agency with a route 1, and asks', async () => {
    const res = await call('find_route', { route: 'Line 1' });
    expect(res.matches.map(m => m.agency)).toEqual(expect.arrayContaining(['Toronto Transit Commission (TTC)', 'OC Transpo (Ottawa)']));
    expect(res.note).toBe(MCP_ANSWER_NOTES.routeNumberAsk);
  });
  it("lists the agency's other routes of the name, so one branch never stands for the line", async () => {
    expect((await call('find_route', { route: 'Green Line' })).matches[0]).toMatchObject({ route: 'B Green Line B', alsoRoutes: ['C Green Line C'] });
  });
});

describe('names that were right stay right (CIV-5279)', () => {
  it.each([
    ['MBTA', 'mbta'], ['CTA', 'cta'], ['Septa', 'septa'], ['TTC', 'ttc'], ['BART', 'bart'], ['GOVA', 'sudbury'], ['Muni', 'sfmta'], ['SF Muni', 'sfmta'], ['PATH', 'path'],
    ['VIA', 'via'], ['VIA bus', 'via'], ['GO Transit', 'go'], ['GO Train', 'go'], ['OC Transpo', 'octranspo'], ['Ottawa', 'octranspo'], ['Ontario Northland', 'ontario-northland'], ['Cochrane', 'ontario-northland'],
    ['KU on Wheels', 'lawrence-ku'], ['LAVTA', 'lavta'], ['UP Express', 'upexpress'], ['TransLink', 'translink'],
  ])('%s is %s', async (name, slug) => { expect(await meant(name)).toEqual([slug]); });
  it.each([
    ['TTC', '501 Queen', '501'], ['TTC', 'Line 6', '6'], ['TTC', '504', '504'], ['MBTA', 'Red Line', 'Red'], ['CTA', 'Blue Line', 'Blue'], ['CTA', 'Blue', 'Blue'],
    ['TransLink', 'Expo Line', 'Expo Line'], ['TransLink', 'SkyTrain Canada Line', 'Canada Line'], ['TransLink', '99 B-Line', '099'], ['OC Transpo', '1', '1'],
  ])('%s %s is route %s', async (agency, route, number) => { expect((await call('route_frequency', { agency, route })).route).toBe(number); });
  it('a name one route begins with, a number and a couple of letters never ask', () => {
    const r = (shortName: string, longName: string) => ({ shortName, name: shortName || longName, longName });
    const routes = [r('Blue', 'Blue Line'), r('60', 'Blue Island'), r('61', 'Blue Hill'), r('13A', 'Main East'), r('13B', 'Main West')];
    for (const q of ['Blue', '13', 'Ma', 'Main E']) expect(routesBeginning(routes, q)).toEqual([]);
    expect(routesBeginning(routes, 'Main').map(x => x.shortName)).toEqual(['13A', '13B']);
  });
});
