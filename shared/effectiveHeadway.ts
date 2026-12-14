import type { ShapeProperties, TimePeriod } from './cardTypes';
import { medianHeadway } from './segmentStats';
import { HEADWAY_NO_SERVICE_FROM } from './rules/limits';
import { isHourInPeriod, PERIOD_KEYS, type PeriodKey } from './config';
import { filterHeadway, hourlyHeadways } from './routeReadingFields';
import { pairedTripSafeHeadway } from './pairedTripFloor';
import { copyPeriodEdge, edgeHasTimes } from './periodEdge';
import { directionStretch } from './measuringStop';
import { frequencyShown, frequencyWithLowText, type FrequencyShownOptions } from './frequencyDisplay';
import { LIMITED_SERVICE_LABEL, IRREGULAR_PERIOD_SHORT_LABEL } from './noticeCopy';
import { routeCardLowestHeadway, routeCardRange, type RangeReading, type RouteCardRange } from './routeListRange';
import { headwayEvery, withOneGap } from './headwayText';
import { tierOfHeadway } from './colors';
import { routeCardDisplayHeadway, hasDirectionPeriodService, rowIrregularInPeriod, rowTooFewInPeriod } from './rowHeadwayRules';
import { routeFilterAllDayContract, routeFilterContract, routeValueIsOneGap } from './routeContract';
import { periodEdgeText, type PeriodEdge } from './periodEdgeWords';

// CIV-4109: the rules and the edge-words readers moved out; the names still imported from here are re-exported.
export { rowIrregularInPeriod, routeCardDisplayHeadway, hasDirectionPeriodService } from './rowHeadwayRules';
export { routeCardPeriodShapeText, rowReadsPeriodEdge, periodEdgeText, mainStretchEdge, partPeriodText, type PeriodEdge } from './periodEdgeWords';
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

function routeListCadence(features: readonly ShapeProperties[], period: TimePeriod): RouteListCadence {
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
 * "limited", in any period, using the route card's rule. Within a direction any branch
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
  /** Lower end of a display-only range on the shared stretch; absent when there is none or the range rule hides it. */
  sharedHeadway?: number;
  /** CIV-2909: the range is wider than RANGE_MAX_RATIO and shows because its slow line has its own number; show it as is. */
  wideRange?: true;
  /** CIV-1447: the number the dot is coloured by, where the card colours slower than `headway` (its rows' filter numbers). */
  colorHeadway?: number;
  /** Compare (CIV-844): each map's own reading of the route, for "A every 3 · B every 4". */
  compare?: { A: RouteListDisplay; B: RouteListDisplay };
  /**
   * #1292: the late start or early end that sets the route's value, in the route card's words ("every 9 min from 7:12 AM"),
   * so a list never shows the full-period wait ("every 72") the card already explains. The number stays the filter's.
   */
  edgeText?: string;
  /** The edge behind edgeText, for data that is rendered later (agency pages). */
  edge?: PeriodEdge;
}

/**
 * One compare side in a list row (CIV-844, Ryan's format "A every 3 · B every 4"): the side's letter and its number in the
 * shared words ("A every 3 min", CIV-3751 adds the unit), or its existing limited / irregular-period word. Null when the
 * route has nothing on that side.
 */
export function compareSideListText(label: 'A' | 'B', display: RouteListDisplay): string | null {
  if (display.headway != null && display.headway < HEADWAY_NO_SERVICE_FROM) return `${label} ${headwayEvery(display.headway)}`;
  if (display.noRegular) return `${label} ${IRREGULAR_PERIOD_SHORT_LABEL}`;
  if (display.limited) return `${label} ${LIMITED_SERVICE_LABEL}`;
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
 * Headway, shared-stretch range and limited flag for one route list row, from the filter's number (the agency pages' bands
 * and summaries). The lists read routeListDisplay, the card's own numbers.
 */
