/**
 * CIV-5678: the route list row's reading (routeListFilterDisplay, routeListDisplay, routeListLowEnd), moved out of
 * effectiveHeadway because it reads the route card (routeListRange), which itself reads effectiveHeadway: the two imported
 * each other through the card's direction groups. Same functions, unchanged.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { type PeriodKey } from './config';
import { nearMissGrace } from './rules/frequency';
import { HEADWAY_NO_SERVICE_FROM } from './rules/limits';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { copyPeriodEdge, edgeHasTimes } from './periodEdge';
import { directionStretch } from './measuringStop';
import { frequencyShown } from './frequencyDisplay';
import { partWeekListIrregular, partWeekRowsLeavingIn } from './partWeekRows';
import { hasTripInPeriod } from './routeRuns';
import { cardRowReadings, markedByAll, routeCardLowestHeadway, routeCardRange, type RangeReading, type RouteCardRange } from './routeListRange';
import { headwayPeriodShape, withOneGap } from './headwayText';
import { tierOfHeadway } from './colors';
import { copyAsBefore } from './rowsAsBefore';
import { keepNamedList } from './listsKeptAsMain';
import { periodEdgeText, type PeriodEdge } from './periodEdgeWords';
import { estimatedOfEdge } from './routeEstimatedMinutes';
import { readsOwnTripsOnly } from './routeCardEmptyCard';
import { routePartwayEdge, routeWideEdge, routeWideWords, routeWideWordsEdge } from './partwayEdge';
import { routeListCadence, routeListDisplayLimited, routeListHeadwayText, routeListNoRegularService, type RouteListDisplay } from './effectiveHeadway';

/**
 * CIV-6775 (Strategy, 2026-12-25): only the cards give a row's trips in place of its wait, so every list reads the card as it was before those words
 * (MATA 53, Sunday midday: "every 120 min", though its card says "3 trips"). History's stored low ends (routeListLowEnd) read it the same way.
 * One copy per line, so routeCardRange's cache, keyed by the line, still answers when a list reads a route again.
 */
const listCopies = new WeakMap<ShapeProperties, ShapeProperties>();
const asBefore = (rows: readonly ShapeProperties[]): readonly ShapeProperties[] => rows.map(d => {
  if (d.withoutTripWords) return d;
  let copy = listCopies.get(d);
  if (!copy) listCopies.set(d, copy = copyAsBefore(d));
  return copy;
});

/**
 * Headway, shared-stretch range and limited flag for one route list row, from the filter's number (the agency pages' bands
 * and summaries). The lists read routeListDisplay, the card's own numbers.
 */
