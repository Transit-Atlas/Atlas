/**
 * The options and result of processGtfsBuffer (process-core.ts), split out so process-core stays under the line cap.
 * Types only; process-core re-exports both.
 */
import type { LeavingHoursByStop } from '../shared/leavingHours.js';
import type { AgencyFeedConfig } from './agencyFeeds.js';
import type { BranchEndOverride } from './branchEnds.js';
import type { NoTripPeriodsByRoute } from './noTripPeriods.js';
import type { GtfsData, AnalysisResult, RawRouteDepartures } from '../types/gtfs.js';
import type { DirectionSplit } from './directionSplitRoutes.js';
import type { GtfsTransformOptions } from './preprocess/run.js';
import type { ConvergingOriginRow, OriginOwnTripRow } from './convergingOrigins.js';
import type { DayName } from '../types/gtfs.js';
import type { FeedQuality } from '../shared/feedQuality.js';
import type { BranchReadCorrection } from './branchReadCorrections.js';
import type { EndTailRow } from './endTailRows.js';
import type { QuietTailRow } from './quietTails.js';
import type { MainStretchByVisits } from './mainStretchByVisits.js';
import type { EndSectionRow } from './endSectionRows.js';
import type { DirectionStretches } from './tripSets.js';
import type { BareEndTimeRow } from './bareEndTimes.js';
import type { FirstStopPeriodRow } from './firstStopPeriods.js';
import type { FullRouteShapeRow } from './fullRouteShapes.js';

