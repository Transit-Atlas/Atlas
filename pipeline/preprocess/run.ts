import type { GtfsData } from '../../types/gtfs.js';
import { dropFeedSeconds } from '../parseGtfs.js';
import { type AgencyIdPick, agencyIdPickLabel, filterGtfsByAgencyId, filterGtfsByAgencyName, filterGtfsByExcludedShortNames, filterGtfsToShortNames, filterGtfsByExcludedTripHeadsigns, nameTripsFromStopSigns, filterGtfsByRouteTypes, staleNonRevenueNoticeRoutes } from '../filterGtfs.js';
import { synthesizeMissingDirections, synthesizeTripHeadsigns } from '../synthesize-directions.js';
import { headsignsFromLongName } from '../transforms/long-name-destinations.js';
import { headsignsFromSameStops } from '../transforms/same-stops-headsigns.js';
import { mergeLetterSuffixBranches } from '../transforms/letter-suffix-branches.js';
import { mergeNrtDayNightRoutes, sanitizeNrtFeed } from '../transforms/nrt-day-night.js';
import { synthesizeLondonRouteNames } from '../transforms/london-route-names.js';
import { linkMetrolinkShapes } from '../transforms/metrolink-shapes.js';
import { linkWvuPrtShapes } from '../transforms/wvu-prt-shapes.js';
import { mergeWvuPrtLine } from '../transforms/wvu-prt-line.js';
import { normalizeBrantfordRouteLabels } from '../transforms/brantford-route-labels.js';
import { splitLeadingRouteNumber } from '../transforms/leading-route-number.js';
import { headsignsFromLastStop } from '../transforms/last-stop-destinations.js';
import { unifyHeadsignCase } from '../transforms/headsign-case.js';
import { normalizeStGeorgeLabels } from '../transforms/st-george-labels.js';
import { renameStops, type StopRename } from '../transforms/stop-renames.js';
import { stopIdsFromCodes } from '../transforms/stop-ids-from-codes.js';
import { renameHeadsigns, type HeadsignRename } from '../transforms/headsign-renames.js';
import { renameRoutes, type RouteRename } from '../transforms/route-renames.js';
import { pairDirectionRoutes, type DirectionRoutePairs } from '../transforms/direction-route-pairs.js';
import { fixMountainLineFrequencyWindow } from '../transforms/mountain-line-frequency-fix.js';
import { addSantaFePickUpWeekendFrequency } from '../transforms/santafe-pickup-schedule.js';
import { splitTrips, type TripSplit } from '../transforms/trip-splits.js';
import { joinSplitTrips, type JoinSplitTripWait } from '../transforms/join-split-trips.js';
import { fixSiskiyouRoute5PmTrip } from '../transforms/siskiyou-route5-pm-trip.js';
import { fixStopTimes, type StopTimeFix } from '../transforms/stop-time-fixes.js';
import { renameCalendarServices, type CalendarServiceRename } from '../transforms/calendar-service-renames.js';
import { leaveOutSaturdayEntries, type SaturdayEntriesLeftOut } from '../transforms/saturday-entries-left-out.js';
import { fixStopCoordinates, type StopCoordinateFix } from '../transforms/stop-coordinate-fixes.js';
import { fillPartlyTimedStops, interpolateUntimedStops } from '../transforms/interpolate-untimed-stops.js';
import { dropMnrExpressBusPairs } from '../transforms/mnr-bus-pairs.js';
import { dropSameSlotSubsetTrips } from '../transforms/same-slot-subset-trips.js';
import { relabelCtaSameWayLoops } from '../transforms/cta-loop-directions.js';
import { nameEugeneEmxPatterns } from '../transforms/eugene-emx-patterns.js';
import { mergeEquivalentShapeVariants } from './merge-equivalent-shapes.js';
import { mergeIdenticalShapes } from './merge-identical-shapes.js';
import { splitRoutes, type RouteSplit } from './split-routes.js';
import { separateSameNameRoutes, type SameNameRoute } from './same-name-routes.js';
import { mergeTerminalBays } from './merge-terminal-bays.js';
import { poolSingleTripShapes } from './pool-single-trip-shapes.js';
import type { CorrectionNotice } from '../../shared/correctionNotices.js';

