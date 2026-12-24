/**
 * #1511: route_standards stays small for a big agency so assistants use it (it ran 91-227 KB for Calgary, CTA and
 * NJ Transit). Totals and notes lead, failing routes come a page at a time with their figures, passing routes are names
 * only, and every count stays.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURES = ['ttc-29-weekday.json', 'cta-35-weekday-civ4255.json', 'cta-green-weekday.json', 'go-lw-weekday.json', 'bart-yellow-weekday.json'];
const COPIES = 60;
type Feature = { geometry: unknown; properties: Record<string, unknown> };
const base = FIXTURES.flatMap(f => (JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', f), 'utf8')) as { features: Feature[] }).features);
// A large agency: every fixture route repeated under its own number, so each is a route of its own.
const features = Array.from({ length: COPIES }, (_, c) => base.map(x => ({ ...x, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...x.properties, routeShortName: `${x.properties.routeShortName}-${c}`, routeId: `${x.properties.routeId}-${c}` } }))).flat();
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
// About 25 KB per call is the bar (the issue's aim); a test of it leaves a little room.
const MAX_BYTES = 25_000;

let handlers: Record<string, (a: Record<string, unknown>) => Promise<any>>;
beforeAll(async () => {
  (await import('./atlasData')).useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
  handlers = (await import('./tools')).handlers as never;
  // The store reads the large agency's routes once, on its first call (1.5 s alone, over 5 s under a full suite's load), and
  // every later call reads them back. Read here, with the setup's own timeout, so no test pays it against its 5 s limit; the
  // tests still check every answer as before (the #1608 budget below already ran warm, as the last test).
  await handlers.route_standards({ agency: 'FX', every: 10, periods: ['Midday'] });
}, 30_000);

describe('every route\'s figures, a page at a time (Atlas-Internal#1749, CIV-5939)', () => {
  it('failing rows give each tested period\'s figure; list "passing" pages the passing routes the same way, under the cap', async () => {
    const fail = await handlers.route_standards({ agency: 'FX', every: 10, from_time: '6 AM', to_time: '8 PM' });
    expect(fail.failingRoutes[0].figures).toHaveLength(fail.periodsTested.length);
    const pass = await handlers.route_standards({ agency: 'FX', every: 10, from_time: '6 AM', to_time: '8 PM', list: 'passing' });
    expect(pass.failingRoutes).toBeUndefined();
    expect(pass.passingRoutes.length).toBe(Math.min(40, pass.pass));
    expect(pass.passingRoutes.every((r: { route: string }) => pass.passing.includes(r.route))).toBe(true);
    expect(pass.passingRoutes[0].figures).toHaveLength(pass.periodsTested.length);
    expect(pass.passingRoutes[0].why).toBeUndefined();
    expect(pass.compactNote).toMatch(/This page is the passing routes' rows/);
    expect(JSON.stringify(pass).length).toBeLessThan(MAX_BYTES);
    expect(JSON.stringify(fail).length).toBeLessThan(MAX_BYTES);
  });
});

describe('route_standards answer size (#1511)', () => {
  it('a large agency stays under the size cap, with every count in it', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 10, from_time: '6 AM', to_time: '8 PM' });
    expect(r.routesOnDay).toBeGreaterThan(150);
    expect(r.fail).toBeGreaterThan(40);
    expect(JSON.stringify(r).length).toBeLessThan(MAX_BYTES);
    expect(r.pass + r.fail).toBe(r.tested);
    expect(r.tested + r.notRunningInSpan).toBe(r.routesOnDay);
    expect(r.passing).toHaveLength(r.pass);
    expect(r.failing).toHaveLength(r.fail);
  });

  it('leads with the totals and notes, then the failing routes, then the passing names', async () => {
    const keys = Object.keys(await handlers.route_standards({ agency: 'FX', every: 10, periods: ['Midday'] }));
    const at = (k: string) => keys.indexOf(k);
    expect(at('tested')).toBeLessThan(at('totalsNote'));
    expect(at('totalsNote')).toBeLessThan(at('compactNote'));
    expect(at('compactNote')).toBeLessThan(at('failingRoutes'));
    expect(at('failingRoutes')).toBeLessThan(at('passing'));
  });

  it('pages the failing routes 40 at a time with a more line, and pages never repeat a route', async () => {
    const first = await handlers.route_standards({ agency: 'FX', every: 10, periods: ['Midday'] });
    expect(first.failingRoutes).toHaveLength(40);
    expect(first.more).toContain('offset 40');
    const second = await handlers.route_standards({ agency: 'FX', every: 10, periods: ['Midday'], offset: 40, limit: 15 });
    expect(second.failingRoutes).toHaveLength(15);
    const seen = new Set([...first.failingRoutes, ...second.failingRoutes].map((x: { route: string }) => x.route));
    expect(seen.size).toBe(55);
    const last = await handlers.route_standards({ agency: 'FX', every: 10, periods: ['Midday'], offset: first.fail - 3 });
    expect(last.failingRoutes).toHaveLength(3);
    expect(last.more).toBeUndefined();
    expect(first.failing).toEqual(last.failing);
  });

  it('a failing row keeps its figures, first and last trip, and a passing route is its name alone', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 10, periods: ['Midday'] });
    const row = r.failingRoutes[0];
    expect(Object.keys(row).sort()).toEqual(expect.arrayContaining(['route', 'name', 'why', 'first', 'last']));
    expect(row.why[0]).toMatch(/Midday: every \d+ min/);
    expect(row.periods).toBeUndefined();
    for (const p of r.passing) expect(typeof p).toBe('string');
  });
});

// #1608 (CIV-5189): a hosted HSR call (every 30, 6 AM to midnight) left its client waiting 1,051 s, though the Worker's call
// log has it answered in 336 ms (the retry in 396 ms): the wait was after the answer left the Worker. This keeps the
// server's own share small for a large agency over a span that reaches past the periods (the edge-wait path).
describe('route_standards time budget (#1608)', () => {
  const BUDGET_MS = 3_000;
  it(`answers a large agency over 6 AM to midnight within ${BUDGET_MS / 1000} s`, async () => {
    const t = performance.now();
    const r = await handlers.route_standards({ agency: 'FX', every: 30, day: 'Weekday', from_time: '06:00', to_time: 'midnight' });
    expect(r.routesOnDay).toBeGreaterThan(150);
    expect(performance.now() - t).toBeLessThan(BUDGET_MS);
  });
});

