import { headwayPeriodShape } from './headwayText';
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { featurePassesHeadwayFilter, routeFilterColourHeadway } from './routeHeadwayFilter';
import { routeCardDisplayLimited } from './effectiveHeadway';
import { frequencyText } from './frequencyDisplay';
import { irregularRange, IRREGULAR_RANGE_RULE } from './irregularRange';
import { branchDisplayHourHeadway } from './routeFacts';
import { rowOwnPeriodNumber, rowStretchHourValue, rowStartsOrEndsIn, rowTrips, tooFewForDirectionNumber, unsteadyDirectionFallback } from './rowTrips';
import { splitPathsHaveMore } from './splitPaths';
import { hasRegularServiceInPeriod, isOneGapRow, rowStretchTripShare, variantRowHeadway, type RouteContract } from './stretchCard';
import { rowRunsThroughNight } from './nightService';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { periodEdgeLongestWait, periodEdgeText } from './periodEdgeWords';
import { MIN_SCHEDULE_DEPARTURES, ROW_OWN_WAIT_MAX_TRIP_SHARE } from './rules/frequency';
import { keptRowTrips, type TripWords } from './keptRowWords';
import { countOf } from './overflowText';
import { rowStretch } from './measuringStop';
import { departuresInPeriodClockHours } from './routeRuns';
import { noNumberRowLabel } from './noticeCopy/routeLabels';
import type { PeriodKey } from './config';
import { estimatedOfEdge } from './routeEstimatedMinutes';

/** The card-level facts every row of the route card reads (CIV-992). */
export interface RouteCardRowContext {
  /** CIV-6261: false leaves the wait across the period's end out of the words (the lists add it last), and two long waits a line reads the longer of (CIV-6793). */
  waitAcross?: boolean;
  period: TimePeriod;
  /** The sparkline hour under the pointer, or null. */
  hoveredHour: number | null;
  /** The data carries the stretch roles (frequency focus). */
  stretchMode: boolean;
  /** #1185: the pooled main-stretch value this row reads (one destination run by several patterns, TTC 29 northbound). */
  pooledMainH?: number;
  /** #1232: the row's group shows a Shared stretch / Combined row, the one shared value the group has. */
  sharedRowShown?: boolean;
  /** CIV-1447: the main stretch's value, for a branch row that is its direction's only row (oneRowMainStretchHeadway). */
  oneRowMainH?: number;
  /** The route's all-day contract, on All day only. */
  allDay?: { filterValue: number | null; limited: boolean };
  /** The route's contract for the selected period. */
  contract?: RouteContract;
  /** The route has no regular cadence in the period. */
  noRegularService: boolean;
  /** The frequency filter's maximum headway (Infinity when off). */
  maxHeadway: number;
  /** CIV-995 (b): rows read their stretch's values (default); false keeps each row's own trips (lists, History, stop card). */
  stretchValues?: boolean;
  /**
   * #1506: the map colours lines section by section (beta). The line along a row's stretch then takes that stretch's own
   * grade, not the route's one colour, so the row's dot is never better than the number it shows (GO KI midday: "every
   * 120 min" to Kitchener had the route's orange dot, every 30, beside a grey line). The lists' range dot does the same.
   */
  sectionColours?: boolean;
  /** CIV-1959: the branch-readings switch, so a row's own late start or early end (rowPeriodEdge) is worded only behind it. */
  branchReadings?: boolean;
  /** #1823: rows whose stretch another destination's row runs too (rowStretchRunByOthers): they read their own trips. */
  stretchRunByOthers?: ReadonlySet<ShapeProperties>;
  /** CIV-3911: rows whose Shared stretch line already shows their stretch's words: they read their own buses (rowTrips ownWordsUnderShared). */
  ownWordsUnderShared?: ReadonlySet<ShapeProperties>;
}

/** What one route card row shows: its number, its words and its colour (CIV-992; moved out of RouteCardHeadway). */
export interface RouteCardRowValue {
  /** The row's cadence before the irregular-period rule (a null row with no label is dropped). */
  displayH: number | null | undefined;
  /** Shown as the row's number. */
  headway: number | undefined;
  /** The row reads limited (or the irregular-period label). */
  isLimited: boolean;
  /** The row reads as the route does when it has no regular cadence. */
  rowNoRegular: boolean;
  /** CIV-4255: the row reads Irregular because the map gives its number no colour value (mapHasNoCadence); a piece's reading never replaces it. */
  mapNoCadence?: true;
  /** #934 / D6: a late start, an early end or one gap inside steady service, in place of a long wait. */
  edgeText: string | undefined;
  /** The text beside or under the number. */
  headwayLabel: string | undefined;
  /** CIV-6523: the clock minutes in `edgeText` that Atlas worked out, from the edge that wrote those words (never matched by the words); unset where none. */
  estimated?: readonly number[];
  /** The number the row shows: its words' number where its words name one (CIV-1199), else its headway. */
  shownHeadway?: number;
  /** #1771: the later number of words that name a change partway ("…, then every 6 min"), where they do. */
  shownThen?: number;
  /** The filter's colour for the row's dot. */
  colorHeadway: number | null | undefined;
  trunkHeadway: number | null | undefined;
  dimmed: boolean;
  /** CIV-6775: the trips the row's words give in place of a number ("3 trips from 3–7 PM" is 3). */
  tripCount?: number;
  /** CIV-6775: the one span those words name, first hour to end, which can hide a break in service. */
  tripSpan?: [number, number];
  /** CIV-6775: the runs of hours those trips are in, where they are known. */
  tripHours?: Array<[number, number]>;
  /** CIV-6869: the row reads its own buses in place of its stretch's figure (ownBusesSwap), so its longest wait is theirs too. */
  ownBuses?: true;
}

