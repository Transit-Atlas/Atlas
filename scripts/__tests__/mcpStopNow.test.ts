import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_CUTOFFS } from '../../shared/liveCutoffs';

// CIV-3233: stop_now gives the Live stop card's next arrivals at a stop, with each gap between them, not only the average.
const NOW = 1_796_230_800; // Wed Dec 2 2026, 12:00 PM in Toronto: Weekday midday
const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const lines = fx.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// Stop 2024 is on the southbound 29 (towards Exhibition), scheduled every 8 min at midday.
const stopPoint = { type: 'Feature', geometry: { type: 'Point', coordinates: [-79.43, 43.66] }, properties: { stopId: '2024', stopName: 'Dufferin St at Test Ave', routeIds: ['29'] } };

async function setup(arrivalsMin: number[] | null, extraStops: unknown[] = []) {
  process.env.ATLAS_MCP_NOW_AT = String(NOW);
  const data = await import('../../mcp/atlasData');
  const { memoryStore } = await import('../../shared/mcpMemoryStore');
  data.useStore(memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null, timezone: 'America/Toronto' } }, files: { ttc: [...lines, stopPoint, ...extraStops] as never } }));
  const calls: string[] = [];
  const { useLiveStopFetch } = await import('../../mcp/liveStopData');
  useLiveStopFetch(async url => {
    calls.push(url);
    if (!arrivalsMin) return new Response('{}', { status: 502 });
    return Response.json({ now: NOW, arrivals: arrivalsMin.map(m => ({ route: '29', epoch: NOW + m * 60 })), observedGapMin: null });
  });
  return { h: (await import('../../mcp/liveNowTools')).liveNowHandlers, calls };
}
afterEach(() => { delete process.env.ATLAS_MCP_NOW_AT; });

describe('stop_now (CIV-3233)', () => {
  it("reads the stop card's reader for the matched stop and gives each gap, so a bunched pair and a long wait both show", async () => {
    const { h, calls } = await setup([2, 3, 23, 31]);
    const res = await h.stop_now({ agency: 'TTC', stop: 'Dufferin St at Test Ave' }) as { sides: Array<{ routes: Array<{ route: string; towards?: string; arrivals: Array<{ inMin: number }>; gapsMin: Array<{ minutes: number; kind: string }>; scheduledGapMin?: number }> }> };
    expect(calls[0]).toMatch(/\/live\/stop\?agency=ttc&stop=2024/);
    const r = res.sides[0].routes[0];
    expect(r.route).toBe('29');
    expect(r.towards).toMatch(/Exhibition/);
    expect(r.arrivals.map(x => x.inMin)).toEqual([2, 3, 23, 31]);
    expect(r.scheduledGapMin).toBe(8);
    // 1 min is under the bunched cut-off; 20 is over the gapped factor times the scheduled 8; 8 is even.
    expect(1 * 60 < DEFAULT_CUTOFFS.bunchedWithinMin * 60 && 20 > DEFAULT_CUTOFFS.gappedFactor * 8).toBe(true);
    expect(r.gapsMin).toEqual([{ minutes: 1, kind: 'bunched' }, { minutes: 20, kind: 'gapped' }, { minutes: 8, kind: 'even' }]);
  });
  // CIV-5098 (Atlas-Internal#1571): inMin rounded the seconds between now and the arrival while at and asOf read the clock
  // cut to the minute, so "in 7 min" sat beside 12:29 against 12:23. Now 12:00:50 (asOf 12:00): 12:06:10 read 5, 12:05:40
  // from 12:00:10 read 6.
  it('gives inMin as the clock time shown minus asOf, never a minute off', async () => {
    const { h } = await setup([370 / 60, 340 / 60, 59 / 60]);
    for (const [offset, want] of [[50, [6, 5, 0]], [10, [6, 5, 0]]] as const) {
      process.env.ATLAS_MCP_NOW_AT = String(NOW + offset);
      const res = await h.stop_now({ agency: 'TTC', stop: 'Dufferin St at Test Ave' }) as { asOf: string; sides: Array<{ routes: Array<{ arrivals: Array<{ inMin: number; at: string }> }> }> };
      const arrivals = res.sides[0].routes[0].arrivals;
      expect(res.asOf).toMatch(/12 PM$/);
      expect(arrivals.map(x => x.inMin)).toEqual(want);
      expect(arrivals.map(x => x.at)).toEqual(['12:06 PM', '12:05 PM', '12 PM']);
    }
  });
  it('keeps to the number of arrivals asked for', async () => {
    const { h } = await setup([2, 10, 18, 26, 34, 42, 50]);
    const res = await h.stop_now({ agency: 'TTC', stop: 'Dufferin St at Test Ave', count: 3 }) as { sides: Array<{ routes: Array<{ arrivals: unknown[]; gapsMin: unknown[] }> }> };
    expect(res.sides[0].routes[0].arrivals).toHaveLength(3);
    expect(res.sides[0].routes[0].gapsMin).toHaveLength(2);
  });
  it("says Atlas couldn't read the live arrivals when the reader fails, with no figure", async () => {
    const { h } = await setup(null);
    expect(await h.stop_now({ agency: 'TTC', stop: 'Dufferin St at Test Ave' })).toMatchObject({ live: null, note: expect.stringMatching(/couldn't read/) });
  });
  it('names the other stops whose names hold every word asked for, so one terminal never reads as the whole station (#2326)', async () => {
    const terminal = { ...stopPoint, properties: { ...stopPoint.properties, stopId: '2025', stopName: 'Dufferin St at Test Ave North Terminal' } };
    const { h } = await setup([2, 10], [terminal]);
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    expect(await h.stop_now({ agency: 'TTC', stop: 'Dufferin St at Test Ave' })).toMatchObject({ stop: 'Dufferin St at Test Ave', otherStopsNamedAlike: ['Dufferin St at Test Ave North Terminal'], otherStopsNote: MCP_ANSWER_NOTES.otherStops });
    const alone = await setup([2, 10]);
    expect(await alone.h.stop_now({ agency: 'TTC', stop: 'Dufferin St at Test Ave' })).not.toHaveProperty('otherStopsNamedAlike');
  });
  it("says so for an agency Live doesn't cover", async () => {
    const { h } = await setup([2]);
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    data.useStore(memoryStore({ catalog: [{ slug: 'fx', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, files: {} }));
    expect(await h.stop_now({ agency: 'Fixture Transit', stop: 'Main St' })).toMatchObject({ live: null });
  });
});
