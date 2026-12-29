import { copyAsBefore, lineItself } from './rowsAsBefore';
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { buildDirectionGroups } from './routeCardDirectionGroups';
import { buildRouteCardModel, sharedRowNumber } from './routeCardRows';
import { frequencyShown, frequencyText } from './frequencyDisplay';
import { namedEarlyWait, periodShapeGap, regularPart, saysStartOrStop, untilRangeShape } from './headwayText';
import { routeCardDirectionOrder } from './routeCardRoute';
import { rowOwnTripsEven } from './rowTrips';
import { tierOfHeadway } from './colors';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { SHORT_TURN_LEN_RATIO } from './rules/limits';
import { isShortTurn } from './shortTurn';
import { ownDeparturesInPeriod } from './ownDepartures';
import { readCardAtMapStop } from './routeCardMapStop';
import { markTripsLeftOut } from './tripsLeftOut';
import { keepRowsThatWouldGo } from './routeCardKeptRows';
import type { RouteCardRowValue } from './routeCardRowValue';

/**
 * CIV-4165 (Ryan, 2026-12-07, picked 1): lists read each row at its stretch's measuring stop, as the route card does
 * (readCardAtMapStop, CIV-3676), not at the row's end stop. History's stored low ends keep the published rows ('published').
 */
export type RangeReading = 'mainStretch' | 'published';

/** The lowest and highest numbers the route card shows for a period. */
export interface RouteCardRange {
  low: number;
  high: number;
  /** The slowest colour the card's rows draw (a row's dot can take its filter number, slower than its words: NYC B AM peak "every 9 min from 7:12 AM" is coloured for 72). */
  color: number;
  /**
   * CIV-1300 (#1311): the card's own words for its highest number, where the row says more than "every N" ("every 15 min,
   * with one 32 min gap"; "every 9 min from 7:12 AM"). Undefined when the row reads its plain number.
   */
  words?: string;
  /** CIV-5689: `words` is a range of end times combined from rows that stop at different times. */
  untilRange?: true;
  /** #1946: the direction of the high number's words reads it plainly too, so the list reads the number alone, never edge words (the card's or the filter's). */
  plain?: true;
  /** Whether the list reads low–high as a range (frequencyShown, or wider where the slow line has its own number: CIV-2909). */
  range: boolean;
  /** CIV-2909: the range is wider than RANGE_MAX_RATIO, shown because its slow line passes rule D; renderers show it as is. */
  wide?: true;
  /**
   * #1856 (b), Ryan 2026-11-26 ("1"): where the list shows a range and a card row at its slow end names one gap, the longest
   * such gap, so the list keeps the card's note after the range (AC Transit 60 weekday AM: "every 26–45 min, with one 45 min gap").
   */
  gap?: number;
  /**
   * CIV-5403 (Ryan, 2026-12-13, "1 and next"): where the range's fast end comes only from a line that runs part of the period,
   * the list keeps that line's words and then the rest of the period, as the card says it: YRT 85 weekday evening "every 16
   * min until 8:17 PM, then every 27–30 min" (not "every 16–30 min").
   */
  partWords?: string;
  /** CIV-6957: the card's words for the range's fast end would hide a wait of over an hour among the line's early buses, so the list reads "Irregular" (RTC 82 weekday PM peak: 3:22 PM, then 5:14 PM). */
  partHidesWait?: true;
  /** CIV-7034: every line on the card has a number (a span row always reads "Irregular") and none names a time or a gap. */
  numbersOnly?: true;
  /** CIV-6940: a card row came off, took another name or reads its own buses here (borrowedRowFixes), so the numbers aren't the data's rows'. */
  mended?: true;
  /** CIV-6523: the clock minutes in `words` or `partWords` that Atlas worked out, as every card line that wrote those words marks them. */
  estimated?: readonly number[];
}