/**
 * #1267 (DECISIONS 2026-10-31): the number a row shows for Overnight, the route's Night Service number (`contract`, the route's
 * Overnight filter value) on a row the Night mode lights, of a direction that passes; null on any other row. Never the row's own
 * 2-6 AM trips. The route card and the stop card (CIV-1764) both read it, so the two never disagree.
 */
export function overnightRowNumber(d: ShapeProperties, contract: Pick<RouteContract, 'filterValue'> | undefined): number | null {
  const own = d.directionFilterHeadwayByPeriod?.overnight;
  return typeof own === 'number' && rowRunsThroughNight(d) ? contract?.filterValue ?? null : null;
}

/**
 * #1850 (CIV-3013): a direction's only row (variant) reads its direction's filter value, except where that value is the
 * full-period wait of a stretch that starts late or stops early (an edge) while the stretch itself runs steadily more often:
 * settled rule #1268 (Ryan, 2026-11-01) has such a row read its own spacing, with "from" / "until" words where they are its own,
 * never the bare full-period wait (RTD 31 Saturday PM "to Evans" read 114 while it runs every 15; the far-north piece that stops
 * at 5:06 PM has its own line). The filter and the row's colour keep the direction's value.
 */
export function variantRowValue(d: ShapeProperties, period: TimePeriod): number | null | undefined {
  const value = variantRowHeadway(d, period);
  if (typeof value !== 'number' || period === 'all') return value;
  const key = period as PeriodKey;
  const every = d.stretchPeriodHeadway?.[key];
  const edgeWait = value > PERIOD_COVERAGE_MAX_HEADWAY && typeof every === 'number' && every < value
    && d.stretchPeriodSustained?.[key] === true && d.stretchPeriodOneGap?.[key] !== true && d.stretchPeriodEdge?.[key] != null;
  return edgeWait ? undefined : value;
}

/**
 * CIV-3750: the main stretch's row in an uneven period reads typical to worst wait whenever typical is the faster, with no
 * 5-minute or ratio check (#1142, Ryan 2026-10-27, CIV-1018; DECISIONS 2026-11-27 low end and 2026-12-01 CIV-3491 name it).
 */
const UNEVEN_PERIOD_RULE = '#1142 (CIV-1018): an uneven period reads typical to worst on the main stretch';
/** CIV-3750: rule D's evenly spaced trips over an hour apart read shortest to longest gap, however wide (CIV-2232, DECISIONS 2026-11-24). */
const EVEN_TRIPS_PAST_HOUR_RULE = 'CIV-2232 rule D: evenly spaced trips over an hour apart';

/**
 * #2103 (CIV-3800 B, Ryan's pick 1, 2026-12-02): a direction's only row (variant) whose direction filter value is null read
 * "no data for this period" even where its direction runs. It now reads like any row on its own arrivals at the stop the card
 * reads for it: rowTrips' reading with the branch readings on (the card's usual words for service that starts late or stops early,
 * "every 25 min until 8:58 PM", and its steady-spacing rule), shown only where that reading is a spacing of the row's own (a
 * sustained period, or the words' own spacing) and it is no wait to the period's end (Cat-Savannah 25 evening read "122").
 *
 * The row's own arrivals are rowOwnArrivalsByPeriod (the pipeline counts them on the row's headsign-scoped list only): at least
 * MIN_SCHEDULE_DEPARTURES in the period. It never falls back to departuresByHour, which for a row with no list of its own is the
 * stop's all-headsign list: Yakima 2 "to City Hall" (one loop, no direction or headsign in the feed) carries the other direction's
 * 12 midday arrivals, while its own trips are 6:00 and 6:45 AM. No field, no number.
 */
export function ownDirectionReading(d: ShapeProperties, period: TimePeriod): { every: number; words?: string; estimated?: readonly number[] } | null {
  if (period === 'all' || period === 'overnight') return null;
  const key = period as PeriodKey;
  if ((d.rowOwnArrivalsByPeriod?.[key] ?? 0) < MIN_SCHEDULE_DEPARTURES) return null;
  const t = rowTrips(d, period, { stretch: false, branchReadings: true });
  if (t.noOwnService || t.waitNotCadence || t.irregularPastHour) return null;
  const words = t.partPeriod != null && t.partPeriodEvery != null ? t.partPeriod : undefined;
  const every = words != null ? t.partPeriodEvery : t.value != null && d.headwayByPeriodSustained?.[key] === true && t.value <= PERIOD_COVERAGE_MAX_HEADWAY ? t.value : null;
  const estimated = words != null ? estimatedOfEdge(t.partPeriodEdge) : undefined;
  return every == null ? null : { every, ...(words != null ? { words } : {}), ...(estimated ? { estimated } : {}) };
}

export function routeCardRowValue(d: ShapeProperties, ctx: RouteCardRowContext): RouteCardRowValue {
  const value = settledRowValue(d, ctx);
  const words = waitAcrossWords(d, ctx, value);
  return words ? { ...value, edgeText: words, headwayLabel: words, estimated: undefined } : value;
}

/**
 * CIV-6261: the stretch's one long wait that starts in the period and ends after it ("every 15 min, with one 30 min gap"), added once
 * everything else about the row is settled, and only where the row shows the stretch's plain number. So it never changes a number,
 * and a branch whose own buses run less often keeps its own (RTD 100 to Arvada Ridge, weekday PM: every 60 on a stretch every 30).
 */