export interface ProcessOptions extends GtfsTransformOptions {
  slug?: string;
  /** CIV-4194: an atlas-archive key of an older feed of this agency whose route lines a feed with no shapes.txt keeps (pipeline/borrowedShapes.ts). */
  borrowedShapesArchive?: string;
  /** Test seam: reads and lists borrowedShapesArchive (defaults to the archive bucket). */
  readArchive?: { get: (key: string) => Promise<Buffer | null>; list: (prefix: string) => Promise<string[]> };
  /** CIV-4465: routes whose named parts of the day count buses by first-stop departure (pipeline/firstStopPeriods.ts). */
  firstStopPeriods?: FirstStopPeriodRow[];
  /** CIV-7590: stop card lines that keep a bare wait because a later bus is in no row (pipeline/bareEndTimes.ts). */
  bareEndTimes?: BareEndTimeRow[];
  /** #1292: per route and direction, the main stretch's reference stop where the middle stop is skipped by the route's own trips. */
  refStopOverrides?: Array<{ routeShortName: string; directionId: number; stopId: string }>;
  /** #1514: named route-periods whose slower branch is read by branch pooling (pipeline/branchReadCorrections.ts). */
  branchReadCorrections?: BranchReadCorrection[];
  /** CIV-3804: route-direction-days whose rows stand for the tail they end on (pipeline/endTailRows.ts). */
  endTailRows?: EndTailRow[];
  /** CIV-4083: side stretches that never count for their route's figure (pipeline/quietTails.ts). */
  quietTails?: QuietTailRow[];
  /** CIV-3777 (Brampton only): the routes (by short name) whose directions with a no-number main stretch still give each branch its own card line from its branch pieces (#2086). */
  branchLinesUnderNoNumberTrunk?: string[];
  /** CIV-6260: the agency's setting, described at AgencyFeedConfig. */
  sharedLineNamesBranches?: AgencyFeedConfig['sharedLineNamesBranches'];
  /** CIV-7708: read after the feeds are merged (agencyFeeds.ts); here so that switching it on reprocesses the agency (processConfigKey). */
  directionsFromSigns?: AgencyFeedConfig['directionsFromSigns'];
  /** CIV-3928 (NJ Transit only): an irregular row's pooled stop values count only its own destination, so the stop card shows them. */
  stopValuesOwnDestination?: boolean;
  /** #2195: dedupe gives an unrated tie to the pattern whose row shows more trips (pipeline/featureDedupe.ts). */
  unratedTieMoreTrips?: boolean;
  /** CIV-6706: routes (short names) whose full-length patterns with too few trips to rate still give their own stops a value on the row. */
  unratedPatternStopRoutes?: string[];
  /** CIV-3808: route directions whose converging origins are judged without the stop-share floor (pipeline/convergingOrigins.ts). */
  convergingOriginRows?: ConvergingOriginRow[];
  /** CIV-4854: hand-checked full-route shapes under the short-turn cut-off (pipeline/fullRouteShapes.ts). */
  fullRouteShapes?: FullRouteShapeRow[];
  /** CIV-3964: route directions whose origin rows each read their own trips in every period, night included (pipeline/convergingOrigins.ts). */
  originOwnTripRows?: OriginOwnTripRow[];
  /** CIV-3812: route-directions whose main stretch is the regular pattern with the most stop visits (pipeline/mainStretchByVisits.ts). */
  mainStretchByVisits?: MainStretchByVisits[];
  /** CIV-3802: route-direction-days whose rows each stand for the section their pattern ends on (pipeline/endSectionRows.ts). */
  endSectionRows?: EndSectionRow[];
  /** Prefix for this feed's route, trip and shape ids (a supplemental feed's `supplementalIdPrefixes` entry). */
  idPrefix?: string;
  /** CIV-1006: force a route's booking-required status by short name, over the pickup_type share rule. */
  bookingRequiredRoutes?: Record<string, boolean>;
  /** #1824: routes (short names) whose timetable runs to the second; their times keep seconds (parseGtfs.ts dropFeedSeconds). */
  secondsRoutes?: string[];
  /** #1719: hand-checked branch ends where a row's stop list stops short of its trips' real end (branchEnds.ts). */
  branchEnds?: BranchEndOverride[];
  manualBaseFare?: number;
  /**
   * When true, continue after GTFS validation errors (log only).
   * Default false: throw GtfsValidationError so process CLI fails closed.
   * Refresh catches the error and soft-skips the agency.
   */
  force?: boolean;
  /**
   * Analysis-only override used by local comparison audits. Production callers
   * omit this and continue to use the default analysis criteria.
   */
  analysisCriteriaFn?: (raw: RawRouteDepartures[]) => AnalysisResult[];
  /**
   * Explicit reference date (YYYYMMDD) in place of the detected one. Only the History v2 backfill
   * sets it (flag-gated), to re-read a feed at a normal week instead of a holiday-week date. Unset
   * everywhere else, so the picker below is unchanged.
   */
  referenceDate?: string;
  /**
   * Stage 4 of the reference-date plan (CIV-1011): read the week riders face from the run date
   * (readWeekOf / pickRiderWeek) instead of detectReferenceDate. Set by processAgencyFeeds for
   * the live map; History backfills and direct callers keep the old picker. An explicit
   * referenceDate takes precedence; the referenceDateFromRunDate and next-service-dates opt-ins
   * are ignored while it is on (CIV-1101).
   */
  riderWeek?: boolean;
  /** The anchor for riderWeek (YYYYMMDD); serviceAnchor() of the run date when unset. Tests pin it. */
  serviceAnchor?: string;
  /** When Atlas first obtained this file (YYYYMMDD), for the listing-end safeguard (findListingEnd). */
  fileDate?: string | null;
  /**
   * Agency opt-in (Clemson Area Transit, #1040): a pattern whose every trip is a block trip (only
   * first and last stop timed) gets no computed headway. See findBlockTrips in transit-phase1.ts.
   */
  skipBlockTripHeadways?: boolean;
  /** CIV-5563: agency opt-in (WSF); read the anchor week when the picked week would leave out routes that run in it (pickRiderWeek). */
  anchorWeekWhenRoutesDrop?: boolean;
  /** CIV-6050: with riderWeek, read the week running on the anchor as it runs (runningWeekOf), not the voted one. The live map; History reads the usual week. */
  runningWeek?: boolean;
  /** The agency's province, state or region (config `region`), for its public holidays. */
  region?: string | null;
  /** Read-only view of the phase 2 results, for tests and audits. Does not change the output. */
  onAnalysisResults?: (results: readonly AnalysisResult[]) => void;
  /** Tests only (frequency focus step 3): the stretch selector's output beside stopDepsByGroup, for the trip-membership check. */
  onStretches?: (input: { stretches: ReadonlyMap<string, DirectionStretches>; stopDepsByGroup: ReadonlyMap<string, ReadonlyMap<string, readonly number[]>> }) => void;
  /**
   * Read-only view of the feed and the service ids active on each calendar day of the read week,
   * after the near-duplicate drop, for local tools (CIV-1685 vehicles-needed script). Does not change the output.
   */
  /**
   * Reports the service days read. feedCalendar/feedCalendarDates are the feed's own calendar, before the rider week
   * replaces it, so a caller can check the read against what the feed lists (Studio's comparison, #1581).
   */
  onServiceDays?: (input: { gtfs: GtfsData; referenceDate: string; activeServiceIdsByCalendarDay: ReadonlyMap<DayName, ReadonlySet<string>>; feedCalendar?: GtfsData['calendar']; feedCalendarDates?: GtfsData['calendarDates'] }) => void;
}

