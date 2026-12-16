import { onTimeWindow } from '../shared/rules/live.js';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import {
  LIVE_POLLING_ROUTES,
  liveRouteIdNames,
  isLiveApiServable,
  liveMapArchiveFeed,
} from '../shared/livePollingConfig.js';
import { delayMinFromDelaySec } from '../shared/liveVehicleDelay.js';
import { joinLiveFeed, type LiveRecord, type LiveStopTime } from '../shared/liveJoin.js';
import { delayStatus } from '../shared/liveDelayStatus.js';
import { MovementSpeeds } from './movementSpeed.js';
import { LIVE_POLL_SEC, LIVE_POSITIONS_ONLY_SLUGS, LIVE_UNAVAILABLE_PACES, livePaceSec } from '../shared/rules/live.js';
import { RECORDER_SLUGS } from '../shared/liveAccess.js';
import { liveRecorderFeed } from '../shared/liveRecorderFeeds.js';
import { agencyShows } from '../shared/agencyShows.js';
import { latestSnapshot } from '../shared/liveSource.js';
import { nowSource } from '../mcp/liveNowData.js';
import { stopPlaces, type StopPlace } from './stopNames.js';
import type { UpcomingStop } from '../shared/livePatterns.js';
import { routeNames } from './routeNames.js';
import { scheduleTrips, scheduledDirection, type ScheduleTrips } from './scheduleTrips.js';
import { fetchRtFeed, type FeedFailure } from './rtFeedFetch.js';

/** Without trip updates (a failed trip feed, or a positions-only agency read from the recorder). */
const DEGRADED_REASON = 'Arrival time and delay information is unavailable right now.';
/** CIV-1770: speeds from movement between polls, across requests. */
const movementSpeeds = new MovementSpeeds();


// Vehicles are shared across viewers for ~15 s at the edge, so repeat calls
// don't each hit the agency's API (and spend its key).
const LIVE_CACHE_OK = `public, max-age=0, s-maxage=${LIVE_POLL_SEC}, stale-while-revalidate=${LIVE_POLL_SEC}`;
// A brief edge cache on upstream failures stops retries from hammering a struggling feed.
const LIVE_CACHE_UPSTREAM_ERROR = 'public, max-age=0, s-maxage=5';

function json(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': cacheControl,
    },
  });
}

// Only a single slug-shaped `agency` param is accepted: extra params would vary the edge cache key.
function requestAgency(request: Request): string | null {
  const params = new URL(request.url).searchParams;
  const names = [...params.keys()];
  if (names.length !== 1 || names[0] !== 'agency') return null;
  const agency = params.get('agency') ?? '';
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(agency) ? agency : null;
}

function failureMessage(reason: FeedFailure): string {
  switch (reason) {
    case 'timeout': return 'This feed is taking too long to respond.';
    case 'decode-error': return "This feed sent back data Atlas can't read.";
    default: return "Can't reach this feed right now.";
  }
}

/** CIV-2222: each agency's own on-time window (TTC: >1 min early or >5 min late), as its Live figures use. */
function statusForDelay(delayMin: number | null, agency: string): 'no_data' | 'early' | 'late' | 'on_time' {
  if (delayMin == null) return 'no_data';
  return delayStatus(delayMin, onTimeWindow(agency));
}

/** How a live feed is decoded (shared/rtFeed.ts); exported here too for the tests that decode as this endpoint does. */
export { FEED_DECODE_OPTIONS } from '../shared/rtFeed.js';

const VehicleStopStatus = GtfsRealtimeBindings.transit_realtime.VehiclePosition.VehicleStopStatus;
const STOPPED_AT = VehicleStopStatus.STOPPED_AT;
/** A vehicle's current_status, as a live feed decodes it (the name) or a recording stores it (the number). */
type StopStatus = string | number | null | undefined;
/**
 * #1739: whether a vehicle stands at its stop. A live feed decodes current_status as its name ("STOPPED_AT", see
 * FEED_DECODE_OPTIONS) while the recorder stores the number (1), so both count; comparing with the number alone was never
 * true on a live feed.
 */