function waitAcrossWords(d: ShapeProperties, ctx: RouteCardRowContext, value: RouteCardRowValue): string | undefined {
  if (ctx.waitAcross === false || ctx.period === 'all' || ctx.hoveredHour != null || d.stretchRole !== 'main' || ctx.ownWordsUnderShared?.has(d)) return undefined;
  const across = d.stretchPeriodWaitAcross?.[ctx.period];
  if (!across || value.isLimited || value.rowNoRegular || value.edgeText || value.headwayLabel || value.trunkHeadway != null || value.headway !== across.every) return undefined;
  const ownLongest = d.maxGapByPeriod?.[ctx.period];
  return typeof ownLongest === 'number' && ownLongest > across.gap ? undefined : headwayPeriodShape(across);
}

function settledRowValue(d: ShapeProperties, ctx: RouteCardRowContext): RouteCardRowValue {
  const value = rowValueOf(d, ctx);
  // CIV-3748 (Ryan 2026-12-05, "1"): a row that would read "Irregular" while its own trips run steadily shows the number
  // stamped for it (shared/steadyCardRows.ts), the one its map line is coloured at.
  const evenNumber = value.rowNoRegular && ctx.hoveredHour == null && ctx.period !== 'all'
    ? d.steadyRowHeadwayByPeriod?.[ctx.period as PeriodKey] : undefined;
  // CIV-6775: never from 1 to 3 buses over an hour apart, whose row says its trips (NJ Transit 113 to Dunellen South Ave, weekday evening: 2 buses).
  if (typeof evenNumber === 'number' && !tooFewForDirectionNumber(d, ctx.period, evenNumber, false)) {
    return { ...value, displayH: evenNumber, headway: evenNumber, shownHeadway: evenNumber, shownThen: undefined, isLimited: false, rowNoRegular: false,
      edgeText: undefined, headwayLabel: undefined, estimated: undefined, colorHeadway: evenNumber, dimmed: false };
  }
  // CIV-4731 (Ryan, 2026-12-09, "1"): a frequent row that would read "Irregular" reads its shortest to longest wait instead
  // (shared/irregularRange.ts). Only a row that reads the word: a row whose words say when it starts or stops keeps them. Words
  // only: the dot keeps its colour, as the map does.
  const range = value.rowNoRegular && value.edgeText == null && value.headwayLabel == null && ctx.hoveredHour == null && !d.noOwnServiceByPeriod?.includes(ctx.period as PeriodKey)
    // CIV-6775: the stop's waits are every bus's there; a row with 1 to 3 of its own, over an hour apart, says its trips (NJ Transit 163 to Ridgewood Terminal, weekday PM peak).
    && !tooFewForDirectionNumber(d, ctx.period, d.periodCoverageHeadway?.[ctx.period as PeriodKey] ?? 0, false) ? irregularRange(d, ctx.period) : null;
  if (range) {
    return { ...value, headway: range.high, shownHeadway: range.high, shownThen: undefined, isLimited: false, rowNoRegular: false, mapNoCadence: undefined,
      edgeText: undefined, headwayLabel: frequencyText(range.low, range.high, 'about', { settledRule: IRREGULAR_RANGE_RULE }) };
  }
  // The row is blank only when it reads no number, no Irregular or Limited words and no no-trips words, on a direction whose
  // filter value is null (variantRowValue null).
  if (value.headway != null || value.isLimited || value.rowNoRegular || ctx.hoveredHour != null || ctx.period === 'all' || variantRowValue(d, ctx.period) !== null) return value;
  const own = ownDirectionReading(d, ctx.period);
  return own ? { ...value, displayH: own.every, headway: own.every, shownHeadway: own.every, edgeText: own.words, headwayLabel: own.words, estimated: own.estimated } : value;
}

/**
 * CIV-4201 (#2191, Ryan 2026-12-06, picked "1" on the review page: "Show a range, XP1 only: 'every 28–32 min'"; he turned down a
 * single 32 on accuracy: "This is not overstating though because a range states both"). The routes, keyed agency::route short
 * name, whose card rows read their stretch's spacing to their own buses' spacing where the stretch reads faster. CARTA XP1 only.
 */
export const OWN_BUSES_RANGE_ROUTES: ReadonlySet<string> = new Set(['carta::XP1']);
export const OWN_BUSES_RANGE_RULE = 'CIV-4201 (#2191): CARTA XP1 rows read their stretch to their own buses';
/** CIV-4201: whether a row is on a route in OWN_BUSES_RANGE_ROUTES (its rows keep their stretch reading; CIV-4190 skips them). */
export const ownBusesRangeRoute = (d: Pick<ShapeProperties, 'agencySlug' | 'routeShortName'>): boolean => d.agencySlug != null && OWN_BUSES_RANGE_ROUTES.has(`${d.agencySlug}::${d.routeShortName}`);

/**
 * CIV-4201: on a route in OWN_BUSES_RANGE_ROUTES, a row whose number is its stretch's spacing (XP1 "to James Island", weekday AM
 * peak: 28, read mid-line where two short trips pass) while its own buses run steadily slower (headwayByPeriod 32, at James
 * Island) reads both: "every 28–32 min". The number, the colour and the map keep the stretch's 28.
 */
function ownBusesRange(d: ShapeProperties, ctx: RouteCardRowContext, number: RowNumber, words: RowWords): { low: number; high: number } | undefined {
  const { period } = ctx;
  if (period === 'all' || period === 'overnight' || ctx.hoveredHour != null || ctx.stretchValues === false) return undefined;
  if (!ownBusesRangeRoute(d)) return undefined;
  if (words.rowNoRegular || words.edgeText != null || number.uneven != null || number.nightRow) return undefined;
  const key = period as PeriodKey;
  const own = d.headwayByPeriod?.[key];
  const low = number.displayH;
  return typeof own === 'number' && typeof low === 'number' && d.headwayByPeriodSustained?.[key] === true && own > low ? { low, high: own } : undefined;
}

