import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErrorEvent as SentryEvent } from '@sentry/browser';

const sdk = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }));
vi.mock('../sentryClient', () => sdk);
import { loadErrorReports, reportError, resetErrorReports, scrubEvent, shouldLoadErrorReports, withoutQuery } from '../errorReports';

// CIV-3836 (Ryan: "I see - then sure, Sentry"): errors only, no personal data, addresses without their query string.
describe('browser error reports (CIV-3836)', () => {
  afterEach(() => { resetErrorReports(); vi.restoreAllMocks(); vi.unstubAllEnvs(); sdk.init.mockClear(); sdk.captureException.mockClear(); });

  it('load only in a production build with a DSN (never in dev, previews without one, or tests)', () => {
    expect(shouldLoadErrorReports(true, 'https://key@o1.ingest.sentry.io/1')).toBe(true);
    expect(shouldLoadErrorReports(true, undefined)).toBe(false);
    expect(shouldLoadErrorReports(false, 'https://key@o1.ingest.sentry.io/1')).toBe(false);
  });

  it('send page addresses without the query string or hash, where the map keeps positions and filters', () => {
    expect(withoutQuery('https://www.transitatlas.fyi/?lat=43.6&lon=-79.4&route=ttc::504#x')).toBe('https://www.transitatlas.fyi/');
    expect(withoutQuery('/agencies/ttc?tab=routes')).toBe('/agencies/ttc');
  });

  it('keep only the address and browser type from the request, and drop user and breadcrumbs', () => {
    const event = {
      request: { url: 'https://www.transitatlas.fyi/apps/live?route=ttc::504&vehicle=8546', headers: { 'User-Agent': 'UA', Referer: 'https://x.test/?q=1' } },
      user: { ip_address: '1.2.3.4' },
      breadcrumbs: [{ message: 'clicked' }],
    } as unknown as SentryEvent;
    expect(scrubEvent(event)).toEqual({ request: { url: 'https://www.transitatlas.fyi/apps/live', headers: { 'User-Agent': 'UA' } } });
  });

  it('do nothing where error reports are off (no SDK fetched, nothing queued)', () => {
    expect(() => reportError(new Error('boom'), 'Route card')).not.toThrow();
  });

  it('turn off personal data, breadcrumbs, tracing and replay in the SDK setup', () => {
    const src = readFileSync(resolve(__dirname, '../errorReports.ts'), 'utf8');
    expect(src).toMatch(/userInfo: false, cookies: false, httpHeaders: \{ allow: \['User-Agent'\] \}, httpBodies: \[\], urlQueryParams: false/);
    expect(src).toMatch(/i\.name !== 'Breadcrumbs'/);
    expect(src).toMatch(/beforeSend: scrubEvent/);
    expect(src).not.toMatch(/tracesSampleRate|replayIntegration|browserTracingIntegration|replaysSessionSampleRate/);
  });

  // CIV-4934: the SDK arrives after load; errors thrown before that are held from the start and sent when it does.
  it('send window errors, rejections and caught errors from before the SDK arrives', async () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_SENTRY_DSN', 'https://key@o1.ingest.sentry.io/1');
    const removed = vi.spyOn(window, 'removeEventListener');
    loadErrorReports();
    expect(sdk.init).not.toHaveBeenCalled();
    const early = new Error('start-up');
    window.dispatchEvent(new ErrorEvent('error', { error: early, message: 'start-up' }));
    const rejected = new Error('rejected');
    const rejection = new Event('unhandledrejection') as Event & { reason?: unknown };
    rejection.reason = rejected;
    window.dispatchEvent(rejection);
    reportError(new Error('boundary'), 'Route card');
    await vi.waitFor(() => expect(sdk.init).toHaveBeenCalledTimes(1));
    expect(sdk.captureException.mock.calls.map(c => (c[0] as Error).message)).toEqual(['start-up', 'rejected', 'boundary']);
    expect(sdk.captureException).toHaveBeenLastCalledWith(expect.any(Error), { tags: { view: 'Route card' } });
    // Sentry's own handlers take over: the holding listeners are removed, so later errors aren't sent twice.
    expect(removed.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['error', 'unhandledrejection']));
  });
});
