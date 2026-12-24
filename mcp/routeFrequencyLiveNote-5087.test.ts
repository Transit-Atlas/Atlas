import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// #1561 (CIV-5087): route_frequency for TTC 29 gave its last trip with no word that Atlas Live doesn't record the route, so
// "how late does it run" read as how it actually runs. Where Live records the agency but not the route, it says so; a
// recorded route, or an agency Live doesn't cover at all, adds nothing.
import * as data from './atlasData';
import { memoryStore } from '../shared/mcpMemoryStore';
import { routeIsRecorded } from '../shared/liveCoverage';
import { LIVE_ARCHIVE_SLUGS } from '../shared/liveAccess';
import { handlers } from './tools';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { useLiveReader, type LiveReader } from './liveData';

const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const useRoute = (id: string, slug = 'ttc', name = 'Toronto Transit Commission') => {
  const lines = fx.features.map(f => ({ ...f, properties: { ...f.properties, routeId: id, routeShortName: id }, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
  data.useStore(memoryStore({ catalog: [{ slug, name, region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { [slug]: { shortName: (slug === 'ttc' ? 'TTC' : null) as string, parentAgency: null, timezone: 'America/Toronto' } }, files: { [slug]: lines as never } }));
};

// CIV-7150: the TTC's feed never sends the subway, so Line 2 has neither figures nor a held reason in Live's files.
useLiveReader({ manifest: async () => ({ routes: ['504'] }), ranking: async () => ({ held: [], routes: [] }), route: async () => null, coverage: async () => null } as unknown as LiveReader);

describe('route_frequency says when Atlas Live has no recordings of the route (#1561)', () => {
  it('names the schedule as the only figures for a route Live doesn\'t record', async () => {
    // CIV-5248: the recorder keeps every TTC route now, so a York Region route outside its Viva filter stands in.
    expect(LIVE_ARCHIVE_SLUGS).toContain('yrt');
    expect(routeIsRecorded('ttc', ['29'])).toBe(true);
    expect(routeIsRecorded('yrt', ['29'])).toBe(false);
    useRoute('29', 'yrt', 'York Region Transit');
    const res = await handlers.route_frequency({ agency: 'York Region Transit', route: '29' }) as Record<string, unknown>;
    expect(res.liveNote).toBe(MCP_ANSWER_NOTES.scheduleNotRecorded('29'));
  });

  it("says so too for a route the agency's live feed never sends (TTC Line 2)", async () => {
    expect(routeIsRecorded('ttc', ['2'])).toBe(true);
    useRoute('2');
    const res = await handlers.route_frequency({ agency: 'TTC', route: '2' }) as Record<string, unknown>;
    expect(res.liveNote).toBe(MCP_ANSWER_NOTES.scheduleNotRecorded('2'));
  });

  it('adds no note for a route Live records', async () => {
    expect(routeIsRecorded('ttc', ['504'])).toBe(true);
    useRoute('504');
    const res = await handlers.route_frequency({ agency: 'TTC', route: '504' }) as Record<string, unknown>;
    expect(res.liveNote).toBeUndefined();
  });

  it('adds no note for an agency Live doesn\'t cover at all', async () => {
    expect(LIVE_ARCHIVE_SLUGS).not.toContain('gotransit');
    useRoute('29', 'gotransit', 'GO Transit');
    const res = await handlers.route_frequency({ agency: 'GO Transit', route: '29' }) as Record<string, unknown>;
    expect(res.agency).toBe('GO Transit');
    expect(res.liveNote).toBeUndefined();
  });
});
