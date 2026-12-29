import type { ShapeProperties, TimePeriod } from './cardTypes';
import { medianHeadway } from './segmentStats';
import { HEADWAY_NO_SERVICE_FROM } from './rules/limits';
import { isHourInPeriod, PERIOD_KEYS } from './config';
import { filterHeadway, hourlyHeadways } from './routeReadingFields';
import { pairedTripSafeHeadway } from './pairedTripFloor';
import { frequencyShown, frequencyWithLowText, type FrequencyShownOptions } from './frequencyDisplay';
import { ESTIMATED_TIME_PREFIX, IRREGULAR_PERIOD_SHORT_LABEL } from './noticeCopy';
import { clockTimeMatcher, estimatedClockTest } from './timeText';
import { tierOfHeadway } from './colors';
import { routeCardDisplayHeadway, hasDirectionPeriodService, rowIrregularInPeriod, rowTooFewInPeriod } from './rowHeadwayRules';
import { routeFilterAllDayContract, routeFilterContract, routeValueIsOneGap } from './routeContract';
import type { PeriodEdge } from './periodEdgeWords';

// CIV-4109: the rules and the edge-words readers moved out; the names still imported from here are re-exported.
export { rowIrregularInPeriod, routeCardDisplayHeadway, hasDirectionPeriodService } from './rowHeadwayRules';
export { routeCardPeriodShapeText, rowReadsPeriodEdge, earlyBusesNamed, periodEdgeText, mainStretchEdge, partPeriodText, type PeriodEdge } from './periodEdgeWords';
export { pairedTripPeriodFloor, pairedTripSafeHeadway } from './pairedTripFloor';

/**
 * Whether a route card row shows "limited" instead of a cadence. Shares
 * routeCardDisplayHeadway's rule: in a specific period the row has service but
 * no trustworthy cadence; on the internal 'all' path (no screen picks it) the branch is infrequent-tier (#708).
 */
export function routeCardDisplayLimited(p: ShapeProperties, period: TimePeriod): boolean {
  if (routeCardDisplayHeadway(p, period) != null) return false;
  if (period === 'all') return p.tier === 'infrequent';
  return hasDirectionPeriodService(p, period);
}

/**
 * Whether this row itself runs in the period as non-span service. Unlike hasDirectionPeriodService,
 * it ignores the route-wide worst-direction stamp, which every row of the route carries. Span
 * patterns are left out, as in the frequency filter's worst-direction pool.
 */
function rowRunsInPeriod(p: ShapeProperties, period: TimePeriod): boolean {
  if (p.tier === 'span') return false;
  if (period === 'all') return true;
  // Not maxGapByPeriod: it also measures the wait before or after a period with no trips at all.
  if (p.periodCoverageHeadway?.[period] != null || p.headwayByPeriod?.[period] != null) return true;
  return Object.entries(hourlyHeadways(p) ?? {}).some(([hour, value]) => value != null && isHourInPeriod(Number(hour), period));
}

/** The longest gap a steady infrequent-tier row may have and still speak for its direction. */
const LIST_STEADY_INFREQUENT_MAX_GAP = 30;

/**
 * One row's value for the route list: the card's cadence, or, for an infrequent-tier row the
 * card hides for its longest gap, the period median when that period is marked steady and its
 * longest gap is 30 min or less. Without this, the card's gate made whole directions read
 * "limited" in lists once the slower direction decides (TransLink 99 B-Line, R2, R5).
 */
function routeListRowHeadway(p: ShapeProperties, period: TimePeriod): number | null {
  const card = routeCardDisplayHeadway(p, period);
  if (card != null || period === 'all' || !rowIrregularInPeriod(p, period)) return card;
  if (rowTooFewInPeriod(p, period)) return null;
  if (p.headwayByPeriodSustained?.[period] !== true) return null;
  const median = p.headwayByPeriod?.[period];
  const longestGap = p.maxGapByPeriod?.[period];
  if (median == null || longestGap == null || longestGap > LIST_STEADY_INFREQUENT_MAX_GAP) return null;
  return pairedTripSafeHeadway(p, period, median);
}

/** A shared stretch must cover at least this share of the direction's longest pattern to speak for it. */
const SHARED_STRETCH_MIN_SHARE = 0.5;

/**
 * The combined cadence on a direction's shared stretch, where its branches alternate (GO Lakeshore
 * West westbound: every 30 to Aldershot, every 60 on each branch). The pipeline pools every
 * pattern's departures at the stops they share (sharedStops, CIV-82); this takes the median of
 * those pooled period values. Null when the stretch covers under half of the longest pattern
 * (a few shared stops near a terminal never speak for the route), when fewer than half its stops
 * have a steady pooled value, or for All day.
 */
