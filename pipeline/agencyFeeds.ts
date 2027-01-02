import { assertPublishFlagsSet } from './publishFlags.js';
import { feedZipProblem } from './feedZipCheck.js';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { storedJson } from './storedJson.js';
import { zipContentKey } from './feedPeek.js';
import { earliestResumeDate } from './resumeRerun.js';
import type { BranchEndOverride } from './branchEnds.js';
import type { BranchReadCorrection } from './branchReadCorrections.js';
import type { EndTailRow } from './endTailRows.js';
import type { QuietTailRow } from './quietTails.js';
import type { BareEndTimeRow } from './bareEndTimes.js';
import type { FirstStopPeriodRow } from './firstStopPeriods.js';
import type { ConvergingOriginRow } from './convergingOrigins.js';
import type { MainStretchByVisits } from './mainStretchByVisits.js';
import type { EndSectionRow } from './endSectionRows.js';
/**
 * One place to turn an agency's GTFS inputs into published route artifacts.
 *
 * Some agencies publish rail in a separate GTFS zip (`supplementalFeedUrls` in
 * index.json: NFTA Metro Rail, LA Metro Rail, WMATA Metrorail, SEPTA Regional
 * Rail). Every path that writes an agency's artifacts — process, refresh,
 * reprocess-derived-artifacts, restore-active-feeds — must go through
 * processAgencyFeeds so those routes are never silently dropped and the route
 * artifact always carries the schema version the PMTiles build requires
 * (#106, #121, #204).
 *
 * Callers own downloading, skip/stale decisions, and where the output goes.
 */
import { addIds, gtfsIdSets, idCollisions } from './supplementalIds.js';
import { mergeTimetables, type Timetable } from '../shared/timetable.js';
import { processGtfsBuffer, type ProcessOptions, type ProcessResult } from './process-core.js';
import type { GtfsTransformOptions } from './preprocess/run.js';
import { ROUTE_ARTIFACT_SCHEMA_VERSION } from '../shared/artifactSchema.js';
import { extractAgencySections } from '../shared/agencySections.js';
import { extractStopEdges } from '../shared/stopEdges.js';
import { agencyStretches, type RouteLineFeature } from './combinedStretches.js';
import { applyOnDemandRoutes } from './onDemandRoutes.js';
import type { EndedRoute } from './seasonalPause.js';
import { addLineService, type LineService } from './ordinaryService.js';
import type { TemporaryWeekend } from '../shared/feedAvailability.js';
import { agencyTemporaryService, agencyTemporaryWeekend, type TemporaryLines } from './temporaryService.js';
import type { StoppedRoute } from './stoppedRoutes.js';
import { lineKeyOf } from './dropGuard.js';
import type { StackedTimetables } from './stackedTimetables.js';
import { MAP_WEEK } from './serviceDays.js';
import { stampDirectionReadings } from './directionReadingStamp.js';
import { keepUsedUneven } from './unevenUsed.js';
import { keepSharedStopWords } from './splitPathWords.js';
import { stampSignDirections } from './signDirections.js';
import { stampTimetableFile } from '../shared/listsKeptAsMain.js';
import type { FullRouteShapeRow } from './fullRouteShapes.js';

