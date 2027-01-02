export interface GtfsAgency {
    agency_id?: string;
    agency_name: string;
    agency_url?: string;
    agency_timezone?: string;
}

export interface GtfsRoute {
    route_id: string;
    agency_id?: string;
    route_short_name?: string;
    route_long_name?: string;
    route_type: string;
    route_color?: string;
    route_text_color?: string;
}

export interface GtfsTrip {
    route_id: string;
    service_id: string;
    trip_id: string;
    trip_headsign?: string;
    /** CIV-4020: the feed's own headsign when headsignFromLastStop renamed it; stop direction tags read this. */
    feed_headsign?: string;
    direction_id?: string;
    block_id?: string;
    shape_id?: string;
    /** Optional agency/feed-specific branch or variant identifier. */
    route_variant?: string;
    /** CIV-6260: the branch letter some agencies give in a column of their own (Metro Transit's 54M is "M" on route 54). */
    branch_letter?: string;
    /**
     * Set by the pipeline (CIV-4022), never read from a feed: the trip's filled-in headsign names its last open stop, not
     * its own last stop (a closed layover), so it joins the pattern that already carries that name.
     */
    headsign_past_layover?: boolean;
}

export interface GtfsStop {
    stop_id: string;
    stop_code?: string;
    stop_name: string;
    stop_lat: string;
    stop_lon: string;
    zone_id?: string;
    stop_url?: string;
    location_type?: string;
    parent_station?: string;
}

export interface GtfsStopTime {
    trip_id: string;
    arrival_time: string;
    departure_time: string;
    stop_id: string;
    stop_sequence: string;
    stop_headsign?: string;
    pickup_type?: string;
    drop_off_type?: string;
    /** GTFS-Flex: zone / area id when stop_id is omitted. */
    location_id?: string;
    shape_dist_traveled?: string;
    /** CIV-6221: not GTFS. The feed left this stop's time blank and Atlas worked it out between the trip's timed stops (interpolateUntimedStops). */
    atlasEstimated?: true;
}

export interface GtfsCalendar {
    service_id: string;
    monday: string;
    tuesday: string;
    wednesday: string;
    thursday: string;
    friday: string;
    saturday: string;
    sunday: string;
    start_date: string;
    end_date: string;
}

export interface GtfsCalendarDate {
    service_id: string;
    date: string; // YYYYMMDD format
    exception_type: string; // '1' = added, '2' = removed
}

/** @public A shapes.txt row. Unused in code; kept for review with the other GTFS row types (CIV-1776). */
export interface GtfsShapePoint {
    shape_id: string;
    shape_pt_lat: string;
    shape_pt_lon: string;
    shape_pt_sequence: string;
    shape_dist_traveled?: string;
}

export interface GtfsShape {
    id: string;
    points: [number, number][];
    /** CIV-7637: the shapes a trip joined at a stated stop (joinSplitTripWaits) was made of. Shape selection reads the longest as its length. */
    joinedFrom?: string[];
}

export interface GtfsFrequency {
    trip_id: string;
    start_time: string;  // HH:MM:SS
    end_time: string;    // HH:MM:SS
    headway_secs: string;
    exact_times?: string; // '0' (default) or '1'
}

export interface GtfsFareAttribute {
    fare_id: string;
    price: string;
    currency_type: string;
    payment_method: string;
    transfers?: string;
    agency_id?: string;
    transfer_duration?: string;
}

export interface GtfsFareRule {
    fare_id: string;
    route_id?: string;
    origin_id?: string;
    destination_id?: string;
    contains_id?: string;
}

// GTFS-Fares V2 (modern)
export interface GtfsFareProduct {
    fare_product_id: string;
    amount: string;   // note: "amount" in V2 spec (not "price")
    currency_type: string;
    rider_category_id?: string;
    fare_media_id?: string;
}

export interface GtfsRiderCategory {
    rider_category_id: string;
    rider_category_name?: string;
}

export interface GtfsFareLegRule {
    leg_group_id?: string;
    network_id?: string;
    from_area_id?: string;
    to_area_id?: string;
    from_timeframe_id?: string;
    to_timeframe_id?: string;
    fare_product_id: string;
    rule_priority?: string;
}

export interface GtfsFeedInfo {
    feed_publisher_name?: string;
    feed_publisher_url?: string;
    feed_lang?: string;
    feed_start_date?: string;
    feed_end_date?: string;
    feed_version?: string;
    feed_contact_email?: string;
    feed_contact_url?: string;
}