export function isStoppedAt(status: StopStatus): boolean {
  return status === STOPPED_AT || status === VehicleStopStatus[STOPPED_AT];
}
type StopUpdate = { stopId?: string | null; arrival?: { time?: unknown } | null; departure?: { time?: unknown } | null };
/**
 * The vehicle's next stop by name (CIV-2024, #1653): the first stop in its trip update still ahead of `nowSec` that the
 * agency's stops file names. Never the position's own stop_id: TTC's are not GTFS stops (the ones that "match" a stop
 * number lie a median 11.6 km away), so they named the wrong stop. None while the vehicle stands at a stop (Ryan hasn't
 * worded "At stop" yet) or without a trip update. The one place the card's stop is chosen: a fallback (the nearest
 * stop ahead along the route) would go here.
 */
/**
 * #1673: the vehicle's next stop from its trip updates: the one for its trip first, then any other update the feed
 * carries for the vehicle (at a trip's end, its next trip), the first that still has a stop ahead.
 */
export function vehicleNextStop(
  vehicle: { currentStatus?: StopStatus },
  tripUpdate: { stopTimeUpdate?: readonly StopUpdate[] | null } | undefined,
  vehicleUpdates: readonly { stopTimeUpdate?: readonly StopUpdate[] | null }[] | undefined,
  names: ReadonlyMap<string, Pick<StopPlace, 'name'>>,
  nowSec: number,
): { name: string; at: boolean } | null {
  const at = isStoppedAt(vehicle.currentStatus);
  for (const u of [tripUpdate, ...(vehicleUpdates ?? []).filter(v => v !== tripUpdate)]) {
    const name = !u ? null : at ? stoppedAtName(u.stopTimeUpdate, names, nowSec) : nextStopName(vehicle, u.stopTimeUpdate, names, nowSec);
    if (name) return { name, at };
  }
  return null;
}

/**
 * CIV-2034 (Ryan, 2026-11-21, "1"): the stop a vehicle stands at, for the card's "At <stop>": the first stop in its trip
 * update it has not yet left (its departure, else its arrival, still ahead), by name.
 */
export function stoppedAtName(stops: readonly StopUpdate[] | null | undefined, names: ReadonlyMap<string, Pick<StopPlace, 'name'>>, nowSec: number): string | null {
  for (const s of stops ?? []) {
    const t = Number(s.departure?.time ?? s.arrival?.time);
    if (!Number.isFinite(t) || t < nowSec || !s.stopId) continue;
    const name = names.get(String(s.stopId))?.name;
    if (name) return name;
  }
  return null;
}

export function nextStopName(
  vehicle: { currentStatus?: StopStatus },
  stops: readonly StopUpdate[] | null | undefined,
  places: ReadonlyMap<string, Pick<StopPlace, 'name'>>,
  nowSec: number,
): string | null {
  if (isStoppedAt(vehicle.currentStatus) || !stops?.length) return null;
  for (const s of stops) {
    const t = Number(s.arrival?.time ?? s.departure?.time);
    if (!Number.isFinite(t) || t < nowSec || !s.stopId) continue;
    const name = places.get(String(s.stopId))?.name;
    if (name) return name;
  }
  return null;
}

// #1753: the route's observed headway is read in the one join (shared/liveJoin.ts), so the recorder stores the same.
export { addTripArrivals, routeHeadway, type RouteArrivals, type RouteHeadway } from '../shared/liveJoin.js';

/**
 * The stops a trip update lists still ahead of now (CIV-2047), in order, by name and place from the agency's stops file.
 * Not by id: the trip update gives GTFS stop ids, but the Live analysis patterns they are matched against key stops by the
 * agency's public stop number (TTC 510's "Union Station Streetcar Platform" is 1656 there; GTFS 1656 is on Wilson Ave).
 * A stop the file has no place for is left out.
 */