/**
 * CIV-4425 (Ryan, 2026-12-10, picked 1, OK'd as worded: "destination rows show only their own buses, never the shared stretch's
 * figure", otherwise their trips and hours; supersedes CIV-4280's half-the-trips rule): a destination row whose buses are only
 * some of its stretch's shows its own buses' wait where it has a number of its own (NJ Transit 1 to Newark Ivy Hill, weekday
 * midday: about every 12, not the stretch's every 8), and otherwise its own trips and their hours (NJ Transit 27 to Branch Brook
 * Park, weekday 3-7 PM: 5 of the stretch's 24). A row reading words or no regular service keeps them.
 */
function ownBusesSwap(d: ShapeProperties, ctx: RouteCardRowContext, number: RowNumber, words: RowWords): { own: number } | { trips: string; count?: number; hours?: Array<[number, number]> } | undefined {
  const { period } = ctx;
  if (period === 'all' || period === 'overnight' || ctx.hoveredHour != null || ctx.stretchValues === false) return undefined;
  // The stretch's own words ("every 8 min, with one 20 min gap" on NJ Transit 27 to Branch Brook Park) are the shared
  // figure too, so a row reading them with too few of its own buses for a number still reads their trips and hours.
  if (words.rowNoRegular || number.nightRow || number.variantH !== undefined || number.allDayH != null || number.uneven != null || number.pooledH !== undefined) return undefined;
  if (typeof number.displayH !== 'number') return undefined;
  // The figure the row shows, not its value before words: a row reading "every 45 min until 9:11 PM" shows 45 (its words'
  // number), so its own buses' every 37 is no longer wait and its words stay (B-Line 27 weekday evening); a row showing an uneven
  // period's worst wait 57 never reads its own 56 (ABQ Ride 10).
  const shown = rowShownNumbers(number, words, ctx).shownHeadway ?? number.displayH;
  const reading = ownBusesReading(d, period, Math.max(shown, number.displayH));
  // "A row reading words ... keeps them": a row whose words say when service starts or stops, or name a gap, keeps them over
  // its own buses' longer wait (BARTA 14 weekday morning to State Hospital: "every 30 min until 8:16 AM", not "every 40 min").
  // Too few of its own buses for a number still read their trips and hours (NJ Transit 27 to Branch Brook Park).
  return reading && 'own' in reading && words.edgeText != null ? undefined : reading;
}

/** A row's own trips in a period and the hours they run, never its stretch's: at the stop the card reads where the data has them there. */
function ownTrips(d: ShapeProperties, period: TimePeriod): TripWords {
  const ref = (rowStretch(d) as { refStop?: string | null } | null)?.refStop;
  const key = period as PeriodKey;
  const ownCount = ref != null ? d.stopOwnDepartures?.[ref]?.[key] ?? 0 : 0;
  const edge = ref != null ? d.stopPeriodEdges?.[ref]?.[key] : undefined;
  const own = { ...d, departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour, departuresInDay: undefined } as ShapeProperties;
  const noNumber = noNumberRowLabel({ nightView: false });
  const said = keptRowTrips(own, period, noNumber, edge);
  // Its buses do pass the stop then, but their hours there aren't in the data (its own trips are counted where they start):
  // say how many, never "Irregular" for buses that run.
  return said.words === noNumber && ownCount > 0 ? { words: countOf(ownCount, 'trip'), trips: ownCount } : said;
}

/** ownTrips' words alone, for a reader with no use for the count. */
export const ownTripsWords = (d: ShapeProperties, period: TimePeriod): string => {
  const { words, trips } = ownTrips(d, period);
  // CIV-6520: never a count that leaves out its buses on another path, as the card's rows (withoutSplitPathCounts).
  return trips != null && splitPathsHaveMore(d, period, trips) ? noNumberRowLabel({ nightView: false }) : words;
};

/**
 * CIV-4425: what a destination row reads in place of its stretch's figure `shown`, from its own buses at the stretch's measuring
 * stop, the stop the card reads (the pipeline's per-stop own counts, stopOwnDepartures and stopOwnPeriodHeadways, #2121): their
 * wait where MIN_SCHEDULE_DEPARTURES or more come there and it is longer than the shared figure, else their trips and hours.
 * Undefined where the row's buses are all of the stretch's there. Data without own counts at that stop keeps CIV-4280's reading
 * (the row's own number where it runs at most half its stretch's trips and that wait is longer), as it read before.
 */
export function ownBusesReading(d: ShapeProperties, period: TimePeriod, shown: number): { own: number } | { trips: string; count?: number; hours?: Array<[number, number]> } | undefined {
  if (period === 'all' || period === 'overnight') return undefined;
  const stretch = rowStretch(d) as { refStop?: string | null; departuresByHour?: Record<string, number> } | null;
  const ref = stretch?.refStop;
  const counts = ref != null ? d.stopOwnDepartures?.[ref] : undefined;
  if (!stretch || ref == null) return undefined;
  if (!counts) {
    const share = rowStretchTripShare(d, period), own = rowOwnPeriodNumber(d, period);
    return share != null && share <= ROW_OWN_WAIT_MAX_TRIP_SHARE && own != null && own > shown ? { own } : undefined;
  }
  const key = period as PeriodKey;
  const ownCount = counts[key] ?? 0;
  const stretchCount = stretch.departuresByHour ? departuresInPeriodClockHours([stretch as { departuresByHour: Record<string, number> }], period) : null;
  if (stretchCount == null || ownCount >= stretchCount) return undefined;
  // No own bus counted at the stop in the period: the count can't be read there (BART's platforms, a stop the row's own
  // trips reach under another id), so the row reads as before rather than "Irregular" for buses that run.
  if (ownCount === 0) return undefined;
  const hw = d.stopOwnPeriodHeadways?.[ref]?.[key];
  if (ownCount >= MIN_SCHEDULE_DEPARTURES && typeof hw === 'number') return hw > shown ? { own: hw } : undefined;
  const { words, trips, hours } = ownTrips(d, period);
  return { trips: words, count: trips, hours };
}

