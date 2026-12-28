import type { ShapeProperties } from './cardTypes';
import { totalDepartures } from './combinedService';
import { formatPeriodRangeLong, isHourInPeriod, MINUTES_PER_DAY, PERIOD_MINUTES, periodKeyForHour, SPARKLINE_HOURS, TIME_PERIODS, type PeriodKey } from './config';
import { countOf } from './overflowText';
import { directionHourTrips, stackBranches } from './hourChartModel';
import { tripsByHourWords, withLoneTrips } from './keptRowWords';
import { mainStretchData, rowOwnStop, rowStretch } from './measuringStop';
import { keepRangeTogether, noServiceInPeriodText } from './noticeCopy';
import { rowBoardsAt } from './ownDepartures';
import { buildDirectionGroups, type RouteCardDirectionGroup } from './routeCardDirectionGroups';
import { keepRowsThatWouldGo, keptRow } from './routeCardKeptRows';
import { buildRouteCardModel } from './routeCardModel';
import { directionReadings } from './routeCardDirectionReadings';
import { routeCardDirectionOrder } from './routeCardRoute';
import { sharedShownFigure } from './routeCardRowHelpers';
import type { CardGroup, CardRow, CardRowDisplay, CardSharedFigure, CardSharedRow, RouteCardModel, RouteCardModelInput } from './routeCardRowTypes';
import { ownTripsWords } from './routeCardRowValue';
import { noOwnBusProven, otherPlaceWords, ownBusWords, setOffRowsOf } from './routeCardSetOffRows';
import { rowStretchHourValue } from './rowTrips';
import { branchDisplayHourHeadway } from './routeFacts';
import { dirIdNum, mainStretchHour } from './routeCardTrunk';
import { departuresInPeriodClockHours, ownTripsInPeriod } from './routeRuns';
import { splitPathsHaveMore } from './splitPaths';
import { MIN_CARD_ROW_DEPARTURES } from './rules/frequency';
import { rowStretchTripShare } from './stretchCard';

export type CardRoute = {
  directions: ShapeProperties[];
  lastStopDirections?: ShapeProperties[];
  /** Both lists before they were put in the chosen part of the day's order. */
  inFeedOrder?: { directions: ShapeProperties[]; lastStopDirections: ShapeProperties[] };
  /** The agency's destination per direction where its trip headsign names the wrong end (RFTA, CIV-974), as the card's own groups were built. */
  directionHeadsigns?: Record<string, string>;
};

/** Directions named as the card's own groups name them (its overrides live with those groups). */
const namedAs = (groups: RouteCardDirectionGroup[], card: RouteCardDirectionGroup[]) => groups.map(g => {
  const named = card.find(d => dirIdNum(d.dirId) === dirIdNum(g.dirId));
  return named?.boundLabel ? { ...g, boundLabel: named.boundLabel } : g;
});

/** The route card as it is shown: its rows read at the map's stop, with any row today's card (read at its last stop) would lose kept (CIV-3676). */
export function shownRouteCard(route: CardRoute, input: RouteCardModelInput): RouteCardModel {
  const atMapStop = buildRouteCardModel(input);
  const lastStop = route.lastStopDirections;
  if (!lastStop || input.nightView) return atMapStop;
  const todayGroups = namedAs(buildDirectionGroups({ ...route, directions: lastStop }, input.period), input.directionGroups);
  return keepRowsThatWouldGo(atMapStop, buildRouteCardModel({ ...input, directions: lastStop, directionGroups: todayGroups }), input.period);
}

/** The same card with another part of the day chosen. */
function shownRouteCardIn(route: CardRoute, input: RouteCardModelInput, period: PeriodKey): RouteCardModel {
  const { directions, lastStopDirections } = route.inFeedOrder ?? route;
  const inOrder = {
    ...route, directions: routeCardDirectionOrder(directions, period),
    ...(lastStopDirections ? { lastStopDirections: routeCardDirectionOrder(lastStopDirections, period) } : {}),
  };
  const groups = buildDirectionGroups(inOrder, period, undefined, route.directionHeadsigns);
  return shownRouteCard(inOrder, { ...input, directions: inOrder.directions, period, directionGroups: namedAs(groups, input.directionGroups) });
}

/**
 * Whether a row's buses are only some of its stretch's in the period, by the own counts at the stop the card reads, else by its trips'
 * share of the stretch's. A row with none of its own there counts too.
 */
export function runsPartOfItsStretch(d: ShapeProperties, period: PeriodKey): boolean {
  if (d.noOwnServiceByPeriod?.includes(period)) return true;
  const stretch = rowStretch(d) as { departuresByHour?: Record<string, number> } | null, stop = rowOwnStop(d);
  const counts = stop != null ? d.stopOwnDepartures?.[stop] : undefined;
  if (!stretch?.departuresByHour || !counts) return (rowStretchTripShare(d, period) ?? 1) < 1;
  return !counts[period] || counts[period] < departuresInPeriodClockHours([stretch as { departuresByHour: Record<string, number> }], period);
}

