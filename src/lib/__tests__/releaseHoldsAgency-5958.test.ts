// CIV-5958 (#1855): History and Studio asked the release for stretches and day files of agencies it never holds (a hidden
// agency, on-demand-only services), a 404 each per page load. Whether the release holds an agency comes from the one shared
// test the release's own build uses (pipeline/__tests__/reprocessArgs-5958.test.ts), never a slug list.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { agencyInPublicRelease, agencySlugsWithValue } from '../../../shared/agencyShows';
import { STANDALONE_ON_DEMAND_AGENCIES } from '../../../shared/onDemand/onDemandRegistry';

vi.mock('../idbCache', () => ({ idbGet: vi.fn(async () => undefined), idbSet: vi.fn(async () => {}), idbPruneStale: vi.fn() }));

const RELEASE = { releaseId: 'release-x', pmtilesKey: 'a', overviewPmtilesKey: 'b', agencyPrefix: 'atlas/releases/release-x/agencies', routeArtifactSchemaVersion: 2, agencyDayFiles: 1 };
const hiddenSlug = agencySlugsWithValue('map', 'mac')[0];
const hidden = { slug: hiddenSlug, name: 'Hidden', url: '' };
const onDemand = { ...STANDALONE_ON_DEMAND_AGENCIES[0], name: 'On demand', url: '' };
const ttc = { slug: 'ttc', name: 'TTC', url: 'https://example.com/ttc.json' };

async function loadWith(release: Record<string, unknown> | null) {
  vi.doMock('../dataRelease', async importOriginal => ({ ...(await importOriginal<typeof import('../dataRelease')>()), resolveDataRelease: vi.fn(async () => release) }));
  const posted: unknown[] = [];
  vi.stubGlobal('Worker', class { onmessage = null; onerror = null; postMessage(msg: unknown) { posted.push(msg); } });
  const fetched: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    fetched.push(String(input));
    return { ok: true, status: 200, json: async () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: null }] }) };
  }));
  return { posted, fetched, geo: await import('../agencyGeo') };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../dataRelease');
  vi.resetModules();
});

describe('agencyInPublicRelease (shared/agencyShows.ts)', () => {
  it('holds a public agency, never a hidden or on-demand-only one', () => {
    expect(hiddenSlug).toBeTruthy();
    expect(agencyInPublicRelease({ slug: 'ttc' })).toBe(true);
    expect(agencyInPublicRelease({ slug: hiddenSlug })).toBe(false);
    expect(STANDALONE_ON_DEMAND_AGENCIES.length).toBeGreaterThan(0);
    for (const a of STANDALONE_ON_DEMAND_AGENCIES) expect(agencyInPublicRelease(a), a.slug).toBe(false);
  });
});

describe('agency reads skip what the release does not hold (CIV-5958)', () => {
  it('asks for no stretches of a hidden or on-demand-only agency, and still asks for a public one', async () => {
    const { fetched, geo } = await loadWith(RELEASE);
    expect(await geo.fetchAgencyStretches(hidden)).toEqual([]);
    expect(await geo.fetchAgencyStretches(onDemand)).toEqual([]);
    expect(fetched).toEqual([]);
    expect(await geo.fetchAgencyStretches(ttc)).toHaveLength(1);
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toContain('ttc-stretches.json');
  });

  it('asks for no day files or route file of an agency the release lacks: the not-found answer, without the request', async () => {
    const { posted, fetched, geo } = await loadWith(RELEASE);
    await expect(geo.fetchAgencyGeoForDay(hidden, 'Weekday')).rejects.toBeInstanceOf(geo.AgencyFileNotFoundError);
    await expect(geo.fetchAgencyGeo(onDemand)).rejects.toBeInstanceOf(geo.AgencyFileNotFoundError);
    expect(posted).toEqual([]);
    expect(fetched).toEqual([]);
  });

  it('with no release, or for a beta-only agency, reads as before; an on-demand-only agency never', async () => {
    const { geo } = await loadWith(null);
    expect(geo.releaseHoldsAgency(null, hidden)).toBe(true);
    expect(geo.releaseHoldsAgency(RELEASE as never, { ...hidden, previewOnly: true })).toBe(true);
    expect(geo.releaseHoldsAgency(null, onDemand)).toBe(false);
  });

  it('every release read in agencyGeo.ts goes through the check, with no slug typed in', () => {
    const src = readFileSync(new URL('../agencyGeo.ts', import.meta.url), 'utf8');
    for (const fn of ['async function readAgencyStretches', 'async function dayFilesRelease', 'export async function fetchAgencyGeo(']) {
      const body = src.slice(src.indexOf(fn), src.indexOf('\n}\n', src.indexOf(fn)));
      expect(body, fn).toContain('releaseHoldsAgency(');
    }
    for (const a of STANDALONE_ON_DEMAND_AGENCIES) expect(src).not.toContain(`'${a.slug}'`);
    expect(src).not.toContain(`'${hiddenSlug}'`);
  });
});
