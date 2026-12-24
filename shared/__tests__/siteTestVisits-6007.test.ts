import { afterEach, expect, it, vi } from 'vitest';
import { isInternalTestSession } from '../internalTest';
import { BETA_SITE_URL, SITE_TEST_ORIGIN, SITE_URL } from '../rules/paths';

// CIV-6007: Umami and Google Analytics never count a visit to the Cloudflare test copy, and still count the public site.
afterEach(() => { vi.unstubAllGlobals(); });

it('counts a visit to the public site but none to the test copy', () => {
  const at = (origin: string) => vi.stubGlobal('window', { location: { origin, hostname: new URL(origin).hostname, search: '' }, localStorage: { getItem: () => null } });
  at(SITE_TEST_ORIGIN);
  expect(isInternalTestSession()).toBe(true);
  at(SITE_URL);
  expect(isInternalTestSession()).toBe(false);
});

// CIV-6011 (Ryan, 2026-12-18: "make sure we are not counting our own visits as analytics when we test the migration").
it('counts only the public site and beta: the cf-test address, a Vercel preview or any other host is Atlas\'s own', () => {
  const at = (origin: string) => vi.stubGlobal('window', { location: { origin, hostname: new URL(origin).hostname, search: '' }, localStorage: { getItem: () => null } });
  for (const origin of ['https://cf-test.transitatlas.fyi', 'https://atlas-beta-abc123.vercel.app', 'https://transitatlas.fyi']) {
    at(origin);
    expect(isInternalTestSession(), origin).toBe(true);
  }
  at(BETA_SITE_URL);
  expect(isInternalTestSession()).toBe(false);
});