const rowsToward = (card: RouteCardModel, row: CardRow) => card.groups.filter(g => dirIdNum(g.dirId) === dirIdNum(row.dirId)).flatMap(g => g.rows);

const NAMED_FROM = /^from /i;

/** Whether a row's label starts with its route ("72M · to Jack London Square"), not only its place, on a card that joins several routes. */
const namesItsRoute = (row: CardRow): boolean => /^(?!to |from )[^·]+ · /i.test(row.label);

/** Whether two rows are the same route's: the same ID, or the same number where a route has two IDs on one card (Champaign 5: GREEN and GREENHOPPER). */
const sameLine = (a: CardRow, b: CardRow): boolean => a.feature.routeId === b.feature.routeId
  || (a.feature.routeShortName != null && a.feature.routeShortName === b.feature.routeShortName);

/** The card's rows to the place a row names; none for a row that names its route or where its buses start. */
const rowsToThePlace = (card: RouteCardModel, row: CardRow): CardRow[] => (nameOf(row.feature) && !row.originOnly && !isFromRow(row) && !namesItsRoute(row)
  ? rowsToward(card, row).filter(r => !r.originOnly && !isFromRow(r) && nameOf(r.feature) === nameOf(row.feature)) : []);

/** The card's row for the same destination, under the same name; one under another name only where no other row of this card goes there (`alone`). */
function sameRow(card: RouteCardModel, row: CardRow, alone: boolean): CardRow | undefined {
  const d = row.feature;
  // A row named from where its buses start drops its destination under a row that names it (shortenUnderSameDestination), so its label isn't its name.
  const starting = NAMED_FROM.test(d.routeVariant ?? '') ? rowsToward(card, row).filter(r => r.feature.routeVariant === d.routeVariant && nameOf(r.feature) === nameOf(d)) : [];
  if (starting.length === 1) return starting[0];
  // CIV-6952 (Strategy, 2026-12-27): a row that names only a place is the card's one row to that place, whichever route it came from (NYC 6 to Brooklyn
  // Bridge at 6 PM, from the 9 AM-3 PM card, which has the 6X's too). A row that names its route keeps to it, and so does every row where the card has
  // two to the place (CTA 55A to Midway read the 55N's "every 23").
  const going = rowsToThePlace(card, row);
  if (going.length === 1) return going[0];
  const named = rowsToward(card, row).filter(r => r.label === row.label);
  const alike = named.filter(r => sameLine(r, row) || (alone && (namesItsRoute(row) || named.length === 1)));
  return alike.find(r => r.feature === d) ?? alike.find(r => r.feature.headsign === d.headsign && r.feature.routeVariant === d.routeVariant)
    ?? (alike.length === 1 ? alike[0] : undefined) ?? (alone ? sameDestination(card, row) : undefined);
}

const nameOf = (d: ShapeProperties) => (d.headsign ?? '').trim().toLowerCase();

/**
 * CIV-7056: the row's place on a card that keeps one direction and names it on its line instead of a row (CATS 3, Sunday 6-9 AM: "to Inbound, every
 * 40 min from 7:12 AM"), so another part's card with that hour hovered says the same, not a count of its trips.
 */
function namedLine(card: RouteCardModel, row: CardRow): CardRowDisplay | undefined {
  const group = card.groups.find(g => dirIdNum(g.dirId) === dirIdNum(row.feature.directionId ?? 0));
  if (!row.label || !group?.shared || group.rows.length > 0 || group.shared.label !== row.label) return undefined;
  const { limited, limitedLabel, headway, ...figure } = sharedShownFigure(group.shared);
  const { singleLine, valueEnd } = row.display(null);
  return { singleLine, valueEnd, ...(limitedLabel ? { limitedLabel } : {}), value: { ...figure, headway, displayH: headway ?? null, isLimited: limited === true, dimmed: false } as CardRowDisplay['value'] };
}

/**
 * CIV-7056 (Strategy, 2026-12-26): a line that names a destination reads a hovered hour as that destination's row does, so the hour says the
 * same whichever part's card is open. Undefined for a "Shared stretch" line.
 */
function lineAtHour(card: RouteCardModel, shared: CardSharedRow, hovered: (row: CardRow) => CardRow): ((hour: number) => CardSharedFigure) | undefined {
  if (!shared.standsFor) return undefined;
  const row = { ...shared.standsFor, label: shared.label }, atRest = namedLine(card, row);
  if (!atRest) return undefined;
  const read = hovered({ ...row, display: hour => (hour == null ? atRest : row.display(hour)) });
  return hour => {
    const { value, limitedLabel } = read.display(hour);
    const words = value.headwayLabel ?? value.edgeText;
    return {
      ...(value.headway != null ? { headway: value.headway } : {}), ...(value.colorHeadway != null ? { colorHeadway: value.colorHeadway } : {}),
      ...(words ? { headwayLabel: words } : {}), ...(value.isLimited ? { limited: true as const } : {}), ...(limitedLabel ? { limitedLabel } : {}),
      ...(value.estimated ? { estimated: value.estimated } : {}),
    };
  };
}

