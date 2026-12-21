/**
 * CIV-2914: the Live card's reads go to the cloud reader (atlas-live-read), so nothing on the Mac is needed. The cloud
 * answers 404 for an agency Live doesn't show (Kingston, Studio's private demo, CIV-1716): only in a dev build is that
 * one asked of the local API instead, for Studio's own pages.
 *
 * CIV-3173 (#1939): every Live read in the app goes through liveRead, so Studio's private agencies load the same way for
 * vehicles, the agency file, the route file and the gaps as for the card's other reads. Before, only some reads asked the
 * local API, and Studio said "Live doesn't cover any Kingston Transit routes" while offering Kingston.
 */
import { LIVE_CLOUD_ORIGIN, liveCloudUrl, type LiveCloudRead } from '../../shared/liveCloud';
import { apiPath, LIVE_READ_PATH } from '../../shared/rules/paths';

/** The local API's address for a cloud reader address (`…/live/agency?agency=kingston` → `/api/live-agency?agency=kingston`), else null. */
export function localLiveUrl(url: string): string | null {
  if (!url.startsWith(`${LIVE_CLOUD_ORIGIN}${LIVE_READ_PATH}/`)) return null;
  const u = new URL(url);
  return `${apiPath('live-')}${u.pathname.slice(`${LIVE_READ_PATH}/`.length)}${u.search}`;
}

function readOnce(url: string): Promise<Response> {
  return fetch(url).then(res => {
    const local = res.status === 404 && import.meta.env.DEV ? localLiveUrl(url) : null;
    return local ? fetch(local) : res;
  });
}

/**
 * CIV-6408: reads of the same address asked in the same moment, shared. Opening a route asked for its recent half hour
 * and its trips today twice at once (two readers, or React's development checks running each effect twice, as Studio
 * always runs), so the cloud reader answered each twice. A read asked again before the page moves on to its next task
 * gets a copy of the same answer; any later read asks again, so nothing is kept, goes stale or waits on a read that hangs.
 */
const waiting = new Map<string, { read: Promise<Response>; via: typeof fetch }>();

/** Each reader's own copy, so one reading the body never empties another's (a test's stand-in without clone is handed on). */
const copyOf = (res: Response): Response => (typeof res.clone === 'function' ? res.clone() : res);

/** Fetch a Live read; in a dev build, a cloud 404 (an agency the public reader never serves) is asked of the local API. */
export function liveRead(url: string): Promise<Response> {
  const had = waiting.get(url);
  // Only a read made through the same fetch is shared (a test that stands in its own fetch never gets another test's read).
  if (had && had.via === fetch) return had.read.then(copyOf);
  const entry = { read: readOnce(url), via: fetch };
  waiting.set(url, entry);
  setTimeout(() => { if (waiting.get(url) === entry) waiting.delete(url); }, 0);
  return entry.read.then(copyOf);
}

export async function liveCloudFetch(what: LiveCloudRead, params: Record<string, string>): Promise<Response> {
  return liveRead(liveCloudUrl(what, params));
}