/**
 * #1231, CIV-1447: the lowest and highest numbers the route card shows for the period (its Shared stretch rows, its
 * destination rows, and both ends of a row's own range), so a list reads the card's range (Ryan: "lists must match the
 * card"). TTC 63 weekday AM peak: the card's "every 5–16" and "every 9" make the list "every 5–16"; Brampton 1: "every
 * 13–23" and "every 13–25" make "every 13–25". The card's stretch values included (CIV-995 Q3, Ryan 2026-11-13: lists
 * follow the card; History's stored low ends read this too). Undefined when the card shows no number.
 */
export function routeCardRange(features: readonly ShapeProperties[], period: TimePeriod, reading: RangeReading = 'mainStretch', forMap?: true): RouteCardRange | undefined {
  // Lists call this once per route feature (the search suggestions) and per period: one card per route-day-period, keyed
  // by the route's first and last feature objects (the layer's own, so a new layer is a new key).
  const first = features[0];
  if (!first) return undefined;
  const key = `${period}|${features.length}|${reading}|${forMap ?? ''}`;
  const byLast = rangeCache.get(first)?.get(features[features.length - 1]);
  if (byLast?.has(key)) return byLast.get(key) ?? undefined;
  const range = cardRange(reading === 'mainStretch' ? markTripsLeftOut(features).map(readCardAtMapStop) : features, period, forMap);
  let byFirst = rangeCache.get(first);
  if (!byFirst) { byFirst = new WeakMap(); rangeCache.set(first, byFirst); }
  let entry = byFirst.get(features[features.length - 1]);
  if (!entry) { entry = new Map(); byFirst.set(features[features.length - 1], entry); }
  entry.set(key, range ?? null);
  return range;
}

/** #1231: the lowest number the route card shows (routeCardRange's low end). */
export function routeCardLowestHeadway(features: readonly ShapeProperties[], period: TimePeriod, reading: RangeReading = 'mainStretch'): number | undefined {
  return routeCardRange(features, period, reading)?.low;
}

const rangeCache = new WeakMap<ShapeProperties, WeakMap<ShapeProperties, Map<string, RouteCardRange | null>>>();

/**
 * CIV-7056 (Strategy, 2026-12-24): lists that take their words from one direction by name, until CIV-7135 gives lists the words of rows
 * that name different gaps. MiWay 107's directions both run every 18 min on Sunday midday with long gaps, worded differently, so the list
 * would name none and overstate the service.
 */
export const LIST_READS_DIRECTION: ReadonlyMap<string, number> = new Map([['miway::107::Sunday::midday', 0]]);

