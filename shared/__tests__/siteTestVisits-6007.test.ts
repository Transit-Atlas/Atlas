import { afterEach, expect, it, vi } from 'vitest';
import { isInternalTestSession } from '../internalTest';
import { SITE_TEST_ORIGIN, SITE_URL } from '../rules/paths';

// CIV-6007: Umami and Google Analytics never count a visit to the Cloudflare test copy, and still count the public site.
afterEach(() => { vi.unstubAllGlobals(); });

it('counts a visit to the public site but none to the test copy', () => {
  const at = (origin: string) => vi.stubGlobal('window', { location: { origin, hostname: new URL(origin).hostname, search: '' }, localStorage: { getItem: () => null } });
  at(SITE_TEST_ORIGIN);
  expect(isInternalTestSession()).toBe(true);
  at(SITE_URL);
  expect(isInternalTestSession()).toBe(false);
});