export interface GtfsData {
    /** CIV-4022 (agency-level, the agency's `lastOpenStopNames`): a trip is named after its last stop riders can use, not a closed layover. Set by the pipeline. */
    skipClosedLastStops?: boolean;
    /** CIV-6277 (route-level, the agency's `keepBlankDirections`): routes whose trips with no direction_id aren't placed by their stops. Set by the pipeline. */
    keepBlankDirections?: readonly string[];
    /** CIV-6327 (the agency's `sameTimeTrips`): trips at another trip's exact stops and times are the same bus listed again. Set by the pipeline. */
    sameTimeTrips?: 'repeats' | readonly string[];
    /** Routes whose direction_id was synthesized from shapes/headsigns (no direction_id in the feed). */
    synthesizedDirectionRouteIds?: Set<string>;
    /** CIV-5490: letter-suffix branch routes folded into their parent (mergeLetterSuffixBranches), by route id, so the agency file can say where each went. */
    letterBranchMerges?: Array<{ branch: string; parent: string }>;
    /** CIV-4682: absorbed pieces of joined split trips (joinSplitTrips), by trip_id, the trip_id of the run's first piece. Set by the pipeline, so the trips lookup can answer for a vehicle reporting a later piece. */
    joinedSplitTripHeads?: Record<string, string>;
    /** Routes with no direction_id in the feed whose directions were read from stop order (CIV-1500); treated as the feed's. */
    inferredDirectionRouteIds?: Set<string>;
    agencies: GtfsAgency[];
    routes: GtfsRoute[];
    trips: GtfsTrip[];
    stops: GtfsStop[];
    stopTimes: GtfsStopTime[];
    calendar: GtfsCalendar[];
    calendarDates: GtfsCalendarDate[];
    /** calendar.txt was missing or empty, so `calendar` was synthesized from calendar_dates (parseGtfs). */
    calendarSynthesized?: boolean;
    shapes: GtfsShape[];
    feedInfo?: GtfsFeedInfo[];
    frequencies?: GtfsFrequency[];
    fareAttributes?: GtfsFareAttribute[];
    fareRules?: GtfsFareRule[];

    // Fares V2
    fareProducts?: GtfsFareProduct[];
    riderCategories?: GtfsRiderCategory[];
    fareLegRules?: GtfsFareLegRule[];

    // Shapes whose raw shape_pt_sequence data needed correction (truncated at an
    // implausible jump, and/or had duplicate sequence numbers de-interleaved) —
    // see parseGtfs.ts. Surfaced for QA tooling (route-report.ts); absent/empty
    // for well-formed feeds.
    shapeAnomalies?: ShapeAnomaly[];
}

export interface ShapeAnomaly {
    shapeId: string;
    truncated: boolean;
    deinterleaved: boolean;
    // Two coherent sub-paths interleaved via unique (non-duplicate) sequence
    // renumbering -- see repairClusteredJumps in parseGtfs.ts. True whenever
    // detected, regardless of whether repairedClusteredJumps below is also true.
    clusteredJumps: boolean;
    // Whether a detected clusteredJumps case was actually repaired (excising
    // the interleaved detour, self-verified afterward) vs. left as the
    // original, still-corrupted points because repair didn't fully resolve it.
    repairedClusteredJumps: boolean;
}

// ---------------------------------------------------------------------------
// Individual day names for per-day analysis
// ---------------------------------------------------------------------------

import type { DayName, DayType } from '../shared/dayTypes.js';
export type { DayName, DayType } from '../shared/dayTypes.js';
export {
  ALL_DAYS,
  DAY_TO_TYPE,
  DAY_TYPES,
  WEEKDAYS,
} from '../shared/dayTypes.js';

// ---------------------------------------------------------------------------
// Raw departure data — computed once per GTFS feed, per route/dir/day
// ---------------------------------------------------------------------------

export interface RawRouteDepartures {
    route: string;
    dir: string;
    day: DayName;
    routeType: string;
    modeName: string;
    /** Subway, commuter rail, monorail, or explicitly identified LRT. */
    railLike?: boolean;
    /** For rail routes split by terminus — e.g. "Kitchener GO" vs "Bramalea GO" */
    headsign?: string;
    /** Physical GTFS shape for this branch. Same headsigns can still use different branches. */
  shapeId?: string;
  /** Optional feed-provided branch or variant identifier. */
  routeVariant?: string;
  /**
   * CIV-4537: a trip that runs alone on its pattern that day, in a route direction that has a timetable. It never sets a
   * route's frequency (phase 1 keeps it out of its result), but still shows at its stops (loneTripStops.ts).
   */
  lone?: true;
  /** CIV-4537: the trips of a lone group, so the stops they serve can be read from stop_times. */
  loneTripIds?: string[];
  /** CIV-6822: on a weekday row that may be part-week, the periods in which one of its trips leaves a stop (tripsLeavingPeriods.ts). */
  leavesInPeriods?: Array<'amPeak' | 'midday' | 'pmPeak' | 'evening' | 'late' | 'overnight'>;

    /** Every departure time in minutes from midnight, sorted ascending, deduplicated */
    departureTimes: number[];

    /** Every gap between consecutive departures — NO filtering, all gaps kept */
    gaps: number[];

    /** First to last departure */
    serviceSpan: { start: number; end: number };

    /** Number of deduplicated departures */
    tripCount: number;

    /** Which service_ids contributed trips to this group */
    serviceIds: string[];

    /** Warnings (e.g., "Multiple service_ids overlap on this day") */
    warnings: string[];
}

// ---------------------------------------------------------------------------
// User-configurable analysis criteria
// ---------------------------------------------------------------------------

