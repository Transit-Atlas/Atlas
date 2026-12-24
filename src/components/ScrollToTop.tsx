import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/** How long a page still loading is waited for before focus goes to its main element instead. */
const HEADING_WAIT_MS = 10_000;

const focusQuietly = (target: HTMLElement) => { target.tabIndex = -1; target.focus({ preventScroll: true }); };

/**
 * CIV-6113: focuses the page's main heading without scrolling it into view, so keyboard and screen-reader users land on the
 * new page's title instead of re-tabbing from the top. A page whose code is still loading has no heading yet, so this waits
 * for it, unless the person has moved focus themselves by then. The tabIndex -1 is set here, at focus time, not in the static
 * HTML (CIV-5347 froze the not-found pages' HTML). Returns the way to stop waiting.
 */
function focusPageHeading(): () => void {
  const heading = () => document.querySelector<HTMLElement>('main h1') ?? document.querySelector<HTMLElement>('h1');
  const now = heading();
  if (now) { focusQuietly(now); return () => {}; }
  const from = document.activeElement;
  const unmoved = () => document.activeElement === document.body || document.activeElement === from;
  const stop = () => { watcher.disconnect(); clearTimeout(timer); };
  const watcher = new MutationObserver(() => {
    const found = heading();
    if (!found) return;
    stop();
    if (unmoved()) focusQuietly(found);
  });
  const timer = setTimeout(() => {
    stop();
    const main = document.querySelector<HTMLElement>('main');
    if (main && unmoved()) focusQuietly(main);
  }, HEADING_WAIT_MS);
  watcher.observe(document.body, { childList: true, subtree: true });
  return stop;
}

/**
 * A page opened through the router starts at the top, as a page opened by a full load does (CIV-1619), and focus
 * moves to its main heading (CIV-6113). Only a change of page counts: the first load, a link to a place on the same
 * page (#hash) and the map's own address changes are left alone.
 */
export default function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (hash) return;
    window.scrollTo(0, 0);
    return focusPageHeading();
  }, [pathname, hash]);
  return null;
}