// WVU PRT publishes route geometry separately from the schedule feed.
// Keep this agency-specific transform opt-in rather than changing shared shape handling.
export type GtfsPreprocess = 'nrt-day-night' | 'nrt-cleanup' | 'london-route-names' | 'metrolink-shapes' | 'wvu-prt-shapes' | 'wvu-prt-line' | 'brantford-route-labels' | 'st-george-labels' | 'interpolate-untimed-stops' | 'fill-partly-timed-stops' | 'mountain-line-frequency-fix' | 'santafe-pickup-schedule' | 'mnr-bus-pairs' | 'cta-loop-directions' | 'eugene-emx-patterns' | 'siskiyou-route5-pm-trip';

/**
 * CIV-3747: an agency's preprocess setting is one step or a list of them (Eugene LTD: "eugene-emx-patterns" and
 * "interpolate-untimed-stops"). The steps run in normalizeGtfs's own order, whatever order the list gives.
 */
export type GtfsPreprocessSetting = GtfsPreprocess | GtfsPreprocess[];

/** The preprocess steps a setting names. */
export function preprocessSteps(setting: GtfsPreprocessSetting | undefined): ReadonlySet<GtfsPreprocess> {
  return new Set(setting == null ? [] : Array.isArray(setting) ? setting : [setting]);
}

