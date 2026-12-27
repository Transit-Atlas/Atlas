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
  // CIV-2023: Umami for every visitor on the public site (its own checks), beside Google Analytics.
  loadUmami();
  const added = [...document.querySelectorAll('script')].filter(s => !before.has(s) && s.src);
  await Promise.all(added.map(loaded));
}