function cardRange(features: readonly ShapeProperties[], period: TimePeriod, forMap?: true): RouteCardRange | undefined {
  // The card's own order (buildCurrentRoute): its rows, and so its numbers, depend on it.
  const directions = routeCardDirectionOrder(features, period);
  const route = { routeShortName: directions[0]?.routeShortName ?? null, routeLongName: directions[0]?.routeLongName ?? null, directions };
  const modelWith = (waitAcross: boolean) => buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period, undefined, undefined, true), agencyFeatures: undefined,
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false, waitAcross, forMap,
  });
  const model = modelWith(false);
  const mended = model.groups.some(g => g.mended);
  // CIV-7034: every line on the card has a number and names no time or gap. The lists leave out some gaps the card names, so this reads
  // the card's own words too; most cards fail on the lists' words first, and never build the second one.
  const numbersOnly = everyLineIsANumber(model) && everyLineIsANumber(modelWith(true));
  // `dropped`: the words the list leaves out. A short trip's row saying them reads its first number, its later part dropped with its time;
  // every other row reads as `bare` says.
  const read = (bare: boolean, dropped?: ReadonlySet<string>) => {
    const shown: number[] = [];
    let color = 0;
    // `full`: the row's own number for the period (its colour), where `h` can be the spacing its words name (#1825).
    const worded: Array<{ g: number; h: number; full: number; words: string; short?: boolean; gap?: number; estimated?: readonly number[] }> = [];
    // CIV-5403: each number the list reads, with the card's words where its line runs only part of the period ("until"/"from").
    const parts: PeriodPart[] = [];
    // CIV-2909: each row number with whether its row's own trips pass rule D (3 or more, evenly spaced).
    const ownNumbers: Array<{ h: number; own: boolean }> = [];
    // #1946: per direction (card group), the best number its Shared stretch or a row reads plainly ("every 10 min", no words).
    const plainBest: Array<number | null> = [];
    for (const [gi, group] of model.groups.entries()) {
      let best: number | null = null;
      const plainSeen = (h: number) => { best = best == null ? h : Math.min(best, h); };
      // #1825: a Shared stretch line that stops or starts partway reads its in-service spacing, as the card words it (VIA 24 Saturday
      // evening: "every 18 min until 9:45 PM", not its full-window 75).
      if (group.shared && sharedRowNumber(group.shared) != null) {
        shown.push(group.shared.edgeEvery ?? group.shared.headway);
        parts.push({ h: group.shared.edgeEvery ?? group.shared.headway, ...(group.shared.edgeEvery != null && group.shared.edgeText && saysStartOrStop(group.shared.edgeText) ? { timed: group.shared.edgeText, estimated: group.shared.estimated } : {}) });
        if (group.shared.edgeEvery == null) plainSeen(group.shared.headway);
      }
      for (const row of group.rows) {
        const shownRow = row.display(null);
        const v = shownRow.value;
        // A row with no number (limited, irregular) shows none; a row reading a range ("every 15–54") shows both ends.
        if (v.isLimited || v.headway == null) continue;
        // #1684: a row whose words name a time reads their number ("every 16 min from 6:39 AM" is 16), not the period's
        // typical gap under them (MBTA 65 weekday AM peak: the list read "every 8–14" beside that row). #1771: where the
        // list can't show the words and they name a change partway ("every 4 min until 9:17 AM, then every 6 min"), the
        // number alone is the slower part's only where that part lasts long enough to change the map's grade, that is where
        // the row's map colour (its filter value, read with the map's tier tolerance) falls in another tier than the
        // first part's; otherwise the faster number (#1945, CIV-3194, Ryan 2026-11-28, "1"; supersedes #1771's "always the
        // slower"). TTC 504 weekday evening: "every 8 min until 10:11 PM, then every 12 min" is coloured 10, so it reads 8.
        const slowSetsGrade = v.shownThen != null && v.shownHeadway != null && tierOfHeadway(v.colorHeadway ?? v.headway) !== tierOfHeadway(v.shownHeadway);
        const short = isShortTrip(row.feature, features, period);
        const slower = bare && slowSetsGrade && !(short && dropped?.has(v.headwayLabel ?? ''));
        const h = v.edgeText != null && v.shownHeadway != null ? (slower ? Math.max(v.shownHeadway, v.shownThen!) : v.shownHeadway) : v.headway;
        shown.push(h);
        parts.push({ h, short, ...(v.edgeText != null && v.shownHeadway != null && h === v.shownHeadway && v.headwayLabel && saysStartOrStop(v.headwayLabel) ? { timed: v.headwayLabel, estimated: v.estimated, ...(v.shownThen != null ? { then: v.shownThen } : {}) } : {}) });
        ownNumbers.push({ h, own: shownRow.pieceNumber === true || rowOwnTripsEven(row.feature, period) });
        color = Math.max(color, h, v.colorHeadway ?? 0);
        const range = frequencyShown(v.trunkHeadway, h)?.top != null;
        if (range) { shown.push(v.trunkHeadway!); parts.push({ h: v.trunkHeadway! }); }
        else if (!v.headwayLabel) plainSeen(h);
        else worded.push({ g: gi, h, full: v.headway, words: v.headwayLabel, short, estimated: v.estimated, ...(periodShapeGap(v.headwayLabel) != null ? { gap: periodShapeGap(v.headwayLabel)! } : {}) });
      }
      // CIV-6940: where the row that carried the Shared stretch line's words came off (none of its own buses run then), the line says
      // them itself, so the list keeps its end or start time (Broward 7 Sunday evening "every 30 min until 9:04 PM").
      const { shared } = group;
      if (group.borrowed && shared?.edgeText && !worded.some(w => w.g === gi)) {
        worded.push({ g: gi, h: shared.edgeEvery ?? shared.headway, full: shared.headway, words: shared.edgeText, estimated: shared.estimated, ...(periodShapeGap(shared.edgeText) != null ? { gap: periodShapeGap(shared.edgeText)! } : {}) });
        color = Math.max(color, shared.headway);
      }
      plainBest[gi] = best;
    }
    return { shown, color, worded, ownNumbers, plainBest, parts };
  };
  const worded = read(false);
  if (!worded.shown.length) return undefined;
  // Rows at that number saying different things leave the list on the number. #1856: where they differ only in the one gap they
  // name ("every 30 min, with one 59 min gap" and "…, with one 60 min gap", SEPTA 53 Saturday AM), the list says the longest
  // gap's words, as a list row is the route's slowest showing (#1771); words naming a time stay on the number.
  const listed = LIST_READS_DIRECTION.get(`${features[0]?.agencySlug}::${features[0]?.routeShortName}::${features[0]?.day}::${period}`);
  const atHigh = worded.worded.filter(w => w.h === Math.max(...worded.shown) && (listed == null || model.groups[w.g].dirId === listed));
  const gapOnly = atHigh.length > 1 && atHigh.every(w => w.gap != null);
  const said0 = new Set(gapOnly ? [atHigh.reduce((a, b) => (b.gap! > a.gap! ? b : a)).words] : atHigh.map(w => w.words));
  // CIV-5689 (Ryan, 2026-12-14, picked 1): rows at one spacing that stop at different times read one range of end times
  // ("every 8 min until 1:19–1:22 AM", TTC 505 Saturday Late), where the list read the bare number.
  const untilRange = said0.size > 1 ? untilRangeShape([...said0]) : undefined;
  const said = untilRange ? new Set([untilRange]) : said0;
  // #1825: a list that shows a range drops the words (routeListDisplay), so it reads the bare numbers (#1771), never the first part of
  // a row that changes partway. CTA 53 Saturday late read "every 7–18" beside "every 7 min until 11:33 PM, then every 31 min".
  const rangeShown = listRangeShown(worded);
  // #1946 (TTC 927 weekday midday): words naming a time ("every 10 min from 2:29 PM", a branch that starts that afternoon)
  // say when service runs at the number. Where the same direction's Shared stretch or another of its rows already reads
  // that number or better plainly, the direction runs at it all period and the list reads the number. A direction whose
  // only reading names the time keeps it (Halifax 1 late: one direction ends at 12:42 AM). Words naming a later change
  // ("…, then every 30 min") and gap words (#1856) stay.
  const timed = (w: string) => saysStartOrStop(w) && !/\bthen\b/.test(w);
  // CIV-7034: a short trip's words never name its times there, a first bus included (Valley Metro 60 Saturday evening: "At 7 PM, then
  // every 31 min from 8:03 PM" is the 43rd Av trips, on a stretch that runs every 31 min throughout).
  const covered = atHigh.length > 0 && atHigh.every(w => (timed(w.words) || (w.short && saysStartOrStop(w.words))) && worded.plainBest[w.g] != null && worded.plainBest[w.g]! <= w.h);
  const plainOverWords = said.size === 1 && !rangeShown.range && covered;
  const words = said.size === 1 && !rangeShown.range && !plainOverWords ? [...said][0] : undefined;
  // Dropped with its time goes the later part a short trip's words name (TTC 133 weekday midday: "…, then every 121 min").
  const shortCovered = plainOverWords && atHigh.some(w => !timed(w.words));
  const bare = words ? worded : read(true, shortCovered ? said0 : undefined);
  const { shown, color } = bare;
  const high = Math.max(...shown);
  const shownRange = words ? { range: false } : listRangeShown(bare);
  // A row "every 26 min, with one 45 min gap" is the range's slow end by its own number (45), though the list reads its 26.
  const gaps = shownRange.range ? bare.worded.filter(w => w.full === high && w.gap != null).map(w => w.gap!) : [];
  // The numbers the list actually reads (the bare read where it shows a range), so the words name the range's own fast end.
  const partWords = shownRange.range ? partPeriodWords(bare.parts) : undefined;
  // CIV-6957's hidden wait counts whether or not the words show: a short trip's words come off (CIV-7034), not its wait.
  const partHidesWait = shownRange.range && partPeriodWords(bare.parts.map(p => ({ ...p, short: false }))) != null && hidesEarlyWait(bare.parts);
  const estimated = words ? markedByAll(atHigh.filter(w => w.words === words)) : partWords ? markedByAll(fastestParts(bare.parts)) : undefined;
  return {
    ...(partWords ? { partWords } : {}), ...(partHidesWait ? { partHidesWait: true as const } : {}), ...(estimated ? { estimated } : {}), ...(mended ? { mended: true as const } : {}), ...(numbersOnly ? { numbersOnly: true as const } : {}),
    low: Math.min(...shown), high, color: Math.max(color, high), ...(words ? { words } : {}), ...(words && untilRange ? { untilRange: true as const } : {}), ...(plainOverWords ? { plain: true as const } : {}), range: shownRange.range,
    ...(shownRange.wide ? { wide: true as const } : {}), ...(gaps.length ? { gap: Math.max(...gaps) } : {}),
  };
}

