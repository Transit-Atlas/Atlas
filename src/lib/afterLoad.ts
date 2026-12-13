/**
 * CIV-4934: analytics and error reports start once the page has loaded and the browser is free, so their scripts
 * don't compete with the map for the first load. Safari has no requestIdleCallback, so a short timer stands in.
 */

/** The longest the browser may stay busy after load before the deferred work runs anyway. */
export const AFTER_LOAD_IDLE_TIMEOUT_MS = 2000;

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };

export function runAfterLoad(run: () => void, win: Window = window): void {
  const w = win as IdleWindow;
  const whenIdle = () => {
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(run, { timeout: AFTER_LOAD_IDLE_TIMEOUT_MS });
    else w.setTimeout(run, 0);
  };
  if (w.document.readyState === 'complete') whenIdle();
  else w.addEventListener('load', whenIdle, { once: true });
}