export function upcomingStops(stops: readonly StopUpdate[] | null | undefined, places: ReadonlyMap<string, StopPlace>, nowSec: number): UpcomingStop[] {
  const out: UpcomingStop[] = [];
  for (const st of stops ?? []) {
    if (!st.stopId || Number(st.arrival?.time ?? st.departure?.time) < nowSec) continue;
    const p = places.get(String(st.stopId));
    if (p?.lonLat) out.push({ name: p.name, lonLat: p.lonLat });
  }
  return out;
}

/**
 * Live's vehicles from joined records (CIV-2073), whether polled here or read from the recorder's v2 snapshot: route
 * names from `routeOf`, stop names from the agency's stops file, speed from movement between reports.
 */
/** #1877: a trip's last stop by name and place, from the timetable; null where the trips file or stops file has none. */
export function tripLastStop(tripId: string | null | undefined, schedule: ScheduleTrips | null | undefined, places: ReadonlyMap<string, StopPlace>): UpcomingStop | null {
  const id = tripId ? schedule?.get(tripId)?.e : undefined;
  const p = id ? places.get(id) : undefined;
  return p?.lonLat ? { name: p.name, lonLat: p.lonLat } : null;
}

export function vehiclesFromRecords(
  agency: string,
  records: readonly LiveRecord[],
  routeOf: (routeId: string) => { shortName: string; displayName: string } | undefined,
  places: ReadonlyMap<string, StopPlace>,
  nowSec: number,
  /** The trip updates' own timestamp (#1673), what the next stop is read against; `nowSec` without one. */
  feedNowSec: number = nowSec,
  /** CIV-3044: the agency's timetable by trip id, which gives each vehicle its direction and destination. */
  schedule: ScheduleTrips | null = null,
) {
  const vehicles = [];
  for (const rec of records) {
    const route = routeOf(rec.r);
    if (!route) continue;
    const delayMin = rec.delay == null ? null : delayMinFromDelaySec(rec.delay);
    // A stop with no time stays timeless (undefined, not 0), as the feed gave it; the departure is kept where it differs.
    const asUpdate = (list: readonly LiveStopTime[]) => ({
      stopTimeUpdate: list.map(([stopId, time, dep]) => ({ stopId, arrival: { time: time ?? undefined }, departure: { time: dep ?? time ?? undefined } })),
    });
    const own = rec.stu.length ? asUpdate(rec.stu) : undefined;
    const others = (rec.stuV ?? []).map(asUpdate);
    const dir = scheduledDirection(rec, schedule, route);
    const stop = rec.tripId ? vehicleNextStop({ currentStatus: rec.currentStatus as number | null }, own, others, places, feedNowSec) : null;
    vehicles.push({
      id: rec.id,
      routeShortName: route.shortName,
      displayName: route.displayName,
      tripId: rec.tripId,
      lat: rec.lat,
      lon: rec.lon,
      bearing: rec.brg,
      // CIV-1770: from movement between reports, not the feed's momentary speed (TTC's read 0 for moving buses).
      speedKmh: movementSpeeds.speedFor(agency, rec.id, rec.lat, rec.lon, rec.t, nowSec),
      tsEpoch: rec.t,
      delayMin,
      // CIV-3044: from the timetable by trip id, not the feed (scheduledDirection).
      headsign: dir.headsign,
      ...(dir.replacementBus != null ? { replacementBus: dir.replacementBus } : {}),
      directionId: dir.directionId,
      vehicleLabel: rec.label,
      // CIV-2024: the stop the feed says it is heading to or arriving at, by name; while it stands at a stop, that stop (CIV-2034).
      nextStop: stop?.name ?? null,
      ...(stop?.at ? { atStop: true } : {}),
      // CIV-2047: the stops its trip update lists ahead, by name and place, to tell its service pattern.
      upcomingStops: rec.tripId ? upcomingStops(own?.stopTimeUpdate, places, nowSec) : [],
      // #1877: where its trip ends, from the timetable (the trips file's last stop), to put it under that destination.
      lastStop: tripLastStop(rec.tripId, schedule, places),
      status: statusForDelay(delayMin, agency),
      statusLabel: null,
      headwayGapMin: null,
    });
  }
  return vehicles;
}