/** The card's one row to the same place where its name leads with another branch ID (NJ Transit "167Q · to New Milford", "167 · to New Milford"). */
function sameDestination(card: RouteCardModel, row: CardRow): CardRow | undefined {
  if (row.originOnly) return undefined;
  const there = rowsToward(card, row).filter(r => !r.originOnly && (!namesItsRoute(row) || sameLine(r, row)) && nameOf(r.feature) === nameOf(row.feature));
  return nameOf(row.feature) && there.length === 1 ? there[0] : undefined;
}

/** A "from X" row: buses that start partway, named from the stop where they join (CIV-4956). Its data is the destination's whole line. */
const isFromRow = (row: CardRow) => NAMED_FROM.test(row.feature.routeVariant ?? '');

/** The stop a "from X" row is read at, the destination's trips there in a part of the day and their hours; undefined where the data has no count there. */
function tripsAtItsStop(d: ShapeProperties, part: PeriodKey): { stop: string; trips: number; byHour: Record<number, number> } | undefined {
  const piece = rowStretch(d) as { departuresByHour?: Record<number, number> } | null;
  const stop = rowOwnStop(d);
  const counts = stop != null ? d.stopOwnDepartures?.[stop] : undefined, lone = stop != null ? d.stopLoneDepartures?.[stop] : undefined;
  if (stop == null) return undefined;
  const alone = (lone ?? []).filter(m => !d.stopLoneInOwn?.[stop]?.includes(m) && isHourInPeriod(Math.floor(m / 60), part));
  const trips = (counts?.[part] ?? 0) + alone.length;
  // Trips that run alone are only some of a stop's, and a missing count is no zero: without the stop's own count for the part, they must be
  // every trip its hours hold, or the data can't say whose the rest are. Hours that hold none are no trips, whoever's they'd be.
  const all = piece?.departuresByHour && departuresInPeriodClockHours([{ departuresByHour: piece.departuresByHour }], part);
  if (!counts?.[part] && all !== alone.length) return undefined;
  return { stop, trips, byHour: counts ? piece?.departuresByHour ?? {} : withLoneTrips({}, alone) ?? {} };
}

/** Every run of whole hours as the card writes it, to read the hours back from a row's words ("2 trips from 7–9 PM"). */
let writtenRanges: Map<string, readonly [number, number]> | undefined;
const rangeWritten = (text: string) => (writtenRanges ??= new Map(Array.from({ length: 24 }, (_, start) => start).flatMap(start =>
  Array.from({ length: 24 }, (_, i) => [keepRangeTogether(formatPeriodRangeLong(start, start + i + 1)), [start, start + i + 1]] as const)))).get(text);

/** The runs of hours a count of trips names ("2 trips from 5–6 AM and 8–9 AM"); undefined where the words name none. */
const hoursNamed = (words: string | undefined) => /^\d+ trips? from (.+)$/.exec(words ?? '')?.[1].split(/, and |, | and /).map(rangeWritten);
const holdsHour = (range: readonly [number, number], hour: number) => (hour - range[0] + 24) % 24 < range[1] - range[0];

/**
 * The start or end time in a row's resting words, in minutes from the start of the hour, and whether buses also run beyond it; undefined for no such
 * time. Read back from the words, since a row can take the time from its stretch's edge, its tail's or its own trips' (AC Transit 40, SEPTA 40).
 */