/**
 * CIV-7034: whether a line is a short trip of its direction, as the timetable's short turns are told (isShortTurn): its every stop is on a
 * longer line, in the same order. The longer line runs in the period too. A line that skips stops on the way is an express, not a short
 * trip (NJT 192 midday).
 */
function isShortTrip(line: ShapeProperties, features: readonly ShapeProperties[], period: TimePeriod): boolean {
  const own = line.stopOrder ?? [];
  // Its own buses: a card read at the map's stop carries the shared stretch's in departuresByHour.
  const runs = (f: ShapeProperties) => { const own = f.ownDeparturesByHour ?? f.departuresByHour; return period === 'all' || own == null || ownDeparturesInPeriod(own, period) > 0; };
  return own.length > 1 && features.some(f => {
    const whole = f.stopOrder ?? [];
    if ((f.directionId ?? 0) !== (line.directionId ?? 0) || !isShortTurn(own, whole) || !runs(f)) return false;
    return own.length >= (whole.lastIndexOf(own[own.length - 1]) - whole.indexOf(own[0]) + 1) * SHORT_TURN_LEN_RATIO;
  });
}

/**
 * CIV-7034: whether every line on the card is a number naming no time or gap. A direction with no rows says so on the card ("No trips from
 * 7–11 PM", RTD DASH Sunday evening), which is a line without one.
 */