/** CIV-4425: a row with too few of its own buses for a number reads their trips and hours, never the stretch's figure. */
function ownTripsOnly(d: ShapeProperties, ctx: RouteCardRowContext, number: RowNumber, trips: string, count?: number, hours?: Array<[number, number]>): RouteCardRowValue {
  const colour = rowColour(d, ctx, true, undefined, undefined);
  return {
    displayH: undefined,
    headway: undefined,
    shownHeadway: undefined,
    isLimited: true,
    rowNoRegular: false,
    edgeText: trips,
    tripCount: count,
    tripHours: hours,
    ownBuses: true,
    headwayLabel: undefined,
    colorHeadway: colour.colorHeadway,
    trunkHeadway: undefined,
  } as RouteCardRowValue;
}

function rowValueOf(d: ShapeProperties, ctx: RouteCardRowContext): RouteCardRowValue {
  const unswapped = rowNumber(d, ctx);
  const plainWords0 = rowWords(d, ctx, unswapped);
  const swap = ownBusesSwap(d, ctx, unswapped, plainWords0);
  if (swap && 'trips' in swap) return ownTripsOnly(d, ctx, unswapped, swap.trips, swap.count, swap.hours);
  const number = swap != null ? { ...unswapped, displayH: swap.own } : unswapped;
  // CIV-6775: its own buses' wait is held to the 4-trip rule too (NJ Transit 505 to Venice Park, weekday midday: 3 buses, "every 137").
  // One whose schedule starts or ends in the period keeps its figure only with that time (CIV-4873; NJ Transit 161 to Paterson, Sunday
  // midday: 3 buses, "every 90 min from 11:46 AM"); where the time goes with another figure, it says its trips.
  const startOrEnd = swap != null && tooFewForDirectionNumber(d, ctx.period, swap.own, false, true) ? rowStartsOrEndsIn(d, ctx.period) : null;
  const ownWords = startOrEnd != null && startOrEnd.every === swap?.own ? periodEdgeText(startOrEnd) : undefined;
  const fewOwn = swap != null && ownWords == null && tooFewForDirectionNumber(d, ctx.period, swap.own, false, true);
  const plainWords = swap != null ? { ...plainWords0, headwayLabel: ownWords, edgeText: ownWords, estimated: ownWords != null ? estimatedOfEdge(startOrEnd!) : undefined, ...(fewOwn ? { rowNoRegular: true, isLimited: true } : {}) } : plainWords0;
  const range = ownBusesRange(d, ctx, number, plainWords);
  const words = range ? { ...plainWords, headwayLabel: frequencyText(range.low, range.high, 'about', { settledRule: OWN_BUSES_RANGE_RULE }) } : plainWords;
  const shown = range ? { ...rowShownNumbers(number, words, ctx), shownHeadway: range.high } : rowShownNumbers(number, words, ctx);
  const colour = rowColour(d, ctx, words.rowNoRegular, shown.shownHeadway, ownWords != null ? undefined : edgeWaitColour(number, words, ctx.period));
  return {
    displayH: number.displayH,
    headway: words.rowNoRegular ? undefined : number.displayH ?? undefined,
    shownHeadway: shown.shownHeadway,
    ...(shown.shownThen != null ? { shownThen: shown.shownThen } : {}),
    isLimited: words.isLimited,
    rowNoRegular: words.rowNoRegular,
    ...(words.mapNoCadence ? { mapNoCadence: true as const } : {}),
    edgeText: words.edgeText,
    headwayLabel: words.headwayLabel,
    ...(words.estimated ? { estimated: words.estimated } : {}),
    colorHeadway: colour.colorHeadway,
    trunkHeadway: shown.trunkHeadway,
    dimmed: colour.dimmed,
    ...(swap != null ? { ownBuses: true as const } : {}),
  };
}

type RowTrips = ReturnType<typeof rowTrips>;
type DirectionFilterHeadways = NonNullable<ShapeProperties['directionFilterHeadwayByPeriod']>;

/** Step 1 output: the row's number and the readings its words and colour steps check. */
interface RowNumber {
  variantH: number | null | undefined;
  trips: RowTrips;
  directionH: DirectionFilterHeadways[keyof DirectionFilterHeadways] | undefined;
  allDayH: number | undefined;
  uneven: { typical: number; worst: number } | undefined;
  pooledH: number | undefined;
  nightRow: boolean;
  nightH: number | null | undefined;
  displayH: number | null | undefined;
}

