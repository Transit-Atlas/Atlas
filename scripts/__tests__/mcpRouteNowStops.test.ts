import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// CIV-4584: the MCP modules are imported once at the top, while vitest collects the file, which no test timeout covers.
// Imported inside a test, their first load took 5-30 s on a loaded Mac and timed the test out; the clock is fixed by
// ATLAS_MCP_NOW_AT, read on each call, so nothing here depends on load or the time of day.
import * as data from '../../mcp/atlasData';
import { memoryStore } from '../../shared/mcpMemoryStore';
import * as live from '../../mcp/liveNowData';
import { liveNowHandlers } from '../../mcp/liveNowTools';
import { MCP_ANSWER_NOTES } from '../../mcp/answerNotes';
import { useLiveStopFetch } from '../../mcp/liveStopData';
import { setLiveFilesSource } from '../../local-api/liveFiles';

// CIV-3234: route_now lists each direction's stops in order, so an assistant can place a stop against a stretch.
const NOW = 1_796_230_800; // Wed Dec 2 2026, 12:00 PM in Toronto
const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
// The TTC 29's rows under route 511, a route the TTC's recorder keeps (routeIsRecorded).
const lines = fx.features.map(f => ({ ...f, properties: { ...f.properties, routeId: '511', routeShortName: '511' }, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const longest = (d: number) => fx.features.filter(f => f.properties.directionId === d).map(f => f.properties.stopOrder as string[]).sort((a, b) => b.length - a.length)[0];
const ids = [...new Set(fx.features.flatMap(f => f.properties.stopOrder as string[]))];
const points = ids.map((id, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.43, 43.64 + i * 0.001] }, properties: { stopId: id, stopName: `Stop ${id}`, routeIds: ['511'] } }));

afterEach(() => { delete process.env.ATLAS_MCP_NOW_AT; });
// CIV-4749: route_now also fetched the cloud's live vehicles and read the private bucket's Live files for real, so a slow
// network or a loaded Mac timed the test out. Neither is what it checks: both answer "nothing" here, with no network.
beforeAll(() => {
  useLiveStopFetch(async () => new Response('{}', { status: 404 }));
  setLiveFilesSource({ list: async () => [], read: async () => null, stamp: async () => null });
});
afterAll(() => { useLiveStopFetch((url, init) => fetch(url, init)); setLiveFilesSource(null); });

describe('route_now stops in order (CIV-3234)', () => {
  it("gives each direction's longest pattern, first stop to last", async () => {
    process.env.ATLAS_MCP_NOW_AT = String(NOW);
    data.useStore(memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null, timezone: 'America/Toronto' } }, files: { ttc: [...lines, ...points] as never } }));
    live.useNowSource({ snapshots: async () => [{ capturedAt: NOW - 30, vehicles: [{ id: 'v1', r: '511', tripId: 't1', d: 0, lat: 43.64, lon: -79.43, t: NOW - 30 }] }] });
    const res = await liveNowHandlers.route_now({ agency: 'TTC', route: '511' }) as { live?: null; note?: string; directions?: Array<{ stopsInOrder?: string[]; otherPatterns?: number }>; definitions?: Record<string, string> };
    expect(res.live, res.note).not.toBeNull();
    expect(res.directions![0].stopsInOrder).toEqual(longest(0).map(id => `Stop ${id}`));
    expect(res.directions![0].otherPatterns).toBe(1);
    // #2325: a stop's scheduled gap is told apart from route_frequency's one figure for the route.
    expect(res.definitions!.scheduledGapMin).toMatch(/route_frequency/);
    // Round 4 L9, RN3: route_now says it has no lateness figure and points to route_reliability's latest week.
    expect(res.note).toBe(MCP_ANSWER_NOTES.routeNowReading);
    expect(res.note).toMatch(/no lateness figure[\s\S]*route_reliability's late share for the latest week/);
  });
});