export function everyLineIsANumber(m: Pick<ReturnType<typeof buildRouteCardModel>, 'groups' | 'showDirectionSections'>): boolean {
  return m.groups.every(g => (g.hasVisibleRows || !m.showDirectionSections) && g.spanRows.length === 0 && !g.shared?.edgeText
    && g.rows.every(row => { const v = row.display(null).value; return !v.isLimited && v.headway != null && !v.headwayLabel; }));
}

/** CIV-5403: a number the list reads, with the card's words where its line runs only part of the period, and the times in them Atlas worked out. */
interface PeriodPart { h: number; short?: boolean; timed?: string; then?: number; estimated?: readonly number[] }
const fastestParts = (parts: readonly PeriodPart[]) => { const low = Math.min(...parts.map(p => p.h)); return parts.filter(p => p.h === low); };

/** CIV-6523: the worked-out minutes every one of these lines marks. */
export function markedByAll(lines: ReadonlyArray<{ estimated?: readonly number[] }>): readonly number[] | undefined {
  const marked = lines[0]?.estimated?.filter(m => lines.every(l => l.estimated?.includes(m)));
  return marked?.length ? marked : undefined;
}

/**
 * CIV-5403 (Ryan, 2026-12-13, "1 and next"): where every line at a range's fast end runs only part of the period and they
 * say it in one set of words, the list says those words and then the rest of the period, in the card's and the lists' own
 * wordings: "every 16 min until 8:17 PM, then every 27–30 min" (an early end), "every 27–30 min, then every 9 min from
 * 7:12 AM" (a late start). A line's own later change ("…, then every 66 min") joins the rest. Undefined otherwise.
 */
