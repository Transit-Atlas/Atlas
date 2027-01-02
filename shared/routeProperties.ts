import type { TripStarts } from './routeCardSetOffRows';
import type { ThreeBusHours } from './stopThreeHours';
import type { UnevenStops } from './unevenStops';
import type {
  PeriodKey,
  HeadwayByHourMaxGap,
  HeadwayByPeriod,
  HeadwayByPeriodMaxGap,
  HeadwayByPeriodRange,
  HeadwayByPeriodSustained,
} from './config.js';
import type { RouteDataQualityWarning } from './routeDataQuality.js';
import type { SharedStop, SharedStretch } from './sharedStops.js';
import type { PieceReadings } from './pieceReadings.js';
import type { PeriodEdge } from './periodEdge.js';
import type { StopLeavingValues } from './stopLeavingValues';
import type { FewBuses, StopEdgesByPeriod, UntimedBuses } from './stopEdges.js';
import type { CardRowDisplay, CardSharedRow } from './routeCardRowTypes.js';
import type { DayName } from './rules/days.js';
import type { NightServiceFrequency } from './nightService.js';

export type HeadwayByHour = Partial<Record<number, number | null>>;

/** Published route-feature properties shared by the pipeline and clients. */
/** CIV-995 (a): a stretch's own per-period row values, over every trip at its reference stop (pipeline/tripSets.ts stretchRowValues). */
/**
 * CIV-4731 (Ryan, 2026-12-09, "1"): the gaps between a period's departures, without its clipped edges: the shortest, the typical
 * (median) and the longest, and how many buses run. A card row that would read "Irregular" reads "every low–high min" from it on a
 * frequent row (shared/irregularRange.ts).
 */
export interface PeriodGapSpread { low: number; typical: number; high: number; buses: number }
/** CIV-4831: a period's three longest gaps, longest first (0 where there are fewer). */
export type PeriodTopGaps = [number, number, number];

export interface StretchRowValues {
  /** The stretch's settled reading (median where steady and even, else its longest wait), only where it runs through the period. */
  cadence: Partial<Record<PeriodKey, number>>;
  /** The longest gap between two departures inside the period, without clipped window edges. */
  longestGap: Partial<Record<PeriodKey, number>>;
  /** The periods the settled steadiness test calls consistent. */
  consistent: PeriodKey[];
  /** Sparkline hour headways, as headwayByHour. */
  hourly: Partial<Record<number, number>>;
  /** CIV-4731: the stretch's gap spread per period (PeriodGapSpread). */
  gapSpread?: Partial<Record<PeriodKey, PeriodGapSpread>>;
  /** CIV-4831: the stretch's three longest inner gaps per period (PeriodTopGaps); absent on older releases. */
  topGaps?: Partial<Record<PeriodKey, PeriodTopGaps>>;
}

