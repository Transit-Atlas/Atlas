// CIV-5351: pins each helper the sweep folded, with literal values taken from the code as it was before the fold.
import { afterEach, describe, expect, it, vi } from 'vitest';
import geoHandler from '../../api/geo';
import versionHandler from '../../api/version';
import { addWindow } from '../build/gtfs-flex-windows.mjs';
import { getJson } from '../build/build-area-boundaries';
import { resolveAtlasMode } from '../../shared/atlasMode';
import { buildIdFromEnv } from '../../shared/buildId';
import { CODE_REPO } from '../../shared/codeRepo';
import { countryForRegion, regionsOfCountry } from '../../shared/regionCountry';
import type { ApiRequest } from '../../shared/request';
import type { ApiResponse } from '../../shared/http';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('addWindow (the GTFS-Flex builders share one)', () => {
  it('skips a duplicate window and keeps each day sorted by start, then end', () => {
    const target: Record<string, Array<{ startHour: number; endHour: number }>> = {};
    addWindow(target, 'Weekday', 9, 17);
    addWindow(target, 'Weekday', 6.5, 10);
    addWindow(target, 'Weekday', 9, 17);
    addWindow(target, 'Weekday', 6.5, 9);
    addWindow(target, 'Saturday', 8, 12);
    expect(target).toEqual({
      Weekday: [{ startHour: 6.5, endHour: 9 }, { startHour: 6.5, endHour: 10 }, { startHour: 9, endHour: 17 }],
      Saturday: [{ startHour: 8, endHour: 12 }],
    });
  });
});

