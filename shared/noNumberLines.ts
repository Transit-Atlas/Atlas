/**
 * CIV-7449 (Strategy, 2026-12-27): a stop card's line with no figure has the route card's words, which are the whole route's. From the buses that leave
 * the stop (leavingHours.ts), three kinds of line change, and every other keeps those words exactly:
 * 1. None of its buses leaves the stop in the part of the day: the line goes.
 * 2. Its words name an hour when no bus leaves: it gives the stop's own trips and hours (the Bainbridge Island ferry said "1 trip from 2–3 AM", when
 *    a boat only arrives). Never where that count isn't known, or leaves out a departure the timetable has.
 *    From 2 to 6 AM on a weekend card, a line counts the buses that belong to the day picked: that day's own first buses, and the buses of the night
 *    after it. Each bus counts on one day only. The number shows only where they leave in the same hours as on one real morning (CIV-7827, Strategy,
 *    2026-12-30; SEPTA 2 on Saturday said "5–6 AM" for a weekday bus). Otherwise the words stay.
 *    Where none leaves that day but one does on another night, it says "Irregular" (CIV-7591; Strategy, 2026-12-30: HART 800 at 6698, Sunday, said
 *    "1 trip from 11 PM–12 AM" for a bus that ends there).
 * 3. Its words leave out an hour when its buses do leave (CIV-7802, Strategy, 2026-12-28): the same words as 2, with the same limits. SEPTA 113 at
 *    31874 said "Runs only from 5–6 AM" while buses leave from 2:20.
 */
import type { TimePeriod } from './cardTypes';
import { totalDepartures } from './combinedService';
import type { PeriodKey } from './config';
import { keepsWordsByName } from './cutTripStops';
import { ownLineKeptAsMain } from './stopCardsKeptAsMain';
import type { DayType } from './dayTypes';
import { hoursNamedIn, tripsByHourWords } from './keptRowWords';
import { bothMorningsEmpty, countLeavesOneOut, namesAnEmptyHour, oneCountHoldsAll, routeLeavesIn, stopsCountTwoMornings, type LeavingByAgency } from './leavingHours';
import { noNumberRowLabel } from './noticeCopy';
import { buildRouteFacts } from './routeFacts';
import type { ShapeProperties } from './cardTypes';
import { noTripsInPeriod } from './stopRoutePeriods';
import { stopRowHeadway, type StopBranch } from './stopRowFigures';
import type { RouteMap } from './stopRowStages';
import { stopRowWords } from './stopRowText';
import type { StopRoute } from './stopRoutes';

export interface NoNumberCard {
  siblingIdsByAgency: Record<string, Set<string>>;
  routesByAgency: Record<string, Set<string>>;
  routePeriodBitsByAgency?: Record<string, Map<string, Array<number | undefined>>>;
  leavingByAgency: LeavingByAgency;
  layers: Record<string, GeoJSON.FeatureCollection>;
  day: DayType;
  period: Exclude<TimePeriod, 'all'>;
  /** The card has lines with a figure too. */
  cardHasRows: boolean;
}

