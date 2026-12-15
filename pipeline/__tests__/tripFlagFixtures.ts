/** Test helpers for the suspicious-trip flags (CIV-3299): synthetic trips, and a reader for the GTFS fixture folders. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../parseGtfs.js';
import type { GtfsRoute, GtfsStop, GtfsStopTime, GtfsTrip } from '../../types/gtfs';

export interface FixtureFeed { trips: GtfsTrip[]; stopTimes: GtfsStopTime[]; stops: GtfsStop[]; routes: GtfsRoute[] }

/** One trip as [trip id, route id, [stop id, "HH:MM:SS"] pairs in order]. */
export type SyntheticTrip = [string, string, [string, string][]];

export function syntheticFeed(trips: SyntheticTrip[], stops: GtfsStop[] = [], routeType = '3'): FixtureFeed {
  return {
    routes: [...new Set(trips.map(t => t[1]))].map(route_id => ({ route_id, route_type: routeType })),
    trips: trips.map(([trip_id, route_id]) => ({ trip_id, route_id, service_id: 'WK' })),
    stopTimes: trips.flatMap(([trip_id, , times]) => times.map(([stop_id, t], i) => ({ trip_id, stop_id, arrival_time: t, departure_time: t, stop_sequence: String(i + 1) }))),
    stops,
  };
}

/** A route's trips over a fixed stop pattern, each starting at `start` and taking `minutesPerStop` between stops. */
export function patternTrips(routeId: string, stopIds: string[], starts: string[], minutesPerStop = 5, idPrefix = routeId): SyntheticTrip[] {
  return starts.map((start, n) => {
    const [h, m] = start.split(':').map(Number);
    const times = stopIds.map((stop, i): [string, string] => {
      const total = h * 60 + m + i * minutesPerStop;
      return [stop, `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}:00`];
    });
    return [`${idPrefix}-${n + 1}`, routeId, times];
  });
}

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));
const read = <T>(dir: string, file: string): T[] =>
  parseCsv<T>(readFileSync(resolve(FIXTURES, dir, file), 'utf8'));

/** A fixture folder's trips, stop times and stops, as the pipeline reads them. */
export function fixtureFeed(dir: string): FixtureFeed {
  return { trips: read<GtfsTrip>(dir, 'trips.txt'), stopTimes: read<GtfsStopTime>(dir, 'stop_times.txt'), stops: read<GtfsStop>(dir, 'stops.txt'), routes: read<GtfsRoute>(dir, 'routes.txt') };
}

/** Stops along a line heading east from a point, `km` apart (about 0.009 degrees of latitude per km). */
export function lineStops(ids: string[], kmApart: number, lat = 41.88, lon = -87.63): GtfsStop[] {
  const perKmLon = 1 / (111.32 * Math.cos((lat * Math.PI) / 180));
  return ids.map((stop_id, i) => ({ stop_id, stop_name: stop_id, stop_lat: String(lat), stop_lon: String(lon + i * kmApart * perKmLon) } as GtfsStop));
}