/** CIV-4858: the preprocess options come from GtfsTransformOptions (preprocess/run.ts), typed and documented there once. */
export interface AgencyFeedConfig extends Omit<GtfsTransformOptions, 'dayTypesFromNextServiceDates'> {
  slug: string;
  /** The agency's province, state or region: its public holidays are left out of the weekday (CIV-6050). */
  region?: string | null;
  /** #1119: routes (short names) that run on demand; nothing measured from their placeholder timetable is published. */
  onDemandRoutes?: string[];
  /** CIV-1006: force a route's booking-required status by short name (see bookedRoutes.ts). */
  bookingRequiredRoutes?: Record<string, boolean>;
  /** CIV-3885: per route short name, the card's direction labels and destinations (read when the card's headline is stamped). */
  directionLabels?: Record<string, Record<string, string>>;
  directionHeadsigns?: Record<string, Record<string, string>>;
  /** #1824: routes (short names) whose timetable runs to the second; their times keep seconds. */
  secondsRoutes?: string[];
  /** #1719: hand-checked branch ends where a row's stop list stops short of its trips' real end (pipeline/branchEnds.ts). */
  branchEnds?: BranchEndOverride[];
  timezoneOverride?: string;
  /** #1292: the main stretch's reference stop for a route and direction (NYC J, skip-stop). */
  refStopOverrides?: Array<{ routeShortName: string; directionId: number; stopId: string }>;
  /** #1514: route-periods whose slower branch is read by branch pooling (pipeline/branchReadCorrections.ts). */
  branchReadCorrections?: BranchReadCorrection[];
  /** CIV-3804: route-direction-days whose rows stand for the tail they end on (pipeline/endTailRows.ts). */
  endTailRows?: EndTailRow[];
  /** CIV-4083: side stretches that never count for their route's figure (pipeline/quietTails.ts). */
  quietTails?: QuietTailRow[];
  /** CIV-4465: routes whose named parts of the day count buses by first-stop departure (pipeline/firstStopPeriods.ts). */
  firstStopPeriods?: FirstStopPeriodRow[];
  /** CIV-7590: stop card lines that keep a bare wait because a later bus is in no row (pipeline/bareEndTimes.ts). */
  bareEndTimes?: BareEndTimeRow[];
  /** CIV-3777 (Brampton only): the routes (by short name) whose directions with a no-number main stretch still give each branch its own card line from its branch pieces (#2086). */
  branchLinesUnderNoNumberTrunk?: string[];
  /** CIV-6260 (Ryan, 2026-12-16, picked 2): the Shared stretch line and the hour chart's key name the branches they count ("Shared stretch of 504 and 504C"). On everywhere; false turns it off for one agency, with a reason. */
  sharedLineNamesBranches?: boolean;
  /** CIV-7708: route cards name this agency's directions as its buses are signed (shared/signDirection.ts). */
  directionsFromSigns?: boolean;
  /** CIV-3928 (NJ Transit only): an irregular row's pooled stop values count only its own destination, so the stop card shows them. */
  stopValuesOwnDestination?: boolean;
  /** #2195: dedupe gives an unrated tie to the pattern whose row shows more trips (pipeline/featureDedupe.ts). */
  unratedTieMoreTrips?: boolean;
  unratedPatternStopRoutes?: string[];
  /** CIV-3808: route directions whose converging origins are judged without the stop-share floor (pipeline/convergingOrigins.ts). */
  convergingOriginRows?: ConvergingOriginRow[];
  /** CIV-4854: hand-checked full-route shapes under the short-turn cut-off (pipeline/fullRouteShapes.ts). */
  fullRouteShapes?: FullRouteShapeRow[];
  /** CIV-3964: route directions whose origin rows each read their own trips in every period (pipeline/convergingOrigins.ts). */
  originOwnTripRows?: ConvergingOriginRow[];
  /** CIV-3812: route-directions whose main stretch is the regular pattern with the most stop visits (pipeline/mainStretchByVisits.ts). */
  mainStretchByVisits?: MainStretchByVisits[];
  /** CIV-3802: route-direction-days whose rows each stand for the section their pattern ends on (pipeline/endSectionRows.ts). */
  endSectionRows?: EndSectionRow[];
  /** CIV-4194: see ProcessOptions.borrowedShapesArchive. */
  borrowedShapesArchive?: string;
  /** CIV-1485: History only. A route with no long name keeps the feed's route_desc for the reused-number test. */
  historyNameFromDesc?: boolean;
  /** CIV-5450: keep only these routes (set by historyOnlyExcludedConfig for History's own pass; never in a config file). */
  onlyRouteShortNames?: string[];
  /** Ignore block trips (only first and last stop timed) when counting departures (Clemson, #1040). */
  skipBlockTripHeadways?: boolean;
  /** CIV-5563: read the anchor week when the picked week would leave out routes that run in it (WSF lists its central routes only ~2 weeks ahead). */
  anchorWeekWhenRoutesDrop?: boolean;
  fare?: number;
  supplementalFeedUrls?: string[];
  /** Per supplemental feed URL, a prefix for its route, trip and shape ids where they collide with the main feed's (see supplementalIds.ts). */
  supplementalIdPrefixes?: Record<string, string>;
  /** The main feed's configured URL; matched against nextServiceDatesFeedUrls. */
  feedUrl?: string | null;
  /**
   * Feeds (by URL: the main feedUrl or one of supplementalFeedUrls) that give each day or few
   * days its own short service_id. Each day type is read from one typical real date in the two
   * weeks after the run date instead of one reference date (LA Metro Rail supplemental, #1019;
   * Sound Transit main feed, #1035; see serviceDates.ts). Feeds not listed keep the default
   * calendar logic.
   */
  nextServiceDatesFeedUrls?: string[];
  /**
   * For the feeds in nextServiceDatesFeedUrls: leave a weekday line's occasional weekend services
   * out of the Saturday and Sunday read (Sound Transit's Sounder game-day trains, CIV-445).
   */
}

