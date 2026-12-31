// CIV-7673: beta's map drew other colours when it opened on one day's file (CIV-5061) than from the whole file: the
// sections file (CIV-321) was matched against the whole file only, so its stretches were dropped without a word.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyAgencySections, extractAgencySections, routeKeysFingerprint, sectionKeys, withDayKeys, type AgencySections } from '../../../shared/agencySections';
import { joinAgencyDays, splitAgencyDays } from '../../../shared/agencyDayFiles';
import { DAY_TYPES, type DayType } from '../../../shared/rules/days';

vi.mock('../idbCache', () => ({ idbGet: vi.fn(async () => undefined), idbSet: vi.fn(async () => {}), idbPruneStale: vi.fn() }));
vi.mock('../../../shared/config', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../shared/config')>();
  return { ...actual, FEATURES: { ...actual.FEATURES, segmentColours: true } };
});

type F = { type: 'Feature'; properties: Record<string, unknown>; geometry: null };
const line = (routeId: string, day: string, value: string): F => ({
  type: 'Feature', geometry: null,
  properties: { routeId, directionId: 0, day, headsign: 'Union', stretchStopPeriodValues: { midday: value }, fullStopOrder: [routeId, day] },
});
/** The same route, direction and headsign twice on Saturday, so a match by position among repeats is tested too. */
const full = () => ({
  type: 'FeatureCollection' as const,
  features: [line('94', 'Weekday', '10*4'), line('94', 'Saturday', '15*4'), line('94', 'Saturday', '30*2'), line('97', 'Saturday', '20*3'), line('94', 'Sunday', '30*4'),
    { type: 'Feature' as const, properties: { stopId: 's1' }, geometry: null }] as F[],
});
/** The files a release holds: the routes without their section fields, and the sections file as build-pmtiles writes it. */
function release(dayKeys = true) {
  const routes = full();
  const extracted = extractAgencySections(routes.features);
  return { routes, sections: dayKeys ? withDayKeys(extracted, routes.features) : extracted };
}
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const onDay = (features: readonly F[], day: DayType) => features.filter(f => f.properties.day === day);

describe('section fields on one day of routes', () => {
  it('each day read alone gets what it gets in the whole file', () => {
    const { routes, sections } = release();
    for (const day of DAY_TYPES) expect(applyAgencySections(onDay(routes.features, day), sections)).toEqual(onDay(full().features, day));
    expect(applyAgencySections(routes.features, sections)).toEqual(full().features);
  });

  it('a day whose routes are not the ones the file was made from is left alone, and the other days are not', () => {
    const { routes, sections } = release();
    const changed = routes.features.filter((_, i) => i !== 1); // Saturday lost its first line: position among repeats would shift
    const out = applyAgencySections(changed, sections);
    expect(onDay(out, 'Saturday')).toEqual(onDay(changed, 'Saturday'));
    expect(onDay(out, 'Weekday')).toEqual(onDay(full().features, 'Weekday'));
  });

  it('a sections file from another run gets no day fingerprints', () => {
    const { routes, sections } = release(false);
    const other = routes.features.slice(1);
    expect(sections.routeKeys).not.toBe(routeKeysFingerprint(sectionKeys(other)));
    expect(withDayKeys(sections, other)).toBe(sections);
  });
});