/** Step 1: the row's number (displayH), from the row's trips, its direction's filter value, the all-day value or the Night verdict. */
function rowNumber(d: ShapeProperties, ctx: RouteCardRowContext): RowNumber {
  const { period, hoveredHour, stretchMode, allDay, contract } = ctx;
  const variantH = hoveredHour == null ? variantRowValue(d, period) : undefined;
  // A main-stretch row the card cannot read a cadence for (its own gaps are uneven) takes its direction's filter
  // value. A tail never does: that value is the trunk's (#1115, Ryan 2026-10-26).
  // CIV-1069: the row's value, gap and part-period words come from the same trips.
  const runByOthers = ctx.stretchRunByOthers?.has(d) === true;
  // CIV-3911 (#2169): a row read again under a Shared stretch line with its words is on a stretch other destinations run, by that
  // line. The card reads rows at the map's stop (CIV-3676), which gives the row its stretch's trips, so rowStretchRunByOthers can't
  // tell; without this the own-buses re-read never ran on the real card (OC Transpo 40 to Elmvale kept the line's every 15).
  const underSharedWords = ctx.ownWordsUnderShared?.has(d) === true;
  const trips = rowTrips(d, period, { stretch: ctx.stretchValues !== false, branchReadings: ctx.branchReadings, stretchRunByOthers: runByOthers || underSharedWords, ownWordsUnderShared: underSharedWords, namesLongerOfTwo: ctx.waitAcross !== false });
  // CIV-995 (b): the hovered hour reads the row's stretch where the row's value does, under the same checks.
  const stretchHour = hoveredHour != null && ctx.stretchValues !== false && !runByOthers ? rowStretchHourValue(d, hoveredHour) : undefined;
  const ownH = hoveredHour != null
    ? (stretchHour !== undefined ? stretchHour : branchDisplayHourHeadway(d, hoveredHour)) ?? trips.value
    : trips.value;
  // #1823: nor does a main row whose stretch other destinations run: the direction's value counts their trips, not its own.
  const directionH = stretchMode && hoveredHour == null && ownH == null && period !== 'all' && d.stretchRole !== 'tail' && !runByOthers
    ? d.directionFilterHeadwayByPeriod?.[period as keyof DirectionFilterHeadways]
    : undefined;
  const allDayH = allDay?.filterValue != null && hoveredHour == null ? allDay.filterValue : undefined;
  // All day: every row reads the route's all-day value, the number the lists and the map filter use.
  const directionFallback = allDayH ?? (typeof directionH === 'number' ? directionH : undefined);
  // #1142 (CIV-1018): an uneven period reads typical to worst ("every 5–18 min") on the main stretch's row, its number the
  // direction's worst wait, as the filter and colour use. A tail's own value stays (the direction's is the trunk's).
  const periodKey = period as keyof NonNullable<ShapeProperties['stretchPeriodTypical']>;
  const typical = period !== 'all' ? d.stretchPeriodTypical?.[periodKey] : undefined;
  const worst = period !== 'all' ? d.stretchPeriodHeadway?.[periodKey] : undefined;
  const uneven = stretchMode && hoveredHour == null && d.stretchRole === 'main' && variantH === undefined && allDayH == null
    && typeof typical === 'number' && typeof worst === 'number' && typical < worst
    ? { typical, worst }
    : undefined;
  const pooledH = hoveredHour == null && allDayH == null && variantH === undefined ? ctx.pooledMainH : undefined;
  // #1267: Overnight reads the Night Service verdict, which grades the whole route: a row the Night mode lights, of a
  // direction that passes, shows the route's number; any other row none (NYC subway S's 42 St shuttle stops at night
  // while its other pieces run). Never the row's own 2-6 AM trips, a range or part-period words, so a card cannot say
  // "every 71" beside Night Service 30 (TTC 301).
  const nightRow = period === 'overnight' && stretchMode && hoveredHour == null && d.directionFilterHeadwayByPeriod !== undefined;
  const nightH = nightRow ? overnightRowNumber(d, contract) : undefined;
  const displayH = nightRow ? nightH! : variantH !== undefined ? variantH : pooledH ?? uneven?.worst ?? directionFallback ?? ownH;
  return { variantH, trips, directionH, allDayH, uneven, pooledH, nightRow, nightH, displayH };
}

/**
 * CIV-4255: "the filter finds no regular cadence though the route runs, the row says so instead of the number, everywhere:
 * 'Irregular' on cards" (rules-frequency.md, Ryan 2026-10-31, CIV-1238). A row whose number the map gives no colour value
 * (routeFilterColourHeadway null) reads Irregular, as the map shows no line for it (CTA 35 late read "every 22").
 * Not here: All day, the hovered hour, Overnight (the Night Service rules, #1267), a row with no number, and a row whose
 * number is its direction's filter value (the direction-level question is its own item, CIV-4263), and a row whose words say
 * when its service starts or stops ("every 30 min until 12:43 AM", #934 / D6; rules-frequency: such a row "keeps its number";
 * CIV-4269), and a route the map gives no figure for another reason (routeNoFigureReason), and a starting leg's row, read by
 * its own trips at its start (isStartingLegRow, CIV-5133).
 * The CIV-3800 B reading
 * (ownDirectionReading) runs after this, on rows that read no number, so it is unchanged.
 */
/**
 * CIV-5133 (Transit-Atlas/Atlas-Internal#1545): the card's row for buses that start partway along the route (a starting leg,
 * "from River Rd @ Centre St", CIV-4956), which routeCardModel builds from a branch piece with no feature of its own.
 */
export const STARTING_LEG_STOP_PREFIX = 'piece';
export const startingLegStopOrder = (index: number) => [`${STARTING_LEG_STOP_PREFIX}${index}`];
export function isStartingLegRow(d: Pick<ShapeProperties, 'stretchRole' | 'routeVariant' | 'stopOrder'>): boolean {
  return d.stretchRole === 'tail' && typeof d.routeVariant === 'string' && d.routeVariant.startsWith('from ') && (d.stopOrder?.[0] ?? '').startsWith(STARTING_LEG_STOP_PREFIX);
}