function directionSharedHeadway(rows: readonly ShapeProperties[], period: TimePeriod): number | null {
  if (period === 'all') return null;
  const index = PERIOD_KEYS.indexOf(period);
  const longest = Math.max(0, ...rows.map(row => row.stopOrder?.length ?? 0));
  if (index < 0 || longest === 0) return null;
  for (const row of rows) {
    const stops = Object.values(row.sharedStops ?? {});
    if (stops.length === 0 || stops.length < longest * SHARED_STRETCH_MIN_SHARE) continue;
    const values = stops
      .filter(stop => stop.periods?.[index] != null && !stop.unsustained?.includes(period))
      .map(stop => stop.periods![index] as number)
      .sort((a, b) => a - b);
    if (values.length === 0 || values.length * 2 < stops.length) continue;
    // CIV-4879: the shared median (two middle values averaged), not the lower middle value; 0 of 205,272 route-periods change
    // (Atlas-Internal studies/2026-12-11-civ-4879-shared-median).
    return medianHeadway(values);
  }
  return null;
}

interface RouteListCadence {
  /** The slower direction's number, on the map's own rule (filterHeadway): what lists sort and colour by. */
  headway: number | null;
  /** The slower direction's cadence with shared stretches combined, only when lower than headway. */
  shared: number | null;
}

export function routeListCadence(features: readonly ShapeProperties[], period: TimePeriod): RouteListCadence {
  // The filter's own value for the route (frequency focus): lists never show a number the map's filter disagrees with, and show
  // the D1 range ("every 8–25") as the shared-stretch range: its low end is the best stretch, its high end the filter value.
  const contract = routeFilterContract(features, period);
  if (contract) {
    // #955: a route value that is one gap between a few departures is no cadence.
    if (routeValueIsOneGap(features, period)) return { headway: null, shared: null };
    const { filterValue, range } = contract;
    return { headway: filterValue, shared: filterValue != null && range && range[0] < filterValue ? range[0] : null };
  }
  if (period === 'all') {
    const allDay = routeFilterAllDayContract(features);
    if (allDay) return { headway: allDay.filterValue, shared: null };
  }
  const byDirection = new Map<number | null, ShapeProperties[]>();
  for (const feature of features) {
    const direction = feature.directionId ?? null;
    (byDirection.get(direction) ?? byDirection.set(direction, []).get(direction)!).push(feature);
  }
  let slowest: number | null = null;
  let slowestShared: number | null = null;
  let sawPooled = false;
  for (const rows of byDirection.values()) {
    const values = rows
      .map(feature => routeListRowHeadway(feature, period))
      .filter((value): value is number => value != null);
    if (values.length === 0) {
      if (rows.some(feature => rowRunsInPeriod(feature, period))) return { headway: null, shared: null };
      continue;
    }
    // Whether the direction has a number to show is decided above (the row rules, #708/#821). The
    // number itself is the map's: the same value the frequency filter compares (filterHeadway,
    // stamped worst direction), falling back to the best row's cadence when the map has none.
    // The shared-stretch range is display only: it appears only where a direction's branches alternate
    // on a shared stretch (a pooled value), so the map's number alone never invents one.
    const bestRow = Math.min(...values);
    const filterValues = rows
      .map(feature => filterHeadway(feature, period))
      .filter((value): value is number => value != null);
    const best = filterValues.length > 0 ? Math.min(...filterValues) : bestRow;
    const pooled = directionSharedHeadway(rows, period);
    if (pooled != null) sawPooled = true;
    const combined = pooled != null ? Math.min(pooled, bestRow) : bestRow;
    slowest = slowest == null ? best : Math.max(slowest, best);
    slowestShared = slowestShared == null ? combined : Math.max(slowestShared, combined);
  }
  return { headway: slowest, shared: sawPooled && slowest != null && slowestShared != null && slowestShared < slowest ? slowestShared : null };
}

/**
 * The route list number: the map's own value (filterHeadway, the stamped worst-direction
 * number), so a list, an agency page and a map colour never disagree about one route. The
 * per-branch number belongs to the route card only. Whether a route shows a number at all still
 * follows the row rules: within a direction any branch with a real cadence counts, so an
 * infrequent short-turn never hides the main pattern (#708). Across directions the slower one wins. A direction that runs in the period but has no
 * trustworthy cadence (one AM trip against a peak-direction cluster) leaves the route with no
 * number, so lists show "limited". A direction with no trips in the period, or only span-pattern
 * trips, is skipped, so a one-way peak service still shows its own cadence.
 */