/** CIV-5022: the processing options every agency list repeats (refresh, reprocess, restore), typed once from AgencyFeedConfig. */
export type AgencyProcessingOptions = Pick<AgencyFeedConfig,
  | 'agencyId' | 'routeTypes' | 'preprocess' | 'excludeRouteShortNames' | 'excludeTripHeadsigns' | 'supplementalFeedUrls' | 'fare'
  | 'skipLetterSuffixMerge' | 'mergeEquivalentShapeVariants' | 'mergeEquivalentShapeVariantsAllModes' | 'mergeEquivalentShapeVariantsRouteTypes'
  | 'keepLongShapeJumps' | 'skipClusteredJumpRepair' | 'poolSingleTripShapes' | 'mergeIdenticalShapeIds'
  | 'referenceDateFromRunDate' | 'skipBlockTripHeadways' | 'anchorWeekWhenRoutesDrop' | 'nextServiceDatesFeedUrls' | 'nextServiceDatesSkipWeekendEvents' | 'region'>;

export interface AgencyProcessOverrides {
  /** Resolved fare (e.g. from fare-overrides.json); falls back to the agency's legacy `fare`. */
  manualBaseFare?: number;
  force?: boolean;
  /** Read the feed at this reference date (YYYYMMDD) instead of picking one (tests, one-off tools). */
  referenceDate?: string;
  /**
   * CIV-3176: the main feed's service days as the map read them (processGtfsBuffer's onServiceDays), for Studio's
   * buses-needed file built in the same pass. The main feed only: supplemental feeds never call it.
   */
  onServiceDays?: ProcessOptions['onServiceDays'];
  /** Keep the old reference-date picker (the new one, stage 4, reads the week from the anchor). */
  legacyReferenceDate?: boolean;
  /** The new picker's anchor (YYYYMMDD); serviceAnchor() of the run date when unset. History backfills pass the archived zip's own (CIV-1101 Part B). */
  serviceAnchor?: string;
  /** CIV-6050: read the voted, usual week, not the one running on the anchor: History, which compares years. */
  usualWeek?: boolean;
  /** When Atlas first obtained the main feed's file (YYYYMMDD), for the listing-end safeguard. */
  fileDate?: string | null;
}

export interface SupplementalFeed {
  url: string;
  buf: Buffer;
}

export interface AgencyFeedResult extends ProcessResult {
  /** CIV-5221: the earliest date a line paused in the read week runs again (earliestResumeDate of the merged resumingRoutes), or null. */
  resumeDate?: string | null;
  /** CIV-6069: most of the agency's usual weekday lines are on a temporary schedule this week, and its last day where they share one; null when not. */
  temporaryService?: { until: string } | null;
  /** CIV-7694: the same for its Saturday and Sunday, each with its last day (agencyTemporaryWeekend); null when neither is. */
  temporaryWeekend?: TemporaryWeekend | null;
  /** Feature count contributed by each supplemental feed, in input order, and the reference date it was read at. */
  supplementalFeatureCounts: Array<{ url: string; featureCount: number; referenceDate: string; serviceWeekStart: string | null }>;
  /**
   * Which feed each entry of the merged `geojson.features` came from, in order: the main feed
   * first (url null), then each supplemental. Counts are the merged array's own slice sizes.
   */
  featureSources: Array<{ url: string | null; count: number }>;
  /** CIV-321: the beta section colours' fields, moved off the route features (`{slug}-sections.json`). */
  sectionsJson: string;
  /** CIV-4437: each row's per-stop first / last / count, moved off the route features (`{slug}-stop-edges.json`). */
  stopEdgesJson: string;
  /** CIV-1092: the "Combine shared stretches" lines of every day type, built from the merged timetable and route lines (`{slug}-stretches.json`). */
  stretchesJson: string;
}

/**
 * CIV-5468: a key of everything the agency's config tells processing (agencyProcessOptions), so the refresh reprocesses an
 * unchanged feed when the settings change. Keys are sorted, so the same settings give the same key.
 * CIV-6050: the running week and its region's holidays are left out: they change only which week is read, which the service-week
 * key carries, so an agency whose week reads the same isn't processed again for them.
 */
export function processConfigKey(agency: AgencyFeedConfig): string {
  const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, sorted((v as Record<string, unknown>)[k])]).filter(([, x]) => x !== undefined))
    : v);
  const { runningWeek: _week, region: _region, ...settings } = agencyProcessOptions(agency);
  return createHash('sha256').update(JSON.stringify(sorted(settings))).digest('hex').slice(0, 16);
}

/**
 * CIV-5516 (b): the commit (and workflow run, in the cloud) an agency file was built from, so "which code built this
 * agency" is read from the file, not from run logs. Empty when neither is known (a test).
 * CIV-5570: and the feed it was built from: the main zip's content key (what refresh records as lastFeedContentKey) and
 * each supplemental zip's, so two releases' files say whether the feed changed between them. Absent when the key can't be read.
 */