/** What the card's saved hours say of a number: whether none of an id's buses leaves on either morning, and whether another id of the number has one. */
function whoLeaves({ siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency = {}, layers, day, period }: Omit<NoNumberCard, 'cardHasRows' | 'leavingByAgency'> & { leavingByAgency?: LeavingByAgency }) {
  const stopsOf = (slug: string) => [...siblingIdsByAgency[slug] ?? []];
  const neitherMorning = (slug: string, routeId: string) => bothMorningsEmpty({ [slug]: [routeId] }, routePeriodBitsByAgency, leavingByAgency, siblingIdsByAgency, day, period);
  const leavesNow = (slug: string, routeId: string) => {
    const saved = leavingByAgency[slug], leaving = saved && routeLeavesIn(saved.hours, [routeId], stopsOf(slug), saved.stationOf, day, period);
    return leaving ? Object.keys(leaving).length > 0 : noTripsInPeriod(routePeriodBitsByAgency?.[slug]?.get(routeId) ?? [], day, period as PeriodKey) === false;
  };
  const numbers = new Map(Object.entries(layers).map(([slug, fc]) => [slug, new Map(fc.features.map(f => f.properties as unknown as ShapeProperties & { stopId?: string }).filter(p => p.stopId == null).map(p => [p.routeId, p] as const))] as const));
  /**
   * Whether another route on the card has this number and a bus leaving, on either morning after midnight, or where that isn't known. An id of the line's own agency that no line
   * names counts as one: Champaign's SILVER EVENING SUNDAY is the 130, with 12 buses from Lincoln Square on Sunday evening (Strategy, 2026-12-26 and 27).
   */
  const anotherLeaves = (slug: string, shortName: string, routeIds: readonly string[]) => Object.keys(routesByAgency).some(agency => [...routesByAgency[agency]].some(routeId => {
    if (agency === slug && routeIds.includes(routeId)) return false;
    const line = numbers.get(agency)?.get(routeId);
    if (line ? buildRouteFacts(line, agency).shortName !== shortName : agency !== slug) return false;
    return leavesNow(agency, routeId) || !neitherMorning(agency, routeId);
  }));
  return { stopsOf, neitherMorning, anotherLeaves };
}

/** `lines`: the card's lines with no figure, by number, changed in place. `idsOf`: each one's agency, and its route ids with buses here. */
export function correctNoNumberLines(lines: Map<string, StopRoute>, idsOf: ReadonlyMap<string, { slug: string; routeIds: readonly string[] }>, card: NoNumberCard): void {
  const { siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency, day, period, cardHasRows } = card;
  const word = noNumberRowLabel({ nightView: false }), before = new Map(lines);
  const { stopsOf, neitherMorning, anotherLeaves } = whoLeaves(card);

  for (const [shortName, { slug, routeIds }] of idsOf) {
    const line = lines.get(shortName), saved = leavingByAgency[slug], stops = stopsOf(slug);
    const leaving = saved?.hours && routeLeavesIn(saved.hours, routeIds, stops, saved.stationOf, day, period);
    if (!line?.noNumber || !leaving || !saved.hours || keepsWordsByName(slug, routeIds, stops, day, period)) continue;
    if (Object.keys(leaving).length === 0) {
      if (anotherLeaves(slug, shortName, routeIds)) continue;
      if (routeIds.every(id => neitherMorning(slug, id))) lines.delete(shortName);
      else if (namesAnEmptyHour(hoursNamedIn(line.noNumber.text, period), saved.hours, routeIds, stops, saved.stationOf, day, period)
        && !countLeavesOneOut(saved.hours, routeIds, stops, day, period)) lines.set(shortName, { ...line, noNumber: { ...line.noNumber, text: word } });
      continue;
    }
    const named = hoursNamedIn(line.noNumber.text, period), itsOwn = Object.keys(leaving).map(Number);
    const emptyHourNamed = named.some(hour => !leaving[hour]), leavesOutAnHour = named.length > 0 && itsOwn.some(hour => !named.includes(hour));
    if (!emptyHourNamed && !leavesOutAnHour) continue;
    // The words are wrong. The stop's own count replaces them only where it is known to be whole, one morning's, and this line's alone.
    if (!oneCountHoldsAll(saved.hours, routeIds, stops, saved.stationOf, day, period) || countLeavesOneOut(saved.hours, routeIds, stops, day, period)
      || stopsCountTwoMornings(saved.hours, routeIds, stops, day, period) || anotherLeaves(slug, shortName, routeIds)) continue;
    const text = tripsByHourWords(leaving, period, word);
    if (text !== word) lines.set(shortName, { ...line, noNumber: { ...line.noNumber, text, own: totalDepartures(Object.values(leaving)) } });
  }
  // A card is left with no lines only where no bus of any route leaves on either morning (Strategy, 2026-12-27).
  if (lines.size === 0 && before.size > 0 && !cardHasRows && !bothMorningsEmpty(routesByAgency, routePeriodBitsByAgency, leavingByAgency, siblingIdsByAgency, day, period)) {
    for (const [shortName, line] of before) lines.set(shortName, line);
  }
}