export function routeListFilterDisplay(features: readonly ShapeProperties[], period: TimePeriod): RouteListDisplay {
  const { headway, shared } = routeListCadence(features, period);
  const display: RouteListDisplay = { headway, limited: routeListDisplayLimited(features, period) };
  // CIV-1251: in a time period a row with no number reads Irregular, whichever check found it (one word, row 4).
  if (routeListNoRegularService(features, period) || (period !== 'all' && display.limited)) display.noRegular = true;
  // CIV-1227: a range only where the one range rule shows it, as the cards and History do.
  const low = lowEndBelow(features, period, headway, shared);
  if (low != null && frequencyShown(low, headway)?.top != null) display.sharedHeadway = low;
  const edge = headway != null ? routeValueEdge(features, period, headway) : undefined;
  if (edge) {
    display.edge = { ...copyPeriodEdge(edge), ...(edge.partOfRoute ? { partOfRoute: true } : {}) };
    display.edgeText = periodEdgeText(edge);
  }
  return display;
}

/**
 * One route list row (sidebar lists, agency card, nearby routes, search): the route card's own numbers (CIV-1447, Ryan:
 * "lists must match the card"). A route with a number reads the card's lowest and highest numbers (routeCardRange),
 * sorted by the higher and coloured by the card's slowest colour, even where the filter's number differs (TTC 63 weekday
 * AM peak: the card's "every 5–16" and "every 9", filter 9, list "every 5–16"). The map's colours and filter keep the
 * filter's number. A card showing no number keeps the filter's reading (routeListFilterDisplay).
 */
