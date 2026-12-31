import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgencyFileNotFoundError, clearAgencyGeoCache, fetchAgencyGeo, fetchAgencyStopEdges, getCachedAgencyGeo } from '../agencyGeo';
import { clearDataReleaseCache } from '../dataRelease';

const agency = { slug: 'ttc', name: 'TTC', url: 'https://example.com/ttc.json' };
const fc = {
  type: 'FeatureCollection' as const,
  features: [{
    type: 'Feature' as const,
    properties: {
      routeShortName: '63', day: 'Weekday', directionId: 0, headway: 10, tier: '10',
      headwayByPeriod: { midday: 10 }, headwayByPeriodSustained: { midday: true },
      worstDirectionHeadway: 175, worstDirectionHeadwayByPeriod: { midday: 175 },
    }, geometry: null,
  }, {
    type: 'Feature' as const,
    properties: {
      routeShortName: '63', day: 'Weekday', directionId: 1, headway: 10, tier: '10',
      headwayByPeriod: { midday: 10 }, headwayByPeriodSustained: { midday: true },
      worstDirectionHeadway: 175, worstDirectionHeadwayByPeriod: { midday: 175 },
    }, geometry: null,
  }, {
    type: 'Feature' as const,
    properties: {
      routeShortName: '63', day: 'Weekday', directionId: 1, headway: 175, tier: 'infrequent',
      headwayByPeriod: { midday: 175 }, headwayByPeriodSustained: { midday: false },
      worstDirectionHeadway: 175, worstDirectionHeadwayByPeriod: { midday: 175 },
    }, geometry: null,
  }],
};

function mockFetch(fcBody: typeof fc = fc) {
  return vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('data-version.json')) {
      return { ok: true, json: async () => ({ v: 'test-v1', updatedAt: '2026-08-07T00:00:00Z' }) };
    }
    return { ok: true, json: async () => fcBody };
  });
}

afterEach(() => {
  clearAgencyGeoCache();
  clearDataReleaseCache();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// CIV-7449: a stop card's lines aren't corrected while this is null, so one failed answer must not last the whole visit.
describe('fetchAgencyStopEdges', () => {
  const answering = (slug: string, ...answers: Array<{ ok: boolean; status: number; json?: () => Promise<unknown> }>) => {
    const asked = vi.fn();
    const site = mockFetch();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (!String(input).includes(`${slug}-stop-edges`)) return site(input);
      asked();
      return answers[Math.min(asked.mock.calls.length, answers.length) - 1];
    }));
    return asked;
  };
  const file = { version: 1, edges: {}, leaving: {} };
  it('asks again after a server error, and keeps the file once it is read', async () => {
    const asked = answering('edges-500', { ok: false, status: 500 }, { ok: true, status: 200, json: async () => file });
    const read = () => fetchAgencyStopEdges({ slug: 'edges-500' });
    expect(await read()).toBeNull();
    expect(await read()).toEqual(file);
    expect(await read()).toEqual(file);
    expect(asked).toHaveBeenCalledTimes(2);
  });
  it('legitimate: an agency with no file reads as one built before the hours, and is asked for once', async () => {
    const asked = answering('edges-404', { ok: false, status: 404 });
    const read = () => fetchAgencyStopEdges({ slug: 'edges-404' });
    expect(await read()).toEqual({ version: 1, edges: {} });
    expect(await read()).toEqual({ version: 1, edges: {} });
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe('fetchAgencyGeo', () => {
  it('caches successful fetches by slug', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    const first = await fetchAgencyGeo(agency);
    const second = await fetchAgencyGeo(agency);
    expect(first).toBe(second);
    expect(getCachedAgencyGeo('ttc')).toBe(first);
    expect(fetchMock.mock.calls.filter((c: unknown[]) => String(c[0]).includes('ttc.json')).length).toBe(1);
  });

  it('dedupes concurrent requests for the same slug', async () => {
    let resolveJson!: (v: typeof fc) => void;
    const jsonPromise = new Promise<typeof fc>(r => { resolveJson = r; });
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('data-version.json')) return { ok: true, json: async () => ({ v: 'test-v1' }) };
      return { ok: true, json: () => jsonPromise };
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = fetchAgencyGeo(agency);
    const b = fetchAgencyGeo(agency);
    resolveJson(fc);
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra).toBe(rb);
    expect(fetchMock.mock.calls.filter((c: unknown[]) => String(c[0]).includes('ttc.json')).length).toBe(1);
  });

  it('gives the download a timeout signal so a hung request cannot stall the queue', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    await fetchAgencyGeo(agency);
    const geoCall = fetchMock.mock.calls.find((c: unknown[]) => String(c[0]).includes('ttc.json'));
    expect((geoCall?.[1] as RequestInit | undefined)?.signal).toBeInstanceOf(AbortSignal);
  });

  it('re-stamps worstDirection so rare short-turns cannot gate the route (TTC 63)', async () => {
    vi.stubGlobal('fetch', mockFetch());
    const data = await fetchAgencyGeo(agency);
    for (const f of data.features) {
      expect(f.properties?.worstDirectionHeadway).toBe(10);
      expect(f.properties?.worstDirectionHeadwayByPeriod).toEqual({ midday: 10 });
    }
  });

  it('uses R2 data-version as the query cache buster', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    await fetchAgencyGeo(agency);
    const geoCall = fetchMock.mock.calls.find((c: unknown[]) => String(c[0]).includes('ttc.json'));
    expect(String(geoCall?.[0])).toContain('v=test-v1');
  });

  it('fails closed in deployed builds when no verified release exists', async () => {
    vi.stubEnv('PROD', true);
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchAgencyGeo(agency)).rejects.toThrow('No verified Atlas data release');
    // Never falls back to the live, unpaired agency file.
    expect(fetchMock.mock.calls.some((c: unknown[]) => String(c[0]).includes('ttc.json'))).toBe(false);
  });

  it('keeps the fallback for beta-only agencies, whose bucket has no release pointer', async () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('fetch', mockFetch());
    await expect(fetchAgencyGeo({ ...agency, slug: 'beta-agency', previewOnly: true })).resolves.toBeTruthy();
  });

  // #1899: a file that isn't in the data (404) is told apart from a load that failed.
  it('rejects a missing route file (404) with AgencyFileNotFoundError, and other errors with a plain Error', async () => {
    const respond = (status: number) => vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('data-version.json')) return { ok: true, json: async () => ({ v: 'test-v1' }) };
      if (String(input).includes('release.json')) return { ok: false, status: 404, json: async () => null };
      return { ok: false, status, json: async () => null };
    });
    vi.stubGlobal('fetch', respond(404));
    await expect(fetchAgencyGeo({ ...agency, slug: 'ontario-northland' })).rejects.toBeInstanceOf(AgencyFileNotFoundError);
    vi.stubGlobal('fetch', respond(500));
    const err = await fetchAgencyGeo({ ...agency, slug: 'server-error' }).catch(e => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(AgencyFileNotFoundError);
  });
});