export function routeListDisplayHeadway(features: readonly ShapeProperties[], period: TimePeriod): number | null {
  return routeListCadence(features, period).headway;
}

/**
 * Whether a route list row (sidebar lists, agency card, nearby routes) shows
 * "Irregular" for having no number (CIV-7451), in any period, using the route card's rule. Within a direction any branch
 * with a real cadence wins, so an infrequent short-turn never hides the main pattern's
 * number (#708); a direction that runs with no cadence makes the route limited (#821).
 */
export function routeListDisplayLimited(features: readonly ShapeProperties[], period: TimePeriod): boolean {
  // No regular cadence (the filter's null) is its own wording, not "limited".
  // The filter's null (runs or not) means no number and no "limited" either.
  const contract = routeFilterContract(features, period);
  if (contract != null && contract.filterValue == null) return false;
  if (routeValueIsOneGap(features, period)) return false;
  // Internal 'all' path: no all-day value is "limited" when a direction does not run at midday (step 6), else no number.
  const allDay = period === 'all' ? routeFilterAllDayContract(features) : undefined;
  if (allDay) return allDay.filterValue == null && allDay.limited;
  return routeListDisplayHeadway(features, period) == null
    && features.some(feature => routeCardDisplayLimited(feature, period));
}

/** The words every card and list shows where the filter says a route has no regular cadence in the period (D2, D3 in noticeCopy). */
export { IRREGULAR_PERIOD_SHORT_LABEL };

/** The filter says the route has no regular cadence in this period: lists and cards say IRREGULAR_PERIOD_SHORT_LABEL, never a number. */
export function routeListNoRegularService(features: readonly ShapeProperties[], period: TimePeriod): boolean {
  const contract = routeFilterContract(features, period);
  return (contract != null && contract.filterValue == null && contract.runs) || routeValueIsOneGap(features, period);
}

export interface RouteListDisplay {
  headway: number | null;
  limited: boolean;
  /** The filter's null for a route that does run in the period: show "Irregular". */
  noRegular?: boolean;
  /** CIV-7749: noRegular only because Atlas counts a trip in the period: Atlas Studio gives the count, and an agency stays "rush hour only". */
  tripsOnly?: true;
  /** CIV-6775: with no number, the card's own words where every row of it gives the same trips ("3 trips from 3–7 PM"), in place of "Irregular". */
  tripsText?: string;
  /** Lower end of a display-only range on the shared stretch; absent when there is none or the range rule hides it. */
  sharedHeadway?: number;
  /** CIV-2909: the range is wider than RANGE_MAX_RATIO and shows because its slow line has its own number; show it as is. */
  wideRange?: true;
  /** CIV-1447: the number the dot is coloured by, where the card colours slower than `headway` (its rows' filter numbers); HEADWAY_NO_SERVICE_FROM (grey) where the map has no number (#2196). */
  colorHeadway?: number;
  /** Compare (CIV-844): each map's own reading of the route, for "A every 3 · B every 4". */
  compare?: { A: RouteListDisplay; B: RouteListDisplay };
  /**
   * #1292: the late start or early end that sets the route's value, in the route card's words ("every 9 min from 7:12 AM"),
   * so a list never shows the full-period wait ("every 72") the card already explains. The number stays the filter's.
   */
  edgeText?: string;
  /** CIV-6903: edgeText's clock times Atlas worked out (minutes); a list marks them "about", as the route card does (CIV-6221). */
  estimated?: readonly number[];
  /** The edge behind edgeText, for data that is rendered later (agency pages). */
  edge?: PeriodEdge;
}

/** Words that open with a capital ("At 9:02 AM, then every 15 min") read on from the side's letter: "A at 9:02 AM, ...". */
const afterLetter = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/**
 * CIV-6903: a route's reading as one side of a compare row, which has room for a number only. A row that names its early buses because the
 * map grades it past the last tier ("At 7:20 AM, then every 15 min from 7:50 AM", grey dot) stays Irregular there: "A every 15 min" alone
 * would hide the wait.
 */
export function compareSide(display: RouteListDisplay): RouteListDisplay {
  const named = display.edge?.before != null && display.colorHeadway != null && display.colorHeadway < HEADWAY_NO_SERVICE_FROM && tierOfHeadway(display.colorHeadway) === 'infrequent';
  return named ? { headway: null, limited: false, noRegular: true } : display;
}

