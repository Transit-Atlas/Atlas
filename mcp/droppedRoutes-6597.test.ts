/**
 * CIV-6597, CIV-6608, CIV-6549 (Atlas-Internal#1828, #1822, #1757): answers dropped routes the MCP had given them. Each case
 * is asked of the tool with the routes' own published rows (release-mxwueu8k), so the route is there to name, in a list the
 * answer opens by counting.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { runTool } from './rpc';

type Row = Record<string, any>;
const ROWS = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/mcp-dropped-routes-civ6597.json'), 'utf8')) as { octranspo: Row[]; ttc: Row[]; 'rtd-denver': Row[]; rtdStops: Row[] };
const lines = (rows: Row[]) => rows.map(properties => ({ geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties }));
// TTC 10 has two evening trips and no frequency; under twelve names it fills a group longer than the ten rows an answer spells out.
const SOME_TRIPS = Array.from({ length: 12 }, (_, i) => `S${i + 1}`);
const someTrips = SOME_TRIPS.flatMap(name => ROWS.ttc.filter(p => p.routeShortName === '10').map(p => ({ ...p, routeShortName: name, routeId: name, routeIds: [name] })));

async function ask(tool: string, args: Record<string, unknown>): Promise<Record<string, any>> {
  const data = await import('./atlasData');
  const agency = (slug: string, name: string, region: string, center: [number, number]) => ({ slug, name, region, cities: [], lastFeedExpiry: '20271231', center });
  data.useStore(memoryStore({
    catalog: [agency('octranspo', 'OC Transpo', 'Ontario', [45.42, -75.7]), agency('ttc', 'Toronto Transit Commission', 'Ontario', [43.65, -79.38]), agency('rtd-denver', 'RTD Denver', 'Colorado', [39.75, -105])],
    meta: { ttc: { shortName: 'TTC', parentAgency: null, timezone: 'America/Toronto' } },
    files: { octranspo: lines(ROWS.octranspo) as never, ttc: lines([...ROWS.ttc.filter(p => p.routeShortName !== '10'), ...someTrips]) as never, 'rtd-denver': [...lines(ROWS['rtd-denver']), ...ROWS.rtdStops] as never },
  }));
  const { handlers } = await import('./tools');
  const out = await runTool((handlers as Record<string, (a: Record<string, unknown>) => unknown>)[tool], args);
  expect(out.ok, out.text).toBe(true);
  return JSON.parse(out.text) as Record<string, any>;
}
const names = (rows: Row[] | undefined) => (rows ?? []).map(r => r.route);

afterEach(() => { delete process.env.ATLAS_MCP_NOW_AT; });

describe('a list answer holds every route it should name', () => {
  it('OC Transpo 34, Sunday midday: left out by the map\'s rule, named and counted, and in the before-10 PM list', async () => {
    const often = await ask('routes_at_frequency', { agency: 'OC Transpo', period: 'Midday', day: 'Sunday', every: 30 });
    expect(names(often.meeting)).toEqual(['38']);
    expect(names(often.leftOutByRule)).toEqual(['34']);
    expect(often.answerMustCover).toContain("1 left out by the map's rule");
    const early = await ask('routes_by_hours', { agency: 'OC Transpo', day: 'Sunday', ends_before: '22:00' });
    expect(names(early.routes).sort()).toEqual(['34', '38']);
  });

  it('TTC every 10 "now" at 7:46 PM on a Monday: 501 is listed, and the period gives its hours', async () => {
    process.env.ATLAS_MCP_NOW_AT = String(Date.UTC(2026, 11, 15, 0, 46) / 1000); // Monday 2026-12-14, 7:46 PM in Toronto
    const r = await ask('routes_at_frequency', { agency: 'TTC', period: 'now', every: 10 });
    expect(r.day).toBe('Weekday');
    expect(r.period).toBe('Evening (7–11 PM)');
    expect(names(r.meeting)).toContain('501');
    expect(names(r.leftOutByRule)).toContain('929');
  });

  it('names every route of a group longer than the rows it spells out', async () => {
    const r = await ask('routes_at_frequency', { agency: 'TTC', period: 'Evening', day: 'Weekday', every: 10 });
    expect(r.routesWithSomeTripsOnly).toBe(SOME_TRIPS.length);
    expect(r.answerMustCover).toContain(`${SOME_TRIPS.length} with some trips but no regular frequency`);
    expect(names(r.someTripsOnly).sort()).toEqual([...SOME_TRIPS].sort());
    // CIV-6725: each with its name and trips; the eleventh on were bare numbers a model could say nothing about (TTC 996).
    for (const row of r.someTripsOnly) { expect(row.name).toContain(row.route); expect(row.schedule).toMatch(/2 trips|some trips \(2\)/); }
  });

  it('Denver 43 near Union Station: listed with its midday schedule, though its stop is 452 m away', async () => {
    const r = await ask('routes_near', { agency: 'RTD Denver', place: 'Union Station', period: 'Midday', day: 'Weekday' });
    const route = r.routes.find((x: Row) => x.route === '43');
    expect(route.metresAway).toBe(452);
    expect(route.schedule).toMatch(/every 15 min/i);
  });
});