export interface RouteProperties {
  routeId: string;
  routeBranch?: string | null;
  directionId: number;
  tier: string | null;
  weekdayTierVariation?: boolean;
  edgeGapAllowance?: 'opening' | 'closing' | 'both';
  serviceClass?: 'regular' | 'time-limited' | 'irregular';
  headway: number | null;
  headwayByPeriod?: HeadwayByPeriod;
  headwayRangeByPeriod?: HeadwayByPeriodRange;
  maxGapByPeriod?: HeadwayByPeriodMaxGap;
  headwayByPeriodSustained?: HeadwayByPeriodSustained;
  /** Partial-weekday routes (#710): periods with service on the weekdays the route runs. */
  partialWeekdayServiceByPeriod?: HeadwayByPeriodSustained;
  /**
   * CIV-6822: periods where that flag is false but a trip still leaves stops: one that started earlier, or one on a path no row
   * shows. For the card's "no trips" and the lists' "Irregular": the map reads the flag.
   */
  partialWeekdayLeavesInPeriods?: PeriodKey[];
  /** #710: the weekdays this route direction runs on, Weekday rows only and only below five; absent on older releases and full-week routes. The card, agency page and MCP name them (weekdayOnlyLabel). Agency JSON only: tiles would only stringify it. */
  weekdayDays?: DayName[];
  /** CIV-6757: beside weekdayDays, the Saturday and Sunday the route runs on, so the label names every day it runs (routeRunDays). */
  weekendDays?: DayName[];
  routeDataQualityWarning?: RouteDataQualityWarning;
  /** The feed has schedule data for this route but no usable line geometry. */
  noRouteShape?: boolean;
  /** CIV-1006: riders must book ahead (pipeline/bookedRoutes.ts); the route reads as on-demand. */
  bookingRequired?: boolean;
  /** CIV-6069: this day's trips are a holiday week's or a break's, not the route's ordinary ones (pipeline/temporaryService.ts). */
  temporaryService?: boolean;
  /** CIV-6069: the last day (YYYY-MM-DD) of that temporary schedule; always there with `temporaryService`. */
  temporaryUntil?: string;
  headwayByHour?: HeadwayByHour;
  maxGapByHour?: HeadwayByHourMaxGap;
  /** CIV-1010: departures leaving in each clock hour, only hours with one or more (the last hour of the day included). */
  departuresByHour?: Record<number, number>;
  /** #1873: the departures of the same list over the whole service day, the hours before 5 AM included: the row's trip count. */
  departuresInDay?: number;
  /** CIV-1611: the first and last of the departuresByHour departures (minutes after midnight). */
  departureSpan?: RouteDepartureSpan;
  /**
   * CIV-2229 (#1772, Ryan "1"): the first time a trip of the row's route direction that day leaves its first stop (minutes
   * after midnight; the same trips the reference stops count), where a rider can first board. Null when a trip leaves
   * before the day window departuresByHour uses. The route's first time reads this.
   */
  tripStartFirst?: number | null;
  /**
   * #1791: the last time a trip of the row's route direction that day leaves its first stop, over the same trips: the last
   * boarding. Null when a trip leaves after the day window, or the day runs on into the night (a night-only service's trip
   * written before the window, CIV-1812). The route's last time reads this.
   */
  tripStartLast?: number | null;
  /** CIV-4165: tripStartFirst/Last over only the trips running this row's whole line, first stop to last (pipeline/fullRouteBoardings). */
  fullTripFirst?: number | null;
  fullTripLast?: number | null;
  routeShortName: string | null;
  routeLongName: string | null;
  routeVariant?: string | null;
  /** CIV-1456: the branch ID the trip headsign leads with (TTC 52A), set by processing; display only, never a grouping key. */
  branchCode?: string | null;
  /**
   * CIV-6260: the Shared stretch line and the hour chart's key name the buses they count. False on every row of an
   * agency whose settings turn that off (sharedLineNamesBranches: false); absent otherwise.
   */
  branchLetter?: false;
  /** CIV-7708: the way this row's direction is signed on the buses that day; only at an agency whose settings read its signs (directionsFromSigns). */
  signDirection?: 'Northbound' | 'Southbound' | 'Eastbound' | 'Westbound';
  agencyName?: string;
  headsign?: string | null;
  busSubType?: 'brt' | 'express' | 'coach' | 'local';
  worstDirectionHeadway?: number;
  worstDirectionHeadwayByPeriod?: HeadwayByPeriod;
  periodCoverageHeadway?: HeadwayByPeriod;
  worstDirectionPeriodCoverageHeadway?: HeadwayByPeriod;
  stopPeriodCoverageHeadways?: Record<string, HeadwayByPeriod>;
  routeHasIrregularDirection?: boolean;
  routeHasLimitedDirection?: boolean;
  /** #899: the all-day filter cap from a direction with little or no midday service (worstDirection.ts). */
  worstDirectionMiddayCap?: number;
  minStopHeadway?: number;
  minStopHeadwayByPeriod?: Partial<Record<string, number>>;
  /** CIV-1069: periods whose value is read from other headsigns' trips at the stop (this headsign runs under three times); a card row reads Irregular there. */
  noOwnServiceByPeriod?: string[];
  /** #2103 (CIV-3800 B): the row's own arrivals at its reading stop per period, on its headsign-scoped list; absent where the row reads the stop's all-headsign list. */
  rowOwnArrivalsByPeriod?: Partial<Record<string, number>>;
  /** CIV-1204: the rider wait failed the run-shape gate, so the headline's window has no regular cadence; no fallback shows the headline as "every N". */
  headlineNoRegular?: boolean;
  headsignMinStopHeadwayByPeriod?: Partial<Record<string, number>>;
  stopHeadways?: Record<string, number | null>;
  /** CIV-152: each drawn stop's every-gap tier on its pooled list (the route tier's method); stops with no all-day reading are absent. */
  stopTiers?: Record<string, string>;
  /** #879: drawn stops with no boardable stop time (pickup_type 1 on every visit); never graded, coloured from their neighbours. */
  dropOffOnlyStops?: string[];
  /** #2271 (CIV-4429): drawn stops where this row's trips only arrive (their last stop). Read only by the stop card
   * (buildStopRoutes) and the MCP, which list no destination there; the map reads stopHeadways and dropOffOnlyStops. */
  arriveOnlyStops?: string[];
  stopPeriodHeadways?: Record<string, HeadwayByPeriod>;
  /** CIV-7057: when the direction's trips set off, added by buildCurrentRoute from the same file; never published on the row. */
  tripStarts?: TripStarts;
  /**
   * CIV-4537: per stop, the minutes of day of the trips that run alone on their pattern that day in this row's route, direction
   * and day (and headsign where rows split by it). They never set a route figure; the stop's own figures (stopPeriodHeadways and the rest) count them (CIV-4659), and the stop card counts them in its trip words where a stop has no figure
   * ("1 trip from 4–5 AM"). Sparse: only where such a trip serves the stop.
   */
  stopLoneDepartures?: Record<string, number[]>;
  /**
   * CIV-5410: of those, the minutes the row's own counts at the stop (stopOwnDepartures, stopPeriodEdges) already hold, so the
   * stop card adds only the rest. Sparse; absent in older data, where every lone trip is added as before.
   */
  stopLoneInOwn?: Record<string, number[]>;
  /** #1667: per stop and period, where a pooled period failed the evenness test, the merged list's typical wait: the low end of the range whose top is stopPeriodHeadways (its longest gap). Sparse. */
  stopPeriodRangeLows?: Record<string, HeadwayByPeriod>;
  /** #2109: per stop and period, the pooled value of the departures that run to or past this row's destination (short turns before it out, undrawn patterns' trips in). Sparse: only where fewer than all the stop's departures go there. */
  stopPeriodDeparturesToward?: Record<string, HeadwayByPeriod>;
  /**
   * CIV-3928 (NJ Transit only, agency config stopValuesOwnDestination): the row's stop values come from the read-only pool
   * and count only the buses going to its own destination, so the stop card shows them as the row's figure. Absent elsewhere.
   */
  stopValuesOwnDestination?: boolean;
  /**
   * CIV-1959 B2 (pipeline ATLAS_PIECE_READING=1, agency JSON only): per stop and period, the reading of the piece the stop
   * belongs to, only where the stop takes the piece's reading and its own value in stopPeriodHeadways differs. The map's
   * stretch colour reads this first; the stop card and stopPeriodHeadways keep the stop's own value.
   */
  piecePeriodHeadways?: Record<string, HeadwayByPeriod>;
  /**
   * CIV-1959 B3 (ATLAS_BRANCH_READINGS=1, agency JSON only): the direction's trunk and each branch with its treatment per
   * period (a reading, a part-period tail, or too few or uneven trips for a number). Only the cards read it, behind BRANCH_READINGS_ENABLED.
   */
  pieceReadings?: PieceReadings;
  /**
   * CIV-3777 (Brampton and TransLink 314 only, CIV-4956; agency config branchLinesUnderNoNumberTrunk): where the direction's main stretch has no number,
   * the route card still gives each branch its own line from pieceReadings (#2086). Absent elsewhere.
   */
  branchLinesUnderNoNumberTrunk?: boolean;
  stopOrder?: string[];
  /** #1719: the row's real end stop where stopOrder (all-day stops only) ends short of it (an agency's branchEnds); read by the MCP's branches. */
  endStopId?: string;
  /** CIV-7795: the stop the row's line ends at where that isn't its last listed stop; saved by Atlas Studio's build, whose rows have no line (rowEndStop.ts). */
  lineEndStopId?: string;
  /**
   * #2121: the row's own departures per period at each of its stops, so the own-
   * departures floor counts trips where the rider boards, not at their origin (RIPTA 60's 06:46 at stop 1340 leaves at 5:5x).
   */
  stopOwnDepartures?: Record<string, Partial<Record<PeriodKey, number>>>;
  /**
   * CIV-7626: the same count at the stops only a branch joined to the row serves (on no stopOrder): {} where every bus ends there. Read only
   * to leave the row off a stop card in a part of the day with none; its figures and words there stay as they were.
   */
  stopBranchDepartures?: Record<string, Partial<Record<PeriodKey, number>>>;
  /**
   * CIV-7567: the row's 2 to 6 AM buses at a stop, on the day whose night they belong to (CIV-7522): the first's and last's minutes of the service day and
   * how many, or 0. Only where they aren't the day's own list's (pipeline/stopNightDepartures.ts). null: not known, or an hour of a Saturday or Sunday holds two mornings' buses; the row stays, without a number of its own. Read by the stop card's rows only.
   */
  stopNightDepartures?: Record<string, readonly [number, number, number] | 0 | null>;
  /**
   * CIV-7567: the build counted this row's 2 to 6 AM buses by night, so a stop missing from stopNightDepartures has the day's own count. Without it
   * (a file built before, or one put back) the stop card reads the night as it did before: SEPTA 63 lost lines at stops where buses leave.
   */
  nightsCounted?: true;
  /**
   * CIV-7567 (Strategy, 2026-12-30): at a stop with a 2 to 6 AM bus of the route the row's way, the last stops (stations where they have one) of those
   * buses that the row's own trips don't go to; [] where they go to all of them. Only where a row that way has no
   * such bus of its own. Read only by dropUnservedRows.
   */
  stopNightsElsewhere?: Record<string, string[]>;
  /** #2121: the row's own period values at each stop, from the same trips; read only where stopOwnDepartures kept a row. */
  stopOwnPeriodHeadways?: Record<string, Partial<Record<PeriodKey, number>>>;
  stopPositions?: number[];
  /**
   * Shared stretches (CIV-82): stopOrder index ranges where this pattern shares stops with other
   * patterns of the same route, direction and day and a pooled value applies. Agency JSON only.
   */
  sharedStretches?: SharedStretch[];
  /** Pooled values per stop for the whole route/direction/day, on one carrier feature. Read via getPooledStop. */
  sharedStops?: Record<string, SharedStop>;
  /**
   * Frequency focus (pipeline/tripSets.ts), agency JSON only. Filter-agreeing fields: stamped on every feature of a route-day
   * or on none; cards and lists show these so they never disagree with the map's filter. A period's null means no regular
   * service there ("Irregular", never a number).
   */
  routeFilterHeadwayByPeriod?: Partial<Record<PeriodKey, number | null>>;
  /** The route's all-day filter value (step 6); NO_PERIOD_SERVICE_TILE_VALUE when it has none (limited, or no regular cadence). */
  routeAllDayHeadway?: number;
  /** Whether the route runs in the period at all (the "All" level). */
  routeRunsByPeriod?: Partial<Record<PeriodKey, boolean>>;
  /** Each direction's own filter value. */
  directionFilterHeadwayByPeriod?: Partial<Record<PeriodKey, number | null>>;
  /**
   * CIV-1579: routeFilterHeadwayByPeriod read on each direction's main stretch alone (the
   * trunk), every direction passing; tiles carry it as tv_. Where a trunk is under 5 stops or 1 km (no trunk value),
   * it is routeFilterHeadwayByPeriod's own value; null only where that is null. Same all-or-none rule. Overnight is the
   * night value, as in routeFilterHeadwayByPeriod. CIV-1822: the frequency filter reads it (tiles tv_) where
   * TRUNK_FILTER_ENABLED is on (beta and dev, with section colours); public still reads routeFilterHeadwayByPeriod.
   */
  routeTrunkHeadwayByPeriod?: Partial<Record<PeriodKey, number | null>>;
  /** CIV-238: per period, the public grades its first or last wait breaks (bit mask over PUBLIC_TIER_MAXES); absent = none. */
  routeEdgeWaitFailByPeriod?: Partial<Record<PeriodKey, number>>;
  /**
   * CIV-2013 (JSON only, weekday rows): the route's filter value, trunk value and CIV-238 edge mask over each chart window
   * (pipeline/tripSets.ts CHART_WINDOWS: rule 9's 07:00-19:00 and the weekday grading window), read exactly as a period.
   * Only the coverage study's window rules read them.
   */
  routeChartWindowHeadway?: Record<string, number | null>;
  routeChartWindowTrunkHeadway?: Record<string, number | null>;
  routeChartWindowEdgeWaitFail?: Record<string, number>;
  /** CIV-1579 shadow: aligned to this row's stopOrder (never fullStopOrder), "1" where the stop is on the direction's main stretch, empty where off it (shared/stopRuns decodeStopRuns). */
  trunkStopMask?: string;
  /** The direction's value is one gap between departures, not a cadence (pipeline isOneGapPeriod). Display only. */
  stretchPeriodOneGap?: Partial<Record<PeriodKey, boolean>>;
  /** The direction's own value per period (pipeline stampStretchShadow): for an uneven period, its longest wait. Display only. */
  stretchPeriodHeadway?: Partial<Record<PeriodKey, number | null>>;
  /** CIV-6775: the direction's wait over the whole period at its stretches' reference stops (pipeline stampStretchShadow). Display only. */
  stretchPeriodCoverage?: Partial<Record<PeriodKey, number | null>>;
  /** The direction's period is steady at its stretches' reference stops (pipeline stampStretchShadow). Display only. */
  stretchPeriodSustained?: Partial<Record<PeriodKey, boolean | null>>;
  /** #1142: the typical gap of a period whose value is an uneven stretch's longest wait (card range "every typical–worst"); null: steady. Display only. */
  stretchPeriodTypical?: Partial<Record<PeriodKey, number | null>>;
  /** The route's range, [best stretch, worst] ("every 8–25"); null: one number. Display only. */
  stretchPeriodRange?: Partial<Record<PeriodKey, [number, number] | null>>;
  /** #934: periods whose value is a late start or early end around steady service: the first or last departure (GTFS minutes) and the steady spacing. Card wording only. */
  /** #1276: stretch is the stretch the edge was read on ('main' or a tail index); rows whose stretchCovers include it carry the words. */
  /** #1888: partOfRoute is stamped on a main-stretch edge that other trips run on past without serving its measuring stop. */
  stretchPeriodEdge?: Partial<Record<PeriodKey, PeriodEdge & { stretch?: 'main' | number; partOfRoute?: true }>>;
  /** CIV-1959 follow-up (ATLAS_BRANCH_READINGS=1): the row's own late start or early end, read from its own departures like stretchPeriodEdge (CIV-1241, CIV-1411, #934). Card wording only, behind the branch-readings switch. */
  rowPeriodEdge?: Partial<Record<PeriodKey, PeriodEdge>>;
  /** CIV-5194 (#1605): the stop rowPeriodEdge is read at (the row's last stop), so an answer can name where a time is read. */
  rowPeriodEdgeStop?: string;
  /** CIV-3745 (#2078): a main or tail row's own late start or early end at its measuring stop (shared/measuringStop.ts), as rowPeriodEdge reads it at the last stop; empty where read and none. */
  rowMeasuringStopEdge?: Partial<Record<PeriodKey, PeriodEdge>>;
  /** CIV-5405 (Ryan's 1, 2026-12-13): a period with no trips at the measuring stop, the row's own from / until read at the stop where most of its trips pass (stop). Words only: never read as the row running there. */
  rowSubstituteEdge?: Partial<Record<PeriodKey, PeriodEdge & { stop: string }>>;
  /**
   * CIV-4437 (#2272): per stop and period, the row's own departures there as [first, last, count] (GTFS minutes), where the card's words
   * there differ from its measuring stop's: the stop card's and MCP's from / until words and trip counts at that stop. Display only. Not in the published route file: it lives in `{slug}-stop-edges.json` (shared/stopEdges.ts) and is put back on the rows when a stop card opens. Sparse.
   */
  stopPeriodEdges?: Record<string, StopEdgesByPeriod>;
  /** CIV-7591: the stop card's figures at stops where some buses end and others leave, without the ones that end. Sparse; only the stop card reads it (rowLeavingFrom). */
  stopLeavingValues?: Record<string, StopLeavingValues>;
  /** CIV-7593: the row's own buses at a stop where only 1 or 2 leave in a part of the day. Lives in the stop-edges file too. */
  stopFewBuses?: FewBuses;
  /** CIV-7593: the row's trips at stops where one of its buses has no time, so a card can't tell how many leave. Lives there too. */
  stopUntimedBuses?: UntimedBuses;
  /** CIV-7566: where this row's buses don't come evenly at a stop, put back from the stop-times file for the stop card (shared/unevenStops.ts). */
  stopUneven?: UnevenStops;
  /** CIV-6924: the hours this row's 3 buses leave a stop, put back from the stop-times file for the stop card (shared/stopThreeHours.ts). */
  stopThreeBusHours?: ThreeBusHours;
  /** CIV-1959 follow-up (ATLAS_BRANCH_READINGS=1): the row's own steady service with one gap in it (D6, like stretchPeriodGap), read from its own departures. Card wording only, behind the branch-readings switch. */
  rowPeriodGap?: Partial<Record<PeriodKey, { every: number; gap: number; gaps?: number[] }>>;
  /** CIV-4731: the row's own gap spread per period, on the list its coverage wait and edges read (PeriodGapSpread). */
  periodGapSpread?: Partial<Record<PeriodKey, PeriodGapSpread>>;
  /** CIV-4831: the row's three longest gaps per period on its own list (PeriodTopGaps); the card's gap words read them only where their longest is the gap named. Absent on older releases. */
  periodTopGaps?: Partial<Record<PeriodKey, PeriodTopGaps>>;
  /** Narrow D6: periods the main stretch runs through, steady but for one gap inside: the median gap and the longest. Card wording only. */
  stretchPeriodGap?: Partial<Record<PeriodKey, { every: number; gap: number }>>;
  /** CIV-6261: the main stretch's only long wait, where it starts in the period and ends after it. Words only: no number rule reads it. */
  stretchPeriodWaitAcross?: Partial<Record<PeriodKey, { every: number; gap: number }>>;
  /** CIV-5037: periods the main stretch runs through steady but for two long waits: the median gap and both waits, shorter first. Card words only; no number reads it. */
  stretchPeriodTwoGaps?: Partial<Record<PeriodKey, { every: number; gaps: [number, number] }>>;
  /** CIV-321 S4: display-only full-length line of the row's slot (a longer rated pattern serving every stop the row draws), with its stops and positions; read only by the beta section colours. */
  fullLine?: Array<[number, number]>;
  fullStopOrder?: string[];
  fullStopPositions?: number[];
  /** CIV-321 S1: per period, each stopOrder (or fullStopOrder) stop's value over every trip of the direction serving it (comma-separated, empty = none). Agency JSON only; nothing reads it yet. */
  stretchStopPeriodValues?: Partial<Record<PeriodKey, string>>;
  /** What this feature is on the card: the direction's main stretch, a tail, or a variant (a short turn: no destination row). */
  stretchRole?: 'main' | 'tail' | 'variant';
  /** CIV-995 (b): the periods in which every one of the row's own trips is counted at its stretch's reference stop (trip ids); only there does the card read the stretch's values. */
  stretchRowPeriods?: PeriodKey[];
  /** CIV-6520: the stop this row's path shares with another path to the same last stop, where the two don't take turns and the row reads its own (splitPaths.ts). */
  splitPathStop?: string;
  /** CIV-6520: the direction's Shared stretch line in these parts of the day, as read at that stop, where the row's own path would make it look more frequent (pipeline/splitPathWords.ts). */
  sharedStopLine?: Partial<Record<PeriodKey, Pick<CardSharedRow, 'headway' | 'edgeText' | 'edgeEvery' | 'estimated' | 'unevenTop' | 'unevenLow'>>>;
  /** CIV-6520: the row's line as read at the stop its two paths share, in the parts of the day it keeps it (pipeline/splitPathWords). */
  sharedStopRow?: Partial<Record<PeriodKey, CardRowDisplay>>;
  /** CIV-7592: the content key of the timetable file this row was built from, only on routes whose list words are written out (listsKeptAsMain.ts). */
  timetableFile?: string;
  /** CIV-4411: the row's own period waits and trips by hour, kept by readCardAtMapStop when it swaps in its stretch's, so CIV-4280's own-wait rule still reads the row's own trips. Card-side only, never published. */
  ownHeadwayByPeriod?: HeadwayByPeriod;
  ownDeparturesByHour?: Record<number, number>;
  /** CIV-6775: set by the hide rule (cardIrregularLines) and the stop card's no-number words (routeCardNoNumberWords) on their own copies, so the card is read as it was before a row with 1 to 3 trips said them. Card-side only, never published. */
  withoutTripWords?: true;
  /** CIV-6775: the parts of the day where the direction's stretch has more buses than its rows together (markTripsLeftOut). Card-side only, never published. */
  tripsLeftOut?: readonly PeriodKey[];
  /** CIV-6869: the row's own gap spread, kept the same way, so a row showing its own buses' wait gives their longest wait (rowLongestWait). */
  ownPeriodGapSpread?: Partial<Record<PeriodKey, PeriodGapSpread>>;
  /** CIV-3808 (agency setting convergingOriginRows only): this row is one origin of a direction whose origins each read their own trips, so a stretch another origin's row runs does not stand in for it (rowStretchRunByOthers). */
  originRowOwnTrips?: true;
  /** CIV-3964 (agency setting originOwnTripRows only): this origin row stays on the card in every period of a day it runs, and reads "No trips" where its own trips do not run (its borrowed period values are cleared). */
  originRowStays?: true;
  /** CIV-3748: per period, whether the row's own trips pass the stretch selector's tests (enough trips in a schedule, steady through the period's midpoint). */
  rowSteadyByPeriod?: Partial<Record<PeriodKey, boolean>>;
  /** CIV-3748 (Ryan 2026-12-05, "1"): per period, the number a card row that would read "Irregular" shows because its own trips run steadily, the slower of its own wait and the route's; the map colours the line at it (tiles: srv_). Stamped by stampSteadyRowHeadways. */
  steadyRowHeadwayByPeriod?: Partial<Record<PeriodKey, number>>;
  /** CIV-4269 (Ryan 2026-12-11, picked 1): per period, true on a line the map gives no colour value whose card row shows a number with start/stop words ("every 21 min until 12:10 AM"); the map draws it faded, in no frequency colour (tiles: ppl_). A mark only: no filter or colour value reads it. Stamped by stampSteadyRowHeadways. */
  partPeriodLineByPeriod?: Partial<Record<PeriodKey, true>>;
  /** CIV-7730: on every line the release build worked the two marks above out for, the CARD_MARKS_VERSION it used, so a line with no mark says "checked, none". */
  cardMarksVersion?: number;
  /** CIV-3748 (shadow; nothing reads it): why the route-day has no stretch figure: it runs on some weekdays only, one direction has no stretch, no direction has one, or it runs on demand or by booking (its timetable is a placeholder). */
  routeNoFigureReason?: 'partialWeekday' | 'directionWithoutStretch' | 'noStretch' | 'onDemand';
  /** CIV-1588: on a variant row, per period in which every one of its trips runs the main stretch, the main stretch's steadiness (its rows.consistent). */
  stretchMainConsistent?: Partial<Record<PeriodKey, boolean>>;
  /** 0 for the main stretch; a tail's index into stretchMeta.tails. Absent for variants. */
  stretchIndex?: number;
  /** #1276: every stretch the row's stops cover ('main' or a tail index), matched against stretchPeriodEdge[period].stretch. */
  stretchCovers?: ('main' | number)[];
  /** CIV-3802: the agency named this row's direction-day in endSectionRows (pipeline/endSectionRows.ts): the row stands for its own stretch and reads that stretch's figure, as the setting says. Absent everywhere else. */
  stretchNamedRow?: true;
  /** CIV-321 S2: period = each stretch's own filter value per period (same rules as a whole route); maxGap = the longest gap of the same departures (CIV-1069); noRegular = periods its card row reads "Irregular" (one gap, or under three departures). */
  stretchMeta?: {
    main: { stops: number; /** CIV-6491: the stretch's first and last stop (absent on older releases). */ first?: string; last?: string; refStop: string; trips: number; /** #1343: departures per clock hour at refStop. */ departuresByHour?: Record<number, number>; /** CIV-5368: combined_frequency's reading of the same departures, per part of the day (pooledReadingInWindow). */ pooled?: Partial<Record<PeriodKey, number>>; /** CIV-1611: first and last departure at refStop (minutes). */ span?: RouteDepartureSpan; period?: Partial<Record<PeriodKey, number | null>>; maxGap?: Partial<Record<PeriodKey, number | null>>; noRegular?: PeriodKey[]; /** CIV-1251: this stretch's own late start or early end per period ({from|until, every}). */ edge?: Partial<Record<PeriodKey, PeriodEdge>>; rows?: StretchRowValues; /** CIV-3513: on every row but the main one, a copy of the main stretch's rows.hourly (shared/measuringStop.ts directionHourly). */ hourly?: StretchRowValues['hourly'] } | null;
    tails: Array<{ refStop: string; stops: number; first?: string; last?: string; km: number; trips: number; /** #1343: departures per clock hour at refStop. */ departuresByHour?: Record<number, number>; /** CIV-1611: first and last departure at refStop (minutes). */ span?: RouteDepartureSpan; period?: Partial<Record<PeriodKey, number | null>>; maxGap?: Partial<Record<PeriodKey, number | null>>; noRegular?: PeriodKey[]; /** CIV-1251: this stretch's own late start or early end per period ({from|until, every}). */ edge?: Partial<Record<PeriodKey, PeriodEdge>>; notThrough?: PeriodKey[]; /** #1710: a tail that exists only because of ATLAS_PIECES_BY_TRIPS (a piece under the legacy size, not a branch). */ byTrips?: true; rows?: StretchRowValues }>;
  };
  /**
   * CIV-3885 (refactor P4-b): the direction's route card headline per period, stamped by the pipeline from directionReading
   * (shared/routeCardRows.ts) under the card's default view (no frequency filter, no night view): the Shared stretch
   * figure and its late start or early end, or null where the card has none. On every feature of the direction for the day,
   * or only its first; absent on older releases. The card reads it through stampedHeadline (CIV-3886).
   */
  directionReading?: Partial<Record<PeriodKey | 'all', { headway: number; edge?: PeriodEdge; words?: string } | null>>;
  /** The row's night grade (pipeline/process-core.ts): it passes the 2am to 5am check at 30, 60 or 90 minutes; nightService is the older 60. 90 is for the Night Service page only (CIV-1329); the Overnight mode counts 30 and 60. */
  nightService30?: boolean;
  nightService60?: boolean;
  nightService90?: boolean;
  nightService?: boolean;
  /** Two or more stops in a row have no night service at any grade: the card says "part of the route". */
  nightServicePartOfRoute?: boolean;
  /** CIV-7356: the row's stops the night buses serve, by grade (30, 60, 90). A plain list in releases built before it: one for every grade. */
  nightServiceStops?: string[] | Partial<Record<NightServiceFrequency, string[]>>;
  /** CIV-7356: only on a row with no stopOrder: its stops and how far along its line each is, for cutting the line to nightServiceStops. */
  nightServiceLine?: { stops: string[]; positions: number[] };
  researchFrequentService?: { daytime15: boolean; daytime30: boolean; extended15: boolean; extended30: boolean };
}

/**
 * CIV-1611, CIV-1605: a list's exact first and last departure (minutes), each left out when the list runs earlier or later
 * than the counted hours, and each empty run of hours inside the day as [last departure before, first after].
 */
export interface RouteDepartureSpan {
  first?: number;
  last?: number;
  gaps?: Array<[number, number]>;
  /** CIV-6221: of first and last, the minutes Atlas worked out between a trip's timed stops; written only where there is one (a stretch's span at its measuring stop). */
  est?: number[];
}