/**
 * Live's answer from the recorder's newest snapshot (CIV-2073), or null when there is none within LIVE_UNAVAILABLE_PACES
 * of the agency's pace. CIV-3223 (Ryan, 2026-11-28): an older snapshot is still served, so the map keeps the last
 * positions and its pill reads "Delayed" (their age past LIVE_STALE_PACES, shared/liveStatus.ts) until then.
 */
export async function fromRecorder(agency: string): Promise<Response | null> {
  const store = nowSource()?.store;
  if (!store) return null;
  const now = Date.now() / 1000;
  const pace = livePaceSec(agency);
  const snap = await latestSnapshot(store, agency, now, pace);
  if (!snap || now - snap.capturedAt > LIVE_UNAVAILABLE_PACES * pace) return null;
  const polled = LIVE_POLLING_ROUTES.some(r => r.slug === agency);
  // The agency's route file: the archive's route names, and the ids each Live route has now (#1696).
  const [places, archiveRoutes, schedule] = await Promise.all([stopPlaces(agency), routeNames(agency), scheduleTrips(agency)]);
  const routeById = liveRouteIdNames(agency, archiveRoutes);
  // CIV-4187: an agency only the recorder polls (Spokane: no archive feed, no Live polling routes) names its routes
  // from the recorder's own filter, else every record is skipped and the map shows none.
  const filterSource = polled ? undefined : liveMapArchiveFeed(agency)?.positions.routeFilterSource ?? liveRecorderFeed(agency)?.routeFilterSource;
  if (filterSource && archiveRoutes) {
    const filter = new RegExp(filterSource);
    for (const [routeId, name] of archiveRoutes) if (filter.test(routeId)) routeById.set(routeId, name);
  }
  const routeOf = (routeId: string) => routeById.get(routeId);
  // Headways the recorder keyed by route_id (a route Live names only from the GTFS) are given Live's short name here.
  // CIV-2939: the recorder keeps every TTC route now; Live keeps the headways of the routes it shows, as before.
  const shown = new Set([...routeById.values()].map(r => r.shortName));
  const headways = Object.fromEntries(Object.entries(snap.headways).map(([k, v]) => [routeOf(k)?.shortName ?? k, v] as const).filter(([k]) => shown.has(k)));
  return json({
    // #1673: the next stop is read against the trip updates' own timestamp.
    vehicles: vehiclesFromRecords(agency, snap.records, routeOf, places, now, snap.tripsTimestamp ?? now, schedule),
    headways,
    degraded: !snap.tripsOk,
    degradedReason: snap.tripsOk ? null : DEGRADED_REASON,
  }, 200, LIVE_CACHE_OK);
}