/**
 * CIV-7567: a route's words can count another night's lone trips (SEPTA 63 at 24435, Saturday: "1 trip from 2–3 AM and 5–6 AM" for 4 buses), so such a line says
 * "Irregular", after `correctNoNumberLines`: never where that gave the stop's own trips and hours (CIV-7802), or the words' hours and number are
 * those of the buses that leave (DART Orange at 22749, Sunday: "Runs only from 5–6 AM").
 */
export function dropOtherNightsWords(lines: Map<string, StopRoute>, names: ReadonlySet<string>, idsOf: ReadonlyMap<string, { slug: string; routeIds: readonly string[] }>, card: Omit<NoNumberCard, 'cardHasRows' | 'leavingByAgency'> & { leavingByAgency?: LeavingByAgency }): void {
  const { siblingIdsByAgency, leavingByAgency, day, period } = card;
  for (const [name, line] of lines) {
    const ids = idsOf.get(name), saved = ids && leavingByAgency?.[ids.slug];
    if (!line.noNumber || !names.has(name) || line.noNumber.own != null) continue;
    const stops = ids ? [...siblingIdsByAgency[ids.slug] ?? []] : [], text = line.noNumber.text;
    if (ids && ownLineKeptAsMain(ids.slug, ids.routeIds, stops, day, period)) continue;
    const leaving = saved?.hours && !countLeavesOneOut(saved.hours, ids!.routeIds, stops, day, period) ? routeLeavesIn(saved.hours, ids!.routeIds, stops, saved.stationOf, day, period) : null;
    const named = hoursNamedIn(text, period), count = /^\D*(\d+)\D* trips?\b/.exec(text.replace(/[\u00a0\u2060]/g, c => (c === '\u00a0' ? ' ' : '')))?.[1];
    const holds = !!leaving && named.length > 0 && named.length === Object.keys(leaving).length && named.every(hour => leaving[hour])
      && (count == null || Number(count) === totalDepartures(Object.values(leaving)));
    if (!holds) line.noNumber = { ...line.noNumber, text: noNumberRowLabel({ nightView: false }) };
  }
}

/**
 * CIV-7626, CIV-7567: a route whose every destination was left off, as none of their buses come here in the part of the day. It goes only where no bus
 * of its number leaves on either morning. Otherwise it keeps one line, "Irregular", as those buses can be the night before's (SEPTA 68 at 356,
 * Saturday; Strategy, 2026-12-27); a route whose rows said nothing keeps them, so no line gains words. Before `correctNoNumberLines`' lines are read.
 */
export function keepLastLines(leftOff: RouteMap, routeMap: RouteMap, lines: Map<string, StopRoute>, card: Omit<NoNumberCard, 'cardHasRows' | 'leavingByAgency'> & { leavingByAgency?: LeavingByAgency }): void {
  const { siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency = {}, day, period } = card, { anotherLeaves } = whoLeaves(card);
  const text = noNumberRowLabel({ nightView: false }), keep = (name: string, entry: RouteMap extends Map<string, infer E> ? E : never) => {
    const { branches, ...head } = entry, rows = [...branches.values()];
    if (rows.every(b => stopRowHeadway(b as StopBranch, period) == null && stopRowWords({ ...b, hw: null }, period).label === undefined)) routeMap.set(name, entry);
    else lines.set(name, { ...head, branches: [], noNumber: { rKey: rows[0].rKey, text } });
  };
  for (const [name, entry] of leftOff) if (anotherLeaves(entry.agencySlug, name, [])) keep(name, entry);
  if (routeMap.size === 0 && lines.size === 0 && !bothMorningsEmpty(routesByAgency, routePeriodBitsByAgency, leavingByAgency, siblingIdsByAgency, day, period)) for (const [name, entry] of leftOff) keep(name, entry);
}