async function openWith(files: { routes: { features: F[] }; sections: AgencySections }, sectionsCome: Promise<void> = Promise.resolve()) {
  const asked: string[] = [];
  vi.doMock('../dataRelease', async importOriginal => ({
    ...(await importOriginal<typeof import('../dataRelease')>()),
    resolveDataRelease: vi.fn(async () => ({ releaseId: 'release-x', pmtilesKey: 'a', overviewPmtilesKey: 'b', agencyPrefix: 'atlas/releases/release-x/agencies', routeArtifactSchemaVersion: 2, agencyDayFiles: 1 })),
  }));
  const { shared, days } = splitAgencyDays(files.routes as never);
  vi.stubGlobal('Worker', class {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    postMessage(msg: { slug: string; key?: string; type: string; parts?: Array<[string, string]> }) {
      asked.push(msg.type);
      const of = (part: string) => days[DAY_TYPES.find(d => d.toLowerCase() === part)!];
      const parts = (msg.parts ?? []).map(([, part]) => part);
      const data = msg.type !== 'geo-days' ? files.routes
        : parts[0] === 'shared' ? joinAgencyDays(shared, parts.slice(1).map(of)) : { type: 'FeatureCollection', features: parts.flatMap(p => of(p).features) };
      setTimeout(() => this.onmessage?.({ data: { slug: msg.slug, key: msg.key, success: true, normalized: true, data: copy(data) } }), 0);
    }
  });
  const reads = vi.fn(async (url: unknown) => sectionsCome.then(() => ({ ok: String(url).includes('-sections.json'), status: 200, json: async () => copy(files.sections) })));
  vi.stubGlobal('fetch', reads);
  return { geo: await import('../agencyGeo'), reads, asked };
}
const ttc = { slug: 'ttc', name: 'TTC', url: 'https://example.com/ttc.json' };
const routesOf = (fc: { features: unknown[] }) => copy(fc.features as F[]).filter(f => f.properties.stopId == null);

afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('../dataRelease'); vi.resetModules(); });

describe('beta reads the same stretches however the page is opened', () => {
  it('one day first, then the others, gives the whole file\'s stretches at each step', async () => {
    const whole = routesOf(await (await openWith(release())).geo.fetchAgencyGeo(ttc));
    expect(whole).toEqual(routesOf(full()));
    vi.resetModules();
    const { geo, reads } = await openWith(release());
    expect(routesOf(await geo.fetchAgencyGeoForDay(ttc, 'Saturday'))).toEqual(onDay(whole, 'Saturday'));
    expect(routesOf(await geo.fetchAgencyGeoOtherDays(ttc))).toEqual(whole);
    expect(reads).toHaveBeenCalledTimes(2); // as many as before the fix
  }, 30_000);

  it('asks for the sections with a day\'s routes, not after them (CIV-7722)', async () => {
    const { geo, reads } = await openWith(release());
    const order: string[] = [];
    reads.mockImplementation(async () => { order.push('sections'); return { ok: false, status: 404, json: async () => release().sections }; });
    const Fake = globalThis.Worker as unknown as { prototype: { postMessage(msg: unknown): void } };
    const post = Fake.prototype.postMessage;
    Fake.prototype.postMessage = function (msg) { setTimeout(() => { order.push('routes'); post.call(this, msg); }, 10); };
    await geo.fetchAgencyGeoForDay(ttc, 'Saturday');
    await geo.fetchAgencyGeoOtherDays(ttc);
    expect(order).toEqual(['sections', 'routes', 'sections', 'routes']);
  });

  it('a release made before the day fingerprints has them once every day is here', async () => {
    const { geo } = await openWith(release(false));
    await geo.fetchAgencyGeoForDay(ttc, 'Saturday');
    expect(routesOf(await geo.fetchAgencyGeoOtherDays(ttc))).toEqual(routesOf(full()));
  });

  // CIV-7546: a link to an agency reads it whole. Changing the day before its sections came read Saturday's own files beside it: the routes twice,
  // and, in a release made before the day fingerprints, lines that kept their one route colour (Nashville, Saturday 3-7 PM).
  it('a day asked for while the whole agency is still coming waits for it, and reads nothing more', async () => {
    let come = () => {};
    const { geo, reads, asked } = await openWith(release(false), new Promise<void>(resolve => { come = resolve; }));
    const whole = geo.fetchAgencyGeo(ttc);
    await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1));
    const saturday = geo.fetchAgencyGeoForDay(ttc, 'Saturday');
    await new Promise(resolve => setTimeout(resolve, 5));
    come();
    expect(await saturday).toBe(await whole);
    expect(routesOf(await saturday)).toEqual(routesOf(full()));
    expect(asked).toEqual(['geo']);
    expect(reads).toHaveBeenCalledTimes(1);
  });
});