export function routeListDisplay(features: readonly ShapeProperties[], period: TimePeriod): RouteListDisplay {
  const filter = routeListFilterDisplay(features, period);
  const card = filter.headway != null ? routeCardRange(features, period) : undefined;
  // CIV-3210 (#1954, Ryan 2026-11-28, "1"): the list follows the map's tier tolerance, as CIV-3194 does for a row that slows
  // partway. Where the map grades the route (the filter's number, read with the tolerance) in a faster tier than the list's
  // own reading, or the card shows no number (CIV-1300 read Irregular) while the map colours the route in a tier, the list
  // reads the filter's number and words. A map grade past the last tier keeps CIV-1300's Irregular, never a worst wait as
  // "every N" (Centro 64). A range to a slower branch (rule 3, #1775) is not a disagreement: the filter and colour keep the
  // main number by design.
  const followsMap = period !== 'all' && filter.headway != null && !filter.noRegular;
  if (!card && followsMap && tierOfHeadway(filter.headway) !== 'infrequent') return filter;
  if (!card && filter.headway != null && period !== 'all') return { headway: null, limited: false, noRegular: true };
  if (!card) return filter;
  // CIV-2954 (Ryan 2026-11-30, "1"): where the map grades the route past its last tier (grey) because one direction is too thin
  // for a number, the list says so (the one no-number word) instead of the other direction's faster number alone. His pick
  // covered the rows with words or a range too ("route 117 goes from 'every 30 min until 5:53 PM' to 'Irregular'"), so a
  // range, words naming a time or gap, and a period edge read Irregular as well.
  if (followsMap && tierOfHeadway(filter.headway) === 'infrequent' && tierOfHeadway(card.high) !== 'infrequent') return { headway: null, limited: false, noRegular: true };
  if (followsMap && !(card.low < card.high && card.range) && card.high > filter.headway! && tierOfHeadway(card.high) !== tierOfHeadway(filter.headway)) return filter;
  const display: RouteListDisplay = { headway: card.high, limited: filter.limited };
  if (filter.noRegular) display.noRegular = true;
  if (card.low < card.high && card.range) {
    display.sharedHeadway = card.low;
    if (card.wide) display.wideRange = true;
    // #1856 (b), Ryan 2026-11-26 ("1"): the range keeps the card's one-gap note (AC Transit 60 weekday AM).
    if (card.gap != null) display.edgeText = withOneGap(routeListHeadwayText(card.high, card.low, false, !!card.wide), card.gap);
  }
  if (card.color > card.high) display.colorHeadway = card.color;
  // #1292, CIV-1300 (#1311): the card's own words for that number, where its row says more than "every N" (NYC B "every 9 min
  // from 7:12 AM"; OC Transpo 6 "every 15 min, with one 32 min gap"), never a worst wait as "every N".
  if (card.words && display.sharedHeadway == null) {
    display.edgeText = card.words;
    if (filter.edge && filter.edgeText === card.words) display.edge = filter.edge;
    // #1510: the card's row for the tail names its time without "on part of the route" (the row is that part); a list
    // row stands for the whole route, so it reads the filter's words, which say so.
    else if (filter.edge?.partOfRoute && card.words === periodEdgeText({ ...filter.edge, partOfRoute: false })) {
      display.edge = filter.edge;
      display.edgeText = filter.edgeText;
    }
  } else if (!card.words && !card.plain && filter.edge && display.sharedHeadway == null && (card.high === filter.headway || card.high === filter.edge.every)) {
    // A card built without the edge's stretch fields still reads the filter's edge words (#1292).
    display.edge = filter.edge;
    display.edgeText = filter.edgeText;
  }
  // CIV-2967, CIV-2966 (Ryan 2026-12-01, "1" on both): where a slower part sets the route's colour, the plain number or range
  // widens to that wait (Brampton 50 weekday midday "every 10–34 min", OC Transpo 40 AM "every 16–30 min"), so the dot takes
  // the map's colour and the row sorts by it. The wait is the map's own number for the route (the filter's), not a slower
  // branch row's colour, which the map keeps on that branch alone (rule 3, #1775). A row whose words already explain the
  // slower part keeps them.
  // Only where that wait is in another tier (it sets the colour); within one tier the faster number stands (CIV-3194).
  // The card's words or the filter's edge (a late start, an early end, one gap) already name that slower part.
  const explained = display.edgeText != null || card.words != null || filter.edge != null;
  if (followsMap && filter.headway! > card.high && tierOfHeadway(filter.headway) !== tierOfHeadway(card.high) && !explained) {
    return widenToMapWait(display, card, filter.headway!);
  }
  // CIV-2969 (#1758, Ryan 2026-12-02, "1"): where the map colours the route a whole tier slower than the row's number and
  // the row names nothing, it names the late start, early end or long gap that sets that wait (King County Metro 545
  // weekday evening "every 15 min until 8 PM, then every 30 min, with one 60 min gap").
  if (followsMap && display.edgeText == null && display.headway != null && filter.headway! > display.headway
    && tierOfHeadway(filter.headway) !== tierOfHeadway(display.headway)) {
    // The edge's own words already name any gap after it; a row with no edge adds the one long gap to its number.
    if (filter.edge && filter.edgeText) return { ...display, edge: filter.edge, edgeText: filter.edgeText };
    if (mapWaitIsOneGap(features, period, filter.headway!)) {
      return { ...display, edgeText: withOneGap(routeListHeadwayText(display.headway, display.sharedHeadway, false, display), filter.headway!) };
    }
  }
  // CIV-5403 (Ryan, 2026-12-13, "1 and next"): a range whose fast end only a part-period line sets keeps that line's words,
  // where no earlier rule has already worded the row (a one-gap note, the map's slower part, CIV-2969).
  if (display.sharedHeadway != null && display.edgeText == null && card.partWords) return { ...display, edgeText: card.partWords };
  return display;
}

/** CIV-2969: the map's wait for the route is one direction's single longest gap (its filter number is that gap). */
function mapWaitIsOneGap(features: readonly ShapeProperties[], period: TimePeriod, wait: number): boolean {
  if (period === 'all') return false;
  return features.some(f => f.directionFilterHeadwayByPeriod?.[period] === wait
    && (directionStretch(f)?.maxGap?.[period as PeriodKey] ?? f.maxGapByPeriod?.[period]) === wait);
}