describe('getJson (one retrying fetch; each caller sets its own count and error text)', () => {
  const failing = () => vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }));
  const settle = async (promise: Promise<unknown>) => {
    const outcome = promise.then(() => null, (error: Error) => error.message);
    await vi.runAllTimersAsync();
    return outcome;
  };

  it('defaults to 6 tries and the service error alone (build-area-boundaries.ts)', async () => {
    vi.useFakeTimers();
    const fetchMock = failing();
    vi.stubGlobal('fetch', fetchMock);
    expect(await settle(getJson('https://x.test/a'))).toBe('HTTP 500');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('takes the retry count (build-areas.ts asks for 8)', async () => {
    vi.useFakeTimers();
    const fetchMock = failing();
    vi.stubGlobal('fetch', fetchMock);
    expect(await settle(getJson('https://x.test/a', 8, error => JSON.stringify(error)))).toBe('HTTP 500');
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it('waits 1500 ms times the attempt number between tries', async () => {
    vi.useFakeTimers();
    const fetchMock = failing();
    vi.stubGlobal('fetch', fetchMock);
    const outcome = getJson('https://x.test/a').catch(() => null);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.runAllTimersAsync();
    await outcome;
  });

  it('puts each caller\'s own text in the error an ArcGIS "error" answer raises', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ error: { code: 400 } }) })));
    expect(await settle(getJson('https://x.test/a'))).toBe('{"code":400}');
    expect(await settle(getJson('https://x.test/a', 8, (error, url) => JSON.stringify(error) + ' ' + url))).toBe('{"code":400} https://x.test/a');
  });

  it('returns the answer on the first good try, and after earlier failures', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ features: [1] }) });
    vi.stubGlobal('fetch', fetchMock);
    const answer = getJson('https://x.test/a');
    await vi.runAllTimersAsync();
    expect(await answer).toEqual({ features: [1] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('the region-to-country table (the coverage study in Atlas-Population reads it)', () => {
  it('maps Newfoundland and Labrador, the province\'s official name, to Canada', () => {
    expect(countryForRegion('Newfoundland and Labrador')).toBe('Canada');
    expect(countryForRegion('Newfoundland')).toBe('Canada');
  });

  it('lists the Canadian provinces and territories the coverage grid had', () => {
    expect([...regionsOfCountry('Canada')].sort()).toEqual([
      'Alberta', 'British Columbia', 'Manitoba', 'New Brunswick', 'Newfoundland', 'Newfoundland and Labrador',
      'Northwest Territories', 'Nova Scotia', 'Ontario', 'Prince Edward Island', 'Quebec', 'Saskatchewan', 'Yukon',
    ]);
  });

  it('lists the 50 states and DC under both names the coverage grid used (Washington DC, District of Columbia)', () => {
    const us = regionsOfCountry('United States');
    expect(us).toHaveLength(52);
    expect(us).toContain('Washington DC');
    expect(us).toContain('District of Columbia');
    expect(us).toContain('Texas');
    expect(us).not.toContain('Ontario');
    expect(us).not.toContain('Jalisco');
  });
});

describe('daily-deploy-cron repo', () => {
  it('keeps the code repo\'s value', () => {
    expect(CODE_REPO).toBe('Transit-Atlas/Atlas');
  });
});

describe('resolveAtlasMode (flags.ts reads import.meta.env, api/share-preview.ts reads process.env)', () => {
  it('pins all four modes', () => {
    expect(resolveAtlasMode({ VITE_ATLAS_MODE: 'public' })).toBe('public');
    expect(resolveAtlasMode({ VITE_ATLAS_MODE: 'preview' })).toBe('preview');
    expect(resolveAtlasMode({ VITE_ATLAS_MODE: 'beta' })).toBe('beta');
    expect(resolveAtlasMode({ VITE_ATLAS_MODE: 'dev' })).toBe('dev');
  });

  it('falls back: an unset mode is public, VITE_PREVIEW_BUILD beats VITE_BETA_BUILD, an explicit mode beats both', () => {
    expect(resolveAtlasMode({})).toBe('public');
    expect(resolveAtlasMode(undefined)).toBe('public');
    expect(resolveAtlasMode({ VITE_BETA_BUILD: 'true' })).toBe('beta');
    expect(resolveAtlasMode({ VITE_PREVIEW_BUILD: 'true', VITE_BETA_BUILD: 'true' })).toBe('preview');
    expect(resolveAtlasMode({ VITE_ATLAS_MODE: 'beta', VITE_PREVIEW_BUILD: 'true' })).toBe('beta');
    expect(resolveAtlasMode({ VITE_ATLAS_MODE: 'nope', VITE_BETA_BUILD: 'true' })).toBe('beta');
    expect(resolveAtlasMode({ VITE_PREVIEW_BUILD: '1' })).toBe('public');
  });

  it('reads Vite\'s DEV (the boolean) as dev after an explicit mode, and ignores a process.env string', () => {
    expect(resolveAtlasMode({ DEV: true })).toBe('dev');
    expect(resolveAtlasMode({ DEV: true, VITE_ATLAS_MODE: 'public' })).toBe('public');
    expect(resolveAtlasMode({ DEV: true, VITE_PREVIEW_BUILD: 'true' })).toBe('dev');
    expect(resolveAtlasMode({ DEV: 'true' })).toBe('public');
    expect(resolveAtlasMode({ DEV: false, VITE_BETA_BUILD: 'true' })).toBe('beta');
  });
});

describe('the build id (api/version.ts falls back to null, vite.config.ts to "local")', () => {
  it('prefers the commit, then the deployment id, and is undefined when neither is set (an empty one counts as unset)', () => {
    expect(buildIdFromEnv({})).toBeUndefined();
    expect(buildIdFromEnv({ VERCEL_DEPLOYMENT_ID: 'dpl_1' })).toBe('dpl_1');
    expect(buildIdFromEnv({ VERCEL_GIT_COMMIT_SHA: 'abc', VERCEL_DEPLOYMENT_ID: 'dpl_1' })).toBe('abc');
    expect(buildIdFromEnv({ VERCEL_GIT_COMMIT_SHA: '', VERCEL_DEPLOYMENT_ID: 'dpl_1' })).toBe('dpl_1');
    expect(buildIdFromEnv({ VERCEL_GIT_COMMIT_SHA: '', VERCEL_DEPLOYMENT_ID: '' })).toBeUndefined();
  });

  it('api/version.ts answers null with no id, and the id otherwise', () => {
    const answer = () => {
      let body = '';
      const res = { statusCode: 0, setHeader: () => undefined, end: (b?: string) => { body = b ?? ''; } } as unknown as ApiResponse;
      versionHandler(undefined, res);
      return JSON.stringify({ buildId: (JSON.parse(body) as { buildId: unknown }).buildId });
    };
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', '');
    expect(answer()).toBe('{"buildId":null}');
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_1');
    expect(answer()).toBe('{"buildId":"dpl_1"}');
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc');
    expect(answer()).toBe('{"buildId":"abc"}');
  });
});

describe('api/geo.ts privacy-region reads its two country headers', () => {
  async function call(headers: ApiRequest['headers']) {
    const set: Record<string, string> = {};
    let body = '';
    const res = { statusCode: 0, setHeader: (n: string, v: string) => { set[n.toLowerCase()] = v; }, end: (b?: string) => { body = b ?? ''; } } as unknown as ApiResponse;
    await geoHandler({ url: '/api/geo?mode=privacy-region', headers }, res);
    return { status: (res as unknown as { statusCode: number }).statusCode, headers: set, body };
  }
  const answer = (country: string) => ({
    status: 200,
    headers: { 'cache-control': 'private, max-age=86400', 'content-type': 'application/json' },
    body: JSON.stringify({ country }),
  });

  it('answers the same for Node-style headers', async () => {
    expect(await call({ 'x-vercel-ip-country': 'ca' })).toEqual(answer('CA'));
    expect(await call({ 'cf-ipcountry': 'us' })).toEqual(answer('US'));
    expect(await call({ 'x-vercel-ip-country': 'ca', 'cf-ipcountry': 'us' })).toEqual(answer('US'));
    expect(await call({})).toEqual(answer('XX'));
    expect(await call({ 'x-vercel-ip-country': 'Canada' })).toEqual(answer('XX'));
    expect(await call({ 'x-vercel-ip-country': ['de', 'fr'] })).toEqual(answer('DE'));
    expect(await call({ 'x-vercel-ip-country': '', 'cf-ipcountry': 'gb' })).toEqual(answer('GB'));
  });

  it("uses Cloudflare's country while www passes through Cloudflare to Vercel, so a visitor in Europe is asked (CIV-7306)", async () => {
    expect(await call({ 'cf-ipcountry': 'DE', 'x-vercel-ip-country': 'US' })).toEqual(answer('DE'));
    expect(await call({ 'cf-ipcountry': 'T1', 'x-vercel-ip-country': 'CA' })).toEqual(answer('CA'));
    expect(await call({ 'cf-ipcountry': 'XX', 'x-vercel-ip-country': 'CA' })).toEqual(answer('CA'));
  });

  it('still asks a visitor in Europe whose request, sent straight to Vercel, carries a made-up Cloudflare country', async () => {
    expect(await call({ 'cf-ipcountry': 'US', 'x-vercel-ip-country': 'FR' })).toEqual(answer('FR'));
    expect(await call({ 'cf-ipcountry': 'zzz', 'x-vercel-ip-country': 'GB' })).toEqual(answer('GB'));
  });

  it('answers the same for Fetch headers, whatever the name\'s case', async () => {
    expect(await call(new Headers({ 'X-Vercel-IP-Country': 'mx' }))).toEqual(answer('MX'));
    expect(await call(new Headers({ 'CF-IPCountry': 'fr' }))).toEqual(answer('FR'));
  });
});
