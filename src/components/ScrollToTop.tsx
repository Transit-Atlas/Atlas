import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/**
 * CIV-6113: the page's main heading (else its main element), focused without scrolling it into view, so keyboard
 * and screen-reader users land on the new page's title instead of re-tabbing from the top. The tabIndex -1 is set
 * here, at focus time, not in the static HTML (CIV-5347 froze the not-found pages' HTML).
 */
function focusPageHeading(): boolean {
  const target = document.querySelector<HTMLElement>('main h1')
    ?? document.querySelector<HTMLElement>('h1')
    ?? document.querySelector<HTMLElement>('main');
  if (!target) return false;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  return true;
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
    // A lazily loaded page may mount a frame after the route change; one retry catches it without a watcher.
    if (!focusPageHeading()) requestAnimationFrame(() => focusPageHeading());
  }, [pathname, hash]);
  return null;
}
