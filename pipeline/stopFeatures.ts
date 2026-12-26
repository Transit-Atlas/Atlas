/**
 * CIV-4153: the clickable stop points and the stops index, moved out of process-core.ts unchanged.
 */
import { stopHeadsignBitsOf } from './stopHeadsignBits.js';
import type { GtfsData } from '../types/gtfs.js';
import type { GeoJsonFeature, StopEntry } from './geojson-types.js';
import { routeGroupName } from './terminalReadings.js';
import { readStopTimes } from './stopTimesView.js';

type GtfsRoute = NonNullable<GtfsData['routes']>[number];

/**
 * CIV-1305: a stop point's parent station, exactly as stops.txt gives it: parentStation (the
 * parent_station id) and parentStationName (that parent's stop_name, left out when the parent is not in
 * stops.txt). Nothing for a stop with no parent_station, or for a parent itself (location_type 1).
 * The client decides which parents are stations; no rule here.
 */
export function parentStationProps(
  stop: { parent_station?: string | null; location_type?: string | null },
  stopNameById: ReadonlyMap<string, string | undefined>,
): { parentStation?: string; parentStationName?: string } {
  const parent = stop.parent_station;
  if (!parent || stop.location_type === '1') return {};
  const name = stopNameById.get(parent);
  return name ? { parentStation: parent, parentStationName: name } : { parentStation: parent };
}

/** One point feature per served stop (and per served parent station), for the map's clickable stops. */
export function buildStopFeatures(args: {
  gtfs: GtfsData;
  routesByStop: ReadonlyMap<string, ReadonlySet<string>>;
  routeById: ReadonlyMap<string, GtfsRoute>;
  stopRoutePeriodBits: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** CIV-5670: each stop's destinations per route, with their period bits (stopHeadsignBits.ts). */
  stopHeadsignBits?: ReadonlyMap<string, ReadonlyMap<string, ReadonlyMap<string, number>>>;
  stopDirections: ReadonlyMap<string, string>;
}): GeoJsonFeature[] {
  const { gtfs, routesByStop, routeById, stopRoutePeriodBits, stopHeadsignBits, stopDirections } = args;
  const stopFeatures: GeoJsonFeature[] = [];
  // Unique route short names per stop — more accurate hub detection than raw route_id count,
  // which inflates when agencies use separate IDs per direction or schedule period.
  const uniqueShortsByStop = new Map<string, number>();
  for (const [stopId, rids] of routesByStop) {
    const shorts = new Set<string>();
    for (const rid of rids) {
      shorts.add(routeGroupName(routeById.get(rid), rid));
    }
    uniqueShortsByStop.set(stopId, shorts.size);
  }

  const servedStopIds = new Set(Array.from(readStopTimes(gtfs), st => st.stop_id));
  // CIV-1305: each stop's GTFS parent_station and that parent's name, so stop cards can keep a
  // station's platforms together. Left out for a stop with no parent and for a parent itself.
  const stopNameByIdForParents = new Map((gtfs.stops ?? []).map(s => [s.stop_id, s.stop_name]));
  for (const stop of gtfs.stops ?? []) {
    // Include child stops referenced in stop_times, AND parent stations whose children
    // gave them routes via the propagation above (AI-117).
    const isServedParent = stop.location_type === '1' && routesByStop.has(stop.stop_id);
    if (!servedStopIds.has(stop.stop_id) && !isServedParent) continue;

    const routeIds = Array.from(routesByStop.get(stop.stop_id) ?? []);
    // Hub: a named station/terminal (location_type=1) or served by 3+ distinct routes.
    // Used to show interchange markers at regional zoom levels (zoom 11–12).
    const uniqueRoutes = uniqueShortsByStop.get(stop.stop_id) ?? 0;
    const isHub = stop.location_type === '1' || uniqueRoutes >= 3;

    stopFeatures.push({
      type: 'Feature',
      geometry: {
        type: 'Point' as any,
        coordinates: [
          Math.round(parseFloat(stop.stop_lon) * 100000) / 100000,
          Math.round(parseFloat(stop.stop_lat) * 100000) / 100000,
        ],
      },
      properties: {
        stopId: stop.stop_id,
        stopName: stop.stop_name,
        stopCode: stop.stop_code || null,
        routeIds,
        routePeriodBits: routeIds.map(rid => stopRoutePeriodBits.get(stop.stop_id)?.get(rid) ?? 0),
        ...(stopHeadsignBits && stopHeadsignBitsOf(stopHeadsignBits, stop.stop_id) ? { routeHeadsigns: stopHeadsignBitsOf(stopHeadsignBits, stop.stop_id) } : {}),
        isHub,
        direction: stopDirections.get(stop.stop_id) ?? null,
        ...parentStationProps(stop, stopNameByIdForParents),
      },
    } as any);
  }
  return stopFeatures;
}

/** The stops index: name and position of every stop a route row lists. */
export function buildStopsIndex(features: readonly GeoJsonFeature[], gtfs: GtfsData): Record<string, StopEntry> {
  // Keeps the index small and relevant — no ghost stops from routes we don't display.
  const referencedStopIds = new Set<string>();
  for (const f of features) {
    for (const id of (f.properties.stopOrder as string[] | undefined) ?? []) {
      referencedStopIds.add(id);
    }
    // #1719: a row's own end stop needs its name too, or the MCP prints its bare id.
    if (typeof f.properties.endStopId === 'string') referencedStopIds.add(f.properties.endStopId);
    // #2323 (Ryan, CIV-4537: a lone trip "still shows ... at its stops"): a stop only lone trips serve is on no row's stopOrder.
    for (const id of Object.keys((f.properties.stopLoneDepartures as Record<string, number[]> | undefined) ?? {})) referencedStopIds.add(id);
  }
  const allStopsById = new Map((gtfs.stops ?? []).map(s => [s.stop_id, s]));
  const stopsIndex: Record<string, StopEntry> = {};
  for (const stopId of referencedStopIds) {
    const s = allStopsById.get(stopId);
    if (!s?.stop_name) continue;
    stopsIndex[stopId] = {
      name: s.stop_name,
      lat: parseFloat(s.stop_lat as unknown as string),
      lon: parseFloat(s.stop_lon as unknown as string),
    };
  }
  return stopsIndex;
}