export function routeListFilterDisplay(features: readonly ShapeProperties[], period: TimePeriod): RouteListDisplay {
  const { headway, shared } = routeListCadence(features, period);
  const display: RouteListDisplay = { headway, limited: routeListDisplayLimited(features, period) };
  // CIV-1251: in a time period a row with no number reads Irregular, whichever check found it (one word, row 4).
  if (routeListNoRegularService(features, period) || (period !== 'all' && display.limited)) display.noRegular = true;
  // CIV-6761 (Atlas-Internal#2021): a part-week route with no figure runs in the period too (Comox Valley 14, Tuesdays and Thursdays).
  // CIV-7749: nor is a part of the day with a trip in it blank, however few (Burlington 48, one midday trip): only one with no trip is.
  if (headway == null && period !== 'all') {
    if (partWeekListIrregular(features, period)) display.noRegular = true;
    // CIV-6822 (Strategy, 2026-12-30): by the card's own check, so a list is blank only where the card says there are no trips.
    else if (!display.noRegular && (hasTripInPeriod(features, period) || (period !== 'overnight' && partWeekRowsLeavingIn(features, period).length > 0))) { display.noRegular = true; display.tripsOnly = true; }
  }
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
export function routeListDisplay(rows: readonly ShapeProperties[], period: TimePeriod): RouteListDisplay {
  const features = asBefore(rows);
  const display = keepNamedList(features, period, waitAcrossListDisplay(features, period), () => routeCardRange(features, period)?.low);
  // CIV-6903: the card marks the clock times Atlas worked out "about" (CIV-6221), so a row in the card's words marks the same ones.
  const estimated = display.edgeText ? listEstimated(display, features, period) : undefined;
  return estimated ? { ...display, estimated } : display;
}

/**
 * CIV-6523: a list row marks the times its words' own writer marks: the card's range (routeCardRange), else the card rows saying them,
 * else the list's own edge.
 */
function listEstimated(display: RouteListDisplay, features: readonly ShapeProperties[], period: TimePeriod): readonly number[] | undefined {
  const card = routeCardRange(features, period);
  if (card && (card.words === display.edgeText || card.partWords === display.edgeText)) return card.estimated;
  const rows = cardRowReadings(features, period).filter(r => r.value.edgeText === display.edgeText).map(r => r.value);
  if (rows.length) return markedByAll(rows);
  // The card's words with the route's own time (routeWideWords): no row says them and the row keeps no edge, so the edge that wrote them is asked.
  const wide = display.edge ?? routeWideWordsEdge(features, period, card?.words)?.edge;
  return wide && periodEdgeText(wide) === display.edgeText ? estimatedOfEdge(wide) : estimatedOfEdge(display.edge);
}

/** The route list row before its worked-out times are marked. */
function waitAcrossListDisplay(features: readonly ShapeProperties[], period: TimePeriod): RouteListDisplay {
  const display = settledListDisplay(features, period);
  // CIV-6261: a row showing only a plain number takes the card's words for the one long wait across the period's end, where a card row
  // at that number has them (the longest, as #1856 picks). Added last, so no number, range or other words change.
  if (period === 'all' || display.headway == null || display.limited || display.edgeText || display.sharedHeadway != null || !features.some(f => f.stretchPeriodWaitAcross?.[period])) return display;
  const waits = cardRowReadings(features, period).flatMap(({ feature, value }) => {
    const across = feature.stretchPeriodWaitAcross?.[period];
    return across && across.every === display.headway && value.edgeText === headwayPeriodShape(across) ? [across] : [];
  });
  return waits.length ? { ...display, edgeText: headwayPeriodShape(waits.reduce((a, b) => (b.gap > a.gap ? b : a))) } : display;
}

/** The route list row before CIV-6261's wait across the period's end. */
function settledListDisplay(features: readonly ShapeProperties[], period: TimePeriod): RouteListDisplay {
  const display = cardRouteListDisplay(features, period);
  // CIV-5966 (Ryan picked 2: "2 and next"): a row whose figure is set only by service ending or starting partway through the part
  // of the day (Irregular, or a slower number) reads the card's words for it ("every 30 min until 12:58 AM"). Its dot keeps the
  // map's colour (the filter's wait), and CIV-2954's Irregular stays for every other row with no number.
  if (period === 'all') return display;
  // CIV-6903: a row still Irregular reads a start after named early buses, where a card row says those very words.
  const early = () => {
    const found = display.headway == null ? routePartwayEdge(features, period, true) : undefined;
    // Only where the map grades the route: one it reads Irregular has a direction with no regular service, and keeps its grey dot (TTC 45).
    if (!found || routeListFilterDisplay(features, period).headway == null) return undefined;
    // Nor where a direction's card rows give no figure at all: the words would speak for it too (MTA Bus BM4's other way is Irregular).
    const rows = cardRowReadings(features, period), figured = new Set(rows.filter(r => r.value.headway != null).map(r => r.feature.directionId));
    return rows.every(r => figured.has(r.feature.directionId)) && rows.some(r => r.value.edgeText === periodEdgeText(found)) ? found : undefined;
  };
  // CIV-6855: the figure is true of no one place's buses, and the card gives each place's own trips.
  if (readsOwnTripsOnly(features, period)) return { headway: null, limited: false, noRegular: true };
  const edge = routePartwayEdge(features, period) ?? early();
  // A row already worded with its own end or start time (CIV-5689's held Metromover words) keeps them.
  if (!edge || edgeHasTimes(display.edge) || (display.headway != null && display.headway <= edge.every)) return display;
  const wait = routeListFilterDisplay(features, period).headway;
  // #2196: where the map has no number for the route its dot is grey, never the colour of the words' own number (TransLink 394 weekday AM).
  const colour = wait == null ? HEADWAY_NO_SERVICE_FROM : Math.max(wait, display.colorHeadway ?? 0, display.headway ?? 0);
  return { headway: edge.every, limited: false, edge, edgeText: periodEdgeText(edge), ...(colour > edge.every ? { colorHeadway: colour } : {}) };
}

/** The route list row from the card's own numbers (routeListDisplay before CIV-5966's partway words). */
function cardRouteListDisplay(features: readonly ShapeProperties[], period: TimePeriod): RouteListDisplay {
  const range = routeCardRange(features, period);
  const display = listDisplayOf(features, period, range);
  // CIV-6940: a row mended on the card (borrowedRowFixes) never turns the list to "Irregular" where the data's rows gave it a number and
  // buses come evenly (GCRTA 19 Saturday 6-9 AM: two branches, an hour apart each). A mended card may show no number at all (NCTD 371).
  if (!display.noRegular || (range && !range.mended)) return display;
  // CIV-7034's number is judged against the card as drawn, above; the data's rows, which the card doesn't show, never give it.
  const unmended = routeCardRange(features, period, 'mainStretch', true);
  const before = listDisplayOf(features, period, unmended && { ...unmended, numbersOnly: undefined });
  return before.noRegular ? display : before;
}

function listDisplayOf(features: readonly ShapeProperties[], period: TimePeriod, cardRange: RouteCardRange | undefined): RouteListDisplay {
  const filter = routeListFilterDisplay(features, period);
  const card0 = filter.headway != null ? cardRange : undefined;
  // CIV-5689 (held by the manager, 2026-12-14): a range of end times never changes the number a row's words name. Where the
  // filter's own edge names another spacing (Miami-Dade Metromover evening "every 2 min until 10:02 PM" beside the card's 5),
  // the row keeps today's words.
  const card1 = card0?.untilRange && filter.edge && filter.edge.every !== card0.high ? { ...card0, words: undefined, untilRange: undefined } : card0;
  // #1887: the card's row speaks for its direction; the list speaks for the route.
  const card = card1?.words && !card1.untilRange ? { ...card1, words: routeWideWords(features, period, card1.words) } : card1;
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
  if (followsMap && tierOfHeadway(filter.headway) === 'infrequent' && tierOfHeadway(card.high) !== 'infrequent') {
    if (!card.numbersOnly || !justOverAnHour(filter.headway!, card.high)) return { headway: null, limited: false, noRegular: true };
    return card.low < card.high && card.range ? { headway: filter.headway, sharedHeadway: card.low, wideRange: true, limited: false } : { headway: filter.headway, limited: false };
  }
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
  // CIV-6933 (CIV-6246's fallback): a row whose words lost their time, because another direction runs on past it, never keeps a number past
  // the last tier that is faster than the map's figure (GO 16 weekday midday: 65, the map 146). In a faster tier the checks above settle it.
  if (card1?.words && !card.words && display.edgeText == null && display.sharedHeadway == null && followsMap
    && tierOfHeadway(filter.headway) === 'infrequent' && filter.headway! > card.high) return { headway: null, limited: false, noRegular: true };
  // CIV-5403 (Ryan, 2026-12-13, "1 and next"): a range whose fast end only a part-period line sets keeps that line's words,
  // where no earlier rule has already worded the row (a one-gap note, the map's slower part, CIV-2969).
  // CIV-6957: "Irregular" where those words would hide a wait of over an hour between the line's early buses, as for a slow part over 60 (CIV-5966).
  if (display.sharedHeadway != null && display.edgeText == null && card.partHidesWait) return { headway: null, limited: false, noRegular: true };
  if (display.sharedHeadway != null && display.edgeText == null && card.partWords) return { ...display, edgeText: card.partWords };
  return display;
}

/**
 * CIV-7034 (Ryan, 2026-12-24, picked 1): "When the map's wait is 61 to 69 minutes and no more than 9 minutes above the slowest number on the
 * route card, the route list shows the map's wait instead of 'Irregular', as long as every line on the card has a number and none names a
 * time or a gap; where the card shows a range, the map's wait is its slow end." Both limits are the last tier's near-miss allowance.
 */
function justOverAnHour(wait: number, slowest: number): boolean {
  const grace = nearMissGrace(PERIOD_COVERAGE_MAX_HEADWAY);
  return wait <= PERIOD_COVERAGE_MAX_HEADWAY + grace && wait - slowest <= grace;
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
  const lowest = routeCardLowestHeadway(asBefore(features), period, reading);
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
    // #1888: so does a main-stretch time that other trips run on past without serving the stop it is read at.
    const partOfRoute = typeof edge.stretch === 'number' || edge.partOfRoute === true;
    edges.set(JSON.stringify([edge.from ?? null, edge.until ?? null, edge.every, edge.then ?? null, edge.thenGap ?? null, edge.before ?? null, edge.early ?? null, edge.est ?? null, partOfRoute]), { ...copyPeriodEdge(edge), ...(partOfRoute ? { partOfRoute: true } : {}) });
  }
  // #1887: one direction's end or start isn't the route's where another runs on past it.
  return edges.size === 1 ? routeWideEdge(features, period, [...edges.values()][0]) : undefined;
}
