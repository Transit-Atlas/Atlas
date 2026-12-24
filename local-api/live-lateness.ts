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
import { LIVE_TRIP_STOPS_MAX_MIN, LIVE_TRIP_START_SLACK_SEC, onTimeWindow } from '../shared/rules/live.js';
import { measureLateness, routeTripTimesFile, sameTimetableStopPlace, tripStopNames, type RouteTripTimes } from '../shared/tripTimes.js';
import { previousServiceDayStartEpoch, serviceDayStartEpoch } from '../shared/liveVehicleDelay.js';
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
    // CIV-5300: the trip's earlier stops too. When the trip began before the half hour above, its older positions are read
    // back to its first timetabled departure (at most LIVE_TRIP_STOPS_MAX_MIN), so every stop it left gets a status.
    const trip = tripId ? file.trips[tripId] : undefined;
    const firstDep = trip?.t[0]?.[1];
    if (trip && firstDep != null) {
      const dayStart = serviceDayStartEpoch(now, timeZone);
      const starts = [dayStart + firstDep, previousServiceDayStartEpoch(dayStart, timeZone) + firstDep].filter(t => t <= now);
      const began = starts.length ? Math.max(...starts) : now;
      const from = Math.max(began - LIVE_TRIP_START_SLACK_SEC, now - LIVE_TRIP_STOPS_MAX_MIN * 60);
      const windowStart = now - NOW_WINDOW_MIN * 60;
      if (from < windowStart) {
        const older = recentFromSnapshots(await source.snapshots(slug, from, windowStart), r => !!r && ids.has(r));
        for (const snap of older) for (const [id, t2, lat, lon, t] of snap.v) {
          if (id !== vehicle || t2 !== tripId) continue;
          byTrip.get(tripId)!.set(t, { t, lat, lon });
        }
      }
    }
    const samples = [...(byTrip.get(tripId)?.values() ?? [])];
    const measured = tripId ? measureLateness(file, tripId, samples, timeZone) : null;
    if (!measured) return json({ measured: null });
    // CIV-6091: these ids come from the trip-times file, so they are named from that same timetable. The map's name
    // (stopPlaces, as the card's Next stop row reads it) is used only where the two files agree on the id, so the rows
    // read alike there (CIV-2033); where they disagree or the map has no such stop, the timetable's own name is used.
    // A stop the timetable does not name gives no Left row, as Next stop does (CIV-2033).
    const places = await stopPlaces(slug).catch(() => null);
    // The trip's own timetable names (its pattern's, where an older timetable's differ from the file's newest).
    const timetableNames = tripStopNames(file, tripId);
    const stopName = sameTimetableStopPlace(measured.stopId, timetableNames, places, file.mapIds).name;
    const window = onTimeWindow(slug);
    // CIV-5300: each stop it left, named the same way (else the timetable's name, else its id), with its status by the same rule.
    const stops = measured.stops.map(st => ({ stopId: st.stopId, name: sameTimetableStopPlace(st.stopId, timetableNames, places, file.mapIds).name ?? st.stopId, delaySec: st.delaySec, status: delayStatus(st.delaySec / 60, window) }));
    return json({ now, measured: { ...measured, stopName, status: delayStatus(measured.delaySec / 60, window), stops } });
  } catch {
    return json({ error: 'archive unavailable' }, 503);
  }
}

export default { fetch: handler };
