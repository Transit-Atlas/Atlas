import { type HeadwayByPeriod, type PeriodKey } from '../../../shared/config';

export interface RouteSnapshot {
  label: string;
  year: number;
  weekdayHeadwayMin: number;
  headwayByPeriod?: HeadwayByPeriod;
  /** CIV-471: the weekday periods the route ran no trip at all (absent: unknown, the row stays blank). */
  noTripPeriods?: PeriodKey[];
  /** CIV-555: the route's shared-stretch value per period when better than its own (build-history); trunkHeadwayMin is the internal all-day one (no screen shows it). */
  trunkHeadwayMin?: number;
  trunkHeadwayByPeriod?: HeadwayByPeriod;
  geometry?: number[][];
  note?: string;
  /** CIV-4851: read the older way (build-history); the row carries a note saying so. */
  olderReading?: true;
  /** The build-appended "today" endpoint (no `v2` body): read the current way, so it compares with current readings. */
  currentReading?: true;
  /** CIV-1963: the feed this snapshot was read from, under a parent agency (historyGroups.ts). */
  memberSlug?: string;
}

export interface RouteTripDurationSummary {
  firstLabel: string;
  firstMinutes: number;
  lastLabel: string;
  lastMinutes: number;
}

export interface RouteHistoryEntry {
  routeShortName: string;
  routeName: string;
  currentRouteType?: number | string | null;
  currentBusSubType?: string | null;
  snapshots: RouteSnapshot[];
  /** CIV-5110, CIV-5227: extra readings at each schedule change (shared/historyScheduleChanges.ts), read only through withScheduleChanges. */
  scheduleChanges?: RouteSnapshot[];
  /** Only present when the route's stops/alignment were identical across the compared range. */
  tripDuration?: RouteTripDurationSummary;
  /** CIV-1963: under a parent agency, the feed of the route's latest snapshot (its mode and labels are read there). */
  memberSlug?: string;
}

export interface AgencyHistory {
  slug: string;
  name: string;
  region: string;
  center?: [number, number];
  coverageYears?: number[];
  routes: RouteHistoryEntry[];
}

/** The app's agency catalog: History names agencies from it, as the agency card and About list do. */
export type HistoryAgencyCatalog = readonly { slug: string; name: string; cities?: string[]; displayArea?: string; nameQualifier?: string; parentAgency?: string; fullNames?: string[] }[];
