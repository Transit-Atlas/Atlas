import type { ShapeProperties, TimePeriod } from './cardTypes';
import { featurePassesHeadwayFilter, routeFilterColourHeadway } from './routeHeadwayFilter';
import { routeCardDisplayLimited } from './effectiveHeadway';
import { frequencyText } from './frequencyDisplay';
import { branchDisplayHourHeadway } from './routeFacts';
import { rowStretchHourValue, rowTrips, unsteadyDirectionFallback } from './rowTrips';
import { hasRegularServiceInPeriod, isOneGapRow, variantRowHeadway, type RouteContract } from './stretchCard';
import { rowRunsThroughNight } from './nightService';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import type { PeriodKey } from './config';

/** The card-level facts every row of the route card reads (CIV-992). */
export interface RouteCardRowContext {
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
  /** #934 / D6: a late start, an early end or one gap inside steady service, in place of a long wait. */
  edgeText: string | undefined;
  /** The text beside or under the number. */
  headwayLabel: string | undefined;
  /** The number the row shows: its words' number where its words name one (CIV-1199), else its headway. */
  shownHeadway?: number;
  /** #1771: the later number of words that name a change partway ("…, then every 6 min"), where they do. */
  shownThen?: number;
  /** The filter's colour for the row's dot. */
  colorHeadway: number | null | undefined;
  trunkHeadway: number | null | undefined;
  dimmed: boolean;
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
export function ownDirectionReading(d: ShapeProperties, period: TimePeriod): { every: number; words?: string } | null {
  if (period === 'all' || period === 'overnight') return null;
  const key = period as PeriodKey;
  if ((d.rowOwnArrivalsByPeriod?.[key] ?? 0) < MIN_SCHEDULE_DEPARTURES) return null;
  const t = rowTrips(d, period, { stretch: false, branchReadings: true });
  if (t.noOwnService || t.waitNotCadence || t.irregularPastHour) return null;
  const words = t.partPeriod != null && t.partPeriodEvery != null ? t.partPeriod : undefined;
  const every = words != null ? t.partPeriodEvery : t.value != null && d.headwayByPeriodSustained?.[key] === true && t.value <= PERIOD_COVERAGE_MAX_HEADWAY ? t.value : null;
  return every == null ? null : { every, ...(words != null ? { words } : {}) };
}

export function routeCardRowValue(d: ShapeProperties, ctx: RouteCardRowContext): RouteCardRowValue {
  const value = rowValueOf(d, ctx);
  // The row is blank only when it reads no number, no Irregular or Limited words and no no-trips words, on a direction whose
  // filter value is null (variantRowValue null).
  if (value.headway != null || value.isLimited || value.rowNoRegular || ctx.hoveredHour != null || ctx.period === 'all' || variantRowValue(d, ctx.period) !== null) return value;
  const own = ownDirectionReading(d, ctx.period);
  return own ? { ...value, displayH: own.every, headway: own.every, shownHeadway: own.every, edgeText: own.words, headwayLabel: own.words } : value;
}

function rowValueOf(d: ShapeProperties, ctx: RouteCardRowContext): RouteCardRowValue {
  const number = rowNumber(d, ctx);
  const words = rowWords(d, ctx, number);
  const shown = rowShownNumbers(number, words, ctx);
  const colour = rowColour(d, ctx, words.rowNoRegular, shown.shownHeadway);
  return {
    displayH: number.displayH,
    headway: words.rowNoRegular ? undefined : number.displayH ?? undefined,
    shownHeadway: shown.shownHeadway,
    ...(shown.shownThen != null ? { shownThen: shown.shownThen } : {}),
    isLimited: words.isLimited,
    rowNoRegular: words.rowNoRegular,
    edgeText: words.edgeText,
    headwayLabel: words.headwayLabel,
    colorHeadway: colour.colorHeadway,
    trunkHeadway: shown.trunkHeadway,
    dimmed: colour.dimmed,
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
  const trips = rowTrips(d, period, { stretch: ctx.stretchValues !== false, branchReadings: ctx.branchReadings, stretchRunByOthers: runByOthers || underSharedWords, ownWordsUnderShared: underSharedWords });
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

/** Step 2 output: the row's words and the flags that choose them. */
interface RowWords {
  edgeText: string | undefined;
  headwayLabel: string | undefined;
  rowNoRegular: boolean;
  isLimited: boolean;
}

/** Step 2: the row's words: edge text, the headway label, and whether it reads no regular service or limited. */
function rowWords(d: ShapeProperties, ctx: RouteCardRowContext, number: RowNumber): RowWords {
  const { period, hoveredHour, noRegularService } = ctx;
  const { variantH, trips, directionH, allDayH, uneven, pooledH, nightRow, nightH, displayH } = number;
  // #934 and D6: the main stretch's row names a late start, an early end or one gap inside
  // steady service, in place of a long wait or "limited"; the dot keeps the filter's colour.
  // A period that is one gap between a few departures (#955) has no cadence to word.
  // CIV-4190: a one-off pattern (tier 'span') the map leaves grey gets no number on its row, in its words either (CIV-1959:
  // "one-off trips get no number"); its row stays where it is. A pooled row speaks for every pattern on its stretch, so it keeps its own.
  const oneOffNoNumber = !nightRow && hoveredHour == null && d.tier === 'span' && displayH != null && pooledH === undefined && variantH === undefined && allDayH == null;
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
  const rowNoRegular = nightRow ? nightH == null || trips.noOwnService : hoveredHour == null && (
    (noRegularService && (period === 'all' || d.stretchPeriodOneGap === undefined || !hasRegularServiceInPeriod(d, period) || displayH == null))
    || isOneGapRow(d, period)
    || fallbackUnsteady
    || (trips.noOwnService && variantH === undefined && allDayH == null)
    // #1909: a pooled row speaks for every pattern on its stretch, so its own trips' spacing is no verdict on it (Broome 35
    // Saturday eastbound: two same-path patterns every 120 each, every 60 together).
    || (trips.waitNotCadence === true && pooledH === undefined)
    || oneOffNoNumber);
  const isLimited = rowNoRegular
    ? true
    : displayH == null && hoveredHour == null && routeCardDisplayLimited(d, period);
  const headwayLabel = !nightRow && hoveredHour == null && variantH === undefined
    ? (edgeText ?? (uneven ? frequencyText(uneven.typical, uneven.worst, 'about', { settledRule: UNEVEN_PERIOD_RULE })
      // CIV-2232: evenly spaced trips over an hour apart read shortest to longest gap ("every 58–71 min").
      : trips.range && displayH === trips.value && !rowNoRegular ? frequencyText(trips.range.low, trips.range.high, 'about', { settledRule: EVEN_TRIPS_PAST_HOUR_RULE }) : undefined))
    : undefined;
  return { edgeText, headwayLabel, rowNoRegular, isLimited };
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

/** Step 3: the row's colour (the dot's filter headway) and whether the frequency filter dims it. */
function rowColour(
  d: ShapeProperties,
  ctx: RouteCardRowContext,
  rowNoRegular: boolean,
  shownHeadway: number | undefined,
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
  return { colorHeadway: hoveredHour == null && !rowNoRegular ? dotHeadway : undefined, dimmed };
}