/** CIV-5403: the rest of the period reads its own lowest to highest, as Ryan's pick words it ("then every 27–30 min"). */
const PART_PERIOD_REST_RULE = 'CIV-5403 (Ryan, 2026-12-13): after a part-period line, the list reads the rest of the period lowest to highest';

export function partPeriodWords(parts: readonly PeriodPart[]): string | undefined {
  if (parts.length < 2) return undefined;
  const fast = fastestParts(parts), low = fast[0].h;
  const said = new Set(fast.map(p => p.timed));
  if (said.size !== 1 || fast.some(p => p.timed == null) || fast.every(p => p.short)) return undefined;
  // CIV-6957: the fast end is the line's regular spacing, not the early bus or slow start its words can open with ("At 6:08 AM, then
  // every 16 min from 6:39 AM"); a slow start is part of the rest of the period, as a later slower part is.
  const { regular, slowStart } = regularPart(fast[0].timed!);
  const own = regular.replace(/,\s*then\b.*$/, '');
  const change = slowStart ?? /,\s*then\s+(every\s+\d+)/.exec(regular)?.[1] ?? '';
  const rest = [...parts.map(p => p.h), ...fast.flatMap(p => (p.then != null ? [p.then] : [])), ...(change.match(/\d+/g) ?? []).map(Number)];
  const slower = rest.filter(h => h !== low);
  if (!slower.length) return undefined;
  const restLow = Math.min(...slower), restHigh = Math.max(...slower);
  const restText = restLow < restHigh ? frequencyText(restLow, restHigh, 'every', { settledRule: PART_PERIOD_REST_RULE }) : frequencyText(restHigh, null);
  return slowStart == null && /\buntil\b/.test(own) ? `${own}, then ${restText}` : `${restText}, then ${own}`;
}

/** CIV-6957: whether partPeriodWords leaves out a wait between early buses that is over an hour and longer than any number it says. */
function hidesEarlyWait(parts: readonly PeriodPart[]): boolean {
  const wait = Math.max(...fastestParts(parts).map(p => namedEarlyWait(p.timed ?? '')));
  return wait > PERIOD_COVERAGE_MAX_HEADWAY && parts.every(p => wait > Math.max(p.h, p.then ?? 0));
}

/**
 * CIV-2909 (#1786, Ryan 2026-11-26, picking "1": "No cap. A range shows when its slow line runs regularly enough to get its own
 * number (3 or more evenly spaced trips)"; replaces his "up to 6 times"): a list range within RANGE_MAX_RATIO shows as before;
 * a wider one shows when a card row at the slow end passes rule D (rowOwnTripsEven, or a branch piece's own reading, which
 * only rule D gives). A slow end that is only the shared stretch
 * has no line to test and keeps the cap. RTD 31 weekday PM: "every 10–60 min".
 */
function listRangeShown({ shown, ownNumbers }: { shown: number[]; ownNumbers: Array<{ h: number; own: boolean }> }): { range: boolean; wide?: true } {
  const low = Math.min(...shown), high = Math.max(...shown);
  if (frequencyShown(low, high)?.top != null) return { range: true };
  if (frequencyShown(low, high, { maxRatio: Infinity })?.top != null && ownNumbers.some(n => n.h === high && n.own)) return { range: true, wide: true };
  return { range: false };
}

/**
 * CIV-2925 (Ryan, 2026-11-24, "1": hide irregular routes "(unless the user turns off irregular routes)"): the
 * lines whose route card row reads "Irregular" for the period, read from the card's own model, so the
 * map's hide-irregular setting and the card read one value. A line that isn't a card row of its own is never in it.
 * CIV-6775: read without the card's trip words ("3 trips from 3–7 PM"), which hide or show no line on the map.
 */