/** CIV-5512: the map gives this row's route no colour value for its cadence in the period (CIV-4255's test, without a row number to compare). */
export function mapGivesNoValue(d: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all' || period === 'overnight' || d.routeNoFigureReason != null || isStartingLegRow(d)) return false;
  return routeFilterColourHeadway(d, period) == null;
}

function mapHasNoCadence(d: ShapeProperties, period: TimePeriod, number: RowNumber, edgeText: string | undefined): boolean {
  const { displayH, nightRow, allDayH, directionH, variantH, pooledH, uneven } = number;
  if (period === 'all' || period === 'overnight' || nightRow || allDayH != null || displayH == null || edgeText != null) return false;
  // The map gives the route no figure for a reason that is not its cadence (routeNoFigureReason: service that differs by weekday,
  // no stretch, on demand): that is no verdict on the row's spacing (SEPTA T1 weekday AM peak runs every 8).
  if (d.routeNoFigureReason != null) return false;
  // CIV-5133 (#1545; Ryan, 2026-12-11, picked 1, "1 and next?"): a starting leg is judged by its own trips at its start, not by
  // the full pattern's map colour (TransLink 314 weekday midday "from River Rd @ Centre St: every 62", trips at 9:25, 10:21, 11:17,
  // 12:15, 1:17 and 2:19 beside a direction the map gives no value).
  if (isStartingLegRow(d)) return false;
  // The direction's value, read directly: rowNumber sets directionH only when the row has no own number, and a row's own number can equal it.
  const directionValue = typeof directionH === 'number' ? directionH : d.directionFilterHeadwayByPeriod?.[period as keyof NonNullable<ShapeProperties['directionFilterHeadwayByPeriod']>];
  const fromDirectionValue = variantH === undefined && pooledH === undefined && uneven === undefined && typeof directionValue === 'number' && displayH === directionValue;
  if (fromDirectionValue) return false;
  return routeFilterColourHeadway(d, period) == null;
}

/** Step 2 output: the row's words and the flags that choose them. */
interface RowWords {
  edgeText: string | undefined;
  /** CIV-6523: the minutes the edge that wrote `edgeText` names as worked out. */
  estimated?: readonly number[];
  headwayLabel: string | undefined;
  rowNoRegular: boolean;
  isLimited: boolean;
  mapNoCadence: boolean;
}

/** Step 2: the row's words: edge text, the headway label, and whether it reads no regular service or limited. */
function rowWords(d: ShapeProperties, ctx: RouteCardRowContext, number: RowNumber): RowWords {
  const { period, hoveredHour, noRegularService } = ctx;
  const { variantH, trips, directionH, allDayH, uneven, pooledH, nightRow, nightH, displayH } = number;
  // #934 and D6: the main stretch's row names a late start, an early end or one gap inside
  // steady service, in place of a long wait or "limited"; the dot keeps the filter's colour unless that wait is over an hour
  // (CIV-4318, edgeWaitColour).
  // A period that is one gap between a few departures (#955) has no cadence to word.
  // CIV-4190: a one-off pattern (tier 'span') the map leaves grey gets no number on its row, in its words either (CIV-1959:
  // "one-off trips get no number"); its row stays where it is. A pooled row speaks for every pattern on its stretch, so it keeps its own.
  // CIV-4190 skips a route under Ryan's own CIV-4201 reading (CARTA XP1's span rows read "every 28–32"): his later, more specific pick.
  const oneOffNoNumber = !nightRow && hoveredHour == null && d.tier === 'span' && displayH != null && pooledH === undefined && variantH === undefined && allDayH == null && !ownBusesRangeRoute(d);
  const edgeText = !nightRow && hoveredHour == null && variantH === undefined && allDayH == null && !oneOffNoNumber ? trips.partPeriod : undefined;
  // #962: a row whose number would be its unsteady direction's worst wait reads no regular service.
  const fallbackUnsteady = !nightRow && displayH === directionH && pooledH === undefined && !uneven && allDayH == null
    && variantH === undefined && unsteadyDirectionFallback(d, period, trips);
  // The stop card's rule (hasRegularServiceInPeriod), so the two cards agree. #954: when
  // the route has no regular cadence in the period, a row still shows its own direction
  // value when it has one (SF Muni 8 PM: Fisherman's Wharf every 8), on data that carries
  // the one-gap flag; every other row, and All day, reads as the route does. #955: a number
  // that is one gap between a few departures is not a cadence (TTC 10 weekday midday to
  // Victoria Park, 09:07 then 14:22: "every 315"); a row with a steady value of its own keeps it.
  // CIV-1069: a headsign that does not run itself in the period reads Irregular, not the stop's other trips.
  const mapNoCadence = !nightRow && hoveredHour == null && mapHasNoCadence(d, period, number, edgeText);
  const rowNoRegular = nightRow ? nightH == null || trips.noOwnService : hoveredHour == null && (
    (noRegularService && (period === 'all' || d.stretchPeriodOneGap === undefined || !hasRegularServiceInPeriod(d, period) || displayH == null))
    || isOneGapRow(d, period)
    || fallbackUnsteady
    // CIV-6775: 1 to 3 buses over an hour apart give no number; words that say when they start or stop keep theirs (CIV-4873, WestCAT J).
    || (edgeText == null && typeof displayH === 'number' && (uneven != null || displayH === directionH) && pooledH === undefined && allDayH == null && variantH === undefined && tooFewForDirectionNumber(d, period, displayH, uneven == null))
    || (trips.noOwnService && variantH === undefined && allDayH == null)
    // #1909: a pooled row speaks for every pattern on its stretch, so its own trips' spacing is no verdict on it (Broome 35
    // Saturday eastbound: two same-path patterns every 120 each, every 60 together).
    || (trips.waitNotCadence === true && pooledH === undefined)
    || mapNoCadence
    || oneOffNoNumber);
  const isLimited = rowNoRegular
    ? true
    : displayH == null && hoveredHour == null && routeCardDisplayLimited(d, period);
  const headwayLabel = !nightRow && hoveredHour == null && variantH === undefined
    ? (edgeText ?? (uneven ? frequencyText(uneven.typical, uneven.worst, 'about', { settledRule: UNEVEN_PERIOD_RULE })
      // CIV-2232: evenly spaced trips over an hour apart read shortest to longest gap ("every 58–71 min").
      : trips.range && displayH === trips.value && !rowNoRegular ? frequencyText(trips.range.low, trips.range.high, 'about', { settledRule: EVEN_TRIPS_PAST_HOUR_RULE }) : undefined))
    : undefined;
  // partPeriodEdge is set only where `partPeriod` is that edge's own words, so a gap or range reading names none.
  const estimated = edgeText != null ? estimatedOfEdge(trips.partPeriodEdge) : undefined;
  return { edgeText, headwayLabel, rowNoRegular, isLimited, mapNoCadence, ...(estimated ? { estimated } : {}) };
}

