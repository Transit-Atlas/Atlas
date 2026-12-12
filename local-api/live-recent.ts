/**
 * Local only: the last half hour of a live route's recorded positions, so the Live route card can measure gaps as soon as
 * it opens (CIV-2047, Ryan: the card must show gaps at once) instead of waiting for its own polls to build up. Read
 * through route_now's reader (mcp/liveNowData.ts nowSource: the read-only token, never the R2 write keys), over
 * the same window (NOW_WINDOW_MIN), so the card and route_now read the same recordings. Without the token it answers
 * `noData` and the card builds its history from the map's polls, as before.
 */
import { nowSource, nowSec } from '../mcp/liveNowData.js';
import { NOW_WINDOW_MIN } from '../shared/liveNow.js';
import { liveFollowsRoute, liveRouteIdNames } from '../shared/livePollingConfig.js';
import { recentFromSnapshots } from '../shared/liveCore.js';
import { routeNames } from './routeNames.js';

const CACHE_MS = 20_000;
const cache = new Map<string, { at: number; body: string }>();

function json(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const agency = params.get('agency')?.trim();
  const route = params.get('route')?.trim();
  if (!agency || !route) return json({ error: 'agency and route are required' }, 400);
  // Whitelist: a route Live shows vehicles for (liveFollowsRoute), the polled ones and, since CIV-3146, every analysed TTC
  // route. CIV-3815 (#2116): only the polled ones were answered, so TTC 7's card had no recorded half hour, measured no gap
  // and showed "schedule 10 min" with no live range while route_now had one.
  const slug = agency.toLowerCase();
  const source = nowSource();
  if (!liveFollowsRoute(slug, route) || !source) return json({ noData: true });
  const key = `${slug}::${route}`;
  // The server's clock goes with every reply, so the card measures staleness against it, not the browser's.
  const withNow = (body: string) => `{"now":${nowSec()},${body.slice(1)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return json(withNow(hit.body));
  try {
    const now = nowSec();
    // The route's route_ids, as the vehicles read names them (liveRouteIdNames: a polled route's own ids, an analysed route's
    // from the agency's route file), plus any the route file gives its short name (an agency whose whole feed Live shows).
    const names = await routeNames(slug);
    const ids = new Set([...liveRouteIdNames(slug, names), ...names].filter(([, n]) => n.shortName === route).map(([id]) => id));
    const snaps = await source.snapshots(slug, now - NOW_WINDOW_MIN * 60, now);
    // Compact rows, as the card keeps its polls: [vehicleId, tripId, lat, lon, reportedAt].
    const snapshots = recentFromSnapshots(snaps, r => !!r && ids.has(r));
    const body = JSON.stringify({ agency: slug, route, windowMin: NOW_WINDOW_MIN, snapshots });
    cache.set(key, { at: Date.now(), body });
    return json(withNow(body));
  } catch {
    return json({ error: 'archive unavailable' }, 503);
  }
}

export default { fetch: handler };