export interface BuiltFeed { feed?: string; supplementalFeeds?: string[] }
export function buildStamp(env: Record<string, string | undefined> = process.env, head: () => string | null = gitHead, feeds: BuiltFeed = {}): { builtFrom?: { commit: string; runId?: string } & BuiltFeed } {
  const commit = env.GITHUB_SHA || head();
  return commit ? { builtFrom: { commit, ...(env.GITHUB_RUN_ID ? { runId: env.GITHUB_RUN_ID } : {}), ...(feeds.feed ? { feed: feeds.feed } : {}), ...(feeds.supplementalFeeds?.length ? { supplementalFeeds: feeds.supplementalFeeds } : {}) } } : {};
}
/** CIV-5570: the content keys of the zips an agency was built from. */
export function builtFeedOf(primaryBuf: Buffer, supplementalBufs: readonly Buffer[]): BuiltFeed {
  const supplemental = supplementalBufs.map(buf => zipContentKey(buf)).filter((key): key is string => !!key);
  return { ...(zipContentKey(primaryBuf) ? { feed: zipContentKey(primaryBuf)! } : {}), ...(supplemental.length > 0 && supplemental.length === supplementalBufs.length ? { supplementalFeeds: supplemental } : {}) };
}
function gitHead(): string | null {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
}

/** The single ProcessOptions builder, so the main feed and every supplemental get identical options. */
export function agencyProcessOptions(agency: AgencyFeedConfig, overrides: AgencyProcessOverrides = {}): ProcessOptions {
  return {
    slug: agency.slug,
    agencyId: agency.agencyId,
    agencyName: agency.agencyName,
    routeTypes: agency.routeTypes,
    preprocess: agency.preprocess,
    excludeRouteShortNames: agency.excludeRouteShortNames,
    ...(agency.onlyRouteShortNames?.length ? { onlyRouteShortNames: agency.onlyRouteShortNames } : {}),
    routeNumberFromLongName: agency.routeNumberFromLongName,
    headsignFromLastStop: agency.headsignFromLastStop,
    headsignFromLongName: agency.headsignFromLongName,
    headsignFromSameStops: agency.headsignFromSameStops,
    keepBlankDirections: agency.keepBlankDirections,
    sameTimeTrips: agency.sameTimeTrips,
    lastOpenStopNames: agency.lastOpenStopNames,
    stopIdsFromCodes: agency.stopIdsFromCodes,
    stopRenames: agency.stopRenames,
    stopTimeFixes: agency.stopTimeFixes,
    calendarServiceRenames: agency.calendarServiceRenames,
    saturdayEntriesLeftOut: agency.saturdayEntriesLeftOut,
    stopCoordinateFixes: agency.stopCoordinateFixes,
    headsignRenames: agency.headsignRenames,
    routeRenames: agency.routeRenames,
    tripSplits: agency.tripSplits,
    joinSplitTripRoutes: agency.joinSplitTripRoutes,
    joinSplitTripWaits: agency.joinSplitTripWaits,
    directionRoutePairs: agency.directionRoutePairs,
    bookingRequiredRoutes: agency.bookingRequiredRoutes,
    secondsRoutes: agency.secondsRoutes,
    branchEnds: agency.branchEnds,
    excludeTripHeadsigns: agency.excludeTripHeadsigns,
    correctionNotices: agency.correctionNotices,
    skipLetterSuffixMerge: agency.skipLetterSuffixMerge,
    mergeEquivalentShapeVariants: agency.mergeEquivalentShapeVariants,
    mergeEquivalentShapeVariantsAllModes: agency.mergeEquivalentShapeVariantsAllModes,
    mergeEquivalentShapeVariantsRouteTypes: agency.mergeEquivalentShapeVariantsRouteTypes,
    routeSplits: agency.routeSplits,
    refStopOverrides: agency.refStopOverrides,
    branchReadCorrections: agency.branchReadCorrections,
    endTailRows: agency.endTailRows,
    quietTails: agency.quietTails,
    firstStopPeriods: agency.firstStopPeriods,
    bareEndTimes: agency.bareEndTimes,
    branchLinesUnderNoNumberTrunk: agency.branchLinesUnderNoNumberTrunk,
    sharedLineNamesBranches: agency.sharedLineNamesBranches,
    directionsFromSigns: agency.directionsFromSigns,
    stopValuesOwnDestination: agency.stopValuesOwnDestination,
    unratedTieMoreTrips: agency.unratedTieMoreTrips,
    unratedPatternStopRoutes: agency.unratedPatternStopRoutes,
    convergingOriginRows: agency.convergingOriginRows,
    fullRouteShapes: agency.fullRouteShapes,
    originOwnTripRows: agency.originOwnTripRows,
    mainStretchByVisits: agency.mainStretchByVisits,
    endSectionRows: agency.endSectionRows,
    sameNameRoutes: agency.sameNameRoutes,
    keepLongShapeJumps: agency.keepLongShapeJumps,
    borrowedShapesArchive: agency.borrowedShapesArchive,
    skipClusteredJumpRepair: agency.skipClusteredJumpRepair,
    poolSingleTripShapes: agency.poolSingleTripShapes,
    mergeIdenticalShapeIds: agency.mergeIdenticalShapeIds,
    referenceDateFromRunDate: agency.referenceDateFromRunDate,
    skipBlockTripHeadways: agency.skipBlockTripHeadways,
    anchorWeekWhenRoutesDrop: agency.anchorWeekWhenRoutesDrop,
    manualBaseFare: overrides.manualBaseFare ?? agency.fare,
    force: overrides.force ?? false,
    ...(overrides.referenceDate ? { referenceDate: overrides.referenceDate } : {}),
    // Stage 4 of the reference-date plan (CIV-1011): the live map reads the week from the run date
    // (pickRiderWeek).
    ...(overrides.legacyReferenceDate ? {} : { riderWeek: true, runningWeek: MAP_WEEK === 'running' && !overrides.usualWeek, region: agency.region ?? null }),
    ...(overrides.fileDate ? { fileDate: overrides.fileDate } : {}),
    ...(overrides.serviceAnchor ? { serviceAnchor: overrides.serviceAnchor } : {}),
  };
}

