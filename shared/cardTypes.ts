/**
 * CIV-3990: the types the route card's engine reads, here so the engine (and the pipeline's direction stamp, CIV-3885)
 * needs nothing from the app's hooks. src/hooks/useIntervalStats.ts and useAgencyData.ts re-export them under the names
 * the app already imports.
 */
import type { PeriodKey } from './config';
import type { RouteProperties } from './routeProperties';
import type { DayType } from './rules/days';

export type { DayType, PeriodKey };

/** Every agency's route file, by slug. */
export type AgencyLayers = Record<string, GeoJSON.FeatureCollection>;

/** A route or stop feature's properties as the map and the card read them. */
export interface ShapeProperties extends RouteProperties {
  agencySlug?: string;
  routeType?: number;
  day?: string;
  // Stop properties
  stopId?: string;
  stopName?: string;
  routeIds?: string[]; // Routes serving this stop (also used by corridors)
  // Corridor (combined frequency) properties (AI-17)
  isCorridor?: boolean;
  corridorId?: string;
  corridorShortNames?: string[];
  reliabilityScore?: number;
}

/** Sidebar hover target for branch/core highlight on the map. */
export interface HoveredBranch {
  /** The route a stop card row belongs to (CIV-918). The route card's rows leave it out: theirs is the selected route. */
  routeKey?: string;
  /** Absent for a stop card's route line or Nearby routes row (CIV-1053): every direction of routeKey. */
  directionId?: number;
  headsign?: string;
  headsigns?: string[];
  /**
   * The hovered row's pattern when it has one: two rows can share a headsign and differ only by
   * origin (CIV-221 converging-origin rows), so the row, chart and map also match on this (#1064).
   * A card row always sets it, '' when its pattern has none (CIV-5558); left out, every pattern matches.
   */
  routeVariant?: string;
  /**
   * CIV-5564: the map line a row's trips ride when the row has no line of its own (a branch piece the card names from its
   * pieces, Oakville 1 "from Church St. + Dunn St. (EB)"): the map lights this line; the card still matches the row itself.
   */
  mapLine?: { headsign: string; routeVariant: string };
  isCore?: boolean;
  /** On-shape stops shared by the hovered direction's branches; absent where the frequency filter hides the stretch (CIV-6800). */
  sharedStopIds?: string[];
  sharedHeadway?: number;
}

export type TimePeriod = 'all' | PeriodKey;
