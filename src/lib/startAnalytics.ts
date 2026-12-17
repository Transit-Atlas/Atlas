import { isInternalTestSession } from '../../shared/internalTest';
import { analyticsAddress } from './analyticsAddress';
import { loadUmami } from './umami';

/** The longest an analytics script may take to load before the page carries on without waiting for it. */
const SCRIPT_WAIT_MS = 5000;

function loaded(script: HTMLScriptElement): Promise<void> {
  return new Promise(resolve => {
    const done = () => resolve();
    script.addEventListener('load', done, { once: true });
    script.addEventListener('error', done, { once: true });
    window.setTimeout(done, SCRIPT_WAIT_MS);
  });
}

/**
 * CIV-4934: page-view counters start after the page has loaded (main.tsx runs this through runAfterLoad), and their
 * code is fetched only then. Resolves once the scripts they add have loaded, so the visit's page view has gone out
 * before anything rewrites the address (the utm tags, CIV-3192).
 */
export async function startAnalytics(): Promise<void> {
  const before = new Set(document.querySelectorAll('script'));
  // Collect page views only from deployed builds; local development should not pollute the production and beta analytics data.
  // CIV-6007: both work only on Vercel, so a Cloudflare build leaves them out.
  if (import.meta.env.VITE_SITE_HOST !== 'cloudflare' && import.meta.env.PROD && !isInternalTestSession()) {
    const [{ inject }, { injectSpeedInsights }] = await Promise.all([import('@vercel/analytics'), import('@vercel/speed-insights')]);
    // CIV-6328: both get the cleaned address. Neither sends a previous page on this site.
    inject({ beforeSend: event => ({ ...event, url: analyticsAddress(event.url) }) });
    injectSpeedInsights({ beforeSend: event => ({ ...event, url: analyticsAddress(event.url) }) });
  }
  // CIV-2023: Umami for every visitor on the public site (its own checks), beside Google Analytics.
  loadUmami();
  const added = [...document.querySelectorAll('script')].filter(s => !before.has(s) && s.src);
  await Promise.all(added.map(loaded));
}
