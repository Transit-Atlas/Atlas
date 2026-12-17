// Run on a deployed hostname; jsdom defaults to localhost, which analytics skips.
// @vitest-environment-options {"url": "https://www.transitatlas.fyi/"}
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_URL, FREQUENT_URL, HISTORY_VIEW_URL, LIVE_AGENCY_URL, LIVE_MAP_URL, LIVE_ROUTE_URL, MAP_URL, NIGHT_URL, URL_PARAM_ORDER } from '../../../shared/urlSchema';
import { encodeHistoryUrlState, parseHistoryUrlState } from '../../../shared/shareUrlState';
import { NEVER_SENT, analyticsAddress, analyticsReferrer, sentToAnalytics } from '../analyticsAddress';

const hooks = vi.hoisted(() => ({ vercel: vi.fn(), speed: vi.fn() }));
vi.mock('@vercel/analytics', () => ({ inject: hooks.vercel }));
vi.mock('@vercel/speed-insights', () => ({ injectSpeedInsights: hooks.speed }));

const SITE = 'https://www.transitatlas.fyi';
const TYPED = 'my typed words';
const HISTORY = `/apps/history?agency=ttc&rq=${encodeURIComponent(TYPED)}&year=2019&lat=43.6543&lon=-79.3877&z=12.00&brandNew=${encodeURIComponent(TYPED)}`;
const CLEAN = '/apps/history?agency=ttc&year=2019&z=12.00';
const clean = (sent: unknown) => { for (const part of ['typed', 'rq=', 'lat=', 'lon=', 'brandNew']) expect(JSON.stringify(sent)).not.toContain(part); };

describe('every visit counter gets the cleaned address (CIV-6328)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123');
    vi.stubEnv('VITE_ATLAS_MODE', 'public');
    window.localStorage.clear();
    window.history.replaceState({}, '', HISTORY);
    Object.defineProperty(document, 'referrer', { configurable: true, value: `${SITE}${HISTORY}` });
  });
  afterEach(() => { vi.unstubAllEnvs(); window.history.replaceState({}, '', '/'); Object.defineProperty(document, 'referrer', { configurable: true, value: '' }); });

  it('Google Analytics: the address and the previous page, at the start and with every event', async () => {
    const { initAnalytics, trackEvent, trackLandingPageView } = await import('../analytics');
    window.dataLayer = [];
    trackLandingPageView('/apps/history');
    initAnalytics();
    trackEvent('map_exported', { mode: 'x' });
    const sent = window.dataLayer.map(entry => Array.from(entry as ArrayLike<unknown>));
    expect(sent.find(([kind]) => kind === 'config')?.[2]).toMatchObject({ page_location: `${SITE}${CLEAN}`, page_referrer: `${SITE}${CLEAN}` });
    expect(sent.filter(([kind]) => kind === 'event').map(x => (x[2] as { page_location: string }).page_location)).toEqual([`${SITE}${CLEAN}`, `${SITE}${CLEAN}`]);
    clean(sent);
  });

  it('Umami: the address and the previous page, full or from the site root, on page views and events', async () => {
    const { umamiBeforeSend } = await import('../umami');
    expect(umamiBeforeSend('event', { url: `${SITE}${HISTORY}`, referrer: HISTORY })).toEqual({ url: CLEAN, referrer: CLEAN });
    expect(umamiBeforeSend('event', { url: HISTORY, referrer: `${SITE}${HISTORY}`, name: 'map_exported' })).toEqual({ url: CLEAN, referrer: `${SITE}${CLEAN}`, name: 'map_exported' });
  });

  it.each([['Vercel Analytics', hooks.vercel], ['Speed Insights', hooks.speed]])('%s: the address', async (_name, hook) => {
    hook.mockClear();
    const { startAnalytics } = await import('../startAnalytics');
    void startAnalytics();
    await vi.waitFor(() => expect(hook).toHaveBeenCalled());
    const { beforeSend } = hook.mock.calls[0][0] as { beforeSend: (e: { type: string; url: string }) => unknown };
    expect(beforeSend({ type: 'pageview', url: `${SITE}${HISTORY}` })).toEqual({ type: 'pageview', url: `${SITE}${CLEAN}` });
  });

  it('the address bar and a shared link keep the search', () => {
    expect(parseHistoryUrlState(window.location.search).routeQuery).toBe(TYPED);
    expect(encodeHistoryUrlState(parseHistoryUrlState(window.location.search), 2026).rq).toBe(TYPED);
  });
});

describe('what an address may carry', () => {
  it('keeps the settings a page writes and the tags of Atlas links', () => {
    for (const path of ['/about', '/?operator=ttc&z=11.00&route=ttc%3A%3A504&p=now&h=15&m=0.1', '/?agencies=go.ttc&day=Saturday&span=1&limited=0', '/?utm_source=mcp&utm_medium=claude', '/about/docs#frequency', '/apps/live/ttc/504?dir=1&view=explore&day=weekday&band=now'])
      expect(analyticsAddress(`${SITE}${path}`)).toBe(`${SITE}${path}`);
  });
  it('drops text in a setting that takes a fixed value, an unknown tag or section, and an address it cannot read', () => {
    expect(analyticsAddress(`/?day=${TYPED}&p=${TYPED}&z=${TYPED}&m=${TYPED}&route=${TYPED}&utm_term=${TYPED}&gclid=1#${TYPED}`)).toBe('/');
    expect(analyticsAddress('http://')).toBe('');
  });
  it("another site's address goes without its query", () => {
    expect(analyticsReferrer('https://www.google.com/search?q=typed#x')).toBe('https://www.google.com/search');
    expect(analyticsReferrer('')).toBe('');
  });
});

describe('a new setting or counter cannot skip this', () => {
  it('every link setting is either sent or listed as never sent', () => {
    const tables = [MAP_URL, HISTORY_VIEW_URL, APP_URL, NIGHT_URL, FREQUENT_URL, LIVE_MAP_URL, LIVE_ROUTE_URL, LIVE_AGENCY_URL].flatMap(t => Object.values(t).map(p => p.key));
    const keys = [...new Set([...URL_PARAM_ORDER, ...tables])];
    expect(keys.filter(k => sentToAnalytics(k) === NEVER_SENT.includes(k))).toEqual([]);
  });
  it('only the counters\' own files load or call one', () => {
    const files = (readdirSync('src', { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !f.includes('__tests__') && !/\.test\./.test(f));
    const users = files.filter(f => /gtag\(|@vercel\/(analytics|speed-insights)|umami\.is|\.umami\b/.test(readFileSync(join('src', f), 'utf8'))).sort();
    expect(users).toEqual(['lib/analytics.ts', 'lib/startAnalytics.ts', 'lib/umami.ts']);
  });
});
