// CIV-5061: an agency's route file split by day. The home page's first view reads the shared file and one day; the other
// days join it later in the whole file's order. A release without the flag is read from the whole file, as before.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agencyDayFileName, joinAgencyDays, splitAgencyDays } from '../../../shared/agencyDayFiles';
import { DAY_TYPES } from '../../../shared/rules/days';

vi.mock('../idbCache', () => ({ idbGet: vi.fn(async () => undefined), idbSet: vi.fn(async () => {}), idbPruneStale: vi.fn() }));

const line = (route: string, day: string) => ({ type: 'Feature' as const, properties: { routeShortName: route, day }, geometry: null });
const stop = (id: string) => ({ type: 'Feature' as const, properties: { stopId: id }, geometry: null });
/** A whole route file as the pipeline writes it: each day's routes, then the stops. */
const whole = () => ({
  type: 'FeatureCollection' as const,
  atlasSchemaVersion: 2,
  runningTimes: { a: 1 },
  features: [line('1', 'Weekday'), line('2', 'Weekday'), line('1', 'Saturday'), line('1', 'Sunday'), stop('s1'), stop('s2')],
});
const ids = (fc: { features: Array<{ properties: Record<string, unknown> | null }> }) =>
  fc.features.map(f => `${f.properties?.routeShortName ?? f.properties?.stopId}${f.properties?.day ? `/${f.properties.day}` : ''}`);

describe('splitAgencyDays / joinAgencyDays', () => {
  it('splits by day and joins back to the whole file, in its order, whatever order the days arrive', () => {
    const { shared, days } = splitAgencyDays(whole());
    expect(ids(shared as never)).toEqual(['s1', 's2']);
    expect(shared.runningTimes).toEqual({ a: 1 });
    expect(ids(days.Weekday as never)).toEqual(['1/Weekday', '2/Weekday']);
    const joined = joinAgencyDays(shared, [days.Sunday, days.Weekday, days.Saturday]);
    expect(joined).toEqual(whole());
  });

  it('names the files by slug and part', () => {
    expect(agencyDayFileName('ttc', 'shared')).toBe('ttc-day-shared.json');
    expect(DAY_TYPES.map(d => agencyDayFileName('ttc', d))).toEqual(['ttc-day-weekday.json', 'ttc-day-saturday.json', 'ttc-day-sunday.json']);
  });
});

const RELEASE = { releaseId: 'release-x', pmtilesKey: 'a', overviewPmtilesKey: 'b', agencyPrefix: 'atlas/releases/release-x/agencies', routeArtifactSchemaVersion: 2 };

/** A worker that answers as geoWorker.ts would, from the whole file split by day. */
function fakeWorker(posted: Array<Record<string, unknown>>) {
  const { shared, days } = splitAgencyDays(whole());
  return class {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: unknown = null;
    postMessage(msg: { slug: string; key?: string; type: string; parts?: Array<[string, string]> }) {
      posted.push(msg as never);
      const files = (msg.parts ?? []).map(([, part]) => part === 'shared' ? shared : days[DAY_TYPES.find(d => d.toLowerCase() === part)!]);
      const data = msg.type === 'geo-days'
        ? (msg.parts![0][1] === 'shared' ? joinAgencyDays(files[0] as never, files.slice(1) as never) : { type: 'FeatureCollection', features: files.flatMap(f => f.features) })
        : whole();
      setTimeout(() => this.onmessage?.({ data: { slug: msg.slug, key: msg.key, type: 'geo', success: true, normalized: true, data: JSON.parse(JSON.stringify(data)) } }), 0);
    }
  };
}

async function loadWith(release: Record<string, unknown>) {
  vi.doMock('../dataRelease', async importOriginal => ({ ...(await importOriginal<typeof import('../dataRelease')>()), resolveDataRelease: vi.fn(async () => release) }));
  const posted: Array<Record<string, unknown>> = [];
  vi.stubGlobal('Worker', fakeWorker(posted));
  // The beta's sections file (dev and beta builds): none here, so the routes keep their own values.
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
  return { posted, geo: await import('../agencyGeo') };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../dataRelease');
  vi.resetModules();
});

describe('fetchAgencyGeoForDay (CIV-5061)', () => {
  const ttc = { slug: 'ttc', name: 'TTC', url: 'https://example.com/ttc.json' };

  it('with day files: reads the shared file and the one day, then the other two days, joined in the whole file\'s order', async () => {
    const { posted, geo } = await loadWith({ ...RELEASE, agencyDayFiles: 1 });
    const first = await geo.fetchAgencyGeoForDay(ttc, 'Weekday');
    expect(posted[0].type).toBe('geo-days');
    expect((posted[0].parts as string[][]).map(([url, part]) => [url.split('/').pop()!.split('?')[0], part])).toEqual([['ttc-day-shared.json', 'shared'], ['ttc-day-weekday.json', 'weekday']]);
    expect(geo.agencyGeoDayOnly(first)).toBe('Weekday');
    expect(ids(first as never)).toEqual(['1/Weekday', '2/Weekday', 's1', 's2']);

    const all = await geo.fetchAgencyGeoOtherDays(ttc);
    expect((posted[1].parts as string[][]).map(([, part]) => part)).toEqual(['saturday', 'sunday']);
    expect(geo.agencyGeoDayOnly(all)).toBeNull();
    expect(ids(all as never)).toEqual(ids(whole()));
    expect(geo.getCachedAgencyGeo('ttc')).toBe(all);
  });

  it('without the flag: reads the whole file, as before', async () => {
    const { posted, geo } = await loadWith(RELEASE);
    const data = await geo.fetchAgencyGeoForDay(ttc, 'Weekday');
    expect(posted).toHaveLength(1);
    expect(posted[0].type).toBe('geo');
    expect(String(posted[0].url)).toContain('/ttc.json');
    expect(geo.agencyGeoDayOnly(data)).toBeNull();
    expect(ids(data as never)).toEqual(ids(whole()));
    // The other days are already here: nothing more is read.
    expect(await geo.fetchAgencyGeoOtherDays(ttc)).toBe(data);
    expect(posted).toHaveLength(1);
  });

  it('with day files but no day read yet: the other days read the whole file', async () => {
    const { posted, geo } = await loadWith({ ...RELEASE, agencyDayFiles: 1 });
    const data = await geo.fetchAgencyGeoOtherDays(ttc);
    expect(posted.map(m => m.type)).toEqual(['geo']);
    expect(ids(data as never)).toEqual(ids(whole()));
  });
});
