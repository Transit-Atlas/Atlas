/**
 * CIV-2033 (Ryan picked 1: measure it like History, at the last stop passed): how late or early one vehicle left the last
 * stop it passed, for the Live vehicle card's Status and Left rows. The vehicle's positions on its current trip over the
 * last half hour (route_now's reader and window, as /live/recent reads them) and its route's trip-times file
 * (shared/tripTimes.ts, built daily by the Studio Live job) go through shared measureLateness, History's lastStopDelay.
 * The status uses the agency's own on-time window (delayStatus, shared/rules/live.ts).
 *
 * Answers `{ measured: null }` whenever nothing can be measured (no positions, no trip id, trip not in the timetable, no
 * stop left yet): the card then shows no measured row, never "On time".
 *
 * LIVE_TRIP_TIMES_DIR (dev only): read the trip-times files from that folder instead of the Live files (review pages
 * before the daily job has built any).
 */
import { resolve } from 'path';
import { nowSource, nowSec } from '../mcp/liveNowData.js';
import { NOW_WINDOW_MIN } from '../shared/liveNow.js';
import { liveFollowsRoute, liveRouteIdNames, LIVE_AGENCY_TIMEZONES } from '../shared/livePollingConfig.js';
import { recentFromSnapshots } from '../shared/liveCore.js';
import { delayStatus } from '../shared/liveDelayStatus.js';
import { onTimeWindow } from '../shared/rules/live.js';
import { measureLateness, routeTripTimesFile, type RouteTripTimes } from '../shared/tripTimes.js';
import type { PositionSample } from '../shared/segmentDelay.js';
import { folderLiveFiles, liveFiles } from './liveFiles.js';
import { routeNames } from './routeNames.js';
import { stopPlaces } from './stopNames.js';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

const files = () => (process.env.LIVE_TRIP_TIMES_DIR ? folderLiveFiles(resolve(process.env.LIVE_TRIP_TIMES_DIR)) : liveFiles());

/** Parsed trip-times files, per name and stamp (a new daily run is read once). */
const parsed = new Map<string, { stamp: string; file: RouteTripTimes }>();
async function tripTimes(name: string): Promise<RouteTripTimes | null> {
  const source = files();
  const stamp = await source.stamp(name);
  if (!stamp) return null;
  const hit = parsed.get(name);
  if (hit && hit.stamp === stamp) return hit.file;
  const raw = await source.read(name);
  if (!raw) return null;
  const file = JSON.parse(raw) as RouteTripTimes;
  parsed.set(name, { stamp, file });
  return file;
}

async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const slug = params.get('agency')?.trim().toLowerCase();
  const route = params.get('route')?.trim();
  const vehicle = params.get('vehicle')?.trim();
  if (!slug || !route || !vehicle) return json({ error: 'agency, route and vehicle are required' }, 400);
  const name = routeTripTimesFile(slug, route);
  const timeZone = LIVE_AGENCY_TIMEZONES[slug];
  const source = nowSource();
  if (!name || !timeZone || !liveFollowsRoute(slug, route) || !source) return json({ measured: null });
  try {
    const file = await tripTimes(name);
    if (!file) return json({ measured: null });
    const now = nowSec();
    const names = await routeNames(slug);
    const ids = new Set([...liveRouteIdNames(slug, names), ...names].filter(([, n]) => n.shortName === route).map(([id]) => id));
    const snapshots = recentFromSnapshots(await source.snapshots(slug, now - NOW_WINDOW_MIN * 60, now), r => !!r && ids.has(r));
    // The vehicle's current trip: the trip id on its latest report; its positions on that trip, each report once.
    let tripId = '', latest = -Infinity;
    const byTrip = new Map<string, Map<number, PositionSample>>();
    for (const snap of snapshots) for (const [id, trip, lat, lon, t] of snap.v) {
      if (id !== vehicle || !trip) continue;
      if (t > latest) { latest = t; tripId = trip; }
      const m = byTrip.get(trip) ?? new Map<number, PositionSample>();
      m.set(t, { t, lat, lon });
      byTrip.set(trip, m);
    }
    const samples = [...(byTrip.get(tripId)?.values() ?? [])];
    const measured = tripId ? measureLateness(file, tripId, samples, timeZone) : null;
    if (!measured) return json({ measured: null });
    // The stop's name as the card's Next stop row names stops (the map's published stops file), else the timetable's.
    // The stop's name exactly as the card's Next stop gets it (stopPlaces, local-api/live-vehicles.ts), so the two rows
    // always read alike; a stop the stops file doesn't name gives no Left row, as Next stop does (CIV-2033).
    const stopName = (await stopPlaces(slug).catch(() => null))?.get(measured.stopId)?.name ?? null;
    return json({ now, measured: { ...measured, stopName, status: delayStatus(measured.delaySec / 60, onTimeWindow(slug)) } });
  } catch {
    return json({ error: 'archive unavailable' }, 503);
  }
}

export default { fetch: handler };
