import { rawParam, readUrlParam } from './urlSchema';
import { BETA_SITE_URL, SITE_URL } from './rules/paths';
import { trafficGroupOfVisit } from './trafficGroup';
/** `?atlas_internal=1` marks a visit as Atlas's own: no analytics (GA, Umami, Vercel Analytics) counts it. */
export const INTERNAL_TEST_PARAM = 'atlas_internal';
const INTERNAL_TEST_KEY = 'atlas.internal-test';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * True when the page is served from this machine or the local network: localhost, loopback,
 * private IPv4 ranges (a dev or preview server opened with --host) and *.local / *.localhost
 * names. Analytics never loads there and the consent prompt never shows (CIV-1335).
 */
export function isLocalHost(hostname: string = typeof window === 'undefined' ? '' : window.location.hostname): boolean {
  const host = hostname.toLowerCase();
  if (!host) return false;
  if (LOCAL_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.localhost') || host.endsWith('.local')) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/**
 * CIV-6011 (Ryan, 2026-12-18: "make sure we are not counting our own visits as analytics when we test the migration"):
 * only the public site and beta count visits. Any other address serving the site (the Cloudflare test copies on
 * workers.dev and cf-test, a Vercel preview, a local build) is Atlas's own, whoever opens it.
 */
export const COUNTED_ORIGINS: readonly string[] = [SITE_URL, BETA_SITE_URL];

/**
 * True for traffic that should never count as a visitor: any address other than the public site and beta
 * (COUNTED_ORIGINS), locally served builds, browsers marked with `?atlas_internal=1`, and script-driven browsers
 * (CIV-7237: `navigator.webdriver`, read for the visit in hand and never saved).
 * The marker persists in localStorage. This is a testing convenience, not an
 * access-control mechanism.
 */
export function isInternalTestSession(): boolean {
  if (typeof window === 'undefined') return false;
  // CIV-5774: shared/trafficGroup's rule decides what is Internal; this reads the two things it asks about.
  return trafficGroupOfVisit({ local: isLocalHost() || !COUNTED_ORIGINS.includes(window.location.origin), marked: internalMarked(), automated: window.navigator?.webdriver === true }) === 'internal';
}

/** The ?atlas_internal=1 marker, kept in localStorage once seen. */
function internalMarked(): boolean {
  const marked = readUrlParam(window.location.search, rawParam(INTERNAL_TEST_PARAM)) === '1';
  try {
    if (marked) {
      window.localStorage.setItem(INTERNAL_TEST_KEY, '1');
      return true;
    }
    return window.localStorage.getItem(INTERNAL_TEST_KEY) === '1';
  } catch {
    return marked;
  }
}
