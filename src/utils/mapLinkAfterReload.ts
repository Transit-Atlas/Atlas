import { HISTORY_PATH } from '../../shared/rules/paths';
import { MAP_URL, linkUpdate } from '../../shared/urlSchema';
import { mergeUrlSearchParams } from '../../shared/syncUrlParams';
import { parseUrlView } from './regionView';

/**
 * CIV-7210: opening History leaves the map's link behind (its address starts bare), and the map itself remembers the route,
 * day and filters. When History's code file is gone after a deploy the page loads again and forgets them, so the link the
 * map had is kept for that one load. A plain refresh is unchanged.
 */
const KEY = 'atlas-map-link';
let left: string | null = null;

/** The map's link as History opens. */
export function noteMapLink(search: string): void { left = search; }

/** Called just before the page loads itself again for a missing code file. */
export function keepMapLink(): void {
  if (left === null || window.location.pathname !== HISTORY_PATH) return;
  try { sessionStorage.setItem(KEY, left); } catch { /* without storage the page loads as it did before */ }
}

/** The link kept for this load, at the place the map was last at; null on every other load. */
export function readKeptMapLink(): string | null {
  try {
    const kept = window.location.pathname === HISTORY_PATH ? sessionStorage.getItem(KEY) : null;
    if (kept === null) return null;
    const place = parseUrlView(new URLSearchParams(window.location.search));
    return `?${mergeUrlSearchParams(kept, place ? linkUpdate(MAP_URL, place) : {})}`;
  } catch { return null; }
}

/** Once the page has read it: used for one load only, and noted again in case the file is still missing. */
export function dropKeptMapLink(kept: string | null): void {
  try { sessionStorage.removeItem(KEY); } catch { /* nothing was kept */ }
  if (kept !== null) left = kept;
}
