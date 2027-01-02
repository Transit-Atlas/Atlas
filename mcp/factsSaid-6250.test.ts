/**
 * CIV-6250 (Atlas-Internal#1894, #1895, #1897, #1898): facts the tools knew and left out, so an assistant counted, guessed or
 * said nothing: how many routes meet a bar, that a route with no times runs all night, what "similar" means, and that zones are
 * only the mapped ones.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES as N } from './answerNotes';

const night = vi.hoisted(() => ({ on: false }));
vi.mock('./atlasData/night', async importOriginal => {
  const real = await importOriginal<typeof import('./atlasData/night')>();
  return { ...real, runsThroughNight: (...a: Parameters<typeof real.runsThroughNight>) => night.on || real.runsThroughNight(...a) };
});

const features = ['ttc-29-weekday.json', 'cta-35-weekday-civ4255.json'].flatMap(f => (JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', f), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> }).features
  .map(x => ({ ...x, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } })));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
let data: typeof import('./atlasData');
let handlers: Record<string, (a: Record<string, unknown>) => Promise<any>>;

beforeAll(async () => {
  data = await import('./atlasData');
  const { indexAgency } = await import('./localData');
  const base = { catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } };
  data.useStore(memoryStore(base));
  const index = [await indexAgency((await data.availableAgencies())[0], null)];
  data.useStore(memoryStore({ ...base, index }));
  handlers = (await import('./tools')).handlers as never;
});

describe('answers say what the tool already knows (CIV-6250)', () => {
  it('routes_at_frequency counts the routes it lists', async () => {
    const out = await handlers.routes_at_frequency({ agency: 'FX', period: 'Midday', every: 30 });
    expect(out.meeting.length).toBeGreaterThan(0);
    expect(out.meetingCount).toBe(out.meeting.length);
  });
  it('a route with no first or last trip because it runs all night says so', async () => {
    const a = (await data.findAgency('FX'))!;
    night.on = true;
    const all = await data.routesByHours(a, 'Weekday', null, null, async () => null as never, 0).finally(() => { night.on = false; });
    expect(all.length).toBeGreaterThan(0);
    for (const r of all) expect(r).toMatchObject({ first: null, last: null, runsAllNight: true });
    for (const r of await data.routesByHours(a, 'Weekday', null, null, async () => null as never, 0)) expect(r).not.toHaveProperty('runsAllNight');
  });
  it('a route that runs all night is listed after any time, never as still running on a last trip (CIV-7373)', async () => {
    const a = (await data.findAgency('FX'))!, late = 28 * 60;
    const ask = () => data.routesByHours(a, 'Weekday', null, null, async () => null as never, late, async () => late + 10);
    night.on = true;
    const all = await ask().finally(() => { night.on = false; });
    expect(all.length).toBeGreaterThan(0);
    for (const r of all) { expect(r.runsAllNight).toBe(true); expect(r).not.toHaveProperty('stillRunningUntil'); }
    for (const r of await ask()) expect(r).toHaveProperty('stillRunningUntil');
  });
  it('rank_agencies says what similar means, only when asked for similar agencies', async () => {
    const ask = { period: 'Midday', every: 15 };
    expect((await handlers.rank_agencies({ ...ask, similar_to: 'FX' })).peersNote).toBe(N.rankPeers);
    expect(await handlers.rank_agencies({ ...ask, country: 'Canada' })).not.toHaveProperty('peersNote');
  });
});