export interface GtfsTransformOptions {
  /** One agency_id, a list to keep, or `{ exclude: [...] }` (filterGtfs.ts AgencyIdPick, CIV-3712). */
  agencyId?: AgencyIdPick;
  routeTypes?: number[];
  agencyName?: string;
  preprocess?: GtfsPreprocessSetting;
  excludeRouteShortNames?: string[];
  /** CIV-5450: keep only these routes (History's pass over the routes the map excludes). */
  onlyRouteShortNames?: string[];
  /** CIV-1551: take a leading route number out of route_long_name when route_short_name is blank (Manchester NH). */
  routeNumberFromLongName?: boolean;
  /** CIV-2999: a trip headsign that is a street and a direction word ("101 Rainbow Northbound") reads its last stop instead (RTC); CIV-3797: so does a code headsign ("22"). */
  headsignFromLastStop?: boolean;
  /** CIV-5143: a code headsign reads the place in the route's full name, a loop reads none, a stop number leading a headsign goes (Bangor). */
  headsignFromLongName?: boolean;
  /** CIV-7014: route ids whose trips with no headsign take the one the route's trips over the same stops carry (GPTC R4). */
  headsignFromSameStops?: string[];
  /** CIV-6277: route ids left as the feed has them: trips with no direction stay so, and partly timed stops aren't filled (St. Lawrence 71 until CIV-7174, Bangor A until CIV-7051). */
  keepBlankDirections?: string[];
  /** CIV-6327: the agency's own timetable shows each bus once, so trips at another trip's exact stops and times are that bus listed again: on every route, or on the route ids listed (Dutchess, whose Route E really sends three buses at 5:15 AM). */
  sameTimeTrips?: 'repeats' | string[];
  /** CIV-4022: a trip is never named after a last stop closed to riders (a layover or garage: LA Metro, Duluth, Santa Barbara). */
  lastOpenStopNames?: boolean;
  /** CIV-3976: read stops by stop_code, for an agency switching its stop_ids to its codes (WMATA; transforms/stop-ids-from-codes.ts). */
  stopIdsFromCodes?: boolean;
  /** CIV-3021: the agency's hand-checked stop renames (transforms/stop-renames.ts). */
  stopRenames?: StopRename[];
  /** CIV-3544: the agency's hand-checked stop time fixes (transforms/stop-time-fixes.ts). */
  stopTimeFixes?: StopTimeFix[];
  /** CIV-6175: the agency's hand-checked calendar row renames (transforms/calendar-service-renames.ts). */
  calendarServiceRenames?: CalendarServiceRename[];
  /** CIV-5430: the agency's hand-checked entries that don't belong on Saturday (transforms/saturday-entries-left-out.ts). */
  saturdayEntriesLeftOut?: SaturdayEntriesLeftOut[];
  /** CIV-3660: the agency's hand-checked stop position fixes (transforms/stop-coordinate-fixes.ts). */
  stopCoordinateFixes?: StopCoordinateFix[];
  /** CIV-3124: the agency's hand-checked trip headsign renames (transforms/headsign-renames.ts). */
  headsignRenames?: HeadsignRename[];
  /** CIV-2237: the agency's hand-checked route name fixes (transforms/route-renames.ts). */
  routeRenames?: RouteRename[];
  /** CIV-3549: the agency's hand-checked splits of trips listed under one trip_id (transforms/trip-splits.ts). */
  tripSplits?: TripSplit[];
  /** CIV-4682: routes (route_id) whose runs the feed publishes as two trips at a timing point; joined back into one (transforms/join-split-trips.ts). */
  joinSplitTripRoutes?: string[];
  /** CIV-7637: stops where a joined route's bus waits longer mid-trip than the usual limit, with that stop's own limit. */
  joinSplitTripWaits?: JoinSplitTripWait[];
  /** CIV-3788: route_id suffix pairs that are one route's two directions (STL; transforms/direction-route-pairs.ts). */
  directionRoutePairs?: DirectionRoutePairs;
  /** Headsigns to drop beyond the every-agency "not in service" / "out of service" rule (CIV-4946); whole text, any case. */
  excludeTripHeadsigns?: string[];
  /** CIV-4766: the agency's correction notices, only to warn when one names a route nothing is removed from. */
  correctionNotices?: CorrectionNotice[];
  skipLetterSuffixMerge?: boolean;
  mergeEquivalentShapeVariants?: boolean;
  /** Also merge equivalent shape variants on non-light-rail routes (SamTrans 120, #775). */
  mergeEquivalentShapeVariantsAllModes?: boolean;
  /** Merge equivalent shape variants on these route types only (CapMetro buses, CIV-1083). */
  mergeEquivalentShapeVariantsRouteTypes?: string[];
  /** #1287: routes the feed publishes as one that are several lines (Miami-Dade Metrorail Green and Orange). */
  routeSplits?: RouteSplit[];
  /** #1289: names for separate lines that share a short name (MARC Brunswick, Penn and Camden lines). */
  sameNameRoutes?: SameNameRoute[];
  /** Keep shapes whole across long point-to-point steps (rural highways, #776). Read at parse time. */
  keepLongShapeJumps?: boolean;
  /** Leave shapes flagged for clustered jumps unrepaired (Streamline Goldline, #433). Read at parse time. */
  skipClusteredJumpRepair?: boolean;
  /** Draw a headsign whose trips each have their own shape on one shape (RCT 20 southbound, #776). */
  poolSingleTripShapes?: boolean;
  /** Join shape ids with the same points and stops whose trips take turns as one pattern (Fresno 39, #1446). */
  mergeIdenticalShapeIds?: boolean;
  /** Read the feed as of the run date instead of the detected reference date (#774). */
  referenceDateFromRunDate?: boolean;
  /**
   * Read Weekday, Saturday and Sunday each from one typical real date in the two weeks after
   * the run date (feeds with rolling per-day service_ids: LA Metro Rail, Sound Transit). Set per feed by
   * processAgencyFeeds from the agency's `nextServiceDatesFeedUrls`; see serviceDates.ts.
   */
  dayTypesFromNextServiceDates?: boolean;
  /**
   * With dayTypesFromNextServiceDates: leave a weekday line's occasional weekend services out of
   * the Saturday and Sunday read (Sounder game days, CIV-445). From the agency's
   * `nextServiceDatesSkipWeekendEvents`; see serviceDates.ts.
   */
  nextServiceDatesSkipWeekendEvents?: boolean;
}

/**
 * CIV-3544: an agency's hand-checked stop time fixes (transforms/stop-time-fixes.ts), with their log lines. Run once per
 * feed: processGtfs applies them before it leaves out the 0,0 stop times (CIV-4521), so the frequency windows read there and
 * every later step see the same fixed times; normalizeGtfs applies them for its other callers.
 */
export function applyStopTimeFixes(gtfs: GtfsData, fixes: readonly StopTimeFix[] | undefined, onStatus?: (msg: string) => void): GtfsData {
  if (!fixes?.length) return gtfs;
  const result = fixStopTimes(gtfs, fixes);
  onStatus?.(`Stop time fixes: ${result.fixed} of ${fixes.length} applied (CIV-3544)`);
  if (result.stale.length) onStatus?.(`Stop time fixes: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(f => `${f.tripId} seq ${f.stopSequence}`).join(', ')}`);
  return result.gtfs;
}

