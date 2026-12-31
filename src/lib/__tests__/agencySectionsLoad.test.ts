import { afterEach, describe, expect, it, vi } from 'vitest';

// CIV-321: the sections file is beta-only. FEATURES is mocked so both builds can be checked here.
const flags = vi.hoisted(() => ({ segmentColours: false }));
vi.mock('../../../shared/config', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../shared/config')>();
  return { ...actual, FEATURES: new Proxy(actual.FEATURES, { get: (t, k) => (k === 'segmentColours' ? flags.segmentColours : t[k as keyof typeof t]) }) };
});

import { clearAgencyGeoCache, fetchAgencyGeo, getCachedAgencyGeo } from '../agencyGeo';
import { clearDataReleaseCache } from '../dataRelease';
import { extractAgencySections } from '../../../shared/agencySections';

const agency = { slug: 'go', name: 'GO', url: 'https://example.com/go.json' };
const line = (directionId: number) => ({
  type: 'Feature' as const,
  properties: { routeId: 'KI', directionId, day: 'Weekday', headsign: 'Union', stopOrder: ['a', 'b'], fullLine: [[0, 0], [1, 1]], stretchStopPeriodValues: { midday: '30*2' } } as Record<string, unknown>,
  geometry: { type: 'LineString' as const, coordinates: [[0, 0], [1, 1]] },
});

function mockFetch() {
  const routes = { type: 'FeatureCollection' as const, features: [line(0), line(1)] };
  const sections = extractAgencySections(routes.features);
  return vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('data-version.json')) return { ok: true, json: async () => ({ v: 'test-v1', updatedAt: '2026-10-18T00:00:00Z' }) };
    if (url.includes('go-sections.json')) return { ok: true, json: async () => structuredClone(sections) };
    return { ok: true, json: async () => structuredClone(routes) };
  });
}
const sectionsCalls = (m: ReturnType<typeof mockFetch>) => m.mock.calls.filter((c: unknown[]) => String(c[0]).includes('-sections.json'));

afterEach(() => {
  clearAgencyGeoCache();
  clearDataReleaseCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('agency sections file (CIV-321)', () => {
  it('is never fetched by the public build', async () => {
    flags.segmentColours = false;
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    const data = await fetchAgencyGeo(agency);
    expect(sectionsCalls(fetchMock)).toHaveLength(0);
    expect(data.features[0].properties?.fullLine).toBeUndefined();
  });

  it('is fetched once on beta and put back on the matching route features', async () => {
    flags.segmentColours = true;
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    const data = await fetchAgencyGeo(agency);
    await fetchAgencyGeo(agency);
    expect(sectionsCalls(fetchMock)).toHaveLength(1);
    expect(data.features[1].properties).toMatchObject({ directionId: 1, fullLine: [[0, 0], [1, 1]], stretchStopPeriodValues: { midday: '30*2' } });
  });

  it('leaves the routes as they are when the beta sections file is missing', async () => {
    flags.segmentColours = true;
    const base = mockFetch();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL) =>
      String(input).includes('-sections.json') ? { ok: false, status: 404, json: async () => null } : base(input)));
    const data = await fetchAgencyGeo(agency);
    expect(data.features).toHaveLength(2);
    expect(data.features[0].properties?.fullLine).toBeUndefined();
  });

  it('leaves the routes as they are when the beta sections file is damaged', async () => {
    flags.segmentColours = true;
    const base = mockFetch();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const r = await base(input);
      if (!String(input).includes('-sections.json')) return r;
      const damaged = await r.json();
      return { ok: true, json: async () => ({ ...damaged, get routeKeys() { throw new TypeError('damaged'); } }) };
    }));
    const data = await fetchAgencyGeo(agency);
    expect(data.features).toHaveLength(2);
    expect(data.features[0].properties?.fullLine).toBeUndefined();
  });

  // CIV-7722: asked for after the routes, the file kept the agency card on "No routes loaded yet" for longer than it had to.
  it('is asked for with the routes, not after them', async () => {
    flags.segmentColours = true;
    const base = mockFetch();
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('go.json')) await held;
      return base(input);
    });
    vi.stubGlobal('fetch', fetchMock);
    const read = fetchAgencyGeo(agency);
    await vi.waitFor(() => expect(sectionsCalls(fetchMock)).toHaveLength(1));
    release();
    expect((await read).features[0].properties?.fullLine).toEqual([[0, 0], [1, 1]]);
  });

  // CIV-7546: a second reader that came while the sections were on their way got the routes without them, and the map kept those colours.
  // Browsers read the routes through the web worker; without one the page reads them itself.
  it.each(['with', 'without'])('gives no one the routes before their sections are on them, %s a web worker', async worker => {
    flags.segmentColours = true;
    let workerReads = 0;
    if (worker === 'with') vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      postMessage({ slug }: { slug: string }) {
        workerReads++;
        setTimeout(() => this.onmessage?.({ data: { slug, success: true, normalized: true, data: { type: 'FeatureCollection', features: [line(0), line(1)].map(f => ({ ...f, properties: { ...f.properties, fullLine: undefined } })) } } }), 0);
      }
      terminate() {}
    });
    const base = mockFetch();
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    let asked = () => {};
    const sectionsAsked = new Promise<void>(resolve => { asked = resolve; });
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('-sections.json')) { asked(); await held; }
      return base(input);
    });
    vi.stubGlobal('fetch', fetchMock);
    const first = fetchAgencyGeo(agency);
    await sectionsAsked;
    await new Promise(resolve => setTimeout(resolve, 10)); // the routes are here by now, their sections aren't
    expect(getCachedAgencyGeo(agency.slug)).toBeUndefined();
    const readings: unknown[] = [];
    const second = fetchAgencyGeo(agency).then(data => { readings.push(data.features[0].properties?.fullLine); return data; });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(readings).toEqual([]);
    release();
    expect(await second).toBe(await first);
    expect(readings).toEqual([[[0, 0], [1, 1]]]);
    expect(getCachedAgencyGeo(agency.slug)).toBe(await first);
    // One read of the routes and one of the sections, however many asked.
    expect(fetchMock.mock.calls.filter((c: unknown[]) => String(c[0]).includes('go.json')).length + workerReads).toBe(1);
    expect(workerReads).toBe(worker === 'with' ? 1 : 0);
    expect(sectionsCalls(fetchMock)).toHaveLength(1);
  });
});
