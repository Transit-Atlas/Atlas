import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Agency } from '../../App';
import { ON_DEMAND_PUBLIC } from '../../../shared/config';
import { isAgencyVisibleInBrowser } from '../../../shared/agencyVisibility';
import { buildOnDemandRelease, releaseFiles, releaseWithHeldServices } from '../../../shared/onDemand/onDemandExport';
import { ATTACHED_ON_DEMAND_SERVICES, STANDALONE_ON_DEMAND_AGENCIES } from '../../../shared/onDemand/onDemandRegistry';
import { loadOnDemandSources, type OnDemandSource } from '../../../shared/onDemand/onDemandSources';
import { applyOnDemand, loadOnDemandGeometry, loadOnDemandIndex } from '../onDemandLoader';
import type { OnDemandGeometry } from '../../../shared/onDemandData';
import { BETA_SERVICE_ROLLOUT_NOTICE } from '../../../shared/noticeCopy';

const catalog = Object.keys(ATTACHED_ON_DEMAND_SERVICES).map(slug => ({ slug, name: slug, region: 'Test', center: [0, 0], url: `https://x/${slug}.json` }) as unknown as Agency);

function roundTrip(audience: 'beta' | 'public', now?: Date) {
  const release = buildOnDemandRelease(audience, '2026-10-11T00:00:00.000Z', undefined, undefined, now);
  // What the browser sees: every file through JSON, as served from R2.
  const files = releaseFiles(release);
  const index = JSON.parse(files.get(`v/${release.manifest.version}/index.json`)!);
  const geometries = new Map<string, OnDemandGeometry>(index.services.map((s: { slug: string; geometryKey: string }) =>
    [s.slug, JSON.parse(files.get(`v/${release.manifest.version}/${s.geometryKey}`)!)]));
  return { release, index, geometries };
}

const NOW = new Date();
const roundTrips = new Map<number, ReturnType<typeof roundTrip>>();
/** The beta release as built at `now`. Building the whole release takes most of a second, so each moment's is built once and shared; read it, don't change it. */
function betaRoundTrip(now: Date) {
  const built = roundTrips.get(now.getTime()) ?? roundTrip('beta', now);
  roundTrips.set(now.getTime(), built);
  return built;
}

/** Midday on the last day of the service's first zone to end, when none has ended yet; now for a service whose zones have no last day. */
function beforeAnyZoneEnds(area: unknown): Date {
  const { validUntil, zoneMetadata } = area as { validUntil?: string; zoneMetadata?: Record<string, { validUntil?: string }> };
  const lastDays = [validUntil, ...Object.values(zoneMetadata ?? {}).map(zone => zone.validUntil)].filter(day => day !== undefined).sort();
  return lastDays.length ? new Date(`${lastDays[0]}T18:00:00Z`) : NOW;
}

describe('on-demand R2 round trip (CIV-50)', () => {
  // Read while all of a service's zones run, so an ended zone (Edmonton's Glenora, CIV-7400) is compared too. What happens once one ends is tested below.
  it('rebuilds every attached service exactly as the bundled data had it', () => {
    for (const [slug, area] of Object.entries(ATTACHED_ON_DEMAND_SERVICES)) {
      const now = beforeAnyZoneEnds(area);
      const { index, geometries } = betaRoundTrip(now);
      const agencies = applyOnDemand(catalog, index, geometries, now);
      expect(agencies.find(a => a.slug === slug)?.onDemandServiceArea, slug).toEqual(JSON.parse(JSON.stringify(area)));
    }
  });

  it('rebuilds every on-demand-only agency, with its rollout fields from the public flag', () => {
    // CIV-3189: the data carries only the rollout flags; the app adds the beta notice's words from noticeCopy.
    for (const original of STANDALONE_ON_DEMAND_AGENCIES) {
      const now = beforeAnyZoneEnds(original.onDemandServiceArea);
      const { index, geometries } = betaRoundTrip(now);
      const agencies = applyOnDemand([], index, geometries, now);
      const expected = { ...JSON.parse(JSON.stringify(original)), ...(original.shows === 'preview' ? { rolloutNotice: BETA_SERVICE_ROLLOUT_NOTICE } : {}) };
      expect(agencies.find(a => a.slug === original.slug), original.slug).toEqual(expected);
    }
  });

  it('keeps beta-only services out of the public release', () => {
    const { release } = roundTrip('public');
    expect(release.index.services.every(s => s.public)).toBe(true);
    if (!ON_DEMAND_PUBLIC) expect(release.index.services).toHaveLength(0);
  });

  it('versions the release by content', () => {
    expect(buildOnDemandRelease('beta', 'a').manifest.version).toBe(buildOnDemandRelease('beta', 'b').manifest.version);
  });

  it('draws no zone until its geometry has loaded, and never invents one', () => {
    const { index } = roundTrip('beta');
    const agencies = applyOnDemand(catalog, index, new Map());
    expect(agencies.every(a => !a.onDemandServiceArea)).toBe(true);
    const standalone = agencies.filter(a => a.onDemandOnly);
    expect(standalone).toHaveLength(STANDALONE_ON_DEMAND_AGENCIES.length + loadOnDemandSources().filter(source => source.agency).length);
    for (const agency of standalone) expect(isAgencyVisibleInBrowser(agency, { mode: 'public' })).toBe(ON_DEMAND_PUBLIC);
  });

  it('leaves the catalog alone when the index is unavailable', () => {
    expect(applyOnDemand(catalog, null, new Map())).toEqual(catalog);
  });
});

