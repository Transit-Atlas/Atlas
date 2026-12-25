/** CIV-5488: tools that silently skipped part of what was asked. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { liveReader, useLiveReader } from './liveData';
import { LIVE_ARCHIVE_SLUGS } from '../shared/liveAccess';

type Out = Record<string, any>;
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const lines = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stop = { geometry: { type: 'Point', coordinates: [-79.39, 43.65] }, properties: { stopId: 's0', stopName: 'Yonge St at Finch Ave West', routeIds: ['29'] } };

describe('routes_near with a day and no part of the day', () => {
  it('gives that day, never weekday times', async () => {
    data.useStore(memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null } } as never, files: { ttc: [...lines, stop] as never } }));
    const out = await handlers.routes_near({ agency: 'TTC', place: 'Yonge St at Finch Ave West', day: 'Sunday' }) as Out;
    expect(out.day).toBe('Sunday');
    expect(out.weekdayServiceNote).toBeUndefined();
    expect(out.routes[0].weekdayService).toBeUndefined();
    expect(out.routes[0].service).toBeDefined();
  });
});

describe('list_agencies keeps history and live', () => {
  const [liveA] = LIVE_ARCHIVE_SLUGS;
  const catalog = [
    { slug: liveA, name: 'Alpha Transit', region: 'Ontario', lastFeedExpiry: '20271231', center: [43.65, -79.38] },
    { slug: 'beta-5488', name: 'Beta Bus', region: 'Ontario', lastFeedExpiry: '20271231', center: [43.66, -79.38] },
    { slug: 'far-5488', name: 'Far Transit', region: 'Ontario', lastFeedExpiry: '20271231', center: [49.9, -97.1] },
  ];
  const original = liveReader();
  afterEach(() => useLiveReader(original));
  const use = () => {
    data.useStore({ ...memoryStore({ catalog: catalog as never, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: null, parentAgency: null }])) as never, files: Object.fromEntries(catalog.map(a => [a.slug, []])) as never }), historyYears: async () => ({ 'beta-5488': [2021], 'far-5488': [2020] }) });
    useLiveReader({ ...original, coverage: async () => null as never });
  };

  it('near with history lists only the History agencies near there', async () => {
    use();
    const out = await handlers.list_agencies({ near: 'Alpha Transit', km: 20, history: true }) as Out;
    expect(out.agencies).toEqual(['Beta Bus | Ontario | 2021']);
    expect(out.within).toBe('20 km');
  });

  it('near with live lists only the recorded agencies near there', async () => {
    use();
    const out = await handlers.list_agencies({ near: 'Alpha Transit', km: 20, live: true }) as Out;
    expect(out.liveAgencies).toBe(1);
  });

  it('live with history gives both lists', async () => {
    use();
    const out = await handlers.list_agencies({ region: 'Ontario', live: true, history: true }) as Out;
    expect(out.live.liveAgencies).toBe(1);
    expect(out.history.historyAgencies).toBe(2);
  });
});