/**
 * One compare side in a list row (CIV-844, Ryan's format "A every 3 · B every 4"): the side's letter, then the words the
 * list row has without Compare (routeListCellText): its number, its range ("A every 15–30 min", CIV-6944), or the words that name its
 * late start or early end (Atlas-Internal#2148); or "Irregular". Null when the route has nothing on that side.
 */
export function compareSideListText(label: 'A' | 'B', display: RouteListDisplay): string | null {
  if (display.headway != null && display.headway < HEADWAY_NO_SERVICE_FROM) return `${label} ${afterLetter(routeListCellText(display)!)}`;
  if (display.noRegular || display.limited) return `${label} ${routeListNoNumberText(display)}`;
  return null;
}

/**
 * #1674: a route's typical wait in a period, from its list reading: the number the map colours and filters the route by
 * (its least frequent part), or null when the route has no regular service then. One source for the MCP's route_frequency
 * (waitMinutes) and schedule_changes (each side's figure), so the two never disagree on one schedule.
 */
export function routeWaitMinutes(display: RouteListDisplay): number | null {
  return display.headway != null && display.headway < HEADWAY_NO_SERVICE_FROM ? display.headway : null;
}

/**
 * CIV-1300: the words a list row shows for a route in a period, from routeListDisplay: the card's own words, its number or
 * range, or "Irregular" where it has no number. Null where the row shows nothing. Agency pages store these (`text`).
 */
export function routeListCellText(display: RouteListDisplay, compact = false): string | null {
  if (display.headway != null && display.headway < HEADWAY_NO_SERVICE_FROM) return display.edgeText ?? routeListHeadwayText(display.headway, display.sharedHeadway, compact, display);
  return display.noRegular ? routeListNoNumberText(display) : null;
}

/** What a list row with no number says: its card's trips where the card says one thing (CIV-6775), else "Irregular". */
export function routeListNoNumberText(display: Pick<RouteListDisplay, 'tripsText'>): string {
  return display.tripsText ?? IRREGULAR_PERIOD_SHORT_LABEL;
}

/**
 * The badge words on the agency card's and Near You's route rows (CIV-3751): the card's words, else the list's range where
 * the row has one. Undefined leaves the badge its own number.
 */
export function routeListBadgeLabel(display: Pick<RouteListDisplay, 'headway' | 'sharedHeadway' | 'edgeText' | 'wideRange' | 'estimated'>): string | undefined {
  if (display.headway == null) return undefined;
  return listEdgeText(display.edgeText, display.estimated) ?? (display.sharedHeadway != null ? routeListHeadwayText(display.headway, display.sharedHeadway, false, display) : undefined);
}

/**
 * CIV-6903: a list row's words with the clock times Atlas worked out marked "about", as the route card marks them (CIV-6221). Plain text,
 * without the card's hint: the whole row is one button, and a hint inside it would take the press that opens the route.
 */
export function listEdgeText(text: string | undefined, estimated: readonly number[] | undefined): string | undefined {
  if (!text || !estimated?.length) return text;
  const isEstimated = estimatedClockTest(estimated);
  return text.replace(clockTimeMatcher(), time => (isEstimated(time) ? `${ESTIMATED_TIME_PREFIX}${time}` : time));
}

/** The flag a list row's range is read with (routeListDisplay): CIV-2909's wide range (CIV-2967's widening sets it too). */
export type ListRangeFlags = Pick<RouteListDisplay, 'wideRange' | 'estimated'>;

/**
 * CIV-3751: how frequencyDisplay reads a list row's range. A wide range (CIV-2909, and CIV-2967's widening to the map's wait)
 * lifts only the ratio cap; the 5-minute checks still apply, as before. Any other range is the one range rule.
 */
export function listRangeOptions(flags: ListRangeFlags | boolean = false): FrequencyShownOptions {
  const f: ListRangeFlags = typeof flags === 'boolean' ? (flags ? { wideRange: true } : {}) : flags;
  return f.wideRange ? { maxRatio: Infinity } : {};
}

/**
 * List text for a route's cadence: "every 30–60 min" with a shared-stretch range, else "every N
 * min". Compact drops "every" from the range so it fits a narrow table cell ("30–60 min"); a single number keeps it.
 * The range decision and the words are frequencyDisplay's (CIV-3751); `range` is the row's flags (or CIV-2909's wide flag).
 */
export function routeListHeadwayText(headway: number, sharedHeadway?: number | null, compact = false, range: ListRangeFlags | boolean = false): string {
  const options = listRangeOptions(range);
  const shown = frequencyShown(sharedHeadway, headway, options)?.top != null;
  return frequencyWithLowText(headway, sharedHeadway, compact && shown ? 'everyCompact' : 'every', options);
}
