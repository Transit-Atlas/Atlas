/**
 * CIV-5080: the Live types the MCP and shared/ read, kept here so neither imports the React app. The app files that
 * first held them (LiveVehiclesMapOverlay, useRouteAnalysisPatterns, routeMapModel) re-export them.
 */
import type { UpcomingStop, StopPattern } from './livePatterns';
import type { LiveV3 } from './liveDashboard';

export interface LiveVehicle {
  id: string;
  routeShortName: string;
  displayName: string;
  tripId: string;
  lat: number;
  lon: number;
  bearing: number | null;
  /** CIV-5304: heading of the directional shape the vehicle sits on, set by resolveLiveVehicles (vehicleHeading). */
  shapeBearing?: number | null;
  /** CIV-5304: heading from its previous position, when it moved far enough (vehicleHeading). */
  movedBearing?: number | null;
  /** CIV-5331: the route line it was matched to (resolveLiveVehicles), for its glide between reports (liveMotion). */
  shapePath?: readonly [number, number][] | null;
  speedKmh: number | null;
  tsEpoch: number | null;
  delayMin: number | null;
  headsign: string | null;
  /** The branch ("506B") when the timetable headsign names this trip a replacement bus ('' when it names one with no
   * branch; see replacementBusBranch); absent otherwise. */
  replacementBus?: string;
  directionId: number | null;
  vehicleLabel: string | null;
  /** CIV-2024: the stop it is heading to or arriving at, by name (the stop it stands at when atStop); null when the feed gives none. */
  nextStop?: string | null;
  /** CIV-2034: nextStop is the stop it stands at ("At <stop>"), not the next one. */
  atStop?: boolean;
  /** CIV-2047: the stop ids its trip update lists ahead, to tell which service pattern it runs. */
  /** CIV-2047: the stops its trip update lists ahead, by name and place, to tell its service pattern. */
  upcomingStops?: UpcomingStop[];
  /** #1877: where its trip ends (the timetable's last stop), to put it under that destination; null where unknown. */
  lastStop?: UpcomingStop | null;
  status: 'no_data' | 'early' | 'late' | 'on_time';
  statusLabel?: string | null;
  headwayGapMin?: number | null;
  agencySlug: string; // tagged on frontend after fetch
}

export interface RouteAnalysisPatterns {
  /** The analysis's run-time patterns per direction: main, branch, short turn. */
  patterns: NonNullable<NonNullable<LiveV3['runningTime']>['patterns']>;
  /** Every stop name the analysis has for the route. */
  stopNames: string[];
  /** CIV-2047: each direction's trip patterns, their stops with their places, for which pattern a live vehicle runs. */
  stopPatterns?: Record<string, StopPattern[]>;
}

export type MapMeasure = 'late' | 'runTime' | 'extraWait' | 'bunching' | 'delayStarts' | 'fallsBehind' | 'speed' | 'stuck';