// CIV-2976 D4: the feed download lives in downloadFeed.ts; re-exported for its readers here.
export { downloadFeedBuffer } from './downloadFeed.js';

/**
 * Archive folder for a supplemental feed's raw zips, by 1-based position in
 * supplementalFeedUrls. Kept outside `gtfs/archive/<slug>/` so per-slug archive
 * lookups never mistake a supplemental for the main feed.
 */
export function supplementalArchiveStem(slug: string, index: number): string {
  return `${slug}--supplemental-${index + 1}`;
}

/**
 * Fetch every configured supplemental feed. Fails closed: if any part is
 * unavailable or damaged the caller must not publish a main-only artifact.
 */
export async function loadSupplementalFeeds(
  agency: Pick<AgencyFeedConfig, 'slug' | 'supplementalFeedUrls'>,
  fetchFeed: (url: string) => Promise<Buffer>,
): Promise<SupplementalFeed[]> {
  const feeds: SupplementalFeed[] = [];
  for (const url of agency.supplementalFeedUrls ?? []) {
    let buf: Buffer;
    try {
      buf = await fetchFeed(url);
    } catch (error) {
      throw new Error(`supplemental feed failed for ${agency.slug} (${url}): ${error instanceof Error ? error.message : String(error)}`);
    }
    // CIV-8169: the main feed's own check. A cut-off zip still starts like one, and failed only once processing began, which blocks every agency's tiles.
    const problem = await feedZipProblem(buf);
    if (problem) throw new Error(`supplemental feed for ${agency.slug} can't be used (${url}): ${problem}`);
    feeds.push({ url, buf });
  }
  return feeds;
}

type FeatureCollection = { type: string; features: unknown[]; runningTimes?: Record<string, unknown>; runningTimePatterns?: Record<string, unknown>; letterBranches?: Array<{ branch: string; parent: string }>; resumingRoutes?: Record<string, string>; endedRoutes?: Record<string, EndedRoute>; anchorWeekRoutes?: string[]; routeLastDates?: Record<string, string>; ordinaryService?: Record<string, LineService>; stoppedRoutes?: StoppedRoute[]; stackedTimetables?: StackedTimetables[] };
type StopsMeta = { generatedAt: string; stopCount: number; stops: unknown[] };

/**
 * Process the main feed plus every supplemental feed and merge them into one
 * set of artifacts. Metadata (expiry, version, timezone, center, feed quality,
 * live polling) comes from the main feed.
 */
