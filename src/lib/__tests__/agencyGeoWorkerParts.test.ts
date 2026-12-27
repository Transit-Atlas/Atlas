// CIV-4935: the geo worker normalizes route data off the main thread and sends a big agency in parts, so the home page
// reads TTC's file as several short tasks; the main thread puts the parts back together and doesn't normalize again.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../idbCache', () => ({ idbGet: vi.fn(async () => undefined), idbSet: vi.fn(async () => {}), idbPruneStale: vi.fn() }));
vi.mock('../idbCache.js', () => ({ idbGet: vi.fn(async () => undefined), idbSet: vi.fn(async () => {}), idbPruneStale: vi.fn() }));

const feature = (i: number) => ({
  type: 'Feature' as const,
  properties: { routeShortName: String(i), day: 'Weekday', directionId: 0, headway: 10, tier: '10', maxGapByPeriod: { midday: 12 } },
  geometry: null,
});
const collection = (n: number) => ({ type: 'FeatureCollection' as const, features: Array.from({ length: n }, (_, i) => feature(i)) });

function stubFetch(body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('data-version.json')) return { ok: true, json: async () => ({ v: 'test-v1' }) };
    return { ok: true, json: async () => JSON.parse(JSON.stringify(body)) };
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('geo worker (CIV-4935)', () => {
  it('normalizes the route data and sends a big agency in parts', async () => {
    const posted: Array<Record<string, unknown>> = [];
    let listener!: (e: { data: unknown }) => Promise<void>;
    vi.stubGlobal('self', { addEventListener: (_: string, fn: typeof listener) => { listener = fn; }, postMessage: (m: Record<string, unknown>) => posted.push(m) });
    stubFetch(collection(400));
    await import('../geoWorker');
    await listener({ data: { type: 'geo', slug: 'ttc', url: 'https://example.com/ttc.json', name: 'TTC', weekVer: 'v1' } });

    expect(posted.shift()).toEqual({ slug: 'ttc', reading: true }); // said before the download, so a slow one isn't taken for a hung worker
    expect(posted.map(m => m.part)).toEqual([0, 1, 2]);
    expect(posted.every(m => m.parts === 3 && m.success)).toBe(true);
    const first = posted[0].data as ReturnType<typeof collection>;
    const all = [...first.features, ...(posted[1].features as unknown[]), ...(posted[2].features as unknown[])] as ReturnType<typeof collection>['features'];
    expect(all).toHaveLength(400);
    expect(posted[0].normalized).toBe(true);
    // Normalized in the worker: the coverage headway is filled from the published max gap.
    expect((all[399].properties as Record<string, unknown>).periodCoverageHeadway).toEqual({ midday: 12 });
    expect((all[0].properties as Record<string, unknown>).agencyName).toBe('TTC');
  });
});

describe('what the worker says when it starts on a file', () => {
  async function said(message: Record<string, unknown>, stored?: unknown) {
    const posted: Array<Record<string, unknown>> = [];
    let listener!: (e: { data: unknown }) => Promise<void>;
    vi.stubGlobal('self', { addEventListener: (_: string, fn: typeof listener) => { listener = fn; }, postMessage: (m: Record<string, unknown>) => posted.push(m) });
    stubFetch(collection(1));
    const { idbGet } = await import('../idbCache.js');
    vi.mocked(idbGet).mockImplementation(async () => stored as never);
    await import('../geoWorker');
    await listener({ data: message });
    vi.mocked(idbGet).mockImplementation(async () => undefined);
    return posted.filter(m => m.reading);
  }
  const days = { type: 'geo-days', slug: 'ttc', key: 'ttc|sat', name: 'TTC', weekVer: 'v1', parts: [['https://example.com/a.json', 'saturday'], ['https://example.com/b.json', 'sunday']] };

  it('says it for each day file it downloads, under the request it belongs to', async () => {
    expect(await said(days)).toEqual([{ slug: 'ttc', key: 'ttc|sat', reading: true }, { slug: 'ttc', key: 'ttc|sat', reading: true }]);
  });

  it('says nothing for a stored copy, so a browser store that hangs is still given up on after 20 seconds', async () => {
    expect(await said(days, collection(1))).toEqual([]);
    vi.resetModules();
    expect(await said({ type: 'geo', slug: 'ttc', url: 'https://example.com/ttc.json', name: 'TTC', weekVer: 'v1' }, collection(1))).toEqual([]);
  });
});

describe('fetchAgencyGeo with the worker (CIV-4935)', () => {
  it('puts the parts back together in order and resolves once, after the last part', async () => {
    const parts = [collection(3).features.slice(0, 2), collection(3).features.slice(2)];
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror: unknown = null;
      postMessage(msg: { slug: string; type: string }) {
        setTimeout(() => {
          this.onmessage?.({ data: { slug: msg.slug, type: msg.type, success: true, normalized: true, part: 0, parts: 2, data: { type: 'FeatureCollection', features: [...parts[0]] } } });
          setTimeout(() => this.onmessage?.({ data: { slug: msg.slug, type: msg.type, success: true, part: 1, parts: 2, features: parts[1] } }), 0);
        }, 0);
      }
    }
    vi.stubGlobal('Worker', FakeWorker);
    stubFetch(collection(0));
    const { fetchAgencyGeo } = await import('../agencyGeo');
    const data = await fetchAgencyGeo({ slug: 'ttc', name: 'TTC', url: 'https://example.com/ttc.json' });
    expect(data.features.map(f => (f.properties as Record<string, unknown>).routeShortName)).toEqual(['0', '1', '2']);
    // Already normalized in the worker, so the main thread left it alone (no coverage headway stamped here).
    expect((data.features[0].properties as Record<string, unknown>).periodCoverageHeadway).toBeUndefined();
  });
});

describe('how long the page waits for the worker', () => {
  /** A worker that says it has started when `starts` is true, and answers after `answersAt` ms. */
  async function openWith(starts: boolean, answersAt: number) {
    vi.useFakeTimers();
    stubFetch(collection(1));
    vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      postMessage({ slug }: { slug: string }) {
        if (starts) setTimeout(() => this.onmessage?.({ data: { slug, reading: true } }), 0);
        setTimeout(() => this.onmessage?.({ data: { slug, success: true, normalized: true, data: collection(1) } }), answersAt);
      }
    });
    const { fetchAgencyGeo } = await import('../agencyGeo');
    let ended = 'waiting';
    fetchAgencyGeo({ slug: 'ttc', name: 'TTC', url: 'https://example.com/ttc.json' }).then(() => { ended = 'read'; }, () => { ended = 'given up'; });
    return async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); return ended; };
  }
  afterEach(() => { vi.useRealTimers(); });

  it('waits for a slow download that has started, past 20 seconds', async () => {
    const after = await openWith(true, 45_000);
    expect(await after(44_000)).toBe('waiting');
    expect(await after(2_000)).toBe('read');
  });

  it('gives up after 20 seconds on a worker that never starts', async () => {
    const after = await openWith(false, 45_000);
    expect(await after(19_000)).toBe('waiting');
    expect(await after(2_000)).toBe('given up');
  });

  it('gives up in the end on a worker that starts and then hangs', async () => {
    const after = await openWith(true, 10_000_000);
    expect(await after(79_000)).toBe('waiting');
    expect(await after(2_000)).toBe('given up');
  });
});