describe('publishing around a held service', () => {
  const live = buildOnDemandRelease('beta', 't0');
  const liveSnapshot = { index: live.index, geometries: new Map(live.geometries.map(g => [g.slug, g])) };

  it('keeps the live version of a held service and takes the new version of the rest', () => {
    const candidate = buildOnDemandRelease('beta', 't1');
    const changed = { ...candidate, geometries: candidate.geometries.map(g => g.slug === 'uta' ? { ...g, features: g.features.slice(0, 1) } : g) };
    const release = releaseWithHeldServices(changed, liveSnapshot, new Set(['uta']));
    expect(release.geometries.find(g => g.slug === 'uta')).toEqual(liveSnapshot.geometries.get('uta'));
    expect(release.index.services).toHaveLength(live.index.services.length);
  });

  it('leaves a held service out when it was never live', () => {
    const release = releaseWithHeldServices(buildOnDemandRelease('beta', 't1'), null, new Set(['uta']));
    expect(release.index.services.some(s => s.slug === 'uta')).toBe(false);
  });
});

describe('loading from R2', () => {
  afterEach(() => vi.unstubAllGlobals());

  function serve(files: Map<string, string>) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const key = url.replace('https://r2.test/', '');
      const body = files.get(key);
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => JSON.parse(body!) };
    }));
  }

  it('loads the index through the manifest and a service on request', async () => {
    const release = buildOnDemandRelease('beta');
    serve(releaseFiles(release));
    const index = await loadOnDemandIndex('https://r2.test');
    expect(index.version).toBe(release.manifest.version);
    const geometry = await loadOnDemandGeometry(index, 'uta', 'https://r2.test');
    expect(geometry.features.length).toBeGreaterThan(0);
  });

  it('fails instead of guessing when the manifest is missing or from another schema', async () => {
    serve(new Map());
    await expect(loadOnDemandIndex('https://r2.test')).rejects.toThrow();
    const release = buildOnDemandRelease('beta');
    const files = releaseFiles(release);
    files.set('manifest.json', JSON.stringify({ ...release.manifest, schemaVersion: 99 }));
    serve(files);
    await expect(loadOnDemandIndex('https://r2.test')).rejects.toThrow(/schema/);
  });
});

// A made-up service, so no real zone's end date can break these. Its Detour zone runs through March 14, 2030 in Edmonton, where March 15
// starts at 06:00 UTC.
const MADE_UP: OnDemandSource = {
  slug: 'made-up',
  agency: { slug: 'made-up', name: 'Made Up', timezone: 'America/Edmonton' },
  area: {
    serviceName: 'Made Up On Demand', sourceUrl: 'https://x', sourceLabel: 'x', sourceRetrievedAt: '2030-01-01',
    zoneMetadata: {
      Detour: { availability: { Weekday: [{ startHour: 7, endHour: 19 }] }, validUntil: '2030-03-14' },
      Always: { availability: { Weekday: [{ startHour: 6, endHour: 22 }] } },
    },
  } as unknown as OnDemandSource['area'],
  features: ['Detour', 'Always'].map(areaName => ({
    type: 'Feature', properties: { areaName }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] },
  })) as unknown as OnDemandSource['features'],
  stopFeatures: ['Detour', 'Detour, Always', 'Always'].map(areaName => ({
    type: 'Feature', properties: { stopName: `Stop in ${areaName}`, areaName }, geometry: { type: 'Point', coordinates: [0, 0] },
  })) as unknown as OnDemandSource['stopFeatures'],
};
const LAST_MINUTE = '2030-03-15T05:59:00Z';
const DAY_AFTER = '2030-03-15T06:00:00Z';
const ALL_ZONES = { zones: ['Detour', 'Always'], hours: ['Detour', 'Always'], stops: ['Detour', 'Detour, Always', 'Always'] };
const WITHOUT_DETOUR = { zones: ['Always'], hours: ['Always'], stops: ['Detour, Always', 'Always'] };
type Named = readonly { properties?: unknown }[];
const listed = (features: Named, stops: Named | undefined, hours: object | undefined) => {
  const names = (from: Named) => from.map(f => (f.properties as { areaName: string }).areaName);
  return { zones: names(features), hours: Object.keys(hours ?? {}), stops: names(stops ?? []) };
};