export interface TimeWindow {
    start: number;  // minutes from midnight, e.g. 420 = 7:00 AM
    end: number;    // minutes from midnight, e.g. 1320 = 10:00 PM
}

export interface DayTypeCriteria {
    timeWindow: TimeWindow;
    tiers: number[];  // e.g. [10, 15, 20, 30, 60]
}

export interface AnalysisCriteria {
    id: string;
    name: string;
    dayTypes: Partial<Record<DayType, DayTypeCriteria>>;
    graceMinutes: number;         // minimum absolute grace (floor); actual grace = max(this, T × gracePercent)
    gracePercent: number;         // grace as fraction of tier (e.g. 0.15 → tier=60 gets 9 min grace)
    maxGraceViolations: number;   // minimum allowed violations (floor); production default is 0
    violationPercent: number;     // fallback fraction of gaps allowed in the grace zone
    /** Tier-specific internal near-miss percentages; production also caps the result at 3. */
    violationPercentByTier?: Record<number, number>;
    isDefault?: boolean;

    // Financial overrides
    hourlyRate?: number;   // default: $150/hr
    mileageRate?: number;  // default: $3/mile
}

// ---------------------------------------------------------------------------
// Analysis result — output of applying criteria to raw data
// ---------------------------------------------------------------------------

export interface AnalysisResult {
    route: string;
    day: string;              // DayType ('Weekday' | 'Saturday' | 'Sunday') for rolled-up view
    dir: string;
    avgHeadway: number;
    medianHeadway: number;
    /** Plain median of the gaps, before the alternating-gap reading (#772). Feature dedupe compares this. */
    plainMedianHeadway?: number;
    tier: string;
    /** Weekday service produced different tiers on different actual weekdays. */
    weekdayTierVariation?: boolean;
    /** Runs on some weekdays but not on the representative weekday: Weekday tier is infrequent, no headway (#710). */
    partialWeekday?: boolean;
    /** Rush-hour-only limited service (#720): steady AM and/or PM peak blocks, nothing at midday. Dedupe never lets it take an all-day pattern's slot. */
    rushHourOnly?: boolean;
    /** For a partial-weekday rollup: periods with departures on the weekdays it does run. */
    partialWeekdayPeriods?: Array<'amPeak' | 'midday' | 'pmPeak' | 'evening' | 'late' | 'overnight'>;
    /** CIV-6822: periods in which one of the row's trips leaves a stop, a trip that started in the period before included. */
    leavesInPeriods?: Array<'amPeak' | 'midday' | 'pmPeak' | 'evening' | 'late' | 'overnight'>;
    /** Weekdays this route direction runs on, Weekday rollup only, set only below five (#710): the card, agency page and MCP name them. */
    weekdayDays?: DayName[];
    /** CIV-6757: beside weekdayDays, the Saturday and Sunday the route runs on, for the same label. */
    weekendDays?: DayName[];
    /** Per-day: this day's only service is the previous night's after-midnight tail (#718). */
    previousNightTail?: boolean;
    /** Rollup: the representative day is such a tail, so the tier is infrequent with no headway (#718). */
    previousNightTailOnly?: boolean;
    /** Whether a genuine opening or closing service edge used the small edge-gap allowance. */
    edgeGapAllowance?: 'opening' | 'closing' | 'both';
    /** Whether service is regular, scheduled only during part of the day, or genuinely irregular. */
    serviceClass?: 'regular' | 'time-limited' | 'irregular';
    tripCount: number;
    gaps: number[];
    times: number[];
    /** CIV-4820: a partial-weekday row's one trip, read only for its trip count and hours (its times stay empty). */
    ownTripTimes?: number[];
    routeLongName?: string;
    reliabilityScore: number;
    consistencyScore: number;
    bunchingPenalty: number;
    outlierPenalty: number;
    headwayVariance: number;
    bunchingFactor: number;
    peakHeadway?: number;
    baseHeadway?: number;
    peakWindow?: { start: number; end: number };
    serviceSpan?: { start: number; end: number };
    routeType?: string;
    modeName?: string;
    /** Subway, commuter rail, monorail, or explicitly identified LRT. */
    railLike?: boolean;
    
    // Resource & Financial Modeling
    pvr?: number;             // Peak Vehicle Requirement
    opCostAnnual?: number;    // Estimated annual operating cost
    totalServiceHours?: number; // Total hours of service in the window
    
    /** Which service_ids contributed to this result */
    serviceIds?: string[];
    /** Warnings from raw data extraction */
    warnings?: string[];
    /** Which individual days this rolled-up result covers */
    daysIncluded?: DayName[];
    /** For rail routes: the terminus headsign this result represents (e.g. "Kitchener GO") */
  headsign?: string;
  /** Optional feed-provided branch or variant identifier. */
  routeVariant?: string;
    /** Physical GTFS shape for this branch. */
    shapeId?: string;
}

export interface CorridorResult {
    linkId: string;
    stopA: string;
    stopB: string;
    routeIds: string[];
    tripCount: number;
    avgHeadway: number;
    peakHeadway: number;
    reliabilityScore: number;
}