function edgeFromHour(row: CardRow, hour: number): { from?: number; until?: number; runsBefore: boolean; runsAfter: boolean } | undefined {
  const { value, limitedLabel } = row.display(null);
  const words = (value.headwayLabel ?? value.edgeText ?? limitedLabel ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
  const times = /^(every|At) |, then every /.test(words) ? [...words.matchAll(/(from|until) (\d+)(?::(\d\d))? ([AP]M)/g)] : [];
  if (!times.length) return undefined;
  const { start } = PERIOD_MINUTES[periodKeyForHour(hour) as PeriodKey], inPart = (minute: number) => (minute < start ? minute + MINUTES_PER_DAY : minute);
  const at = inPart((hour % 24) * 60), minutes = Object.fromEntries(times.map(([, side, h, m, half]) => [side, inPart(((Number(h) % 12) + (half === 'PM' ? 12 : 0)) * 60 + Number(m ?? 0)) - at]));
  return { ...minutes, runsBefore: /then every [\d–]+ (min )?from/.test(words), runsAfter: /until [^,]*, then/.test(words) };
}

/** Whether a row's own words, with no hour pointed at, say something of the hour: a wait it doesn't start after or end before, or trips that name it. */
function coversHour(row: CardRow, hour: number): boolean {
  const { value, limitedLabel } = row.display(null), edge = edgeFromHour(row, hour);
  if (!edge && (value.isLimited || limitedLabel)) return !!hoursNamed(limitedLabel)?.some(range => range && holdsHour(range, hour));
  if ((edge?.from ?? 0) >= 60 && !edge!.runsBefore) return false;
  if ((edge?.until ?? 60) <= 0 && !edge!.runsAfter) return false;
  return value.headway != null || !!edge;
}

/** Whether the hour holds the start or end time in the row's resting words, or is outside them, so buses don't run at that wait all the way through it. */
function partOfTheHour(row: CardRow, hour: number): boolean {
  const { from = 0, until = 60, runsBefore, runsAfter } = edgeFromHour(row, hour) ?? { runsBefore: false, runsAfter: false };
  return (from > 0 && (from < 60 || !runsBefore)) || (until < 60 && (until > 0 || !runsAfter));
}

/** The clock hours a saved list of trips by hour can't show for a day's first buses: it runs from 5 AM to 5 AM, while a stop's own count holds them all. */
const UNLISTED_EARLY_HOURS = [2, 3, 4];

/**
 * CIV-6952 (Strategy, 2026-12-27): what a row says in place of 1 to 3 trips that name other hours and leave out a bus its stop has in that part of the
 * day, or undefined where its words stay. Where the saved hours add up to the stop's count: all its trips and their hours (AC Transit 72M, 5 AM). Where
 * they don't, but show none in the hour pointed at: the words stay, though short, until CIV-7277's step 4.1. Else "Irregular" (Pittsburgh 71B, 4 AM).
 * Cards can read one row at different stops, so it asks the row as each part's card has it, and every card says the same (Winnipeg 556, 3 AM).
 */
function wordsForTheHour(words: string | undefined, hour: number, onEachCard: () => CardRow[], noNumberWord: string): string | undefined {
  const named = hoursNamed(words), count = Number.parseInt(words ?? '', 10);
  if (!named || count >= MIN_CARD_ROW_DEPARTURES) return undefined;
  if (named.some(range => !range || holdsHour(range, hour))) return undefined;
  const part = periodKeyForHour(hour) as PeriodKey, samePart = named.some(range => isHourInPeriod(range![0], part));
  const total = (byHour: Record<string, number>) => departuresInPeriodClockHours([{ departuresByHour: byHour }], part) ?? 0;
  const read = onEachCard().flatMap(({ borrowedFeature, setOff, feature }) => {
    const own = borrowedFeature || setOff ? undefined : tripsAtItsStop(feature, part);
    return own ? [{ ...own, feature }] : [];
  }).sort((a, b) => b.trips - a.trips || a.stop.localeCompare(b.stop));
  for (const { stop, trips, feature } of read) {
    const byHour = (rowStretch(feature) as { departuresByHour?: Record<string, number> } | null)?.departuresByHour ?? {};
    const inHour = Object.entries(byHour).some(([at, n]) => Number(n) > 0 && (Number(at) - hour) % 24 === 0);
    if (!(samePart && trips > count) && !(inHour && total(byHour) <= trips)) continue;
    const lone = (feature.stopLoneDepartures?.[stop] ?? []).filter(m => !feature.stopLoneInOwn?.[stop]?.includes(m));
    const all = [byHour, withLoneTrips(byHour, lone) ?? {}].find(saved => total(saved) === trips);
    if (all) return tripsByHourWords(all, part, noNumberWord, trips);
    const sure = !UNLISTED_EARLY_HOURS.includes(hour % 24) && (part === 'overnight' || total(byHour) > trips);
    return sure && !inHour && !lone.some(m => (Math.floor(m / 60) - hour) % 24 === 0) ? undefined : noNumberWord;
  }
  return undefined;
}

/**
 * What a "from X" row reads in a part of the day whose card has no such row (Strategy, 2026-12-23): the trips at its own stop and their
 * hours, the part's own hours where the data can't say which, or that it has none. The destination's "from" rows are parts of its "to" row,
 * so where they would add up to more than it, or two of the stops lie on one path and could count a trip twice, the data can't say.
 */
function fromRowWords(row: CardRow, fromRows: CardRow[], paths: string[][], part: PeriodKey, noNumberWord: string): string {
  const d = row.feature, here = tripsAtItsStop(d, part);
  if (!here) return noNumberWord;
  const bounds = TIME_PERIODS.find(p => p.key === part)!;
  if (!here.trips) return noServiceInPeriodText(formatPeriodRangeLong(bounds.startHour, bounds.endHour));
  const others = fromRows.filter(r => r !== row).flatMap(r => tripsAtItsStop(r.feature, part) ?? []).filter(o => o.trips);
  const all = ownTripsInPeriod(d, part);
  if (totalDepartures([here, ...others].map(o => o.trips)) > all || others.some(o => paths.some(path => path.includes(here.stop) && path.includes(o.stop)))) return noNumberWord;
  // CIV-6520: nor a count that leaves out buses to the same place on another path, as the row itself (withoutSplitPathCounts).
  if (splitPathsHaveMore(d, part, here.trips)) return noNumberWord;
  return tripsByHourWords(here.byHour, part, noNumberWord, here.trips);
}

/**
 * The row's trips and their hours in a part of the day whose card has no such row, or the no-number word where the data has no count for
 * it. On another row's data it counts only where no other row of this card goes there, so the same trips are never listed twice.
 */
function tripsWords(route: CardRoute, row: CardRow, part: PeriodKey, noNumberWord: string, samePlace: CardRow[], input: Pick<RouteCardModelInput, 'agencyFeatures' | 'routeShortName'>): string {
  const { directions } = route.inFeedOrder ?? route;
  const direction = directions.filter(d => dirIdNum(d.directionId ?? 0) === dirIdNum(row.dirId));
  const bounds = TIME_PERIODS.find(p => p.key === part)!;
  const none = noServiceInPeriodText(formatPeriodRangeLong(bounds.startHour, bounds.endHour));
  const said = countedTripsWords(route, row, part, noNumberWord, samePlace);
  // CIV-7057: "Irregular" means buses run, so where none runs that way, or none to the place the row names, it says so (TTC 320 to Steeles,
  // 9 AM-10 PM; CATS 3 to 36th Street Station, Sunday midday; Strategy, 2026-12-24 and 26).
  const there = said !== noNumberWord ? said : !directionRuns(direction, part) ? none
    : otherPlaceWords(row.feature, !!row.setOff && !!row.borrowedFeature, directions, input.agencyFeatures, part, input.routeShortName, noNumberWord) ?? said;
  if (there !== 'none' && there !== none) return there;
  // A row labelled "from X" speaks only for the buses at its own stop; one that starts partway but is labelled by its destination alone speaks
  // for them all (STO 200 to Ottawa, weekday midday: 2).
  const own = /(^|· )from /i.test(row.label) ? undefined : ownBusWords(row.feature, direction, samePlace.length !== 1, part, noNumberWord);
  // Where the data can't show that none of its buses runs, the row keeps the words it had before CIV-7057.
  return own ?? (noOwnBusProven(row.feature, direction, input.agencyFeatures, part, directionRuns(direction, part)) ? none : said);
}

function countedTripsWords(route: CardRoute, row: CardRow, part: PeriodKey, noNumberWord: string, samePlace: CardRow[]): string {
  if (!row.borrowedFeature && !isFromRow(row)) return ownTripsWords(row.feature, part);
  const own = (route.inFeedOrder ?? route).directions.filter(d => dirIdNum(d.directionId ?? 0) === dirIdNum(row.dirId) && nameOf(d) === nameOf(row.feature));
  if (isFromRow(row)) return fromRowWords(row, samePlace.filter(isFromRow), own.map(d => d.stopOrder ?? []), part, noNumberWord);
  if (samePlace.length !== 1 || own.length !== 1 || row.originOnly) return noNumberWord;
  // CIV-6940: a row named where its buses go in the chosen part has none in some others (CTA 82 to Devon & Kedzie, 9 AM-3 PM).
  if (own[0].noOwnServiceByPeriod?.includes(part) && own[0].departuresByHour && !ownTripsInPeriod(own[0], part)) {
    const bounds = TIME_PERIODS.find(p => p.key === part)!;
    return noServiceInPeriodText(formatPeriodRangeLong(bounds.startHour, bounds.endHour));
  }
  return ownTripsWords(own[0], part);
}

/** The hour's figure a row would read, as the row's own number does (rowNumber). */
const hourFigure = (d: ShapeProperties, hour: number) => {
  const stretch = rowStretchHourValue(d, hour);
  return stretch !== undefined ? stretch : branchDisplayHourHeadway(d, hour);
};

const CHART_PERIODS = TIME_PERIODS.map(p => p.key).filter(key => SPARKLINE_HOURS.some(hour => isHourInPeriod(hour, key)));

/** Each direction's hour figures as the card's chart draws them (CIV-3515, CIV-3890): its bars and the hovered Shared stretch line read these. */
export function cardChartReadings(route: CardRoute, input: Pick<RouteCardModelInput, 'agencyFeatures' | 'maxHeadway' | 'nightView' | 'directionGroups' | 'period'>) {
  return directionReadings({
    directions: route.directions,
    agencyFeatures: input.agencyFeatures,
    maxHeadway: input.maxHeadway,
    nightView: input.nightView,
    hours: SPARKLINE_HOURS,
    groupsFor: p => (p === input.period ? input.directionGroups : buildDirectionGroups(route, p)),
  });
}

/**
 * CIV-7212: whether any bus of the direction leaves a stop in the part of the day, on any of its rows, by a stop's own count or the rows'
 * hours. The stretch's hours are read at one stop, so they can hold none while buses run (NJ Transit 551 weekday, 2-6 AM: 3 leave Philadelphia).
 */
function directionRuns(direction: ShapeProperties[], part: PeriodKey): boolean {
  return direction.some(d => (d.stopOrder ?? []).slice(0, -1).some(stop => rowBoardsAt(d, stop)
      && ((d.stopOwnDepartures?.[stop]?.[part] ?? 0) > 0 || !!d.stopLoneDepartures?.[stop]?.some(m => isHourInPeriod(Math.floor(m / 60), part))))
    || ownTripsInPeriod(d, part) > 0);
}

/**
 * CIV-6967 (Ryan's hour rule, CIV-4252; Strategy, 2026-12-23): the Shared stretch line while an hour is hovered: the chart's own figure for
 * the direction, or its trips where they have no gap figure ("1 trip"). An hour with no buses reads the line as the card shows it with that
 * hour's part of the day chosen, else the stretch's trips there and their hours, or that nothing runs. Null, so no line, where the
 * stretch's own hours hold none but the direction has buses in that part of the day (CIV-7212).
 */
function sharedAtHour(route: CardRoute, group: CardGroup, readings: ReturnType<typeof cardChartReadings>, period: PeriodKey, cardIn: (part: PeriodKey) => RouteCardModel, noNumberWord: string) {
  const branches = stackBranches(group.source);
  let byHour: Record<number, number | null> | undefined;
  return (hour: number): CardSharedFigure | null => {
    byHour ??= readings.of(group.source, period).byHour;
    const figure = byHour[hour];
    if (figure != null) return { headway: figure };
    const words = (limitedLabel: string): CardSharedFigure => ({ limited: true, limitedLabel });
    const trips = directionHourTrips(group.dirId, branches, hour, readings.headlineIn);
    if (trips > 0) return words(countOf(trips, 'trip'));
    // An hour the chart leaves out can still have buses on the stretch where the chosen part's rows don't hold them (MBTA 95 eastbound,
    // weekday Late card at 7 PM): the line reads that hour, whichever part of the day the card was opened on.
    const direction = (route.inFeedOrder ?? route).directions.filter(d => dirIdNum(d.directionId ?? 0) === dirIdNum(group.dirId));
    const stretchTrips = mainStretchData([...branches, ...direction])?.departuresByHour;
    if (stretchTrips?.[hour]) {
      const own = mainStretchHour([...branches, ...direction], hour);
      return own != null ? { headway: own } : words(countOf(stretchTrips[hour], 'trip'));
    }
    const part = periodKeyForHour(hour) as PeriodKey;
    const there = part === period ? group.shared : cardIn(part).groups.find(g => dirIdNum(g.dirId) === dirIdNum(group.dirId))?.shared;
    if (there) return sharedShownFigure(there);
    if (!stretchTrips) return words(noNumberWord);
    const bounds = TIME_PERIODS.find(p => p.key === part)!;
    if (departuresInPeriodClockHours([{ departuresByHour: stretchTrips }], part) > 0) return words(tripsByHourWords(stretchTrips, part, noNumberWord));
    return directionRuns([...branches, ...direction], part) ? null : words(noServiceInPeriodText(formatPeriodRangeLong(bounds.startHour, bounds.endHour)));
  };
}

/**
 * CIV-6914: the hour chart's figures count every bus on a stretch, so a row whose buses are only some of its stretch's has no figure of its
 * own for one hour. While an hour is hovered it reads what the card itself reads with that hour's part of the day chosen: SEPTA 57 to
 * Fern Rock, weekday 12 PM, every 61, not the stretch's every 15. A row the card doesn't have in that part of the day reads its trips
 * and their hours, as any row the card keeps does (keptRow, CIV-3676), counting only its own buses. An hour with no figure of its own
 * reads the card the same way, and so does a row that would hold the chosen part's words there (Muni 38 from 48th Ave, midday card: "No trips
 * from 9 AM–3 PM" at 11 PM too, when 9 run).
 */
export function withHoveredParts(route: CardRoute, input: RouteCardModelInput, card: RouteCardModel): RouteCardModel {
  const { period } = input;
  if (period === 'all' || input.nightView) return card;
  const cards = new Map<PeriodKey, RouteCardModel>();
  const cardIn = (part: PeriodKey) => {
    if (!cards.has(part)) cards.set(part, shownRouteCardIn(route, input, part));
    return cards.get(part)!;
  };
  // Whether a row gives an hour a figure of its own. Some hold their part's words or number at every hour: one the card keeps (keptRow), one read
  // from its own piece. A borrowed feature's hours are the main line's, never this row's.
  const readsHour = (row: CardRow, hour: number) => {
    const { value } = row.display(hour), figure = hourFigure(row.feature, hour);
    return !row.borrowedFeature && !runsPartOfItsStretch(row.feature, periodKeyForHour(hour) as PeriodKey) && figure != null
      && !value.isLimited && value.headwayLabel == null && value.headway === figure;
  };
  // The rows are read only where some bus sets off and none passes the card's stop, since each part's card costs a build.
  const { directions } = route.inFeedOrder ?? route;
  const setsOffIn = (row: CardRow, part: PeriodKey) => !row.night && setOffRowsOf(Number(row.dirId ?? 0), directions, input.agencyFeatures, part, input.routeShortName).some(r => nameOf(r.feature) === nameOf(row.feature))
    && !!sameRow(cardIn(part), row, rowsToward(card, row).filter(r => nameOf(r.feature) === nameOf(row.feature)).length === 1)?.setOff;
  // Reading the other parts' cards takes longer than drawing this one, so a row does it once an hour is first pointed at, not when the card opens.
  const hovered = (row: CardRow): CardRow => {
    if (row.night) return row;
    let read: CardRow | undefined, everywhere: CardRow[] | undefined;
    const alone = rowsToward(card, row).filter(r => nameOf(r.feature) === nameOf(row.feature)).length <= 1;
    const onEachCard = () => (everywhere ??= [row, ...CHART_PERIODS.filter(part => part !== period).flatMap(part => sameRow(cardIn(part), row, alone) ?? []).filter(r => alone || sameLine(r, row))]);
    return {
      ...row,
      display: hour => {
        if (hour == null) return row.display(hour);
        const shown = (read ??= readAcrossParts(row)).display(hour);
        const said = wordsForTheHour(shown.limitedLabel, hour, onEachCard, card.noRegularLabel);
        if (said == null) return shown;
        return { ...shown, value: { ...shown.value, isLimited: true, rowNoRegular: said === card.noRegularLabel, edgeText: undefined, tripCount: undefined, tripSpan: undefined, tripHours: undefined }, limitedLabel: said };
      },
    };
  };
  const readAcrossParts = (row: CardRow): CardRow => {
    // A borrowed feature's hours are the main line's, never this row's.
    const own = (part: PeriodKey) => !row.borrowedFeature && !runsPartOfItsStretch(row.feature, part);
    // Some rows hold the chosen part's words or number at every hour: one the card keeps (keptRow), one read from its own piece.
    const held = SPARKLINE_HOURS.filter(hour => {
      const { value } = row.display(hour), figure = hourFigure(row.feature, hour);
      return figure != null && (value.isLimited || value.headwayLabel != null || value.headway !== figure);
    });
    // CIV-7056: a direction with no destination reads each hour as the card of that hour's part of the day does, so opening another part never
    // changes an hour's words (Strategy, 2026-12-26; MiWay 103 eastbound, Saturday 1 PM: "every 24" from midday, "every 25" from late).
    // CIV-7057: so does a row for buses that only set off, whose own words are for the chosen part alone (Metro 1 to MI, weekday 3 PM: "every 15"
    // from midday, "every 20 min until 5:55 PM, then every 30 min" from late).
    // So does a row that another part's card reads from the direction's start or end (Tahoe 51 to Kingsbury, Saturday evening: every hour was blank).
    const besideEdge = () => (Object.keys(row.feature.stretchPeriodEdge ?? {}) as PeriodKey[]).some(part => part !== period && CHART_PERIODS.includes(part) && sameRow(cardIn(part), row, true)?.edgeAdded);
    const followsParts = !row.label || !!row.setOff || !!row.edgeAdded || besideEdge();
    // The same from the other side: in a part of the day whose card counts this row's buses as they set off, the hour says that count (Santa Cruz 2 to
    // Watsonville, Sunday 8 AM: "3 trips from 8-9 AM", not "every 20").
    const setOffParts = followsParts ? [] : CHART_PERIODS.filter(part => part !== period && setsOffIn(row, part));
    const atRest = row.display(null), plainAtRest = !atRest.value.isLimited && atRest.value.headwayLabel == null && atRest.value.edgeText == null;
    // CIV-6952: an hour the row has no figure for keeps the chosen part's words or shows nothing, so the card for that hour's own part says it (Mountain
    // Metro 37 to Airport, Sunday 8 PM: "every 40" from the 3-7 PM card, and no bus runs then).
    const noFigure = SPARKLINE_HOURS.filter(hour => {
      if (hourFigure(row.feature, hour) != null) return false;
      // An hour that counts its own trips ("1 trip") has its answer; "Irregular" is none.
      const shown = row.display(hour);
      return !shown.value.isLimited || shown.limitedLabel === atRest.limitedLabel || shown.limitedLabel === card.noRegularLabel;
    });
    if (!followsParts && !setOffParts.length && !held.length && !noFigure.length && CHART_PERIODS.every(own)) return row;
    const reads = (hour: number) => !setOffParts.includes(periodKeyForHour(hour) as PeriodKey) && own(periodKeyForHour(hour) as PeriodKey) && !noFigure.includes(hour) && !held.includes(hour);
    const onCard = rowsToward(card, row).filter(r => nameOf(r.feature) === nameOf(row.feature));
    const samePlace = onCard.length ? onCard : [row]; // a line that stands for its row
    const parts = CHART_PERIODS.filter(part => SPARKLINE_HOURS.some(hour => isHourInPeriod(hour, part) && (followsParts || !reads(hour))));
    const sames = new Map<PeriodKey, CardRow>(parts.filter(part => part !== period && (followsParts || noFigure.some(hour => isHourInPeriod(hour, part)))).flatMap(part => {
      const same = sameRow(cardIn(part), row, samePlace.length === 1);
      return same ? [[part, same] as const] : [];
    }));
    // CIV-7057: a part of the day with no such row is counted from the row as another part's card has it, so both give the same count (Riverside 15,
    // Sunday 8 PM: "1 trip from 8-9 PM").
    const usual = !row.setOff && !row.edgeAdded ? undefined : [...sames].find(([, same]) => !same.setOff && !same.edgeAdded);
    const counted = usual ? { row: { ...usual[1], label: row.label }, samePlace: rowsToward(cardIn(usual[0]), row).filter(r => nameOf(r.feature) === nameOf(row.feature)) } : { row, samePlace };
    const readings = new Map<PeriodKey, CardRowDisplay>(parts.map(part => {
      if (part === period) return [part, atRest];
      const same = sames.get(part) ?? sameRow(cardIn(part), row, samePlace.length === 1);
      const there = same?.display(null) ?? namedLine(cardIn(part), row)
        ?? keptRow(row, part, card.noRegularLabel, { words: tripsWords(route, counted.row, part, card.noRegularLabel, counted.samePlace, input) }).display(null);
      // A row with no name leaves the card where it has no figure (displayH), which would move the rows under it.
      return [part, { ...there, value: { ...there.value, displayH: there.value.displayH ?? atRest.value.displayH } }];
    }));
    return {
      ...row,
      display: hour => {
        if (hour == null) return atRest;
        // CIV-6952: in the chosen part itself a row that shows a plain wait keeps it, never another card's (Winnipeg 444, weekday 8 AM: every 36, not 18).
        // One with a start or end time reads the hour from another card only where its buses run all the way through it (TTC 12D to U of T Scarborough,
        // weekday 8 AM: "every 24", as on every card), not in the hour that holds the time (NJ Transit 34 to Bloomfield, 6 AM: "from 6:42 AM").
        // An hour before 6 AM is in no card's part of the day: the first card that gives it a figure says it (MiWay 109 eastbound, weekday 5 AM).
        if (!followsParts && reads(hour)) return row.display(hour);
        const part = periodKeyForHour(hour) as PeriodKey;
        // CIV-6952 (Strategy, 2026-12-27): where the hour's card has two rows or more to a place this card has one row to, the one whose own words cover
        // the hour says it (NYC 6 to Brooklyn Bridge, weekday 9 AM: the 6X's "every 9", not the 6's "every 8 min from 12:19 PM"); else its own route's.
        const several = part !== period && samePlace.length === 1 ? rowsToThePlace(cardIn(part), row) : [];
        const covering = several.length > 1 ? several.filter(r => coversHour(r, hour)) : [];
        if (covering.length === 1) return covering[0].display(readsHour(covering[0], hour) ? hour : null);
        const there = sames.get(part) ?? (part === period && (row.setOff || partOfTheHour(row, hour) || (!followsParts && plainAtRest)) ? undefined : [...sames.values()].find(same => (samePlace.length === 1 || sameLine(same, row)) && readsHour(same, hour)));
        if (there ? readsHour(there, hour) : reads(hour)) return (there ?? row).display(hour);
        return readings.get(part) ?? atRest;
      },
    };
  };
  const readings = cardChartReadings(route, input);
  return {
    ...card,
    groups: card.groups.map(g => ({
      ...g, rows: g.rows.map(hovered),
      ...(g.shared ? { shared: { ...g.shared, atHour: lineAtHour(card, g.shared, hovered) ?? sharedAtHour(route, g, readings, period, cardIn, card.noRegularLabel) } } : {}),
    })),
  };
}
