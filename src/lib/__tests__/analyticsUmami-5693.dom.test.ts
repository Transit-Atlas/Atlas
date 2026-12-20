// Run on a deployed hostname; jsdom defaults to localhost, which analytics skips.
// @vitest-environment-options {"url": "https://www.transitatlas.fyi/"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('trackEvent sends to Umami (CIV-5693)', () => {
  const track = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_ATLAS_MODE', 'public');
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123');
    const values = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    });
    track.mockClear();
    window.umami = { track };
    window.gtag = vi.fn();
    window.history.replaceState(null, '', '/?lat=43.65432&lon=-79.38765&z=16.00');
  });
  afterEach(() => {
    delete window.umami;
    vi.unstubAllEnvs();
    window.history.replaceState(null, '', '/');
    document.head.querySelectorAll('script[src*="googletagmanager"]').forEach(script => script.remove());
  });

  it('sends the event name and its own parameters, without the page address or blanks', async () => {
    const { trackEvent } = await import('../analytics');
    trackEvent('route_selected', { app: 'interval', agency_slug: 'ttc', route_id: '504', route_branch: undefined });
    expect(track).toHaveBeenCalledWith('route_selected', { app: 'interval', agency_slug: 'ttc', route_id: '504' });
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/page_location|lat=|43\.65/);
  });

  it('never sends a page address passed as a parameter', async () => {
    const { trackEvent } = await import('../analytics');
    trackEvent('outbound_click', { kind: 'fares', page_location: 'https://transitatlas.fyi/?lat=43.6' });
    expect(track).toHaveBeenCalledWith('outbound_click', { kind: 'fares' });
  });

  it('skips page views, which Umami counts itself', async () => {
    const { trackEvent, trackPageView } = await import('../analytics');
    trackPageView('/');
    trackEvent('page_view', { page_path: '/' });
    expect(track).not.toHaveBeenCalled();
  });

  it('sends even when Google Analytics is declined', async () => {
    window.localStorage.setItem('atlas.analytics-consent', 'denied');
    const { initAnalytics, setAnalyticsConsent, trackEvent } = await import('../analytics');
    initAnalytics();
    setAnalyticsConsent('denied');
    trackEvent('agency_selected', { app: 'interval', agency_slug: 'ttc' });
    expect(track).toHaveBeenCalledWith('agency_selected', { app: 'interval', agency_slug: 'ttc' });
    expect(window.gtag).not.toHaveBeenCalled();
  });

  it('sends nothing for an internal session', async () => {
    window.history.replaceState(null, '', '/?atlas_internal=1');
    const { trackEvent } = await import('../analytics');
    trackEvent('agency_selected', { agency_slug: 'ttc' });
    expect(track).not.toHaveBeenCalled();
  });

  it('sends nothing off the public site', async () => {
    vi.stubEnv('VITE_ATLAS_MODE', 'beta');
    const { trackEvent } = await import('../analytics');
    trackEvent('agency_selected', { agency_slug: 'ttc' });
    expect(track).not.toHaveBeenCalled();
  });

});