/** CIV-2967: the list row's range from its lowest card number to the map's wait for the route, shown whatever the range rule says. */
function widenToMapWait(display: RouteListDisplay, card: RouteCardRange, wait: number): RouteListDisplay {
  const { colorHeadway, ...rest } = display;
  return { ...rest, headway: wait, sharedHeadway: display.sharedHeadway ?? card.high, wideRange: true, ...(colorHeadway != null && colorHeadway > wait ? { colorHeadway } : {}) };
}

/**
 * The low end a list range would start from, before the range rule: the lowest number the route card shows (#1231), so the
 * list never names a shared value the card does not (TTC 504 midday read 8–10 beside the card's Shared stretch every 5). A
 * card showing no number keeps the shared value. Null when there is no lower number. History stores this (CIV-1227) and
 * applies the same rule when it shows a row.
 */
export function routeListLowEnd(features: readonly ShapeProperties[], period: TimePeriod, reading: RangeReading = 'mainStretch'): number | null {
  const { headway, shared } = routeListCadence(features, period);
  return lowEndBelow(features, period, headway, shared, reading);
}

function lowEndBelow(features: readonly ShapeProperties[], period: TimePeriod, headway: number | null, shared: number | null | undefined, reading: RangeReading = 'mainStretch'): number | null {
  if (shared == null || headway == null) return null;
  const lowest = routeCardLowestHeadway(features, period, reading);
  const low = lowest === undefined ? shared : lowest;
  return low < headway ? low : null;
}

/**
 * #1292: the period edge that explains the route's value: the edge (CIV-1248, #934) of a direction whose filter value is
 * the route's, read as a late start or early end at a faster spacing (NYC B AM peak: every 72 at the Bedford Park end, which
 * starts at 7:12 and then runs every 9). Undefined when no such direction has one, or the directions disagree.
 */
function routeValueEdge(features: readonly ShapeProperties[], period: TimePeriod, value: number): PeriodEdge | undefined {
  if (period === 'all') return undefined;
  const edges = new Map<string, PeriodEdge>();
  for (const p of features) {
    if (p.directionFilterHeadwayByPeriod?.[period] !== value) continue;
    const edge = p.stretchPeriodEdge?.[period];
    if (!edgeHasTimes(edge) || edge.every >= value) continue;
    // #1510: an edge read on a tail (a numbered stretch) is a time for part of the route only, and says so.
    const partOfRoute = typeof edge.stretch === 'number';
    edges.set(JSON.stringify([edge.from ?? null, edge.until ?? null, edge.every, edge.then ?? null, edge.thenGap ?? null, edge.before ?? null, partOfRoute]), { ...copyPeriodEdge(edge), ...(partOfRoute ? { partOfRoute: true } : {}) });
  }
  return edges.size === 1 ? [...edges.values()][0] : undefined;
}

/**
 * CIV-1300: the words a list row shows for a route in a period, from routeListDisplay: the card's own words, its number or
 * range, or "Irregular" where it has no number. Null where the row shows nothing. Agency pages store these (`text`).
 */
export function routeListCellText(display: RouteListDisplay, compact = false): string | null {
  if (display.headway != null && display.headway < HEADWAY_NO_SERVICE_FROM) return display.edgeText ?? routeListHeadwayText(display.headway, display.sharedHeadway, compact, display);
  return display.noRegular ? IRREGULAR_PERIOD_SHORT_LABEL : null;
}

/**
 * The badge words on the agency card's and Near You's route rows (CIV-3751): the card's words, else the list's range where
 * the row has one. Undefined leaves the badge its own number.
 */
export function routeListBadgeLabel(display: Pick<RouteListDisplay, 'headway' | 'sharedHeadway' | 'edgeText' | 'wideRange'>): string | undefined {
  if (display.headway == null) return undefined;
  return display.edgeText ?? (display.sharedHeadway != null ? routeListHeadwayText(display.headway, display.sharedHeadway, false, display) : undefined);
}

/** The flag a list row's range is read with (routeListDisplay): CIV-2909's wide range (CIV-2967's widening sets it too). */
export type ListRangeFlags = Pick<RouteListDisplay, 'wideRange'>;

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
