import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { routeNameLinesOf } from './atlasData/ranking';
import text from './__fixtures__/route-names-7392.json';

/**
 * CIV-7392, CIV-7460: names asked with no agency, against a plain search of real route names (every one that holds a name below, live release
 * release-my307ee9), so a later change can't leave out an agency or name one that doesn't run it.
 */
const names = text as Record<string, string[]>;
const numbered: Record<string, string> = {
  ttc: '1 \u2014 Yonge-University Line\t1 Yonge-University Line\trail\n4 \u2014 Sheppard Line\t4 Sheppard Line\trail\n66 \u2014 Prince Edward\t66 Prince Edward',
  octranspo: "1 \u2014 Blair\t1 Blair <> Tunney's Pasture\trail\n99 \u2014 Greenboro\t99 Greenboro",
  stm: 'Ligne 1 \u2014 Verte\t1 Ligne 1 - Verte\trail',
  seattle: '1 Line \u2014 Lynnwood\t1 Line Lynnwood - Federal Way\trail',
  spokane: '1 \u2014 City Line\t1 City Line\n4 \u2014 Monroe\t4 Monroe',
  texarkana: '1 \u2014 State Line Ave\t1 State Line Ave',
  torrance: 'Line 1\tLine 1',
  plain: '1 \u2014 Main\t1 Main\n12 \u2014 Elm\t12 Elm',
  translink: '99 \u2014 Broadway B-Line\t099 Broadway B-Line\n4 \u2014 Powell\t4 Powell',
  hsr: '10 \u2014 B-Line Express\t10 B-LINE EXPRESS',
  'route-1': 'Route 1\tRoute 1',
  dcta: 'A-train\tA-train',
  redbus: '7 \u2014 Red Bus\t7 Red Bus',
  red: '8 \u2014 Red\t8 Red',
  redwood: '9 \u2014 Red Oak\t9 Red Oak',
  rimouski: '11 \u2014 Ligne rouge\t11 Ligne rouge',
  johnson: 'GO \u2014 Gold\tGO Gold',
  phoenix: 'SKYT \u2014 PHX Sky Train\tSKYT PHX Sky Train',
  waterloo: '26 \u2014 Trillium\t26 Trillium',
  kcata: 'STCR \u2014 KC Streetcar\tSTCR KC Streetcar',
  busb: 'Z \u2014 Broad St\tZ Broad St',
  nycb: 'Z \u2014 6 Avenue Express\tZ 6 Avenue Express\trail',
  hrt: 'Elizabeth River Ferry\tElizabeth River Ferry',
  humboldt: '14 \u2014 5th St\t14 5th St',
  cta: '111 \u2014 111th/King Drive\t111 111th/King Drive',
  honolulu: 'SKYLINE\tSKYLINE',
  denver: '323 \u2014 Skyline Crosstown\t323 Skyline Crosstown',
  gcrta: 'HL \u2014 HealthLine\tHL HealthLine',
  nyc: 'A \u2014 8 Avenue Express\tA 8 Avenue Express\trail',
  trinity: '5 \u2014 La Linea Rosa\t5 La Linea Rosa',
  lametro: 'Metro K Line\tMetro K Line\trail',
  whatcom: '29 \u2014 Cordata/Kline\t29 Cordata/Kline',
};
const words = (s: string) => ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\bsaint\b/g, 'st').trim()} `;
const holding = (name: string) => Object.keys(names).filter(slug => names[slug].some(l => words(l.split('\t')[1] ?? l).includes(words(name)))).sort();

let ask: (route: string) => Promise<{ running: Array<{ agency: string; route?: string; routes?: string[] }>; result: string; note: string }>;
const use = async (texts: Record<string, string>) => {
  const data = await import('./atlasData'), { handlers } = await import('./tools');
  const agencies = Object.keys(texts).map(slug => ({ slug, name: slug, region: 'Ohio', cities: [], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }));
  data.useStore({
    ...memoryStore({ catalog: agencies, meta: {}, files: Object.fromEntries(agencies.map(a => [a.slug, []])) }),
    rankAgencies: async () => agencies.map(a => ({ slug: a.slug, name: a.name, region: a.region, country: null, partOf: null, railRoutes: 0, weekdayRoutes: 1, kind: 'bus' as const })),
    routeNameText: async () => texts,
  } as never);
  ask = async route => { const r = await handlers.find_route({ route }) as { result: string; note: string }; return { running: (await data.agenciesRunningRoute(route)).running, result: r.result, note: r.note }; };
};

describe('a route asked by name lists every agency that runs one, and no other (CIV-7392)', () => {
  beforeAll(() => use(Object.fromEntries(Object.entries(names).map(([slug, lines]) => [slug, lines.join('\n')]))));
  it.each([
    ['the Ontario line', 'Ontario'], ['Harlem Line', 'Harlem'], ['the Hudson Line', 'Hudson'], ['the Yonge line', 'Yonge'], ['the Dufferin', 'Dufferin'], ['Dufferin line', 'Dufferin'],
    ['the Streetcar', 'Streetcar'], ['Saint Clair', 'St Clair'], ['St. Clair', 'St Clair'], ['St Michel', 'St Michel'], ['Cote-des-Neiges', 'Cote des Neiges'], ['Health Line', 'HealthLine'],
    ['HealthLine', 'HealthLine'], ['MAX', 'MAX'], ['Spadina', 'Spadina'], ['the Expo Line', 'Expo Line'], ['Canada Line', 'Canada Line'], ['Queen', 'Queen'], ['Airport line', 'Airport Line'],
  ])('%s', async (asked, name) => {
    const want = holding(name);
    expect(want.length).toBeGreaterThan(0);
    expect((await ask(asked)).running.map(x => x.agency).sort()).toEqual(want);
  });
  it('leaves out none for a letter or a colour, and adds only near names', async () => {
    for (const asked of ['A Line', 'E line', 'Red Line']) expect((await ask(asked)).running.map(x => x.agency)).toEqual(expect.arrayContaining(holding(asked)));
  });
});

describe('a route asked by a name with a number in it (CIV-7460)', () => {
  beforeAll(() => use(numbered));
  const agencies = async (route: string) => (await ask(route)).running.map(x => x.agency);
  it('lists the lines called or numbered N, those on rails or called Line N first, and only counts the other route Ns', async () => {
    for (const asked of ['Line 1', 'the 1 Line', 'Ligne 1', 'Line 1 subway', 'the 1 line train', 'Line #1', 'Metro Line 1']) {
      const r = await ask(asked);
      expect(r.running.map(x => x.agency)).toEqual(['ttc', 'octranspo', 'stm', 'seattle', 'torrance', 'spokane']);
      expect(r.result).toBe('6 agencies in Atlas run a weekday route that goes by "Line 1" (the closest names first, then the biggest networks). 2 other agencies have a route numbered 1, not listed here.');
      expect(r.note).toBe(MCP_ANSWER_NOTES.routeNumberAsk);
    }
  });
  it('uses the plain route numbers where no line has that one', async () => {
    expect(await agencies('Line 12')).toEqual(['plain']);
    expect((await ask('Line 12')).result).toContain('named "12"');
  });
  it('finds a number with a name, and never falls back to every route of that number', async () => {
    expect(await agencies('Line 4 Sheppard')).toEqual(['ttc']);
    expect(await agencies('99 B-Line')).toEqual(['translink']);
    expect(await agencies('66 Prince Edward bus')).toEqual(['ttc']);
    const none = await ask('99 Granville');
    expect(none.running).toEqual([]);
    expect(none.result).toMatch(/^No agency in Atlas runs a weekday route with "99 Granville" in its name\./);
  });
  it('asks a letter with a vehicle word both ways, and never runs a letter into the next word', async () => {
    const a = await ask('the A train');
    expect(a.running.map(x => x.agency)).toEqual(['dcta', 'nyc']);
    expect(a.note).toBe(MCP_ANSWER_NOTES.routeNumberAsk);
    expect(await agencies('K line')).toEqual(['lametro']);
    expect(await agencies('A Line')).toEqual(['nyc']);
    for (const asked of ['the K line', 'Line K', 'K train']) expect(await agencies(asked)).toContain('lametro');
  });
  it('finds a name with "line" before it, with a number and "line" before it, and an ordinal', async () => {
    for (const asked of ['Line Prince Edward', 'the line Prince Edward', 'Line 66 Prince Edward']) expect(await agencies(asked)).toEqual(['ttc']);
    expect(await agencies('111th')).toEqual(['cta']);
  });
  it('lists the routes called only Red beside one called Red Bus, and finds a French line with a vehicle word after it', async () => {
    // Red Oak only holds the word, so it comes last, once the question is already which agency.
    expect(await agencies('the Red bus')).toEqual(['redbus', 'red', 'redwood']);
    expect(await agencies('Line Ferry')).toEqual(['hrt']);
    expect(await agencies('the bus line')).toEqual([]);
    expect(await agencies('Ligne rouge bus')).toEqual(['rimouski']);
  });
  it('never runs digits together, nor a letter and "line"', async () => {
    expect(await agencies('145th St')).toEqual([]);
    expect(await agencies('Kline')).toEqual(['whatcom']);
  });
  it('joins "line" to the word before it only where the route is called that', async () => {
    expect(await agencies('Sky Line')).toEqual(['honolulu']);
    expect(await agencies('Health Line')).toEqual(['gcrta']);
  });
  it('asks, and never answers, where one agency is found only by a name that comes close', async () => {
    for (const asked of ['GO bus', 'the GO', 'SkyTrain', 'Trillium Line']) {
      const r = await ask(asked);
      expect(r.running, asked).toHaveLength(1);
      expect(r.note, asked).toBe(MCP_ANSWER_NOTES.routeNameUnsure);
    }
    for (const asked of ['GO', 'KC Streetcar', 'the KC Streetcar', 'Health Line', 'the Trillium', 'Metro K Line']) expect((await ask(asked)).note, asked).toBe(MCP_ANSWER_NOTES.routeNumberOne);
  });
  it('reads a letter with a hyphen or in quotes, "la ligne", and a number with words around it', async () => {
    for (const asked of ['A-train', 'the A-train']) expect(await agencies(asked), asked).toEqual(['dcta', 'nyc']);
    expect(await agencies("the 'A'")).toEqual(await agencies('A'));
    expect(await agencies('la ligne rouge')).toEqual(['rimouski']);
    for (const asked of ['bus 66', '#66', 'number 66 bus', 'the 66 bus', '66-bus', 'subway 66', 'bus number 66', 'bus route 66', 'route number 66']) {
      const r = await ask(asked);
      expect(r.running.map(x => x.agency), asked).toEqual(['ttc']);
      expect(r.result, asked).toBe('One agency in Atlas runs a weekday route named "66".');
    }
    for (const asked of ['Line1', 'line one', 'la ligne 1', 'the number 1 line']) expect((await ask(asked)).result, asked).toContain('goes by "Line 1"');
  });
  it('lists a rail line of the letter first when a train is asked', async () => {
    expect(await agencies('Z train')).toEqual(['nycb', 'busb']);
    expect(await agencies('Z bus')).toEqual(['busb', 'nycb']);
  });
  it('answers a very long text at once', async () => {
    const start = performance.now();
    expect(await agencies('x '.repeat(20000) + 'line')).toEqual([]);
    expect(performance.now() - start).toBeLessThan(500);
  });
  it('answers "Route N" and a number alone as before', async () => {
    expect(await agencies('Route 1')).toEqual(['route-1']);
    expect(await agencies('Route 66')).toEqual([]);
    for (const asked of ['4', 'the 4', 'the 4 bus']) expect(await agencies(asked)).toEqual(['ttc', 'spokane', 'translink']);
    expect(await agencies('the bus')).toEqual([]);
  });
  it('marks subway and light rail lines in the built names, and no other mode', () => {
    const routes = [['1', 'Subway/Metro'], ['2', 'Light rail'], ['3', 'Streetcar'], ['4', 'Bus'], ['5', 'Commuter rail']].map(([route, mode]) => ({ route, name: null, mode }));
    const built = routeNameLinesOf({ slug: 'x', name: 'X' }, routes as never);
    expect(built.map(l => l.split('\t')[2] ?? null)).toEqual(['rail', 'rail', null, null, null]);
  });
});
