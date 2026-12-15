import { ATLAS_MODE } from '../../shared/config';
import { isInternalTestSession } from '../../shared/internalTest';
import type { AnalyticsEvent } from './analyticsEvents';
import { withoutMapPosition } from './mapPosition';

/** CIV-2023 (Ryan, 2026-11-21): Umami Cloud, the website ID and script from the item. */
export const UMAMI_SCRIPT_SRC = 'https://cloud.umami.is/script.js';
export const UMAMI_WEBSITE_ID = '24317637-e033-43e1-9392-1769b1b58825';
/**
 * CIV-5831 (Ryan picked 1, 2026-12-14: Umami on beta, "counted as a separate Umami site, internal and localhost visits
 * still excluded"): the beta site's own Umami website ID, set as VITE_UMAMI_BETA_WEBSITE_ID in the beta Vercel project.
 * Unset, beta loads no Umami.
 */
export const UMAMI_BETA_WEBSITE_ID: string | undefined = import.meta.env.VITE_UMAMI_BETA_WEBSITE_ID || undefined;

/** The Umami site a mode counts in: public and beta each have their own; no other mode counts. */
export function umamiWebsiteId(mode: string = ATLAS_MODE, betaId: string | undefined = UMAMI_BETA_WEBSITE_ID): string | null {
  if (mode === 'public') return UMAMI_WEBSITE_ID;
  if (mode === 'beta') return betaId ?? null;
  return null;
}
const BEFORE_SEND = 'atlasUmamiBeforeSend';

declare global {
  interface Window {
    [BEFORE_SEND]?: (type: string, payload: { url?: string } & Record<string, unknown>) => unknown;
    /** Umami's tracker, there only once its script has loaded (loadUmami, public site only). */
    umami?: { track: (name: string, data?: Record<string, string | number | boolean>) => void };
  }
}

let lastPageviewPath: string | undefined;

/**
 * #1519: Umami gets the address without the map's lat and lon, as Google and Vercel do.
 * Umami counts a page view whenever the address changes, and the map rewrites the address on every pan or filter
 * change, so a page view whose page (path) hasn't changed is dropped (returning false cancels the send). This
 * matches Google Analytics, which counts one view per page from RouteTracker. Custom events always go through.
 */
export function umamiBeforeSend(type: string, payload: { url?: string; name?: unknown } & Record<string, unknown>) {
  if (typeof payload?.url !== 'string') return payload;
  const full = withoutMapPosition(new URL(payload.url, 'https://atlas.invalid').toString());
  const u = new URL(full);
  if (type === 'event' && !payload.name) {
    if (u.pathname === lastPageviewPath) return false;
    lastPageviewPath = u.pathname;
  }
  return { ...payload, url: `${u.pathname}${u.search}${u.hash}` };
}

/** Tests only: forget the last page counted. */
export function resetUmamiPageviewPath() {
  lastPageviewPath = undefined;
}

/**
 * Ryan, 2026-11-21 (CIV-2023): Umami loads for everyone, since it sets no cookies, so it isn't behind the analytics
 * prompt; never on localhost or ?atlas_internal=1 visits. Google Analytics keeps its consent flow. CIV-5831: the public
 * site and, once its ID is set, the beta site, each counted as its own Umami site.
 */
export function shouldLoadUmami(prod: boolean = import.meta.env.PROD, mode: string = ATLAS_MODE, internal: boolean = isInternalTestSession(), betaId: string | undefined = UMAMI_BETA_WEBSITE_ID): boolean {
  return prod && !internal && umamiWebsiteId(mode, betaId) != null;
}

let loaded = false;
export function loadUmami() {
  if (loaded || typeof document === 'undefined' || !shouldLoadUmami()) return;
  window[BEFORE_SEND] = umamiBeforeSend;
  const script = document.createElement('script');
  script.defer = true;
  script.src = UMAMI_SCRIPT_SRC;
  script.dataset.websiteId = umamiWebsiteId()!;
  script.dataset.beforeSend = BEFORE_SEND;
  document.head.appendChild(script);
  loaded = true;
}

/** Never sent to Umami: the page address (it may carry the map position, #1519) and the Google-only site mode. */
const UMAMI_DROPPED_PARAMS = new Set(['page_location', 'atlas_mode']);

/**
 * CIV-5693: an Atlas event to Umami, for every visitor whatever their Google Analytics choice, as Umami sets no
 * cookies. Only the event's own parameters go, never the page address. Page views are left out: Umami counts them
 * itself. Nothing is sent where Umami doesn't load (beta, localhost, internal sessions) or before its script is ready.
 */
export function trackUmamiEvent(name: AnalyticsEvent, parameters: Record<string, string | number | boolean | undefined> = {}) {
  if (name === 'page_view' || typeof window === 'undefined' || !shouldLoadUmami()) return;
  const tracker = window.umami;
  if (!tracker) return;
  const data: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(parameters)) {
    if (value !== undefined && !UMAMI_DROPPED_PARAMS.has(key)) data[key] = value;
  }
  try {
    tracker.track(name, data);
  } catch {
    // An analytics failure never breaks the page.
  }
}
