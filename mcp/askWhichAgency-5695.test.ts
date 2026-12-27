/**
 * CIV-5695 (settled under accuracy first, 2026-12-14, option 1): a route number with no agency or city is asked about,
 * never answered for a guessed agency (53 agencies run a 29). The rule rides in INSTRUCTIONS, which the first tool's
 * description also carries for apps that drop server instructions.
 */
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { INSTRUCTIONS, TOOLS } from './toolDefs';

describe('a route named with no agency is asked about, never guessed (CIV-5695)', () => {
  it('says so in the server instructions and the tool list that carries them', () => {
    const rule = /route named with no agency or city[^.]*\. When several do, ask which agency or city is meant[^.]*never answer for a guessed agency; when only one does, answer for it and name it/;
    expect(INSTRUCTIONS).toMatch(rule);
    expect(TOOLS.some(t => rule.test(t.description))).toBe(true);
  });

  it('no tool description tells the model to take the likeliest agency as a guess', () => {
    for (const t of TOOLS) expect(t.description).not.toMatch(/likeliest agency|stated guess|as a guess/i);
  });
});

// CIV-5764: find_route with the route alone lists the agencies that run it, so the question back can name them.
describe('find_route lists the agencies that run a route asked with no agency (CIV-5764)', () => {
  it('matches the route short name exactly, never a longer number or a lettered variant', async () => {
    const { lineRunsRoute } = await import('./atlasData');
    expect(lineRunsRoute('29 Dufferin\t29 Dufferin', '29')).toBe(true);
    expect(lineRunsRoute('29\t29', '29')).toBe(true);
    expect(lineRunsRoute('129 McCowan North\t129 McCowan North', '29')).toBe(false);
    expect(lineRunsRoute('29A\t29A Dufferin', '29')).toBe(false);
    expect(lineRunsRoute('Metro E Line\tE Metro E Line', 'e')).toBe(true);
  });

  it('takes the route alone, and the instructions send a bare route there', async () => {
    const def = TOOLS.find(t => t.name === 'find_route')!;
    expect(def.inputSchema.required).not.toContain('agency');
    expect(INSTRUCTIONS).toMatch(/call find_route with the route alone/);
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    expect(MCP_ANSWER_NOTES.routeNumberAgencies('29', 53)).toBe('53 agencies in Atlas run a weekday route named "29" (the biggest networks first).');
    expect(MCP_ANSWER_NOTES.routeNumberAsk).toMatch(/give no figure for any of them until they say/);
  });

  // #1889: "Is the 504 King a 10-minute route?" was asked back "Is that the agency you meant?", with the TTC the only match.
  it('asks which agency only when more than one runs the route (#1889)', async () => {
    const data = await import('./atlasData');
    const { handlers } = await import('./tools');
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    const agencies = ['one', 'two'].map(slug => ({ slug: `fixture-${slug}`, name: `Fixture ${slug}`, region: 'Ontario', cities: [], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }));
    // The first `running` of the two agencies run a 504; the rest run only a 9.
    const noteFor = async (running: number) => {
      data.useStore({
        ...memoryStore({ catalog: agencies, meta: {}, files: Object.fromEntries(agencies.map(a => [a.slug, []])) }),
        rankAgencies: async () => agencies.map(a => ({ slug: a.slug, name: a.name, region: a.region, country: null, partOf: null, railRoutes: 0, weekdayRoutes: 1, kind: 'bus' as const })),
        routeNameText: async () => Object.fromEntries(agencies.map((a, i) => [a.slug, i < running ? '504\t504 King' : '9\t9 Main'])),
      } as never);
      return (await handlers.find_route({ route: '504' }) as { note: string }).note;
    };
    expect(await noteFor(0)).toBe(MCP_ANSWER_NOTES.findRouteNoAgency);
    expect(await noteFor(1)).toBe(MCP_ANSWER_NOTES.routeNumberOne);
    expect(await noteFor(2)).toBe(MCP_ANSWER_NOTES.routeNumberAsk);
  });

  // CIV-7392: "How often does the Dufferin run?" was told no agency runs it, since only a route's number was matched.
  it('finds a route by its name, with "the" or a vehicle word around it, and never by part of a word or a number', async () => {
    const data = await import('./atlasData');
    const { handlers } = await import('./tools');
    const agencies = ['big', 'small', 'other'].map(slug => ({ slug: `fixture-${slug}`, name: `Fixture ${slug}`, region: 'Ontario', cities: [], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }));
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    const routes: Record<string, string> = { 'fixture-big': '29 Dufferin\t29 Dufferin\n929 Dufferin Express\t929 Dufferin Express\nKing Shuttle\tKing Shuttle\n504 King\t504 King', 'fixture-small': 'Dufferin\tDufferin', 'fixture-other': '7 Dufferington\t7 Dufferington\n80 Queensway\t80 Queensway\nRoute 66\tRoute 66' };
    data.useStore({
      ...memoryStore({ catalog: agencies, meta: {}, files: Object.fromEntries(agencies.map(a => [a.slug, []])) }),
      rankAgencies: async () => agencies.map((a, i) => ({ slug: a.slug, name: a.name, region: a.region, country: null, partOf: null, railRoutes: 0, weekdayRoutes: 3 - i, kind: 'bus' as const })),
      routeNameText: async () => routes,
    } as never);
    const ask = async (route: string) => handlers.find_route({ route }) as Promise<{ result: string; note: string; matches: unknown[] }>;
    const both = [{ agency: 'Fixture big', region: 'Ontario', routes: ['29 Dufferin', '929 Dufferin Express'] }, { agency: 'Fixture small', region: 'Ontario', route: 'Dufferin' }];
    for (const asked of ['Dufferin', 'the Dufferin', 'the dufferin bus']) expect((await ask(asked)).matches).toEqual(both);
    expect((await ask('the Dufferin')).result).toBe('2 agencies in Atlas run a weekday route with "Dufferin" in its name (the closest names first, then the biggest networks).');
    expect((await ask('King')).matches).toEqual([{ agency: 'Fixture big', region: 'Ontario', routes: ['King Shuttle', '504 King'] }]);
    expect((await ask('King')).note).toBe(MCP_ANSWER_NOTES.routeNameSeveral);
    for (const asked of ['King subway', 'the King line', 'Kîng']) expect((await ask(asked)).matches).toHaveLength(1);
    expect((await ask('9')).matches).toEqual([]);
    expect((await ask('Queen')).matches).toEqual([]);
    // A name with a number in it is still matched as a number is.
    expect((await ask('Line 1')).result).toBe('No agency in Atlas runs a weekday route named "Line 1".');
    expect((await ask('Route 66')).matches).toEqual([{ agency: 'Fixture other', region: 'Ontario', route: 'Route 66' }]);
    expect((await ask('Main')).result).toBe('No agency in Atlas runs a weekday route with "Main" in its name. The timetable may use another name or only a number for it, so ask which agency or city is meant, and never say there\'s no such route.');
  });

  it('lists an agency whose route has just that name before bigger ones that only hold it, and finds a route on a break by name', async () => {
    const data = await import('./atlasData');
    const { handlers } = await import('./tools');
    const agencies = Array.from({ length: 12 }, (_, i) => ({ slug: `fixture-${i}`, name: `Fixture ${i}`, region: 'Ontario', cities: [], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }));
    data.useStore({
      ...memoryStore({ catalog: agencies, meta: {}, files: Object.fromEntries(agencies.map(a => [a.slug, []])) }),
      rankAgencies: async () => agencies.map((a, i) => ({ slug: a.slug, name: a.name, region: a.region, country: null, partOf: null, railRoutes: 0, weekdayRoutes: 20 - i, kind: 'bus' as const })),
      routeNameText: async () => Object.fromEntries(agencies.map((a, i) => [a.slug, i === 11 ? '4 King\t4 King' : '321 King George\t321 King George'])),
      agenciesWithStopped: async () => new Set(['fixture-3']),
      stoppedRoutes: async (slug: string) => (slug === 'fixture-3' ? [{ routeId: 'x', shortName: '7', longName: 'Dufferin Express', routeType: 3, backOn: '2099-01-04' }] : []),
    } as never);
    const ask = async (route: string) => handlers.find_route({ route }) as Promise<{ matches: Array<{ agency: string }>; notRunningNow?: unknown[] }>;
    expect((await ask('King')).matches[0].agency).toBe('Fixture 11');
    expect((await ask('the Dufferin bus')).notRunningNow).toHaveLength(1);
  });

  // Each of these named the wrong routes, or none, in the first build (review, 2026-12-27).
  it('reads a name however it is spaced or punctuated, and the full name before a shorter one', async () => {
    const data = await import('./atlasData');
    const { handlers } = await import('./tools');
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    const agencies = ['a', 'b', 'c'].map(slug => ({ slug: `fixture-${slug}`, name: `Fixture ${slug}`, region: 'Ohio', cities: [], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }));
    const lines = (...x: string[]) => x.map(l => `${l}\t${l}`).join('\n');
    data.useStore({
      ...memoryStore({ catalog: agencies, meta: {}, files: Object.fromEntries(agencies.map(a => [a.slug, []])) }),
      rankAgencies: async () => agencies.map((a, i) => ({ slug: a.slug, name: a.name, region: a.region, country: null, partOf: null, railRoutes: 0, weekdayRoutes: 3 - i, kind: 'bus' as const })),
      routeNameText: async () => ({ 'fixture-a': lines('HL HealthLine', '1 St. Clair', 'STCR KC Streetcar', 'Red Line', 'Bay Ferry', 'Metro A Line'), 'fixture-b': lines('121 UConn Health', '512 St Clair', '165 C\u00f4te-des-Neiges', '97 Yonge', '1 Yonge-University Line', 'Green Line A', 'A Telephone Line'), 'fixture-c': lines('20 KC Airport', 'E Line', 'RED', '8A RVH/Yonge') }),
      agenciesWithStopped: async () => new Set(['fixture-c']),
      stoppedRoutes: async (slug: string) => (slug === 'fixture-c' ? ["O'Leary - Lago Lindo", "O'Leary - Klarvatten"].map((longName, i) => ({ routeId: `x${i}`, shortName: `61${i}`, longName, routeType: 3, backOn: '2099-01-04' })) : []),
    } as never);
    const ask = async (route: string) => handlers.find_route({ route }) as Promise<{ result: string; note: string; matches: Array<{ agency: string; route?: string; routes?: string[] }>; notRunningNow?: unknown[] }>;
    const names = async (route: string) => (await ask(route)).matches.flatMap(m => m.routes ?? [m.route]);
    expect(await names('Health Line')).toEqual(['HL HealthLine']);
    expect((await ask('the Health Line')).result).toBe('One agency in Atlas runs a weekday route with "Health Line" in its name.');
    for (const asked of ['St Clair', 'St. Clair']) expect((await names(asked)).sort()).toEqual(['1 St. Clair', '512 St Clair']);
    expect(await names('Cote des Neiges')).toEqual(['165 C\u00f4te-des-Neiges']);
    expect(await names('KC Streetcar')).toEqual(['STCR KC Streetcar']);
    expect((await names('the Yonge line')).sort()).toEqual(['1 Yonge-University Line', '8A RVH/Yonge', '97 Yonge']);
    expect(await names('the Red line')).toEqual(['Red Line', 'RED']);
    expect((await ask('the Red line')).result).toContain('2 agencies in Atlas run a weekday route that goes by "Red line"');
    // CIV-7460: a route A comes after the ones called A Line.
    expect(await names('A Line')).toEqual(['Metro A Line', 'Green Line A', 'A Telephone Line']);
    expect(await names('the Ferry')).toEqual(['Bay Ferry']);
    for (const asked of ['Saint Clair', 'St Clair']) expect(await names(asked)).toHaveLength(2);
    expect((await ask('OLeary')).notRunningNow).toHaveLength(2);
    expect((await ask('the Yonge line')).result).toContain('with "Yonge" in its name');
    expect(await names('the E line')).toEqual(['E Line']);
    for (const asked of ['the bus', 'bus', '(']) expect(await names(asked)).toEqual([]);
    const onBreak = await ask("O'Leary");
    expect(onBreak.notRunningNow).toHaveLength(2);
    expect(onBreak.result).toBe('No agency in Atlas runs a weekday route with "O\'Leary" in its name.');
    expect(onBreak.note).toBe(MCP_ANSWER_NOTES.routeNameSeveral);
  });

  // Asked for "MAX", the answer was that only Fort Collins runs it, and Calgary's four MAX lines weren't named (hosted MCP, 2026-12-27).
  it('names every agency whose lines begin with the name, never the one route that is only that name as the only one (MAX)', async () => {
    const data = await import('./atlasData');
    const { handlers } = await import('./tools');
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    const agencies = [['calgary', 'Calgary Transit', 'Alberta'], ['transfort', 'Transfort (Fort Collins)', 'Colorado']].map(([slug, name, region]) => ({ slug, name, region, cities: [], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }));
    data.useStore({
      ...memoryStore({ catalog: agencies, meta: {}, files: Object.fromEntries(agencies.map(a => [a.slug, []])) }),
      rankAgencies: async () => agencies.map((a, i) => ({ slug: a.slug, name: a.name, region: a.region, country: null, partOf: null, railRoutes: 0, weekdayRoutes: 20 - i, kind: 'bus' as const })),
      routeNameText: async () => ({ calgary: 'MG — MAX Green\tMG MAX Green North Pointe/ City Centre\nMO — MAX Orange\tMO MAX Orange Brentwood/Saddletowne\n3 — Sandstone\t3 Sandstone', transfort: 'MAX\tMAX MAX ROUTE' }),
    } as never);
    const r = await handlers.find_route({ route: 'MAX' }) as { result: string; note: string; matches: Array<{ agency: string; routes?: string[] }> };
    expect(r.matches.map(m => m.agency).sort()).toEqual(['Calgary Transit', 'Transfort (Fort Collins)']);
    expect(r.matches.find(m => m.agency === 'Calgary Transit')?.routes).toEqual(['MG — MAX Green', 'MO — MAX Orange']);
    expect(r.note).toBe(MCP_ANSWER_NOTES.routeNumberAsk);
    expect((await handlers.find_route({ route: 'MAX Orange' }) as typeof r).matches).toEqual([{ agency: 'Calgary Transit', region: 'Alberta', route: 'MO — MAX Orange' }]);
  });
});