/** Step 1 (continued): the number the row shows (its words' number where they name one), its "then" number and its trunk/range value. */
function rowShownNumbers(
  number: RowNumber,
  words: RowWords,
  ctx: Pick<RouteCardRowContext, 'hoveredHour' | 'oneRowMainH'>,
): { shownHeadway: number | undefined; shownThen: number | undefined; trunkHeadway: number | null | undefined } {
  const { variantH, trips, allDayH, uneven, nightRow, displayH } = number;
  const { edgeText, rowNoRegular } = words;
  // CIV-1251 (Ryan, 2026-11-01): a branch row shows only its own number; the Shared stretch row gives the shared number.
  // CIV-1447 (Ryan, 2026-11-13): a branch row that is its direction's only row has no Shared stretch row above it, so it
  // reads the range from the main stretch to itself ("every 15–54 min"), unless it has words of its own (a late start, an
  // early end, a gap or an uneven period). The row draws the range only where the branch is slower (headwayRangeShown).
  const ownWords = edgeText != null || uneven != null;
  const trunkHeadway = ctx.hoveredHour == null && !nightRow && variantH === undefined && allDayH == null && !ownWords ? ctx.oneRowMainH : undefined;
  // CIV-1579 (Ryan, 2026-11-15, option 1): an end of the row's line under the branch rule's minimum (D1: 5 stops and 1 km)
  // that runs slower keeps the row at the route's own number, the same number as the route list and chooser; the map's
  // section colours show the slow end. (CIV-1595 had read it as a range, or one big slow number such as TTC 927's "every 306".)
  const shownHeadway = rowNoRegular ? undefined : (edgeText != null && trips.partPeriodEvery != null ? trips.partPeriodEvery : uneven ? uneven.worst : displayH ?? undefined);
  const shownThen = edgeText != null && !rowNoRegular && trips.partPeriodThen != null ? trips.partPeriodThen : undefined;
  return { shownHeadway, shownThen, trunkHeadway };
}

/**
 * CIV-4318 (#2205, Ryan's pick 1, 2026-12-06): "A card row with an until or from time, whose longest wait in the period is over
 * an hour, takes its colour from that wait, not from its buses' spacing. Its words stay as they are." Before, the colour followed
 * the line and painted hours with no bus (TTC 927D weekday midday took the top colour, its first bus at 2:29 PM). Card only: the
 * map line, the filter and dimming keep their values. The longest wait is read from the edge the words name (periodEdgeLongestWait:
 * the period's start to the first bus, or the last bus to its end), or the row's number where that is longer. The row's number
 * alone missed it: under "from"/"until" words it is often the buses' spacing (927D's 10), so 927D kept the top colour.
 */
function edgeWaitColour(number: RowNumber, words: RowWords, period: TimePeriod): number | undefined {
  if (words.edgeText == null || words.rowNoRegular || period === 'all') return undefined;
  const edge = number.trips.partPeriodEdge;
  const edgeWait = edge != null && number.trips.partPeriod === words.edgeText ? periodEdgeLongestWait(edge, period as PeriodKey) : 0;
  const wait = Math.max(edgeWait, typeof number.displayH === 'number' ? number.displayH : 0);
  return wait > PERIOD_COVERAGE_MAX_HEADWAY ? wait : undefined;
}

/** Step 3: the row's colour (the dot's filter headway) and whether the frequency filter dims it. */
function rowColour(
  d: ShapeProperties,
  ctx: RouteCardRowContext,
  rowNoRegular: boolean,
  shownHeadway: number | undefined,
  edgeWait?: number,
): { colorHeadway: number | null | undefined; dimmed: boolean } {
  const { period, hoveredHour, maxHeadway } = ctx;
  // Dimming and colour follow the one frequency rule (worst direction decides),
  // exactly as the map does; the row's own cadence stays display-only (#564).
  // CIV-3685: the dot reads the line's colour headway, so it follows the filter (edge-wait mask included) as the line does.
  const branchFilterHeadway = routeFilterColourHeadway(d, period);
  const dimmed = maxHeadway !== Infinity && !featurePassesHeadwayFilter(d, period, maxHeadway);
  const dotHeadway = ctx.sectionColours && typeof branchFilterHeadway === 'number' && shownHeadway != null
    ? Math.max(branchFilterHeadway, shownHeadway)
    : branchFilterHeadway;
  return { colorHeadway: hoveredHour == null && !rowNoRegular ? edgeWait ?? dotHeadway : undefined, dimmed };
}