export interface ProcessResult {
  geojson: string;
  corridorsGeojson: string; // isCorridor features only, served separately
  stopsJson: string; // JSON: Record<stopId, StopEntry> — for Corridors stop search
  tripsJson: string; // JSON: Record<tripId, {d: directionId, h: headsign|null, e?: last stop id}> for live vehicle enrichment
  stopsMetaJson: string; // JSON: StopsMetaFile — per-stop facts (routes, direction) for external consumers
  /** CIV-3205: JSON Timetable (shared/timetable.ts), the trips between stops the MCP's trip_time and combined_frequency read. Not read by the map. */
  timetableJson: string;
  /** CIV-6221: stops where Atlas worked out some of the times the feed left blank: stop id -> [estimated stop times, all its stop times]. */
  estimatedStops?: Record<string, [estimated: number, all: number]>;
  /** CIV-7449: the buses leaving each stop by hour, for the stop card's lines with no figure (leavingHoursByStop.ts); stored in the stop-edges file. */
  leaving?: LeavingHoursByStop;
  featureCount: number;
  center: [number, number] | null;
  timezone: string | null;     // agency_timezone from agency.txt (IANA name, e.g. "America/Toronto"), or null if absent
  feedExpiry: string | null;   // feed_end_date from feed_info.txt, or null if absent
  /** Latest service date across feed_info, calendar.txt and added calendar_dates; uncapped. Feed with `feedExpiry` through recordedFeedExpiry() to get the value to store. */
  calendarExpiry: string | null;
  /** Latest service date from calendar.txt and added calendar_dates alone (no feed_info); can only lower the recorded expiry (#1039). */
  calendarOnlyEnd: string | null;
  /** CIV-5548: the calendar runs to a blanket year end (calendarBlanketYearEnd). */
  blanketYearEnd?: boolean;
  /**
   * CIV-1011 safeguard: the date most routes stopped being listed with nothing replacing them
   * (findListingEnd); the map then reads the last full listed week. null otherwise, or on the old picker.
   */
  listingEnd: string | null;
  /**
   * CIV-1101 Part B: the reference date this run read (the picked week's, or the old picker's), so
   * History's sidecar records the same week the map was built from instead of picking again.
   */
  referenceDate: string;
  /** Monday of the week the new picker read; null on the old picker. */
  serviceWeekStart: string | null;
  /** CIV-6050: the week read is a holiday or break week (RiderWeek.unusual), so History keeps its last ordinary reading. */
  unusualWeek?: 'holiday' | 'break' | null;
  /** CIV-6069, CIV-7694: each day type's lines on a temporary schedule, or out for it, with their last day (temporaryLinesByDay). */
  temporaryLines?: import('./temporaryService.js').TemporaryLines;
  feedVersion: string | null;  // feed_version from feed_info.txt, or null if absent
  shapeAnomalies?: import('../types/gtfs.js').ShapeAnomaly[];
  feedQuality: FeedQuality;
  /** CIV-7339: some stop times have no time once Atlas's own steps have filled in what they can (leavesTimesBlank). */
  blankStopTimes?: boolean;
  /** CIV-1275: lines the feed published as one route per direction, merged here (#1285); History reads their old keys from the artifact. */
  directionSplits?: DirectionSplit[];
  /** CIV-471: route_id -> the weekday periods it runs no trip at all (noTripPeriods.ts). History writers read it; no map artifact carries it. */
  noTripPeriodsByRoute?: NoTripPeriodsByRoute;
}