export function cardIrregularLines(features: readonly ShapeProperties[], period: TimePeriod): Set<ShapeProperties> {
  return new Set(cardRowLines(features.map(copyAsBefore), period).filter(r => r.irregular).map(r => r.feature));
}

/**
 * The lines that are a route card row of their own in the period, each with whether the row reads "Irregular", read from
 * the card's own model (cardIrregularLines; CIV-3748's steady rows). A line that isn't a card row of its own is not listed.
 */
export function cardRowLines(features: readonly ShapeProperties[], period: TimePeriod): Array<{ feature: ShapeProperties; irregular: boolean }> {
  if (period === 'all' || features.length === 0) return [];
  const directions = routeCardDirectionOrder(features, period);
  const route = { routeShortName: directions[0]?.routeShortName ?? null, routeLongName: directions[0]?.routeLongName ?? null, directions };
  const model = buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period, undefined, undefined, true), agencyFeatures: undefined,
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false, waitAcross: false, forMap: true,
  });
  return model.groups.flatMap(group => group.rows.map(row => ({ feature: lineItself(row.feature), irregular: row.display(null).value.rowNoRegular })));
}

/**
 * CIV-6775: the trips the route card gives in place of a number, where every row of it gives them in the same words ("3 trips from
 * 3–7 PM"). Undefined where rows differ, any has a number or says "Irregular", or a Shared stretch row has the number. The rows the card
 * keeps from the last stop's reading count too.
 */
export function cardTripsText(features: readonly ShapeProperties[], period: TimePeriod): string | undefined {
  if (period === 'all' || period === 'overnight' || features.length === 0) return undefined;
  const cardAt = (rows: ShapeProperties[]) => {
    const directions = routeCardDirectionOrder(rows, period);
    const route = { routeShortName: directions[0]?.routeShortName ?? null, routeLongName: directions[0]?.routeLongName ?? null, directions };
    return buildRouteCardModel({
      ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: undefined,
      period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    });
  };
  const oneWord = ({ groups }: ReturnType<typeof cardAt>) => {
    // A span row has no number and says "Irregular" (CATS 42, weekday AM peak, to Inbound).
    if (groups.some(group => group.shared || group.spanRows.length > 0)) return undefined;
    const said = new Set(groups.flatMap(group => group.rows.map(row => {
      const { value, limitedLabel } = row.display(null);
      return value.isLimited && value.tripCount != null ? limitedLabel : undefined;
    })));
    return said.size === 1 ? [...said][0] : undefined;
  };
  const rows = markTripsLeftOut(features);
  const atMapStop = cardAt(rows.map(readCardAtMapStop));
  return oneWord(atMapStop) && oneWord(keepRowsThatWouldGo(atMapStop, cardAt(rows), period));
}

/**
 * CIV-4269: each card row the route card shows at the map's stop (readCardAtMapStop, as buildCurrentRoute and the lists read it),
 * with the line it stands for and its reading, for a period. A line that isn't a card row of its own is not listed. `forMap`: the
 * rows the map's marks read (RouteCardModelInput.forMap).
 */
export function cardRowReadings(features: readonly ShapeProperties[], period: TimePeriod, forMap?: true): Array<{ feature: ShapeProperties; value: RouteCardRowValue }> {
  if (period === 'all' || features.length === 0) return [];
  const atMap = markTripsLeftOut(features).map(readCardAtMapStop);
  const line = new Map(atMap.map((p, i) => [p, features[i]]));
  const directions = routeCardDirectionOrder(atMap, period);
  const route = { routeShortName: directions[0]?.routeShortName ?? null, routeLongName: directions[0]?.routeLongName ?? null, directions };
  const model = buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period, undefined, undefined, true), agencyFeatures: undefined,
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false, forMap,
  });
  return model.groups.flatMap(group => group.rows.map(row => ({ feature: line.get(lineItself(row.line ?? row.feature)) ?? row.feature, value: row.display(null).value })));
}
