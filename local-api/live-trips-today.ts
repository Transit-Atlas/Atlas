/**
 * CIV-5473: a live route's trips made today, by the hour each set off (shared/liveTripsToday.ts), for the Live card's
 * sparkline. Read through route_now's reader (mcp/liveNowData.ts nowSource), the same recordings as the card's gaps.
 * Served by the cloud reader (workers/atlas-live-read) and, for Studio's private agencies, the local API.
 */
import { nowSec, nowSource } from '../mcp/liveNowData.js';
import { LIVE_AGENCY_TIMEZONES, liveFollowsRoute, liveRouteIdNames } from '../shared/livePollingConfig.js';
import { readTripsToday, type HourMemo, type TripsTodayBody } from '../shared/liveTripsToday.js';
import { livePaceSec, LIVE_TRIPS_TODAY_REUSE_SEC } from '../shared/rules/live.js';
import { routeNames } from './routeNames.js';

/** Past hours kept, across agencies: a day's worth for several. */
const HOURS_KEPT = 150;
const hours = new Map<string, Parameters<HourMemo['set']>[1]>();
const memo: HourMemo = {
  get: key => hours.get(key),
  set(key, hour) {
    hours.set(key, hour);
    while (hours.size > HOURS_KEPT) hours.delete(hours.keys().next().value!);
  },
};
const counts = new Map<string, { at: number; body: Promise<TripsTodayBody> }>();

const json = (body: unknown, status = 200, cache = 'no-store') => Response.json(body, { status, headers: { 'Cache-Control': cache } });

async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const slug = params.get('agency')?.trim().toLowerCase(), route = params.get('route')?.trim();
  if (!slug || !route) return json({ error: 'agency and route are required' }, 400);
  const store = nowSource()?.store;
  const timeZone = LIVE_AGENCY_TIMEZONES[slug];
  if (!liveFollowsRoute(slug, route) || !store || !timeZone) return json({ noData: true });
  const now = nowSec();
  let kept = counts.get(slug);
  if (!kept || now - kept.at >= LIVE_TRIPS_TODAY_REUSE_SEC) {
    kept = { at: now, body: readTripsToday(store, slug, now, timeZone, livePaceSec(slug), memo) };
    counts.set(slug, kept);
  }
  try {
    const day = await kept.body;
    if (day.upTo == null) return json({ noData: true });
    const names = await routeNames(slug);
    const ids = new Set([...liveRouteIdNames(slug, names), ...names].filter(([, n]) => n.shortName === route).map(([id]) => id));
    const trips: Record<number, number> = {};
    for (const [id, byHour] of Object.entries(day.byRoute)) {
      if (!ids.has(id)) continue;
      for (const [h, n] of Object.entries(byHour)) trips[+h] = (trips[+h] ?? 0) + n;
    }
    return json({ agency: slug, route, trips, notRecorded: day.notRecorded, upTo: day.upTo }, 200, `public, max-age=0, s-maxage=${LIVE_TRIPS_TODAY_REUSE_SEC}`);
  } catch {
    counts.delete(slug);
    return json({ error: 'archive unavailable' }, 503);
  }
}

export default { fetch: handler };