export async function processAgencyFeeds(
  primaryBuf: Buffer,
  supplementalFeeds: SupplementalFeed[],
  agency: AgencyFeedConfig,
  overrides: AgencyProcessOverrides = {},
  onProgress?: (message: string) => void,
): Promise<AgencyFeedResult> {
  assertPublishFlagsSet();
  const configured = agency.supplementalFeedUrls ?? [];
  const provided = new Set(supplementalFeeds.map(feed => feed.url));
  const missing = configured.filter(url => !provided.has(url));
  if (missing.length > 0) {
    throw new Error(`${agency.slug} is missing ${missing.length} configured supplemental feed(s): ${missing.join(', ')}`);
  }

  const options = agencyProcessOptions(agency, overrides);
  const nextServiceDatesUrls = new Set(agency.nextServiceDatesFeedUrls ?? []);
  const withNextServiceDates = (url: string | null | undefined): ProcessOptions =>
    url && nextServiceDatesUrls.has(url) ? {
      ...options,
      dayTypesFromNextServiceDates: true,
      ...(agency.nextServiceDatesSkipWeekendEvents ? { nextServiceDatesSkipWeekendEvents: true } : {}),
    } : options;
  // The main feed opts in by its configured URL, whichever source the zip came from (archive, mirror).
  const primary = await processGtfsBuffer(primaryBuf, onProgress, { ...withNextServiceDates(agency.feedUrl), ...(overrides.onServiceDays ? { onServiceDays: overrides.onServiceDays } : {}) });
  const primaryCollection = JSON.parse(primary.geojson) as FeatureCollection;
  const features = primaryCollection.features;
  const featureSources: AgencyFeedResult['featureSources'] = [{ url: null, count: features.length }];
  // Running time (CIV-84) per feed; the main feed wins any key a supplemental feed repeats.
  const runningTimes: Record<string, unknown> = {};
  // CIV-3754: each direction's service patterns, keyed as runningTimes and merged the same way.
  const runningTimePatterns: Record<string, unknown> = {};
  // CIV-1076: routes paused in the read week, and when each runs again; a supplemental feed's add to the main feed's.
  const resumingRoutes: Record<string, string> = { ...(primaryCollection.resumingRoutes ?? {}) };
  // CIV-3974: routes with no service this week or later, and the calendar that served each last; the main feed's win.
  const endedRoutes: Record<string, EndedRoute> = { ...(primaryCollection.endedRoutes ?? {}) };
  // CIV-5563: routes with trips in the anchor week that the week read lacks; every feed's.
  const anchorWeekRoutes = new Set<string>(primaryCollection.anchorWeekRoutes ?? []);
  // CIV-4398: each route's last service date; a route in several feeds keeps its latest.
  const routeLastDates: Record<string, string> = { ...(primaryCollection.routeLastDates ?? {}) };
  // CIV-6050: each line's trips this week and in the feeds' ordinary weeks, summed for a line in several feeds.
  const ordinaryService: Record<string, LineService> = { ...(primaryCollection.ordinaryService ?? {}) };
  // CIV-6069: the lines on a temporary schedule, by day type; the main feed's win.
  const temporaryLines: TemporaryLines = { ...primary.temporaryLines };
  // CIV-6292: the routes out for a break, less any line another feed runs this week (below).
  const stopped = [...(primaryCollection.stoppedRoutes ?? [])];
  // CIV-6325: every feed's own; two feeds' timetables never replace each other.
  const stacked: StackedTimetables[] = [...(primaryCollection.stackedTimetables ?? [])];
  // CIV-1275: direction-split merges (#1285) of every feed, so History can fold the halves' old keys.
  const directionSplits = [...(primary.directionSplits ?? [])];
  // CIV-5490: letter-branch folds, by route id; a supplemental feed's add to the main feed's.
  const letterBranches = [...(primaryCollection.letterBranches ?? [])];
  const corridorFeatures = (JSON.parse(primary.corridorsGeojson) as FeatureCollection).features;
  const stopsIndex = JSON.parse(primary.stopsJson) as Record<string, unknown>;
  const tripsIndex = JSON.parse(primary.tripsJson) as Record<string, unknown>;
  const stopsMeta = JSON.parse(primary.stopsMetaJson) as StopsMeta;
  let timetable = JSON.parse(primary.timetableJson) as Timetable;
  const estimatedStops = { ...(primary.estimatedStops ?? {}) };
  // CIV-7449: every feed's, by route; the feeds' route ids never clash (above).
  const leaving = { ...(primary.leaving ?? {}) };
  const shapeAnomalies = [...(primary.shapeAnomalies ?? [])];
  const supplementalFeatureCounts: AgencyFeedResult['supplementalFeatureCounts'] = [];
  let featureCount = primary.featureCount;
  // CIV-471: a route_id two feeds share is left out (unknown), since the feeds' trips were never read together.
  const noTripPeriodsByRoute = { ...(primary.noTripPeriodsByRoute ?? {}) };
  const sharedRouteIds = new Set<string>();

  // Every feed's ids must be its own in the merged agency: a collision without a configured prefix fails here.
  const seenIds = supplementalFeeds.length > 0 ? await gtfsIdSets(primaryBuf) : null;
  for (const { url, buf } of supplementalFeeds) {
    const idPrefix = agency.supplementalIdPrefixes?.[url] ?? '';
    const ids = await gtfsIdSets(buf, idPrefix);
    // Stop ids may be shared on purpose (one stop in both feeds); they are reported, not refused.
    const all = idCollisions(seenIds!, ids);
    const sharedStops = all.find(c => c.kind === 'stop');
    if (sharedStops) onProgress?.(`${url}: ${sharedStops.count} stop ids also in an earlier feed (e.g. ${sharedStops.examples.join(', ')}); their stop index entries are this feed's`);
    const collisions = all.filter(c => c.kind !== 'stop');
    if (collisions.length > 0) {
      throw new Error(`${agency.slug}: supplemental feed ${url} reuses ids of an earlier feed (${collisions.map(c => `${c.count} ${c.kind} ids, e.g. ${c.examples.join(', ')}`).join('; ')}); set supplementalIdPrefixes for it in config/agencies/${agency.slug}.json`);
    }
    addIds(seenIds!, ids);
    const supp = await processGtfsBuffer(buf, onProgress, { ...withNextServiceDates(url), ...(idPrefix ? { idPrefix } : {}) });
    const suppCollection = JSON.parse(supp.geojson) as FeatureCollection;
    features.push(...suppCollection.features);
    featureSources.push({ url, count: suppCollection.features.length });
    Object.assign(runningTimes, suppCollection.runningTimes ?? {});
    Object.assign(runningTimePatterns, suppCollection.runningTimePatterns ?? {});
    for (const [id, date] of Object.entries(suppCollection.resumingRoutes ?? {})) resumingRoutes[id] ??= date;
    for (const [id, ended] of Object.entries(suppCollection.endedRoutes ?? {})) endedRoutes[id] ??= ended;
    for (const id of suppCollection.anchorWeekRoutes ?? []) anchorWeekRoutes.add(id);
    for (const [id, date] of Object.entries(suppCollection.routeLastDates ?? {})) if (date > (routeLastDates[id] ?? '')) routeLastDates[id] = date;
    for (const [line, service] of Object.entries(suppCollection.ordinaryService ?? {})) ordinaryService[line] = ordinaryService[line] ? addLineService(ordinaryService[line], service) : service;
    for (const [day, lines] of Object.entries(supp.temporaryLines ?? {}) as Array<[keyof TemporaryLines, Record<string, string>]>) temporaryLines[day] = { ...lines, ...temporaryLines[day] };
    stopped.push(...(suppCollection.stoppedRoutes ?? []));
    stacked.push(...(suppCollection.stackedTimetables ?? []));
    directionSplits.push(...(supp.directionSplits ?? []));
    letterBranches.push(...(suppCollection.letterBranches ?? []));
    corridorFeatures.push(...(JSON.parse(supp.corridorsGeojson) as FeatureCollection).features);
    Object.assign(stopsIndex, JSON.parse(supp.stopsJson));
    Object.assign(tripsIndex, JSON.parse(supp.tripsJson));
    stopsMeta.stops.push(...(JSON.parse(supp.stopsMetaJson) as StopsMeta).stops);
    timetable = mergeTimetables(timetable, JSON.parse(supp.timetableJson) as Timetable);
    Object.assign(estimatedStops, supp.estimatedStops ?? {});
    Object.assign(leaving, supp.leaving ?? {});
    shapeAnomalies.push(...(supp.shapeAnomalies ?? []));
    featureCount += supp.featureCount;
    supplementalFeatureCounts.push({ url, featureCount: supp.featureCount, referenceDate: supp.referenceDate, serviceWeekStart: supp.serviceWeekStart });
    for (const [routeId, periods] of Object.entries(supp.noTripPeriodsByRoute ?? {})) {
      if (routeId in noTripPeriodsByRoute) sharedRouteIds.add(routeId);
      else noTripPeriodsByRoute[routeId] = periods;
    }
  }
  stopsMeta.stopCount = stopsMeta.stops.length;
  Object.assign(runningTimes, primaryCollection.runningTimes ?? {});
  Object.assign(runningTimePatterns, primaryCollection.runningTimePatterns ?? {});
  const onDemandChanged = applyOnDemandRoutes(features as Array<{ properties?: Record<string, unknown> | null }>, runningTimes, agency.onDemandRoutes, runningTimePatterns);
  if (onDemandChanged > 0) onProgress?.(`On-demand routes: ${onDemandChanged} features carry no timetable values (#1119, booked routes #1828)`);
  // CIV-7566: read while every row still holds its own sections and edges, as the stop card gets them.
  const uneven = keepUsedUneven(features as Parameters<typeof keepUsedUneven>[0], agency.slug);
  if (uneven.marks > 0) onProgress?.(`Uneven stop lines: ${uneven.kept} of ${uneven.marks} marks change a line, the rest are left out`);
  // CIV-321: one pass over the merged list, so supplemental features' keys number on from the main feed's.
  const sections = extractAgencySections(features as Array<{ geometry?: { type?: string } | null; properties?: Record<string, unknown> | null }>);
  // CIV-4437: the per-stop edges go to their own file, the same pass and keys.
  const stopEdges = extractStopEdges(features as Array<{ geometry?: { type?: string } | null; properties?: Record<string, unknown> | null }>);
  // CIV-6221: which stops' times Atlas worked out, for the stop card to say so.
  if (Object.keys(estimatedStops).length) stopEdges.estimated = estimatedStops;
  // CIV-7449: the buses leaving each stop by hour, for the stop card's lines with no figure. A booked route's timetable is a placeholder, so it has none.
  for (const f of features as Array<{ properties?: Record<string, unknown> | null }>) if (f.properties?.routeNoFigureReason === 'onDemand') delete leaving[String(f.properties.routeId)];
  stopEdges.leaving = leaving;
  stopEdges.ownLeaving = true;
  // CIV-7592: before anything is worded from the rows.
  const builtFeed = builtFeedOf(primaryBuf, supplementalFeeds.map(f => f.buf));
  stampTimetableFile(features as never, agency.slug, builtFeed.feed);
  if (agency.directionsFromSigns) onProgress?.(`Directions named from the signs on ${stampSignDirections(features as never, timetable)} feature(s) (CIV-7708)`);
  // CIV-6520: before the headline is stamped, so it reads the lines this keeps.
  const keptShared = keepSharedStopWords(features as never, agency.slug, { directionLabels: agency.directionLabels, directionHeadsigns: agency.directionHeadsigns });
  if (keptShared.length) onProgress?.(`Shared stop's words kept (CIV-6520): ${keptShared.map(k => `${k.route} ${k.day} ${k.period} d${k.direction}${k.line === 'stretch' ? ' (Shared stretch line only)' : ''}`).join(', ')}`);
  // CIV-3885 (refactor P4-b): each direction's card headline, stamped last, on the merged rows exactly as the agency file
  // is written (supplemental feeds and on-demand changes included), so it equals what the app works out from that file.
  const { stamped, skippedRoutes } = stampDirectionReadings(features as never, agency.slug, { directionLabels: agency.directionLabels, directionHeadsigns: agency.directionHeadsigns });
  onProgress?.(`Direction readings stamped on ${stamped} feature(s)${skippedRoutes ? `; ${skippedRoutes} route(s) left to the card` : ''}`);

  // CIV-1092: the shared-stretch lines, from the merged timetable and the route lines as published.
  const stretches = agencyStretches(timetable, features as unknown as RouteLineFeature[]);

  const stoppedLine = (r: StoppedRoute) => lineKeyOf({ routeId: r.routeId, routeShortName: r.shortName });
  const runningLines = new Set((features as Array<{ properties?: Record<string, unknown> | null }>).flatMap(f => (f.properties?.routeId != null && f.properties.stopId == null ? [lineKeyOf(f.properties)] : [])));
  const stoppedRoutes = stopped.filter((r, i) => !runningLines.has(stoppedLine(r)) && stopped.findIndex(o => stoppedLine(o) === stoppedLine(r)) === i);

  // CIV-5206: every stored file goes through storedJson, so minute values keep 2 decimals and no float noise.
  return {
    ...primary,
    leaving: undefined,
    geojson: storedJson({ type: 'FeatureCollection', atlasSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, ...buildStamp(process.env, gitHead, builtFeed), features, runningTimes, ...(Object.keys(runningTimePatterns).length ? { runningTimePatterns } : {}), ...(Object.keys(resumingRoutes).length ? { resumingRoutes } : {}), ...(Object.keys(endedRoutes).length ? { endedRoutes } : {}), ...(anchorWeekRoutes.size ? { anchorWeekRoutes: [...anchorWeekRoutes].sort() } : {}), ...(primaryCollection.ordinaryService ? { ordinaryService } : {}), ...(stoppedRoutes.length ? { stoppedRoutes } : {}), ...(stacked.length ? { stackedTimetables: stacked } : {}), ...(primary.unusualWeek ? { unusualWeek: primary.unusualWeek } : {}), ...(Object.keys(routeLastDates).length ? { routeLastDates } : {}), ...(directionSplits.length ? { directionSplits } : {}), ...(letterBranches.length ? { letterBranches } : {}) }),
    corridorsGeojson: storedJson({ type: 'FeatureCollection', features: corridorFeatures }),
    stopsJson: storedJson(stopsIndex),
    tripsJson: storedJson(tripsIndex),
    stopsMetaJson: storedJson(stopsMeta),
    timetableJson: storedJson(timetable),
    featureCount,
    resumeDate: earliestResumeDate(resumingRoutes),
    temporaryService: agencyTemporaryService(temporaryLines.Weekday ?? {}, ordinaryService),
    temporaryWeekend: agencyTemporaryWeekend(temporaryLines, ordinaryService),
    shapeAnomalies,
    supplementalFeatureCounts,
    featureSources,
    sectionsJson: storedJson(sections),
    stopEdgesJson: storedJson(stopEdges),
    stretchesJson: storedJson(stretches),
    noTripPeriodsByRoute: Object.fromEntries(Object.entries(noTripPeriodsByRoute).filter(([routeId]) => !sharedRouteIds.has(routeId))),
  };
}