async function fetchHandler(request: Request): Promise<Response> {
  const agency = requestAgency(request);
  if (!agency) return json({ error: 'A single valid agency slug is required' }, 400);

  // CIV-4187: an agency the recorder keeps whose `liveMap` setting says "mac" (Spokane) is served here, on the Mac only
  // (local-api never deploys), from the recorder's snapshots and never polled: the local build's Live map shows it while
  // every public reader refuses it.
  const privateRecorded = !isLiveApiServable(agency) && RECORDER_SLUGS.includes(agency) && agencyShows(agency, 'liveMap', 'mac');
  if (!isLiveApiServable(agency) && !privateRecorded) {
    return json({ error: 'Unknown, inactive, or unconfigured agency' }, 404);
  }

  // CIV-2073: an agency the cloud recorder covers is read from its newest snapshot, the same records and the same
  // reading as polling it here; polled directly only when the snapshot is late (past twice the pace) or missing, and never
  // for a positions-only agency (SF: the recorder is the 511 key's only user).
  if (RECORDER_SLUGS.includes(agency)) {
    const recorded = await fromRecorder(agency);
    if (recorded) return recorded;
    if (LIVE_POSITIONS_ONLY_SLUGS.includes(agency) || privateRecorded) return json({ error: failureMessage('timeout'), reason: 'timeout' }, 502, LIVE_CACHE_UPSTREAM_ERROR);
  }

  const configs = LIVE_POLLING_ROUTES.filter(route => route.slug === agency);
  // CIV-2046: an agency the map shows from the archiver's own feed entry (Kingston, the MBTA): its URLs and route filter.
  const archive = configs.length === 0 ? liveMapArchiveFeed(agency) : null;
  const config = configs[0];
  const fetchOptions = config ? {
    apiKeyParam: config.apiKeyParamEnvVar ? process.env[config.apiKeyParamEnvVar] : undefined,
    apiKeyParamName: config.apiKeyParamName,
    apiKeyHeader: config.apiKeyHeaderEnvVar ? process.env[config.apiKeyHeaderEnvVar] : undefined,
  } : {};
  const positionsUrl = config?.vehiclePositionsUrl ?? archive?.positions.url;
  const tripsUrl = config?.tripUpdatesUrl ?? archive?.tripUpdatesUrl ?? null;
  if (!positionsUrl) return json({ error: 'Unknown, inactive, or unconfigured agency' }, 404);

  const [positions, updates, places, archiveRoutes, schedule] = await Promise.all([
    fetchRtFeed(positionsUrl, fetchOptions),
    tripsUrl ? fetchRtFeed(tripsUrl, fetchOptions) : Promise.resolve({ ok: false as const, reason: 'http-error' as const, detail: 'no trip feed' }),
    stopPlaces(agency),
    // The agency's route file: the archive's route names, and the ids each Live route has now (#1696).
    routeNames(agency),
    scheduleTrips(agency),
  ]);

  if (!positions.ok) {
    return json({ error: failureMessage(positions.reason), reason: positions.reason }, 502, LIVE_CACHE_UPSTREAM_ERROR);
  }

  const routeById = liveRouteIdNames(agency, archiveRoutes);
  if (archive && archiveRoutes) {
    // The archiver's own route filter, so the map shows the routes it records (the MBTA's full feed carries every mode).
    const filter = new RegExp(archive.positions.routeFilterSource);
    for (const [routeId, name] of archiveRoutes) if (filter.test(routeId)) routeById.set(routeId, name);
  }

  const routeOf = (routeId: string) => routeById.get(routeId);
  // CIV-2073: the same join the cloud recorder stores (shared/liveJoin.ts), then the same reading of it (vehiclesFromRecords).
  const nowSec = Date.now() / 1000;
  const { records, headways } = joinLiveFeed(positions.data, updates.ok ? updates.data : null, id => routeOf(id)?.shortName, nowSec);
  // #1673: the next stop is read against the trip updates' own timestamp, not this server's clock.
  const feedHeaderSec = updates.ok ? Number(updates.data.header?.timestamp) : NaN;
  const feedNowSec = Number.isFinite(feedHeaderSec) && feedHeaderSec > 0 ? feedHeaderSec : nowSec;
  const vehicles = vehiclesFromRecords(agency, records, routeOf, places, nowSec, feedNowSec, schedule);

  return json({
    vehicles,
    headways,
    degraded: !updates.ok,
    degradedReason: updates.ok ? null : DEGRADED_REASON,
  }, 200, LIVE_CACHE_OK);
}

export default { fetch: fetchHandler };
