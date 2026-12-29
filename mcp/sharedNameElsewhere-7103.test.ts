/**
 * CIV-7103 (Atlas-Internal#2232), the critic's fourth read: a shared name at another agency's stop a short walk away, and
 * tools that have figures for only one of the routes.
 */
import '../src/test/savedReads';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

type Feature = { geometry: unknown; properties: Record<string, unknown> };
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Feature[] };
const lines = (id: string, short: string, long: string) => FIXTURE.features.map(f => ({ geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: id, routeShortName: short, routeLongName: long, day: 'Weekday' } }));
const stop = (id: string, name: string, routeIds: string[], lat = 43.6) => ({ geometry: { type: 'Point', coordinates: [-79.4, lat] }, properties: { stopId: id, stopName: name, routeIds } });
const agency = (slug: string, name: string) => ({ slug, name, region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.38] as [number, number] });
const group = (route: string) => ({ routes: [route], scheduled: 4, implied: 4, runningMin: 40, layoverMin: 0, atTarget: {} });
type Answer = Record<string, unknown> & { matches?: Array<{ route: string }> };
let ask: (tool: string, args: Record<string, unknown>) => Promise<Answer>;

beforeAll(async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({
    catalog: [agency('fixture', 'Fixture Transit'), agency('rail', 'Regional Rail')], meta: { fixture: { shortName: 'FX', parentAgency: null }, rail: { shortName: 'RR', parentAgency: null } },
    files: {
      fixture: [...lines('4', '4', 'Bayfront'), ...lines('r-504', '504', 'King'), ...lines('r-304', '304', 'King'), stop('j', 'James at Hunter', ['4'])],
      rail: [...lines('18', '18', 'Lakeshore West'), ...lines('LW', 'LW', 'Lakeshore West'), stop('gb', 'Hunter Bus Bay', ['18'], 43.601), stop('gt', 'Hunter GO Centre', ['LW'], 43.601)],
    },
    vehicles: { fixture: { feed: 'f.zip', referenceDate: '20261202', periods: { midday: [group('504'), group('4')] } } },
  } as never));
  const { serverHandlers } = await import('./serverTools');
  ask = async (tool, args) => await serverHandlers[tool]({ agency: 'FX', ...args }) as Answer;
});

describe('a shared route name, where the answer comes from another agency or a file with only one of them (CIV-7103)', () => {
  it.each([{ stop: 'James at Hunter' }, { stop_id: 'j' }])("asks which of the other agency's routes a short walk away is meant (HSR to GO's Lakeshore West)", async at => {
    const res = await ask('transfer_waits', { to_agency: 'RR', from_route: '4', to_route: 'Lakeshore West', ...at });
    expect(res.matches?.map(m => m.route).sort()).toEqual(['18', 'LW']);
  });
  it('buses_needed opens with the route the Fleet file lacks, then answers for the one it has', async () => {
    const res = await ask('buses_needed', { route: 'King', period: 'Midday' });
    expect(res).not.toHaveProperty('matches');
    expect(res.sayFirst).toMatch(/304.*504/);
  });
  it('buses_needed gives no guess at why for a route the Fleet file never has (CIV-7155)', async () => {
    const res = await ask('buses_needed', { route: '304', period: 'Midday' });
    expect(res.answer).toMatch(/^Atlas has no .* figures yet for route 304;/);
    expect(res.answer).not.toMatch(/may not run then/);
  });
  it('no sentence says Atlas never has figures for a route it only lacks for now (CIV-7155)', async () => {
    const { MCP_ANSWER_NOTES: N } = await import('./answerNotes');
    const said = [
      N.busesRouteNotInFile('304', 'Fleet figures'), N.sharedNameNoFigures('King', ['304'], 'Fleet figures', '504'),
      (await ask('buses_needed', { route: '304', period: 'Midday' })).answer, (await ask('buses_needed', { route: 'King', period: 'Midday' })).sayFirst,
      ...await Promise.all(['service_amounts', 'route_history', 'route_reliability', 'route_bunching', 'route_speed'].map(async tool => (await ask(tool, { route: 'King' }).catch(() => ({} as Answer))).sayFirst)),
    ].filter((s): s is string => typeof s === 'string');
    expect(said.length).toBeGreaterThanOrEqual(4);
    for (const s of said) {
      expect(s).toMatch(/Atlas has no .* yet|(neither|none of them) has .* yet/);
      expect(s).not.toMatch(/never has|doesn't have|will not|won't/);
    }
  });
  it('a route the file has at another time of day is never said to be missing, by number or by its long name (CIV-7155)', async () => {
    for (const route of ['4', 'Bayfront']) expect((await ask('buses_needed', { route, period: 'AM peak' })).answer).toMatch(/^Atlas has no .* in the .*never say it doesn't run then.*another day or part of the day/);
  });
});
