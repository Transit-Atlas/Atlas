/**
 * CIV-7150 (Atlas-Internal#2249): the TTC's recorder keeps every route its feed sends, and the feed never sends the subway, so Line 2 read as
 * recorded: route_now gave the whole line as "none seen" at peak, and route_reliability said "no figures yet". A route with no figures
 * that isn't held back either has no recordings; one held back for too few departures (509, a night bus) is recorded.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import type { LiveReader } from './liveData';

const agency = { slug: 'ttc', name: 'Toronto Transit Commission' };
const route = (id: string, longName: string) => ({ key: id, name: id, shortName: id, longName, mode: 'Bus', routeIds: [id] });
let readable = true;
const reader = {
  manifest: async (slug: string) => ({ agency: slug, thisWeek: null, lastWeek: null, routes: ['504', '29'] }),
  ranking: async () => (readable ? { held: [{ route: '509', reason: 'Too few good days.' }], routes: [] } : null),
  route: async () => null,
  coverage: async () => null,
} as unknown as LiveReader;

vi.mock('./atlasData', async orig => ({
  ...(await orig<typeof import('./atlasData')>()),
  publicAgencies: async () => [agency],
  findAgency: async () => agency,
  routeList: async () => [route('2', 'Bloor-Danforth Line'), route('504', 'King'), route('509', 'Harbourfront')],
}));
vi.mock('./liveData', () => ({ liveReader: () => reader }));

const { liveHandlers, routeHasRecordings } = await import('./liveTools');
const has = (slug: string, id: string) => routeHasRecordings(slug, { shortName: id, routeIds: [id] });

describe('a route the live feed never sends', () => {
  beforeEach(() => { readable = true; });

  it('has no recordings; one with figures, or held back for too few, has', async () => {
    expect(await has('ttc', '2')).toBe(false);
    expect(await has('ttc', '504')).toBe(true);
    expect(await has('ttc', '509')).toBe(true);
  });

  it('is never called unrecorded where the files that would say are missing', async () => {
    readable = false;
    expect(await has('ttc', '2')).toBe(true);
  });

  it("an agency's named routes still go by the recorder's own list", async () => {
    expect(await has('mbta', '1')).toBe(false);
    expect(await has('mbta', 'Green-B')).toBe(true); // recorded, though Live's files neither rank it nor hold it back
  });

  it('route_reliability says it is not recorded, never "no figures yet"', async () => {
    const res = await liveHandlers.route_reliability({ agency: agency.name, route: '2' }) as Record<string, unknown>;
    expect(res).toMatchObject({ live: null, note: MCP_ANSWER_NOTES.liveRoutesOnly(agency, '2') });
  });

  it('route_now asks only where the half hour has no vehicle of the route, and before any stretch is worked out', () => {
    const src = readFileSync(join(import.meta.dirname, 'liveNowTools.ts'), 'utf8');
    const asks = src.indexOf('if (!seenNow && !await routeHasRecordings(');
    expect(asks).toBeGreaterThan(0);
    expect(asks).toBeLessThan(src.indexOf('const r = routeNow('));
  });
});