/** Parse → filter → merge branches → agency preprocess → synthesize trip metadata. */
export function normalizeGtfs(
  gtfs: GtfsData,
  options: GtfsTransformOptions | undefined,
  onStatus?: (msg: string) => void,
): GtfsData {
  if (options?.calendarServiceRenames?.length) {
    // CIV-6175: first, so every step that reads which days a trip runs sees the renamed calendar row.
    const result = renameCalendarServices(gtfs, options.calendarServiceRenames);
    gtfs = result.gtfs;
    onStatus?.(`Calendar renames: ${result.renamed} of ${options.calendarServiceRenames.length} applied (CIV-6175)`);
    if (result.stale.length) onStatus?.(`Calendar renames: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(r => `${r.from} -> ${r.to}`).join(', ')}`);
  }
  if (options?.saturdayEntriesLeftOut?.length) {
    // CIV-5430: with the renames, before anything reads which days a trip runs.
    const result = leaveOutSaturdayEntries(gtfs, options.saturdayEntriesLeftOut);
    gtfs = result.gtfs;
    onStatus?.(`Saturday entries left out: ${result.trips.length} trips (CIV-5430)`);
    if (result.stale.length) onStatus?.(`Saturday entries left out: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(e => `${e.route} ${e.service}`).join(', ')}`);
  }
  if (options?.tripSplits?.length) {
    // CIV-3549: first of all, so every later step (and every map keyed by trip_id) sees one trip per trip_id.
    const result = splitTrips(gtfs, options.tripSplits);
    gtfs = result.gtfs;
    onStatus?.(`Trip splits: ${result.split} of ${options.tripSplits.length} applied (CIV-3549)`);
    if (result.stale.length) onStatus?.(`Trip splits: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(t => t.tripId).join(', ')}`);
  }
  if (options?.joinSplitTripRoutes?.length) {
    const result = joinSplitTrips(gtfs, new Set(options.joinSplitTripRoutes), options.joinSplitTripWaits);
    gtfs = result.gtfs;
    onStatus?.(`Split trips joined: ${result.joined} second halves folded into the trip before them (${Object.entries(result.byRoute).map(([r, n]) => `${r}: ${n}`).join(', ') || 'none'}) (CIV-4682)`);
    const stale = options.joinSplitTripRoutes.filter(r => !result.byRoute[r]);
    if (stale.length) onStatus?.(`Split trips joined: no split trips on ${stale.join(', ')}; the entry can go (CIV-4682)`);
    const left = Object.entries(result.leftAtStop);
    if (left.length) onStatus?.(`WARNING: split trips left apart at a stop with its own wait limit (${left.map(([r, n]) => `${r}: ${n}`).join(', ')}); check joinSplitTripWaits against the new schedule (CIV-7637)`);
  }
  if (options?.stopIdsFromCodes) {
    // CIV-3976: before every step keyed by stop_id, so the agency's per-stop settings and all output use the code.
    const result = stopIdsFromCodes(gtfs);
    gtfs = result.gtfs;
    onStatus?.(`Stop ids from codes: ${result.rekeyed} stops keyed on stop_code, ${result.kept} kept their feed id (CIV-3976)`);
  }
  if (options?.stopRenames?.length) {
    // CIV-3021: first, so every step after it (last-stop headsigns, bay merges, stop lists) reads the checked name.
    const result = renameStops(gtfs, options.stopRenames);
    gtfs = result.gtfs;
    onStatus?.(`Stop renames: ${result.renamed} of ${options.stopRenames.length} applied (CIV-3021)`);
    if (result.stale.length) onStatus?.(`Stop renames: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(r => r.stopId).join(', ')}`);
  }
  // CIV-3544: before anything reads stop times, so every step (departures, trip times, spans) reads the fixed time.
  // processGtfs applies them itself, earlier (CIV-4521), and passes none here.
  gtfs = applyStopTimeFixes(gtfs, options?.stopTimeFixes, onStatus);
  if (options?.stopCoordinateFixes?.length) {
    // CIV-3660: before anything reads stop positions (bay merges, shapes, distances), so every step reads the fixed place.
    const result = fixStopCoordinates(gtfs, options.stopCoordinateFixes);
    gtfs = result.gtfs;
    onStatus?.(`Stop position fixes: ${result.fixed} of ${options.stopCoordinateFixes.length} applied (CIV-3660)`);
    if (result.stale.length) onStatus?.(`Stop position fixes: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(f => f.stopId).join(', ')}`);
  }
  if (options?.headsignRenames?.length) {
    // CIV-3124: before anything groups or fills trips by headsign, so every step reads the checked name.
    const result = renameHeadsigns(gtfs, options.headsignRenames);
    gtfs = result.gtfs;
    onStatus?.(`Headsign renames: ${options.headsignRenames.length - result.stale.length} of ${options.headsignRenames.length} applied to ${result.renamed} trip(s) (CIV-3124)`);
    if (result.stale.length) onStatus?.(`Headsign renames: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(r => `${r.routeId} "${r.from}"`).join(', ')}`);
  }
  if (options?.agencyName) {
    gtfs = filterGtfsByAgencyName(gtfs, options.agencyName);
    onStatus?.(`Agency filter: ${options.agencyName}`);
  }
  if (options?.routeTypes?.length) {
    gtfs = filterGtfsByRouteTypes(gtfs, options.routeTypes);
  }
  if (options?.agencyId) {
    gtfs = filterGtfsByAgencyId(gtfs, options.agencyId);
    onStatus?.(`Agency filter: ${agencyIdPickLabel(options.agencyId)}`);
  }
  if (options?.routeRenames?.length) {
    // CIV-2237: after the agency filters, before anything reads, excludes or groups routes by short name.
    const result = renameRoutes(gtfs, options.routeRenames);
    gtfs = result.gtfs;
    onStatus?.(`Route renames: ${result.renamed} of ${options.routeRenames.length} applied, ${result.merged} folded into a route with the same names (CIV-2237)`);
    if (result.stale.length) onStatus?.(`Route renames: ${result.stale.length} no longer match the feed, left as published: ${result.stale.map(r => r.routeId).join(', ')}`);
  }
  if (options?.directionRoutePairs?.suffixes.length) {
    // CIV-3788: after the agency filters and renames, before anything groups routes or reads directions.
    const result = pairDirectionRoutes(gtfs, options.directionRoutePairs);
    gtfs = result.gtfs;
    onStatus?.(`Direction route pairs: ${result.paired} routes joined from two route_ids (CIV-3788)`);
    if (result.unpaired.length) onStatus?.(`Direction route pairs: ${result.unpaired.length} route_ids with no partner, left as published: ${result.unpaired.join(', ')}`);
  }
  if (options?.routeNumberFromLongName) {
    // Before the short-name exclusions, so a config can exclude a route by the number it now has.
    const result = splitLeadingRouteNumber(gtfs);
    gtfs = result.gtfs;
    onStatus?.(`Route numbers: ${result.split} taken from the start of the long name (CIV-1551)`);
  }
  if (options?.excludeRouteShortNames?.length) {
    gtfs = filterGtfsByExcludedShortNames(gtfs, options.excludeRouteShortNames);
  }
  if (options?.onlyRouteShortNames?.length) gtfs = filterGtfsToShortNames(gtfs, options.onlyRouteShortNames);
  {
    // CIV-6742: before the "not in service" rule and its notice check, so both see only trips that carry nobody.
    const signed = nameTripsFromStopSigns(gtfs);
    gtfs = signed.gtfs;
    if (signed.named) onStatus?.(`Stop signs: ${signed.named} trip(s) headed "not in service" kept, named from their stops`);
  }
  // CIV-4766: warn (no change) when a "Not in Service" correction notice names a route that loses no trip here.
  const staleNoticeRoutes = staleNonRevenueNoticeRoutes(gtfs, options?.excludeTripHeadsigns, options?.correctionNotices);
  if (staleNoticeRoutes.length) onStatus?.(`Correction notice check: the "Not in Service" notice names ${staleNoticeRoutes.join(', ')}, but no trip there is removed, so its card would say trips were removed when none were (CIV-4766)`);
  {
    // CIV-4946: every agency loses trips whose headsign says "not in service" or "out of service", plus its own excludeTripHeadsigns.
    const before = gtfs.trips?.length ?? 0;
    gtfs = filterGtfsByExcludedTripHeadsigns(gtfs, options?.excludeTripHeadsigns);
    const removed = before - (gtfs.trips?.length ?? 0);
    if (removed > 0) onStatus?.(`Headsign filter: removed ${removed} non-passenger trip(s)`);
  }
  if (options?.routeSplits?.length) {
    const split = splitRoutes(gtfs, options.routeSplits);
    gtfs = split.gtfs;
    onStatus?.(`Route split: ${Object.entries(split.trips).map(([id, n]) => `${id} ${n} trips`).join(', ')}`);
  }
  {
    // #1289: separate lines sharing one short name get their own (see same-name-routes.ts).
    const sameName = separateSameNameRoutes(gtfs, options?.sameNameRoutes);
    gtfs = sameName.gtfs;
    for (const s of sameName.splits) onStatus?.(`Same-name lines: "${s.shortName}" -> ${s.routes.map(r => `"${r.newShortName}"`).join(', ')}`);
  }
  const steps = preprocessSteps(options?.preprocess);
  if (!options?.skipLetterSuffixMerge) {
    const { gtfs: merged, result } = mergeLetterSuffixBranches(gtfs);
    gtfs = merged;
    if (result.mergedPairs.length > 0) {
      onStatus?.(
        `Letter-suffix branch merge: ${result.mergedPairs.length} pairs, ${result.tripsReassigned} trips reassigned`,
      );
    }
  }
  if (steps.has('nrt-day-night')) {
    const { gtfs: merged, result } = mergeNrtDayNightRoutes(gtfs);
    gtfs = merged;
    onStatus?.(
      `NRT day/night merge: ${result.mergedPairs.length} pairs, ${result.tripsReassigned} trips reassigned` +
        (result.shortTurnTripsDropped ? `, ${result.shortTurnTripsDropped} short-turn artifacts removed` : '') +
        (result.orphanEveRoutes.length ? `, ${result.orphanEveRoutes.length} unmatched 4xx` : '') +
        (result.shapeWarnings.length ? `, ${result.shapeWarnings.length} shape warnings` : ''),
    );
    for (const warning of result.shapeWarnings) {
      onStatus?.(`NRT shape audit: ${warning}`);
    }
  }
  if (steps.has('nrt-cleanup')) {
    const { gtfs: cleaned, result } = sanitizeNrtFeed(gtfs);
    gtfs = cleaned;
    onStatus?.(
      `NRT cleanup: ${result.shortTurnTripsDropped} malformed short-turn artifacts removed; day/night route numbers preserved`,
    );
  }
  if (steps.has('london-route-names')) {
    gtfs = synthesizeLondonRouteNames(gtfs);
    onStatus?.('Synthesized descriptive route long names from trip headsigns');
  }
  if (steps.has('metrolink-shapes')) {
    const before = gtfs.trips?.filter(trip => trip.shape_id).length ?? 0;
    gtfs = linkMetrolinkShapes(gtfs);
    const after = gtfs.trips?.filter(trip => trip.shape_id).length ?? 0;
    onStatus?.(`Metrolink shape linkage: ${after - before} trips linked`);
  }
  if (steps.has('wvu-prt-shapes')) {
    const before = gtfs.trips?.filter(trip => trip.shape_id).length ?? 0;
    gtfs = linkWvuPrtShapes(gtfs);
    const after = gtfs.trips?.filter(trip => trip.shape_id).length ?? 0;
    onStatus?.(`WVU PRT shape linkage: ${after - before} trips linked`);
  }
  if (steps.has('wvu-prt-line')) {
    const result = mergeWvuPrtLine(gtfs);
    gtfs = result.gtfs;
    onStatus?.(result.merged
      ? `WVU PRT: ${result.gtfs.trips.length} end-to-end trips folded into one line through five stations (#1119)`
      : `WVU PRT: feed left as published (${result.reason})`);
  }
  if (steps.has('brantford-route-labels')) {
    gtfs = normalizeBrantfordRouteLabels(gtfs);
    onStatus?.('Brantford route labels: removed feed-supplied leading separators');
  }
  if (steps.has('st-george-labels')) {
    const result = normalizeStGeorgeLabels(gtfs);
    gtfs = result.gtfs;
    const mapped = Object.entries(result.mappedStops).map(([from, to]) => `${from}->${to}`).join(', ');
    onStatus?.(`St. George labels: ${result.renamedRoutes} route names, ${result.renamedStops} stop names, "Transfer Announcement" stops ${mapped || 'none'} (CIV-1334)`);
    if (result.unmappedStops.length) onStatus?.(`St. George labels: no terminal near "Transfer Announcement" stop(s) ${result.unmappedStops.join(', ')}; left as published`);
  }
  if (steps.has('mountain-line-frequency-fix')) {
    const result = fixMountainLineFrequencyWindow(gtfs);
    gtfs = result.gtfs;
    if (result.fixed) onStatus?.('Mountain Line RT 46: afternoon frequency window starts at 14:15 like its trip (#727)');
  }
  if (steps.has('siskiyou-route5-pm-trip')) {
    const result = fixSiskiyouRoute5PmTrip(gtfs);
    gtfs = result.gtfs;
    if (result.fixed) onStatus?.('Siskiyou Route 5: the 02:42 trip moved to 14:42, as the agency timetable runs it (CIV-3279)');
  }
  if (steps.has('santafe-pickup-schedule')) {
    const result = addSantaFePickUpWeekendFrequency(gtfs);
    gtfs = result.gtfs;
    if (result.added > 0) onStatus?.(`Santa Fe Pick-Up: added ${result.added} Saturday-Sunday trips for its published every-15 daytime service (#1076)`);
  }
  if (steps.has('mnr-bus-pairs')) {
    const result = dropMnrExpressBusPairs(gtfs);
    gtfs = result.gtfs;
    onStatus?.(`MNR buses: ${result.dropped} express trips left out beside the local that leaves with them (CIV-1086)`);
  }
  if (steps.has('cta-loop-directions')) {
    const result = relabelCtaSameWayLoops(gtfs);
    gtfs = result.gtfs;
    const moved = Object.entries(result.relabelled);
    if (moved.length) onStatus?.(`CTA loops: ${moved.map(([r, n]) => `${r} ${n}`).join(', ')} trip(s) marked the other direction run the same way round as that direction's loops (#1525)`);
  }
  if (steps.has('eugene-emx-patterns')) {
    const result = nameEugeneEmxPatterns(gtfs);
    gtfs = result.gtfs;
    const named = Object.entries(result.renamed);
    onStatus?.(named.length
      ? `EmX: two patterns of one headsign that end at different stops each have their own, ${named.map(([h, n]) => `"${h}" (${n} trips)`).join(', ')} (CIV-2012)`
      : `EmX: feed left as published (${result.reason})`);
  }
  if (steps.has('interpolate-untimed-stops')) {
    const result = interpolateUntimedStops(gtfs);
    gtfs = result.gtfs;
    onStatus?.(`Untimed stops: interpolated ${result.filled} stop times between timepoints`);
  }
  if (steps.has('fill-partly-timed-stops')) {
    const result = fillPartlyTimedStops(gtfs, options?.keepBlankDirections);
    gtfs = result.gtfs;
    onStatus?.(`Partly timed stops: filled ${result.filled} stop times at stops the feed times on other trips of the same path`);
  }
  if (options?.headsignFromLastStop) {
    // CIV-2999: before the bay merge and the headsign fill, which group trips by the names set here.
    const result = headsignsFromLastStop(gtfs);
    gtfs = result.gtfs;
    if (result.renamed > 0) onStatus?.(`Destinations: ${result.renamed} trip(s) whose headsign is a street and direction word, or a code, read their last stop (CIV-2999, CIV-3797)`);
    if (result.keptCode > 0) onStatus?.(`Destinations: ${result.keptCode} trip(s) with a code headsign kept it: their last stop is a code too, missing, or another row's name in that direction (CIV-3797)`);
  }
  {
    // CIV-3799 (#2102): after the renames, before anything groups trips by headsign, so "GYPSUM" and "Gypsum" are one pattern.
    const result = unifyHeadsignCase(gtfs);
    gtfs = result.gtfs;
    if (result.renamed > 0) onStatus?.(`Headsign case: ${result.renamed} trip(s) in ${result.groups} route-direction(s) take their headsign's commoner spelling (CIV-3799)`);
  }
  // Before the headsigns are filled from last stops, so both bays of one terminal share one.
  const bays = mergeTerminalBays(gtfs);
  gtfs = bays.gtfs;
  if (bays.mergedTrips > 0) onStatus?.(`Terminal bays: ${bays.mergedTrips} trips of ${bays.mergedPatterns} pattern(s) end at the other bay of their terminal (#754)`);
  // CIV-4022: agency-level, before the headsigns are filled from last stops; read again in phase 1 and shape selection.
  if (options?.lastOpenStopNames) gtfs = { ...gtfs, skipClosedLastStops: true };
  if (options?.sameTimeTrips) gtfs = { ...gtfs, sameTimeTrips: options.sameTimeTrips };
  if (options?.keepBlankDirections?.length) gtfs = { ...gtfs, keepBlankDirections: options.keepBlankDirections };
  if (options?.headsignFromSameStops?.length) {
    const result = headsignsFromSameStops(gtfs, options.headsignFromSameStops);
    gtfs = result.gtfs;
    if (result.renamed > 0) onStatus?.(`Destinations: ${result.renamed} trip(s) with no headsign take the one the same stops carry (CIV-7014)`);
  }
  gtfs = synthesizeTripHeadsigns(gtfs);
  if (options?.headsignFromLongName) {
    // CIV-5143: after the last-stop fill, which is where Bangor's code names ("A - 300") come from.
    const result = headsignsFromLongName(gtfs);
    gtfs = result.gtfs;
    if (result.renamed + result.loops + result.numbersDropped > 0) onStatus?.(`Destinations: ${result.renamed} trip(s) with a code headsign read the place in the route's full name, ${result.loops} loop trip(s) read no destination, ${result.numbersDropped} drop a leading stop number (CIV-5143)`);
  }
  {
    // CIV-3799: again once the empty headsigns are filled from last stops: Dayton 1's unnamed trips read "DREXEL" beside the
    // feed's "Drexel", PVTA's "the X" beside "The X". Before the paired-departure check, which groups trips by name.
    const result = unifyHeadsignCase(gtfs);
    gtfs = result.gtfs;
    if (result.renamed > 0) onStatus?.(`Headsign case: ${result.renamed} filled headsign(s) in ${result.groups} route-direction(s) take the commoner spelling (CIV-3799)`);
  }
  {
    // CIV-1098: after the headsigns are filled, so a short turn leaving with a full-length
    // trip is another name and stays (see same-slot-subset-trips.ts).
    const pairs = dropSameSlotSubsetTrips(gtfs);
    gtfs = pairs.gtfs;
    if (pairs.dropped > 0) onStatus?.(`Paired departures: ${pairs.dropped} trip(s) left out that leave with a trip of the same name serving all their stops (${[...pairs.routes].join(', ')}) (CIV-1098)`);
  }
  if (options?.mergeEquivalentShapeVariants || options?.mergeEquivalentShapeVariantsAllModes || options?.mergeEquivalentShapeVariantsRouteTypes) {
    const merged = mergeEquivalentShapeVariants(gtfs, {
      allModes: options.mergeEquivalentShapeVariantsAllModes === true,
      ...(options.mergeEquivalentShapeVariantsRouteTypes ? { routeTypes: options.mergeEquivalentShapeVariantsRouteTypes } : {}),
    });
    gtfs = merged.gtfs;
    if (merged.mergedTrips > 0) {
      onStatus?.(
        `Equivalent shape variants: merged ${merged.mergedTrips} platform trips across ${merged.mergedGroups} shape groups`,
      );
    }
  }
  if (options?.poolSingleTripShapes) {
    const pooled = poolSingleTripShapes(gtfs);
    gtfs = pooled.gtfs;
    if (pooled.pooledTrips > 0) {
      onStatus?.(`Single-trip shapes: drew ${pooled.pooledTrips} trips on one shape across ${pooled.pooledGroups} headsign groups`);
    }
  }
  gtfs = synthesizeMissingDirections(gtfs);
  // #1446, opt-in: one line written under two shape ids (the same points and stops, trips taking
  // turns) is one pattern. Last, so the merges above and the direction fill read the feed's own ids.
  // Not global: across 124 feeds it also regrouped NJ Transit bus patterns in ways not yet checked.
  if (options?.mergeIdenticalShapeIds) {
    const identical = mergeIdenticalShapes(gtfs);
    gtfs = identical.gtfs;
    if (identical.mergedTrips > 0) {
      onStatus?.(`Identical shapes: ${identical.mergedTrips} trips of ${identical.mergedGroups} pattern(s) written under a second shape id for the same line (#1446)`);
    }
  }
  // #1824 (CIV-2959): a preprocess can write times with seconds (interpolate-untimed-stops: Amarillo); every route but an
  // agency's secondsRoutes reads them in whole minutes, as t2m always did.
  dropFeedSeconds(gtfs, (options as { secondsRoutes?: string[] } | undefined)?.secondsRoutes);
  return gtfs;
}
