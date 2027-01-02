/** CIV-5488: stop_now names a line with no predictions when others at the stop have some (TTC Line 2 at Bathurst Station). */
import { describe, expect, it, vi } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import type { LiveReader } from './liveData';

const agency = { slug: 'ttc', name: 'Toronto Transit Commission' };
const route = (id: string) => ({ key: id, name: id, shortName: id, longName: id, mode: 'Bus', routeIds: [id] });
const at = [{ id: 's1', name: 'Bathurst Station', routeIds: ['2', '511', '7'] }];

vi.mock('./atlasData', async orig => ({
  ...(await orig<typeof import('./atlasData')>()),
  publicAgencies: async () => [agency],
  findAgency: async () => agency,
  matchStopPlace: async () => ({ matched: 'Bathurst Station', at }),
  timeZoneOf: async () => 'America/Toronto',
  routeIdNames: async () => new Map(['2', '511', '7'].map(id => [id, { name: id }])),
  routeList: async () => [route('2'), route('511'), route('7')],
  findRouteOn: async (_a: unknown, query: string) => route(query),
  routeWithRows: async () => ({ rows: [] }),
  stopsOf: async () => [],
  stopCardGaps: async () => ({ gaps: new Map(), towards: new Map() }),
  currentStore: () => ({ routeFeatures: async () => null }),
}));
vi.mock('./liveStopData', () => ({
  readLiveStop: async () => ({ arrivals: [{ route: '511', epoch: Math.floor(Date.now() / 1000) + 300 }] }),
  readLiveVehicles: async () => [],
}));
const reader = { manifest: async () => ({ routes: ['511', '7'] }), ranking: async () => ({ held: [], routes: [] }), route: async () => null, coverage: async () => null } as unknown as LiveReader;
vi.mock('./liveData', () => ({ liveReader: () => reader }));

const { liveNowHandlers } = await import('./liveNowTools');

describe('stop_now with predictions for some lines only', () => {
  it('names the others: one Live never gets, one with nothing due', async () => {
    const out = await liveNowHandlers.stop_now({ agency: 'TTC', stop: 'Bathurst Station' }) as Record<string, any>;
    expect(out.sides).toHaveLength(1);
    expect(out.routesWithoutArrivals).toBe(`${MCP_ANSWER_NOTES.noArrivals({ name: '7' })} ${MCP_ANSWER_NOTES.noLiveRoute('2')}`);
  });
});