describe('temporary zones past their last day (CIV-50)', () => {
  it('leaves an ended zone, its hours and its own stops out of the release, by the agency\'s local date', () => {
    const built = (now: string) => {
      const release = buildOnDemandRelease('beta', 't', undefined, [MADE_UP], new Date(now));
      const geometry = release.geometries.find(g => g.slug === 'made-up')!;
      const { area } = release.index.services.find(s => s.slug === 'made-up')!;
      return listed(geometry.features, geometry.stopFeatures, (area as { zoneMetadata?: object }).zoneMetadata);
    };
    expect(built(LAST_MINUTE)).toEqual(ALL_ZONES);
    expect(built(DAY_AFTER)).toEqual(WITHOUT_DETOUR);
  });
});

describe('ended zones on every surface', () => {
  it('drops a zone that ended after the release was built, so cards and search never list it', () => {
    // A release built while the zone still ran, read by a browser after it ended.
    const release = buildOnDemandRelease('beta', 't', undefined, [MADE_UP], new Date('2030-03-01T12:00:00Z'));
    const files = releaseFiles(release);
    const index = JSON.parse(files.get(`v/${release.manifest.version}/index.json`)!);
    const geometries = new Map<string, OnDemandGeometry>([['made-up', JSON.parse(files.get(`v/${release.manifest.version}/agencies/made-up.json`)!)]]);
    const read = (now: string) => {
      const area = applyOnDemand([], index, geometries, new Date(now)).find(a => a.slug === 'made-up')!.onDemandServiceArea!;
      return listed(area.features, area.stopFeatures, area.zoneMetadata);
    };
    expect(read(LAST_MINUTE)).toEqual(ALL_ZONES);
    expect(read(DAY_AFTER)).toEqual(WITHOUT_DETOUR);
  });
});

describe('zones that start on a later date (CIV-1753)', () => {
  // A made-up service shaped as Chandler Flex's data was before CIV-7424: one area until 2027-01-03, a larger one from 2027-01-04.
  const NOW = 'Now';
  const NEXT = 'Next';
  const zone = (areaName: string, e: number) => ({ type: 'Feature', properties: { areaName, sourceUrl: 'https://city.test' }, geometry: { type: 'Polygon', coordinates: [[[-112, 33], [e, 33], [e, 33.1], [-112, 33.1], [-112, 33]]] } });
  const source = {
    slug: 'test-flex',
    agency: { slug: 'test-flex', name: 'Test Flex', timezone: 'America/Phoenix' },
    area: { serviceName: 'Test Flex', sourceUrl: 'https://city.test', sourceLabel: 'City', sourceRetrievedAt: '2026-11-16', zoneMetadata: { [NOW]: { validUntil: '2027-01-03' }, [NEXT]: { validFrom: '2027-01-04' } } },
    features: [zone(NOW, -111.9), zone(NEXT, -111.8)],
  } as unknown as OnDemandSource;
  const built = (at: string) => {
    const release = buildOnDemandRelease('beta', 't', undefined, [source], new Date(at));
    const files = releaseFiles(release);
    const index = JSON.parse(files.get(`v/${release.manifest.version}/index.json`)!);
    const geometries = new Map<string, OnDemandGeometry>([['test-flex', JSON.parse(files.get(`v/${release.manifest.version}/agencies/test-flex.json`)!)]]);
    return { index, geometries };
  };
  const names = (area: { features: readonly { properties?: unknown }[] }) => area.features.map(f => (f.properties as { areaName: string }).areaName);

  it('keeps the later zone in a release built before its first day, so no republish is needed', () => {
    const { geometries } = built('2026-11-16T12:00:00Z');
    expect(names(geometries.get('test-flex')!)).toEqual([NOW, NEXT]);
  });

  it('shows exactly one area on every day around the switch, by the agency\'s local date', () => {
    const { index, geometries } = built('2026-11-16T12:00:00Z');
    const area = (at: string) => applyOnDemand([], index, geometries, new Date(at)).find(a => a.slug === 'test-flex')!.onDemandServiceArea!;
    expect(names(area('2026-11-16T19:00:00Z'))).toEqual([NOW]);
    expect(names(area('2027-01-04T06:59:00Z'))).toEqual([NOW]); // 11:59 PM Jan 3 in Phoenix
    expect(names(area('2027-01-04T07:00:00Z'))).toEqual([NEXT]); // midnight Jan 4 in Phoenix
    expect(Object.keys(area('2027-01-04T07:00:00Z').zoneMetadata ?? {})).toEqual([NEXT]);
    expect(names(area('2027-01-05T19:00:00Z'))).toEqual([NEXT]);
  });

  it('still drops the ended area from a release built after the switch', () => {
    const { geometries } = built('2027-01-05T19:00:00Z');
    expect(names(geometries.get('test-flex')!)).toEqual([NEXT]);
  });
});
