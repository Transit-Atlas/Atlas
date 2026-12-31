import { agencyGroupName, groupAgencies, groupHome } from '../../shared/agencyGroups';
import { routeName as mapRouteName } from '../routeName';
import type { McpAgency, McpStop } from '../../shared/mcpStore';
import { PERIOD_KEYS, periodWithHours, type PeriodKey } from '../../shared/config';
import type { DayType } from '../../shared/rules/days';
import type { TimePeriod } from '../../shared/cardTypes';
import { compareRouteNumber } from '../../shared/sortCompare';
import { metresBetween, withinMetres } from '../../shared/geoDistance';
import { nearestPointKm, placePoints, thinPlacePoints } from '../../shared/agencyPlace';
import { placesNamed, plainText, sameRegion, type Place } from '../places';
import { headwayEvery } from '../../shared/headwayText';
import { scheduleInPeriod } from './figures';
import { frequencyWithLowText } from '../../shared/frequencyDisplay';
import { branchNamesPlace, branchNamesStop, endStopPlace } from '../../shared/format';
import { attachStopEdges, stopTimesEstimated } from '../../shared/stopEdges';
import { buildStopRoutes, stopRouteDirectionGap, stopRoutePeriodBits, stopRouteLineHeadway, stopRowHeadway, stopRowRangeLow } from '../../shared/stopRoutes';
import { noNumberRowLabel } from '../../shared/noticeCopy';
import { AGENCIES_NEAR_DEFAULT_KM, ALONG_ROUTE_METRES, CASE_TWIN_MAX_APART_M, STATION_STOPS_MAX_APART_M, STOP_IN_CITY_AGENCIES } from '../../shared/rules/limits';
import { STATION_KIND_WORDS, placeParts, stopMatchText } from '../../shared/stopNameText';
import { stopsOf, towardsName } from './branches';
import { cityAndStop, commonStopNames, stopSites } from './commonStopNames';

export { stopSites };
import { withoutOwnStationRecords } from '../../shared/ownStationRecords';
import { withoutUndrawnTwins } from '../../shared/undrawnStopTwins';
import { availableAgencies, caseExactOwnNameWinner, escapeRegExp, excludedCatalog, findAgency, publicAgencies, searchAliases } from './catalog';
import { isNightRoute, runsThroughNight } from './night';
import { type NoServiceDay, noServiceThatDay } from './noServiceDay';
import { allNightServiceOf, findRoute, routeAskedFor, routeIdNames, routeList, routeWithRows, type SpanOf } from './routes';
import { store } from './state';
import { cardRows } from './cardRows';
import { hasEstimatedClockTime } from '../../shared/timeText';
import type { ShapeProperties } from '../../shared/cardTypes';
import { directionReadStop } from '../../shared/measuringStop';
import { routeSpanEstimatedMinutes, type RouteEstimates } from '../../shared/routeEstimatedMinutes';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { cutList } from '../listCut.js';
import { matchedStopsOf } from '../matchedStops.js';

type StopRowBranch = ReturnType<typeof buildStopRoutes>[number]['branches'][number];
/**
 * One destination's words for one period in stop_frequency. CIV-3966: a row with no number reads its trips ("2 trips
 * from 9–11 AM") or "Irregular", as the stop card shows it. #2138 (CIV-4389): an Overnight row with no night figure
 * still reads its trips, as route_frequency and allRoutes give Overnight, but never "Irregular" for a row with no trips
 * at the stop then (night-verdict data keeps those rows).
 */
export function stopRowText(b: Pick<StopRowBranch, 'periodText' | 'overnightCard' | 'tripsText'>, hw: number | null, low: number | null): string | null {
  if (b.periodText) return b.periodText;
  if (hw != null) return frequencyWithLowText(hw, low, 'about');
  const none = noNumberRowLabel({ nightView: false });
  if (b.overnightCard) return b.tripsText && b.tripsText !== none ? b.tripsText : null;
  return b.tripsText ?? none;
}

type CatalogAgency = McpAgency;

/** How far apart the nearest stops on each street of a corner may be (YRT's Finch GO Bus Terminal is 330 m from its nearest Yonge St stop). */
export const CORNER_MAX_APART_M = 400;

/**
 * A corner whose stops aren't named for both streets (#1614: YRT names them "FINCH GO BUS TERMINAL", "YONGE ST STOP # 4915"):
 * the closest pair of stops, one named for each street as a whole word, within CORNER_MAX_APART_M, plus any pair within
 * 50 m more of that. Two streets only; null when there's no such pair.
 */
export function cornerSeeds<S extends { name: string; lat: number; lon: number }>(stops: S[], parts: string[]): { stops: S[]; apart: number } | null {
  if (parts.length !== 2) return null;
  const on = (p: string) => { const re = new RegExp(`(^| )${escapeRegExp(p)}( |$)`); return stops.filter(s => re.test(stopMatchText(s.name))); };
  const [a, b] = [on(parts[0]), on(parts[1])];
  const pairs = a.flatMap(x => b.map(y => ({ x, y, m: metresBetween({ lat: x.lat, lon: x.lon }, { lat: y.lat, lon: y.lon }) }))).filter(p => p.m <= CORNER_MAX_APART_M);
  if (!pairs.length) return null;
  const best = Math.min(...pairs.map(p => p.m));
  const close = pairs.filter(p => p.m <= best + 50);
  return { stops: [...new Set(close.flatMap(p => [p.x, p.y]))], apart: Math.round(best) };
}

/**
 * The stops whose names hold every part of a place. #1773: each name is read the way the parts are (hyphens and accents
 * folded), so "Lionel-Groulx" and "YUL Aeroport Montreal-Trudeau" find STM's stations.
 */
export function stopsNamed<S extends { name: string }>(stops: S[], parts: string[]): S[] {
  // CIV-5278 (Atlas-Internal#1637): each part as whole words first: "Queen and Spadina" is not Queens Quay at Lower Spadina.
  const wholePhrase = stops.filter(s => { const n = ` ${stopMatchText(s.name)} `; return parts.every(p => n.includes(` ${p} `)); });
  if (wholePhrase.length) return wholePhrase;
  const phrase = stops.filter(s => { const n = stopMatchText(s.name); return parts.every(p => n.includes(p)); });
  if (phrase.length) return phrase;
  // CIV-4721: no name holds the phrase ("Cedarvale Station Bay 7" against "Cedarvale Station at Bus Bay 7"), so each word
  // typed is looked for as a whole word of the name.
  const words = parts.flatMap(p => p.split(' '));
  const whole = stops.filter(s => { const n = new Set(stopMatchText(s.name).split(' ')); return words.every(w => n.has(w)); });
  if (whole.length) return whole;
  // CIV-4982 (#1537): a station typed by another kind's word ("Kipling Station" where MiWay names it "Kipling Terminal")
  // finds the stops named for the same place with any station word.
  const place = words.filter(w => !STATION_KIND_WORDS.has(w));
  if (!place.length || place.length === words.length) return [];
  return stops.filter(s => { const n = stopMatchText(s.name).split(' '); return n.some(w => STATION_KIND_WORDS.has(w)) && place.every(w => n.includes(w)); });
}

/**
 * #2242 (CIV-4380): where some stops are named exactly the place ("Harvard"), only those; else every stop whose name holds
 * the place ("Harvard St @ Beacon St" and "Harvard Ave" read as Harvard Square's seeds and gave about 70 routes).
 */
export function wholeNameFirst<S extends { name: string }>(named: S[], place: string): S[] {
  // CIV-5866: a corner ("Jane and Finch") keeps every stop named for both streets, station platforms and a stop named
  // exactly the corner included: narrowing to either dropped the street stops (route 36 at Jane St at Finch Ave West) from
  // routes_near there.
  if (placeParts(place).length > 1) return named;
  const want = stopMatchText(place);
  const exact = named.filter(s => stopMatchText(s.name) === want);
  if (exact.length) return exact;
  // #1637: next, stops where one part of the name (split at " - ", " at ", "@", "/", ",", brackets) begins with the place
  // as whole words: "Finch Station" finds "Finch Station - Southbound Platform" and "Yonge St at Finch Ave West - Finch
  // Station", not "Jane and Finch Station - Eastbound Platform" (Line 6, about 8 km west, read at 0 m).
  const startsPart = named.filter(s => nameParts(s.name).some(n => n === want || n.startsWith(`${want} `)));
  return startsPart.length ? startsPart : named;
}

/** The agency's own place words (its cities, region, name and search aliases such as Spokane's "STA"): a typed place may
 *  add them ("Union Station Toronto", "STA Plaza"). */
function agencyPlaceWords(agency: Pick<CatalogAgency, 'slug' | 'name' | 'region' | 'cities'>, aliases: readonly string[] = []): Set<string> {
  const text = [agency.slug, agency.name, agency.region ?? '', ...(agency.cities ?? []).map(c => c.split(',')[0]), ...aliases].map(stopMatchText).join(' ');
  return new Set(text.split(' ').filter(Boolean));
}

/**
 * CIV-5866: the stops whose names hold the most words of a place no stop name holds whole ("Union Station Toronto"
 * against "1 Front St West-Union Station": the city word is in no TTC stop name). routes_near only, through
 * placeStops; stop_frequency's matchStopPlace keeps its strict matching. The threshold: at most one of the place's
 * words missing, and at least two words matched, the agency's own place words not counted where two words remain
 * without them. Every stop tied at the best count is a seed, so a station's stops read together; a bogus place
 * ("Zzz Imaginary Nowhere") matches no word twice and finds none.
 */
export function bestOverlapStops<S extends { name: string }>(stops: S[], place: string, ownWords: ReadonlySet<string> = new Set()): S[] {
  const typed = [...new Set(stopMatchText(place).split(' ').filter(w => w && w !== 'and' && w !== 'at'))];
  const withoutOwn = typed.filter(w => !ownWords.has(w));
  const words = withoutOwn.length >= 2 ? withoutOwn : typed;
  if (words.length < 2) return [];
  let best = 0;
  const scored = stops.map(s => {
    const mine = new Set(stopMatchText(s.name).split(' '));
    const hits = words.filter(w => mine.has(w)).length;
    best = Math.max(best, hits);
    return { s, hits };
  });
  if (best < words.length - 1 || best < 2) return [];
  return scored.filter(x => x.hits === best).map(x => x.s);
}

/** The parts of a stop name, each as matching text: "Yonge St at Finch Ave West - Finch Station" is "yonge street", "finch ave west", "finch station". */
const nameParts = (name: string) => name.split(/\s+-\s+|\s+at\s+|@|\/|,|\(|\)/i).map(stopMatchText).filter(Boolean);

/**
 * CIV-5445 (Atlas-Internal#1696): a place typed with its city or agency after a comma ("King and James, Hamilton",
 * "Union Station, Toronto, ON") is the place without them, where each trailing part names one of the agency's cities, its
 * region or a word of its own name (a two-letter code counts only beside such a part). The place as typed where no trailing
 * part does, so a corner written with a comma ("King, Bay") keeps both streets.
 */
export function withoutPlaceSuffix(agency: Pick<CatalogAgency, 'slug' | 'name' | 'region' | 'cities'>, place: string): string {
  const names = new Set([agency.slug, agency.region ?? '', ...(agency.cities ?? []).map(c => c.split(',')[0])].map(stopMatchText).filter(Boolean));
  const own = ` ${stopMatchText(agency.name)} `;
  const namesAgency = (t: string) => names.has(t) || own.includes(` ${t} `);
  const parts = place.split(',');
  let end = parts.length;
  while (end > 1) {
    const t = stopMatchText(parts[end - 1]);
    if (t && namesAgency(t)) { end--; continue; }
    if (/^[a-z]{2}$/.test(t) && end > 2 && namesAgency(stopMatchText(parts[end - 2]))) { end -= 2; continue; }
    break;
  }
  const kept = parts.slice(0, end).join(',').trim();
  return end < parts.length && kept ? kept : place;
}

/** The stops a place names: every stop whose name holds each part, else the closest pair on each street of a corner. routes_near and on_demand_zones both place a corner this way. */
export async function placeStops(agency: CatalogAgency, place: string) {
  const found = await placeStopsAs(agency, place);
  // CIV-5445: a trailing city or agency ("King and James, Hamilton") is dropped only where the place as typed finds nothing.
  const bare = found.seeds.length ? place : withoutPlaceSuffix(agency, place);
  return bare === place ? found : placeStopsAs(agency, bare);
}

async function placeStopsAs(agency: CatalogAgency, place: string) {
  const parts = placeParts(place);
  const stops = await stopsOf(agency);
  const named = wholeNameFirst(stopsNamed(stops, parts), place);
  if (named.length) return { stops, seeds: named, corner: null, overlap: false };
  const corner = cornerSeeds(stops, parts);
  if (corner) return { stops, seeds: corner.stops, corner, overlap: false };
  // CIV-7436: a name people use that differs from the timetable's by a word ("Harvard Square"), named as a closest match.
  const common = commonStopNames(stops, place);
  if (common.length) return { stops, seeds: common, corner: null, overlap: true };
  // CIV-5866: no name holds every part (a city word added, a common name for the place): the closest word match ("Union
  // Station Toronto"); failing that, the place without the agency's own words and aliases, matched as strictly ("STA
  // Plaza" is Spokane's "Plaza" stops). Either is named in the answer as a closest match.
  const own = agencyPlaceWords(agency, (await searchAliases()).get(agency.slug) ?? []);
  const overlap = bestOverlapStops(stops, place, own);
  const rest = stopMatchText(place).split(' ').filter(w => w && !own.has(w)).join(' ');
  const closest = overlap.length ? overlap : rest && rest !== stopMatchText(place) ? wholeNameFirst(stopsNamed(stops, placeParts(rest)), rest) : [];
  // Atlas-Internal#1849 (CIV-5954): a closest match whose stops sit at separate sites ("Spokane Transit Center" matched
  // Boone, SCC and Valley Transit Center, kilometres apart) is several places, each named apart, never one pooled list.
  const sites = stopSites(closest);
  if (sites.length > 1) return { stops, seeds: [] as typeof closest, corner: null, overlap: true, sites: sites.map(g => [...new Set(g.map(x => x.name))]) };
  return { stops, seeds: closest, corner: null, overlap: closest.length > 0 };
}

// #2243 (CIV-4381): an all-night route (Staten Island Ferry) says it runs all night, as route_frequency does, where its
// span leaves first and last blank on purpose (#1867).
// #1750: the day is the caller's (Weekday, or the service day "now" falls in): first and last trips read that day's
// list, under weekdayService on a weekday and under service on any other day, so one answer never mixes two days.
// The name is kept from when only Weekday was read; w and spanOf are the caller's day's (see routesNear).
const weekdayServiceOf = async (agency: CatalogAgency, w: Awaited<ReturnType<typeof routeList>>[number], spanOf: SpanOf) =>
  runsThroughNight(w.night) ? allNightServiceOf(agency, w) : spanOf(w);

/** CIV-7293: the words for a route with no hours that day: that it has no service then, where the schedule shows it. */
const noHoursText = (none: NoServiceDay | null, day: DayType): string => (none ? MCP_ANSWER_NOTES.nearNoServiceThatDay(day, none.never ? null : none.date) : MCP_ANSWER_NOTES.nearNoHours(day));

export async function routesNear(agency: CatalogAgency, place: string, metres: number, spanOf: SpanOf, day: DayType = 'Weekday') {
  const onDay = new Map((await routeList(agency, day)).map(r => [r.name, r]));
  const { stops, seeds, corner, overlap, ...found } = await placeStops(agency, place);
  if ('sites' in found && found.sites) return { matchedStops: [] as string[], sites: found.sites, routes: [] };
  const near = stops.filter(s => seeds.some(t => withinMetres({ lat: s.lat, lon: s.lon }, { lat: t.lat, lon: t.lon }, metres)));
  // #1950: a station's stops can spread a few hundred metres, and the radius counts from each of them, so each route says
  // how far its closest stop is from the nearest matched stop, and lists its stops closest first.
  const away = (s: { lat: number; lon: number }) => Math.round(Math.min(...seeds.map(t => metresBetween({ lat: s.lat, lon: s.lon }, { lat: t.lat, lon: t.lon }))));
  const routeNames = await routeIdNames(agency);
  const byRoute = new Map<string, Map<string, number>>();
  for (const s of near) {
    const m = away(s);
    for (const id of s.routeIds) {
      const n = routeNames.get(id);
      if (!n) continue;
      const at = byRoute.get(n.name) ?? byRoute.set(n.name, new Map()).get(n.name)!;
      at.set(s.name, Math.min(at.get(s.name) ?? Infinity, m));
    }
  }
  const info = new Map([...routeNames.values()].map(v => [v.name, v]));
  const routeIdsOf = (name: string) => [...routeNames].filter(([, v]) => v.name === name).map(([id]) => id);
  // CIV-5866: every route found is listed (there is no limit here), and the total with the shown count says so, so
  // an answer can relay completeness instead of leaving it to be guessed from the list's length.
  const routes = (await Promise.all([...byRoute.entries()].map(async ([name, at]) => {
    const w = onDay.get(name);
    const closest = [...at.entries()].sort((x, y) => x[1] - y[1]);
    // Atlas-Internal#2120: a route in the day's list with no trips on it (Roam X on weekdays) has no span to give.
    const hours = (w ? await weekdayServiceOf(agency, w, spanOf) : null) ?? noHoursText(w ? null : await noServiceThatDay(agency, routeIdsOf(name), day), day);
    const dayService = day === 'Weekday' ? { weekdayService: hours } : { service: hours };
    return { route: name, name: info.get(name)?.longName ?? null, mode: info.get(name)?.mode ?? null, metresAway: closest[0][1], closestStop: closest[0][0], stops: cutList(closest, 4, x => x[1]).rows.map(([n]) => n), ...dayService, ...(w && isNightRoute(w) ? { nightRoute: true } : {}) };
  }))).sort((a, b) => compareRouteNumber(a.route, b.route, a.name, b.name));
  const matched = matchedStopsOf(seeds);
  return { ...matched, ...(corner ? { matchedAs: `No stop is named for both streets; these are the closest stops on each, ${corner.apart} m apart.` } : overlap ? { matchedAs: `No stop name matches every part of that place; the closest-matching stops are used: ${matched.matchedStops.join('; ')}.` } : {}), within: metres, withinNote: MCP_ANSWER_NOTES.within, ...(day === 'Weekday' ? { weekdayServiceNote: MCP_ANSWER_NOTES.serviceWholeRoute(day) } : { serviceNote: MCP_ANSWER_NOTES.serviceWholeRoute(day) }), routesTotal: routes.length, routesShown: routes.length, routesNote: MCP_ANSWER_NOTES.routesNearTotals(routes.length, routes.length, metres), routes };
}

/** CIV-6057 (Atlas-Internal#1616): names that differ only by letter case ("McCaul", "Mccaul") are one stop written two
 *  ways. stopNameCaseKey folds case and spaces; it compares typed text with a name. */
export const stopNameCaseKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
/** CIV-6368: the key that reads case twins as one stop, but only where they stand together: every stop of each spelling
 *  within CASE_TWIN_MAX_APART_M of a stop of every other spelling. Twins farther apart (other corners, other streets: 47
 *  pairs across 104 agencies) stay separate names, so each can still be picked. Other names keep their own text. */
export function caseTwinKeyOf(stops: readonly { name: string; lat: number; lon: number }[]): (name: string) => string {
  const byName = new Map<string, { lat: number; lon: number }[]>();
  for (const s of stops) { const list = byName.get(s.name); if (list) list.push(s); else byName.set(s.name, [s]); }
  const spellings = new Map<string, string[]>();
  for (const name of byName.keys()) { const k = stopNameCaseKey(name); const list = spellings.get(k); if (list) list.push(name); else spellings.set(k, [name]); }
  const together = new Set<string>();
  for (const [k, names] of spellings) {
    if (names.length < 2) continue;
    const near = (a: string, b: string) => byName.get(a)!.every(x => byName.get(b)!.some(y => metresBetween(x, y) <= CASE_TWIN_MAX_APART_M));
    if (names.every(a => names.every(b => a === b || near(a, b)))) together.add(k);
  }
  return (name: string) => { const k = stopNameCaseKey(name); return together.has(k) ? k : name; };
}
/** A name list that keeps the first spelling of each stop, by keyOf (caseTwinKeyOf). */
export const withoutCaseTwins = (names: readonly string[], keyOf: (name: string) => string): string[] => {
  const seen = new Set<string>();
  return names.filter(n => { const k = keyOf(n); if (seen.has(k)) return false; seen.add(k); return true; });
};

/** The stops a place matched, each once: no station record of a stop's own (CIV-6764), and no second id for a stop whose routes aren't drawn (CIV-6763). */
export const onePerStop = async (agency: CatalogAgency, matched: readonly McpStop[]): Promise<McpStop[]> =>
  withoutUndrawnTwins(withoutOwnStationRecords(matched, await stopsOf(agency)), await routeIdNames(agency));

/**
 * CIV-5278 (Atlas-Internal#1637): a stop match narrowed to a route asked for. Where the matched stop (or the names to choose
 * from, with the other names alike) has exactly one name the route stops at, that name's stops; else the match unchanged.
 */
export async function matchForRoute(agency: CatalogAgency, m: Awaited<ReturnType<typeof matchStopPlace>>, route: string): Promise<Awaited<ReturnType<typeof matchStopPlace>> & { routeNotHere?: { route: string; nearest: Array<{ stop: string; metresAway: number }> } }> {
  const r = findRoute(await routeList(agency, 'Weekday'), route) ?? findRoute(await routeList(agency, 'Saturday'), route) ?? findRoute(await routeList(agency, 'Sunday'), route);
  if (!r) return m;
  const ids = new Set((await routeAskedFor(agency, await routeIdNames(agency), route))?.routeIds ?? r.routeIds);
  const serves = (stops: readonly McpStop[]) => stops.some(s => s.routeIds.some(id => ids.has(id)));
  if (m.matched !== null && serves(m.at)) return m;
  const candidates = m.matched === null ? m.choices : (m.alsoNamed ?? []);
  if (!candidates.length) return m;
  const stops = await stopsOf(agency);
  const keyOf = caseTwinKeyOf(stops);
  // CIV-6057: a name to choose from keeps one spelling, so the route's stops are found by the twin key, twins included.
  const served = candidates.filter(n => serves(stops.filter(s => keyOf(s.name) === keyOf(n))));
  // None of the names to choose from is the route's: say so with its closest stops, instead of asking which (TTC 501 at
  // Queen and Yonge, where its stops are on Richmond and Adelaide).
  if (!served.length && m.matched === null) {
    const choiceKeys = new Set(m.choices.map(keyOf));
    const at = stops.filter(s => choiceKeys.has(keyOf(s.name)));
    return { ...m, routeNotHere: { route: r.name, nearest: await routeStopsNearest(agency, r.name, at, 3, r.routeIds) } };
  }
  if (served.length !== 1) return m;
  const others = [...(m.matched === null ? [] : [m.matched]), ...candidates].filter(n => n !== served[0]);
  return { matched: served[0], at: await onePerStop(agency, stops.filter(s => keyOf(s.name) === keyOf(served[0]))), ...(others.length ? alsoNamedOf(withoutCaseTwins(others, keyOf)) : {}) };
}

/**
 * CIV-5278 (Atlas-Internal#1637): the stop names a route uses closest to these stops, closest first with metres, for an
 * answer whose matched stop the route doesn't serve (TTC 501 at Queen Station's Yonge St stops: it stops on Queen).
 */
export async function routeStopsNearest(agency: CatalogAgency, routeName: string, at: ReadonlyArray<{ lat: number; lon: number }>, shown = 3, routeIds?: readonly string[]): Promise<Array<{ stop: string; metresAway: number }>> {
  const ids = new Set(routeIds ?? [...(await routeIdNames(agency))].filter(([, v]) => v.name === routeName).map(([id]) => id));
  const best = new Map<string, number>();
  for (const s of await stopsOf(agency)) {
    if (!s.routeIds.some(id => ids.has(id))) continue;
    const m = Math.round(Math.min(...at.map(t => metresBetween({ lat: s.lat, lon: s.lon }, { lat: t.lat, lon: t.lon }))));
    best.set(s.name, Math.min(best.get(s.name) ?? Infinity, m));
  }
  return cutList([...best].sort((x, y) => x[1] - y[1]), shown, x => x[1]).rows.map(([stop, metresAway]) => ({ stop, metresAway }));
}

/**
 * CIV-4982 (#1537): where every name a place matched is one station's platform or bay ("Kipling Terminal Platform 3" to
 * "Kipling Terminal Platform 14"), the station's name: the words all the names start with, ending in a station word, with
 * every stop within STATION_STOPS_MAX_APART_M of each other. stop_frequency, stop_now and transfer_waits then read the
 * station's stops together, as the map's station card does (CIV-3734), instead of asking which platform was meant.
 * Null where the names differ before their station word or the stops spread further (one street's stops).
 */
export function oneStationName(seeds: ReadonlyArray<{ name: string; lat: number; lon: number }>, names: readonly string[]): string | null {
  const split = names.map(n => n.trim().split(/\s+/));
  let common = 0;
  while (split.every(w => w.length > common && stopMatchText(w[common]) === stopMatchText(split[0][common]))) common++;
  // The shared words end at their last station word, so "Kipling Terminal Platform 1" and "... Platform 3" share "Kipling Terminal".
  let end = common;
  while (end > 0 && !STATION_KIND_WORDS.has(stopMatchText(split[0][end - 1]))) end--;
  if (end < 2) return null;
  if (seeds.some((a, i) => seeds.slice(i + 1).some(b => metresBetween({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }) > STATION_STOPS_MAX_APART_M))) return null;
  return split[0].slice(0, end).join(' ');
}

/** A stop name that is one bay, platform or gate of a place ("Plaza Bay 8"): the place's name, or null. */
const BAY_NAME = /^(.+?)\s+(?:bay|platform|gate)\s+\w+$/i;

/**
 * CIV-5875 (Atlas-Internal#1845): the place typed is exactly the name its numbered bays share ("Plaza" for Spokane's
 * "Plaza Bay 2" to "Plaza Bay 13", which the feed gives no parent station), every bay within STATION_STOPS_MAX_APART_M of
 * the others: the bays are read together as one station, as oneStationName reads platforms, and the other names that
 * matched (Lilac Plaza) are listed beside it. Null otherwise.
 */
export function bayGroupNamed(seeds: readonly McpStop[], names: readonly string[], place: string): { name: string; names: string[]; at: McpStop[] } | null {
  const typed = stopMatchText(place);
  const bayNames = names.filter(n => { const m = BAY_NAME.exec(n.trim()); return m !== null && stopMatchText(m[1]) === typed; });
  if (bayNames.length < 2) return null;
  const at = seeds.filter(s => bayNames.includes(s.name));
  if (at.some((a, i) => at.slice(i + 1).some(b => metresBetween({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }) > STATION_STOPS_MAX_APART_M))) return null;
  return { name: BAY_NAME.exec(bayNames[0].trim())![1], names: bayNames, at };
}

/** A stop name without its side of the street at the end ("Spadina Ave at College St North Side" is "Spadina Ave at College St"). */
const withoutSide = (name: string) => name.replace(/\s+(north|south|east|west|n|s|e|w)\s*(side|bound)?$/i, m => (/side|bound/i.test(m) ? '' : m)).trim();

/** How many different stop names a place may match before stopFrequency asks which one is meant. */
const STOP_CHOICES_SHOWN = 8;
/** CIV-6396: the other stops named alike, cut to STOP_CHOICES_SHOWN, with how many more there are when the cut leaves some out. */
const alsoNamedOf = (names: readonly string[]) => { const cut = cutList(names, STOP_CHOICES_SHOWN); return { alsoNamed: cut.rows, ...(cut.truncated ? { alsoNamedMore: cut.leftOut } : {}) }; };

/**
 * CIV-2060: how often each route comes at one stop, per part of the day, as the map's stop card shows it (buildStopRoutes:
 * the same rows, the same numbers, so the MCP and the map never disagree). A place that matches several stop names gives
 * the names to pick from instead of figures. Both directions' stops of one name are read together, as one stop card.
 */
/**
 * The stops a rider means by a place (every stop of one name: each side of the street, each platform), as stop_frequency
 * and stop_now find them; or the names to choose from when the place matches several.
 */
export async function matchStopPlace(agency: CatalogAgency, place: string): Promise<{ matched: string; at: McpStop[]; alsoNamed?: string[]; alsoNamedMore?: number } | { matched: null; choices: string[]; more?: number }> {
  const typed = await matchStopPlaceAs(agency, place);
  // CIV-5445: as placeStops, a trailing city or agency is dropped only where the place as typed matches no stop.
  const bare = typed.matched !== null || typed.choices.length ? place : withoutPlaceSuffix(agency, place);
  const found = bare === place ? typed : await matchStopPlaceAs(agency, bare);
  return found.matched === null ? found : { ...found, at: await onePerStop(agency, found.at) };
}

async function matchStopPlaceAs(agency: CatalogAgency, place: string): Promise<{ matched: string; at: McpStop[]; alsoNamed?: string[]; alsoNamedMore?: number } | { matched: null; choices: string[]; more?: number }> {
  const stops = await stopsOf(agency);
  const keyOf = caseTwinKeyOf(stops);
  const parts = placeParts(place);
  let seeds = stopsNamed(stops, parts);
  if (!seeds.length) seeds = cornerSeeds(stops, parts)?.stops ?? [];
  if (!seeds.length) seeds = commonStopNames(stops, place);
  const names = [...new Set(seeds.map(s => s.name))];
  if (!names.length) return { matched: null, choices: [] as string[] };
  // #2231 (CIV-4369): a name typed as listed picks that stop, even where the folded text matches two names (SEPTA's "69th
  // St Transit Center" and "69th Street Transit Center" both fold to "69th street transit center"). Folded text
  // decides only when the typed name isn't one listed.
  const typed = stopNameCaseKey(place);
  const listed = names.filter(n => stopNameCaseKey(n) === typed);
  const exact = listed.length === 1 ? listed : names.filter(n => stopMatchText(n) === stopMatchText(place));
  // #1616: names that differ only by letter case ("Dundas St West at McCaul St", "... Mccaul St") are one stop written two
  // ways, read together; the name as typed leads where it is one of them.
  const caseOnly = exact.length > 1 && new Set(exact.map(keyOf)).size === 1;
  if (caseOnly) {
    const lead = exact.find(n => n.trim().replace(/\s+/g, ' ') === place.trim().replace(/\s+/g, ' ')) ?? exact[0];
    const others = withoutCaseTwins(names.filter(n => !exact.includes(n)), keyOf);
    return { matched: lead, at: seeds.filter(s => exact.includes(s.name)), ...(others.length ? alsoNamedOf(others) : {}) };
  }
  // CIV-6368: case twins that stand apart are two stops: the spelling typed picks its own; otherwise both are offered.
  if (exact.length > 1 && new Set(exact.map(stopNameCaseKey)).size === 1) {
    const typedAs = exact.find(n => n.trim().replace(/\s+/g, ' ') === place.trim().replace(/\s+/g, ' '));
    if (!typedAs) { const exactCut = cutList(exact, STOP_CHOICES_SHOWN); return { matched: null, choices: exactCut.rows, more: exactCut.leftOut }; }
    const others = names.filter(n => n !== typedAs);
    return { matched: typedAs, at: seeds.filter(s => s.name === typedAs), ...(others.length ? alsoNamedOf(others) : {}) };
  }
  // CIV-5278 (Atlas-Internal#1637): a name typed without its side ("Spadina Ave at College St") is every side of it ("...
  // North Side", "... South Side"), read together as one stop, as a station's platforms are.
  const sides = exact.length ? [] : names.filter(n => stopMatchText(withoutSide(n)) === stopMatchText(place));
  if (sides.length > 1) return { matched: withoutSide(sides[0]), at: seeds.filter(s => sides.includes(s.name)), ...(names.length > sides.length ? alsoNamedOf(withoutCaseTwins(names.filter(n => !sides.includes(n)), keyOf)) : {}) };
  if (names.length > 1 && exact.length !== 1) {
    const station = oneStationName(seeds, names);
    if (station) return { matched: station, at: seeds };
    const bays = bayGroupNamed(seeds, names, place);
    if (bays) return { matched: bays.name, at: bays.at, ...(names.length > bays.names.length ? alsoNamedOf(withoutCaseTwins(names.filter(n => !bays.names.includes(n)), keyOf)) : {}) };
    // CIV-6057: names that differ only by letter case are one stop (where they stand together, CIV-6368), so the choices
    // list one entry for it; where that leaves a single stop, it is the match (both spellings' stops read together).
    const choices = withoutCaseTwins(names, keyOf);
    if (choices.length === 1) return { matched: choices[0], at: seeds.filter(s => keyOf(s.name) === keyOf(choices[0])) };
    const choiceCut = cutList(choices, STOP_CHOICES_SHOWN);
    return { matched: null, choices: choiceCut.rows, more: choiceCut.leftOut };
  }
  const name = names.length === 1 ? names[0] : exact[0];
  // #2326: other stops whose names also hold every word typed are listed, so the answer can name them or ask which is meant.
  const others = withoutCaseTwins(names.filter(n => n !== name), keyOf);
  return { matched: name, at: seeds.filter(s => s.name === name), ...(others.length ? alsoNamedOf(others) : {}) };
}

/**
 * The stop card's input for these stops: only the stop's routes' rows (through routeWithRows, so the hosted split store
 * answers too), each with its own first / last / count at the stops (CIV-4437). stop_frequency and stop_now (CIV-4975)
 * both read the card through it.
 */
export async function stopCardLayers(agency: CatalogAgency, day: DayType, stopIds: readonly string[], routeIds: ReadonlySet<string>, routeNames: Awaited<ReturnType<typeof routeIdNames>>): Promise<Record<string, GeoJSON.FeatureCollection>> {
  const atNames = new Set([...routeIds].map(id => routeNames.get(id)?.name).filter(Boolean));
  const rows = (await Promise.all((await routeList(agency, day)).filter(r => atNames.has(r.name)).map(r => routeWithRows(agency, day, r)))).flatMap(r => r.rows);
  const edgesFile = await store.stopEdges?.(agency.slug).catch(() => null);
  const features = attachStopEdges(rows.map(properties => ({ type: 'Feature' as const, geometry: null, properties: properties as unknown as Record<string, unknown> })), edgesFile, [...stopIds]);
  return { [agency.slug]: { type: 'FeatureCollection' as const, features: features as unknown as GeoJSON.Feature[] } };
}

/**
 * CIV-4975 (#2345): each route's scheduled gap at one stop for the period, per direction, as the stop card shows it
 * (stopRouteDirectionGap: the row's, the route's line figure, or the stop's own value where the card shows rows alone), keyed by the
 * route's short name (and its long name). stop_now judges live gaps against it, never the rows' raw stop values.
 */
export function cardGapsByDirection(stopRoutes: ReturnType<typeof buildStopRoutes>, period: TimePeriod): Map<string, Map<number, number | null>> {
  const out = new Map<string, Map<number, number | null>>();
  for (const sr of stopRoutes) {
    if (sr.noNumber) continue;
    const byDir = new Map<number, number | null>();
    for (const d of new Set(sr.branches.map(b => b.directionId))) {
      const mine = sr.branches.filter(b => b.directionId === d);
      byDir.set(d, stopRouteDirectionGap(mine, period));
    }
    // #2272: a route the stop's route list names by its long name finds its figure by either name.
    out.set(sr.shortName, byDir);
    if (sr.longName && !out.has(sr.longName)) out.set(sr.longName, byDir);
  }
  return out;
}

/**
 * CIV-5102 (Atlas-Internal#1575): where each route's trips at one stop go in the period, per direction, as the stop card's
 * rows (and stop_frequency) name them: the destination of each row the card lists in the period (buildStopRoutes keeps
 * only rows with trips at the stop then), in the card's order.
 * stop_now names a direction by these, not by the whole direction's longest pattern (TTC 501 west at Spadina is every
 * trip to Humber at midday; its direction is named for Long Branch, where only evening and late trips go).
 */
export function cardTowardsByDirection(stopRoutes: ReturnType<typeof buildStopRoutes>, period: TimePeriod): Map<string, Map<number, string[]>> {
  const out = new Map<string, Map<number, string[]>>();
  for (const sr of stopRoutes) {
    const byDir = new Map<number, string[]>();
    for (const b of sr.branches) {
      const to = towardsName(b.headsign, sr.shortName, sr.longName);
      if (!to) continue;
      const list = byDir.get(b.directionId) ?? byDir.set(b.directionId, []).get(b.directionId)!;
      if (!list.includes(to)) list.push(to);
    }
    out.set(sr.shortName, byDir);
    if (sr.longName && !out.has(sr.longName)) out.set(sr.longName, byDir);
  }
  return out;
}

/** CIV-4975: cardGapsByDirection at one stop, read from the agency's data, with cardTowardsByDirection (CIV-5102). */
export async function stopCardGaps(agency: CatalogAgency, day: DayType, period: TimePeriod, stopId: string, routeIds: ReadonlySet<string>, routeNames: Awaited<ReturnType<typeof routeIdNames>>) {
  const layers = await stopCardLayers(agency, day, [stopId], routeIds, routeNames);
  const stopRoutes = buildStopRoutes({ siblingIdsByAgency: { [agency.slug]: new Set([stopId]) }, routesByAgency: { [agency.slug]: new Set(routeIds) }, layers, day, period });
  return { gaps: cardGapsByDirection(stopRoutes, period), towards: cardTowardsByDirection(stopRoutes, period) };
}

/**
 * CIV-5163 (#1594): stopCardGaps for one route at many stops (route_now's whole direction), from one read of the layers, so
 * route_now judges each stop's live gaps by the stop card's figure as stop_now does, never a row's raw stop value (TTC 501
 * west at Gladstone, PM peak: rows of 17 and 10, so one stop read 17 in one answer and 10 in the next).
 */
export async function stopCardGapsAt(agency: CatalogAgency, day: DayType, period: TimePeriod, stopIds: readonly string[], routeIds: ReadonlySet<string>, routeNames: Awaited<ReturnType<typeof routeIdNames>>): Promise<Map<string, Map<string, Map<number, number | null>>>> {
  const layers = await stopCardLayers(agency, day, stopIds, routeIds, routeNames);
  return new Map(stopIds.map(id => [id, cardGapsByDirection(buildStopRoutes({ siblingIdsByAgency: { [agency.slug]: new Set([id]) }, routesByAgency: { [agency.slug]: new Set(routeIds) }, layers, day, period }), period)]));
}

/** #2181: one stop by its ID, for asking about one side of the street when several stops share a name. */
export async function stopById(agency: CatalogAgency, stopId: string): Promise<McpStop | null> {
  const want = stopId.trim();
  return (await stopsOf(agency)).find(s => s.id === want) ?? null;
}

/**
 * CIV-6221: which of a route's card times (the lines' "from 4:19 PM", a direction's last at its line stop) Atlas worked out: the
 * minutes the measuring-stop spans name (RouteDepartureSpan.est); a line's own minutes are its `estimated` (cardLinesFor). All where every time at
 * a stop the rows are read at was (stopTimesEstimated, the fallback for files built before the per-time flags). The trips' own
 * start times (a route's first and last) are at the trip's first stop, which a feed always times, so they are never marked.
 */
export async function routeEstimatedTimes(agency: CatalogAgency, rows: readonly ShapeProperties[]): Promise<RouteEstimates> {
  const cards = cardRows(rows);
  const stops = new Set(cards.map(p => directionReadStop(p as never)).filter((s): s is string => !!s));
  const edgesFile = stops.size ? await store.stopEdges?.(agency.slug).catch(() => null) : null;
  return {
    all: [...stops].some(id => stopTimesEstimated(edgesFile, id)),
    spans: routeSpanEstimatedMinutes(cards),
  };
}

export async function stopFrequency(agency: CatalogAgency, place: string, day: DayType, routeName?: string | null, stopId?: string | null) {
  let m: Awaited<ReturnType<typeof matchStopPlace>>;
  if (stopId) {
    const one = await stopById(agency, stopId);
    if (!one) return { matched: null, choices: [] as string[], stopIdNotFound: stopId };
    m = { matched: one.name, at: [one] };
  } else m = await matchStopPlace(agency, place);
  if (m.matched === null) return m;
  const { matched: name, at } = m;
  const routeNames = await routeIdNames(agency);
  // #2181: stops that share a name (often each side of the street) are read together, as the map's stop card reads them;
  // each one's ID and routes are listed so the asker can call again with stop_id for one of them.
  const eachStop = !stopId && at.length > 1
    ? at.map(s => ({ stopId: s.id, routes: [...new Set(s.routeIds.map(id => routeNames.get(id)?.name).filter((n): n is string => !!n))].sort((x, y) => compareRouteNumber(x, y)) }))
    : null;
  // #2207: each route carries its route ids, so findRoute's id match finds a route asked for by id ("CR-Newburyport"), as
  // route_frequency does, instead of answering routeNotFound and then listing every route at the stop.
  const asked = routeName ? await routeAskedFor(agency, routeNames, routeName) : null, wanted = asked?.name ?? null;
  const routeIds = new Set(at.flatMap(s => s.routeIds).filter(id => !asked || asked.routeIds.includes(id)));
  const atNames = new Set([...routeIds].map(id => routeNames.get(id)?.name).filter(Boolean));
  const layers = await stopCardLayers(agency, day, at.map(s => s.id), routeIds, routeNames);
  // CIV-6221: every stop read has all its times worked out by Atlas (stopTimesEstimated): the fallback for a row that names none of its own.
  const edgesFile = await store.stopEdges?.(agency.slug).catch(() => null);
  const estimatedTimes = at.length > 0 && at.every(s => stopTimesEstimated(edgesFile, s.id));
  let estimatedShown = false;
  const routes = new Map<string, { route: string; name: string | null; destinations: Map<string, { towards: string | null; loopsBackHere?: true; direction: number; periods: Record<string, string> }>; allDestinations: Record<string, string> }>();
  // #2272 (CIV-4430): every name a route with rows here goes by (its number and its long name), so a route the stop's
  // route list names by its long name (Metro Transit's "METRO Gold Line", rows as 905) isn't also listed as having none.
  const named = new Set<string>();
  // CIV-6045: the periods whose words are the route card's, which count the whole route's trips (stopOwnTrips gives this stop's).
  // `own`: how many they count, where they are already this stop's (CIV-7449, from the same file as the app's card).
  const noNumber: Array<{ route: string; period: PeriodKey; own?: number }> = [];
  const stationIds = new Map(at.map(s => [s.id, s.parent]));
  // CIV-5426 (#1623): a row whose headsign names no place (MiWay 108's "108 N Express Financial Exp", published as none) goes
  // toward its last stop, as route_frequency's branches name it (MiWay 108 at Kipling Terminal Platform 11: Argentia Rd At
  // Creditview Rd, not null). Never this stop itself.
  const stopNames = new Map(((await store.stops(agency.slug)) ?? []).map(s => [s.id, s.name] as const));
  // CIV-6764: a row can end at the stop's own station record, which is this stop too.
  const atIds = new Set(at.flatMap(s => (s.parent ? [s.id, s.parent] : [s.id])));
  const endTowards = (b: { endStopId?: string }) => { const end = b.endStopId && !atIds.has(b.endStopId) ? stopNames.get(b.endStopId) : null; return end ? endStopPlace(end) : null; };
  // CIV-5730 (Atlas-Internal#1801): each route's periods with trips at these stops, as the app's stop card passes them, so a
  // route with trips here but no number in the period gets its no-number row (MiWay 307 at Kipling Platform 11, weekday AM).
  const routePeriodBitsByAgency = { [agency.slug]: stopRoutePeriodBits(at) };
  for (const period of PERIOD_KEYS) {
    const label = periodWithHours(period);
    const leavingByAgency = { [agency.slug]: { hours: edgesFile?.leaving, stationOf: (id: string) => stationIds.get(id) } };
    // CIV-5967 (Ryan): each figure as a schedule line, with both its times. The first bus here is never called the day's first.
    const line = (text: string) => scheduleInPeriod(text, period);
    for (const sr of buildStopRoutes({ siblingIdsByAgency: { [agency.slug]: new Set(at.map(s => s.id)) }, routesByAgency: { [agency.slug]: routeIds }, routePeriodBitsByAgency, leavingByAgency, layers, day, period })) {
      named.add(sr.shortName); if (sr.longName) named.add(sr.longName);
      const r = routes.get(sr.shortName) ?? routes.set(sr.shortName, { route: sr.shortName, name: mapRouteName(agency, sr.shortName, sr.longName), destinations: new Map(), allDestinations: {} }).get(sr.shortName)!;
      if (sr.noNumber) { r.allDestinations[label] = sr.noNumber.text; noNumber.push({ route: sr.shortName, period, ...(sr.noNumber.own ? { own: sr.noNumber.own } : {}) }); continue; }
      const together = stopRouteLineHeadway(sr.branches, period);
      if (together != null) r.allDestinations[label] = line(headwayEvery(together));
      for (const b of sr.branches) {
        const key = `${b.directionId}::${b.headsign ?? ''}`;
        // #2233: a headsign naming this stop is a loop back here, so the row names no destination and says so.
        const here = b.loopsHere === true || branchNamesStop(b.headsign, sr.shortName, sr.longName, name);
        // CIV-7795: a sign that gives only the route's name or a direction names no place, so the row goes toward its last stop, as on the card.
        const end = branchNamesPlace(b.headsign, sr.shortName, sr.longName) ? null : endTowards(b);
        const d = r.destinations.get(key) ?? r.destinations.set(key, { towards: here ? null : end ?? towardsName(b.headsign, sr.shortName, sr.longName), ...(here ? { loopsBackHere: true } : {}), direction: b.directionId, periods: {} }).get(key)!;
        const hw = stopRowHeadway(b, period);
        // #1667: a shared stop whose combined trips aren't even reads as a range, its sparse low end to the longest gap.
        const low = hw != null ? stopRowRangeLow(b, period) : null;
        const text = stopRowText(b, hw, low);
        if (text) d.periods[label] = b.sharedEdge && line(b.sharedEdge.text) !== line(text) ? `${line(text)}; ${MCP_ANSWER_NOTES.sharedLineHere(line(b.sharedEdge.text))}` : line(text);
        // CIV-6221: the note only where a clock time the answer gives is one Atlas worked out (the row's own estimatedMinutes; where it
        // names none, every time at the stop being estimated still counts).
        if (text && hasEstimatedClockTime(text, b.estimatedMinutes ?? estimatedTimes)) estimatedShown = true;
        if (b.sharedEdge && hasEstimatedClockTime(b.sharedEdge.text, b.sharedEdge.estimated ?? estimatedTimes)) estimatedShown = true;
      }
    }
  }
  // #2209: routes that serve the stop but have no departure row here (often their trips end at this stop: MBTA 16 and 8 at
  // Mt Vernon St opp South Point Dr) are named, so an empty list doesn't read as "no route stops here".
  // #2330 (CIV-4553): a route that's in the agency but serves none of these stops (TTC 504 at Union Station Streetcar
  // Platform) says so plainly, naming the routes that do stop here, so an empty list isn't read as missing data.
  const servingHere = wanted != null && !routeIds.size
    // CIV-7103: a route of the same name that does stop here is called the other one, never by the name alone.
    ? [...new Set(at.flatMap(s => s.routeIds).map(id => routeNames.get(id)?.name).filter((n): n is string => !!n))].sort((x, y) => compareRouteNumber(x, y)).map(n => (n === wanted ? `the other ${n}` : n))
    : null;
  const withoutDepartures = [...atNames].filter((n): n is string => !!n && !named.has(n)).sort((x, y) => compareRouteNumber(x, y));
  return {
    matched: name,
    stopsRead: at.length,
    // #2228: the route ids read (the route asked for, or every route at the stop), so the every-route reading uses the same.
    routeIdsRead: [...routeIds],
    noNumber,
    // CIV-5288: the stops read, so the every-route reading reads the same ones (a station's bays and platforms by id).
    stopIdsRead: at.map(s => s.id),
    ...(withoutDepartures.length ? {
      servedWithoutDepartures: withoutDepartures,
      servedWithoutDeparturesNote: MCP_ANSWER_NOTES.servedWithoutDepartures(withoutDepartures),
    } : {}),
    ...(stopId ? { stopId: at[0].id } : {}),
    ...(!stopId && m.alsoNamed ? { otherStopsNamedAlike: m.alsoNamed, otherStopsNote: MCP_ANSWER_NOTES.otherStops } : {}),
    // #2025: say what each figure reads, since route_frequency reads the whole route and its hour chart each branch's end stop.
    // CIV-5849 (#1830): each figure is the typical wait inside the part of the day at this stop, against
    // route_frequency's slower-direction measuring-stop figure (with its edge fallback), so the two can differ.
    reads: stopId
      ? `Departures at stop ${at[0].id} (${name}) only, toward each destination. Each figure is the typical wait inside the part of the day at this stop, not the wait to the part's edge and not the whole route's figure, so it can differ from route_frequency (#2025, CIV-5849).`
      : `Departures at ${name}, toward each destination, as the map's stop card shows them. Each figure is the typical wait inside the part of the day at this stop, not the wait to the part's edge and not the whole route's figure, so it can differ from route_frequency (#2025, CIV-5849).`,
    ...([...routes.values()].some(r => [...r.destinations.values()].some(d => d.loopsBackHere)) ? { loopsBackHereNote: MCP_ANSWER_NOTES.loopsBackHere(name) } : {}),
    ...(estimatedShown ? { estimatedTimesNote: MCP_ANSWER_NOTES.estimatedTimes } : {}),
    ...(eachStop ? { eachStop, eachStopNote: MCP_ANSWER_NOTES.eachStop(at) } : {}),
    ...(wanted == null && routeName ? { routeNotFound: routeName } : {}),
    ...(servingHere ? { routeNotHere: wanted, routeNotHereNote: MCP_ANSWER_NOTES.routeNotHere(wanted, name, servingHere) } : {}),
    routes: [...routes.values()].sort((a, b) => compareRouteNumber(a.route, b.route)).map(r => ({
      route: r.route, name: r.name,
      destinations: [...r.destinations.values()].sort((a, b) => a.direction - b.direction),
      ...(Object.keys(r.allDestinations).length ? { allDestinations: r.allDestinations } : {}),
    })),
  };
}

/**
 * Agencies whose centre is within `km` of a place. An agency's exact name measures from its area's centre; otherwise a
 * city (#1699: "Washington DC", "Arlington, Virginia", "Bethesda"), then the nearest name match among agencies, then a
 * city an agency lists. `centredOn` says which it used, and `note` names the other places or agency the name could mean.
 * `here` is false for an agency this server has no schedules for (#1687: the hosted pilot carries 8).
 */
/** CIV-3289: an agency's thinned place points (its stops and route line ends), made from its route file. Empty with no route data. */
export async function agencyPlacesOf(slug: string): Promise<Array<[number, number]>> {
  const [features, stops] = await Promise.all([store.routeFeatures(slug), store.stops(slug)]);
  if (!features && !stops) return [];
  return thinPlacePoints(placePoints((stops ?? []).map(s => [s.lat, s.lon] as const), (features ?? []) as Array<{ geometry?: { type?: string; coordinates?: unknown } | null }>));
}

/** The most agencies whose places are made from their files when each one is a paid read. */
const PLACES_FROM_FILES_MAX = 25;

/**
 * Each agency's place points by slug: the split release's ready-made file, or, for a store with route files and no such
 * file (tests, opt-in disk folders), made from them. A split release built before the file has none, so every agency
 * is measured from its centre, as before, rather than reading each agency's stops on every call.
 */
async function agencyPlaces(slugs: string[]): Promise<Record<string, Array<[number, number]>>> {
  if (store.agencyPlaces) return (await store.agencyPlaces()) ?? {};
  // CIV-7818: a script's own copy of the release reader without agencyPlaces opened every agency's files, 651 paid reads a run.
  if (slugs.length > PLACES_FROM_FILES_MAX && !store.freeReads) throw new Error(`This store can't give each agency's places, so it would open the stops of all ${slugs.length} agencies, a paid read each. Pass the places reader through from the release's own store.`);
  const out: Record<string, Array<[number, number]>> = {};
  for (const slug of slugs) {
    const points = await agencyPlacesOf(slug);
    if (points.length) out[slug] = points;
  }
  return out;
}

interface StopInCity { lat: number; lon: number; stop: string }
/**
 * A stop typed with its city ("Union Station, Toronto"), read at the agencies serving that city, its own first (CIV-5279), all of them together
 * (CIV-7436): `found` where they have one such place between them, else the city and the `places` found there, to measure from the city and say so.
 */
async function readStopInCity(query: string): Promise<{ city: Place; stop: string; split: boolean; found: StopInCity | null; places: string[] } | null> {
  const asked = cityAndStop(query);
  if (!asked?.stop) return null;
  const { stop, city, split, orRegion } = asked;
  const inCity = (c: string) => { const parts = c.split(',').map(p => p.trim()); return plainText(parts[0]) === plainText(city.name) && sameRegion(parts[parts.length - 1], city.region); };
  const serving = (await availableAgencies()).filter(a => (a.cities ?? []).some(inCity)).sort((x, y) => Number(inCity(y.cities![0])) - Number(inCity(x.cities![0])));
  const lists = await Promise.all(cutList(serving, STOP_IN_CITY_AGENCIES).rows.map(async a => {
    const { seeds, overlap } = await placeStops(a, stop);
    return overlap ? [] : seeds.map(s => ({ ...s, agency: a.name }));
  }));
  // A stop named just that comes before one whose name only holds it, whichever agency has it (Boston's Harvard, not Brockton's Harvard St).
  const sites = stopSites(wholeNameFirst(lists.flat(), stop));
  // Only a stop found there says the city was meant, where the words could mean something else: with no comma ("Times Square New York" is not
  // in York, Pennsylvania), or a province's name ("Elmvale, Ontario" is not in Ontario, California), which needs the stop's whole name.
  if ((split || orRegion) && sites.length !== 1) return null;
  if (orRegion && !sites[0].some(s => stopMatchText(s.name) === stopMatchText(stop))) return null;
  // The timetable's own name for it, the shortest where its platforms differ, never the words typed.
  const nameOf = (site: (typeof sites)[number]) => site.reduce((a, b) => (b.name.length < a.name.length ? b : a));
  if (sites.length !== 1) return { city, stop, split, found: null, places: sites.map(nameOf).map(s => `${s.name} (${s.agency})`) };
  const mean = (of: (s: McpStop) => number) => sites[0].reduce((n, s) => n + of(s), 0) / sites[0].length;
  return { city, stop, split, places: [], found: { lat: mean(s => s.lat), lon: mean(s => s.lon), stop: nameOf(sites[0]).name } };
}
/** The one stop of that name in the city typed with it; null where there is none, several, or no city. */
export const stopInCity = async (query: string): Promise<StopInCity | null> => (await readStopInCity(query))?.found ?? null;

export async function agenciesNear(query: string, km = AGENCIES_NEAR_DEFAULT_KM) {
  const q = query.trim().toLowerCase();
  const all = await publicAgencies();
  const meta = await store.meta();
  const exactAgencies = all.filter(a => a.slug === q || a.name.toLowerCase() === q || (meta.get(a.slug)?.shortName ?? '').toLowerCase() === q);
  // CIV-4786: an exact tie the name as typed settles (caseExactOwnNameWinner, as findAgency does); any other tie keeps
  // the first match and says the others it also matches, as the places branch below does.
  const winner = exactAgencies.length > 1 ? caseExactOwnNameWinner(query, exactAgencies, a => meta.get(a.slug)?.shortName ?? '') : null;
  const exactAgency = winner ?? exactAgencies[0] ?? null;
  const places = exactAgency ? [] : placesNamed(query);
  // A stop there with its city after a comma comes before an agency's name ("Main Street, Toronto" fits MST in Monterey); with no comma, after.
  const typed = exactAgency || places.length ? null : await readStopInCity(query);
  let centre: [number, number] | null = null, centredOn = '', near = query;
  const notes: string[] = [];
  const fromTyped = () => {
    if (!typed) return;
    const { name, region, lat, lon } = typed.city;
    if (typed.found) { centre = [typed.found.lat, typed.found.lon]; near = `${typed.found.stop}, ${name}, ${region}`; centredOn = `${typed.found.stop} in ${name}, ${region}`; return; }
    centre = [lat, lon]; near = `${name}, ${region}`; centredOn = `the city of ${near}`;
    notes.push(MCP_ANSWER_NOTES.stopNotInCity(typed.stop, near, cutList(typed.places, 4).rows, typed.places.length));
  };
  if (exactAgency) {
    centre = exactAgency.center ?? null; near = exactAgency.name; centredOn = `the centre of ${exactAgency.name}'s area`;
    if (exactAgencies.length > 1 && !winner) {
      const others = exactAgencies.filter(a => a !== exactAgency);
      notes.push(`"${query}" also matches ${others.length === 1 ? 'the agency' : 'agencies'} ${others.map(a => a.name).join('; ')}; to measure from its area instead, give its full name.`);
    }
  } else if (places.length) {
    const [p, ...others] = places;
    centre = [p.lat, p.lon]; near = `${p.name}, ${p.region}`; centredOn = `the city of ${near}`;
    if (others.length) notes.push(`"${query}" is also ${cutList(others, 4).rows.map(o => `${o.name}, ${o.region}`).join('; ')}. This used the largest; name the state or province to choose another.`);
    const agency = await findAgency(query, all).catch(() => null);
    if (agency) notes.push(`"${query}" also matches the agency ${agency.name}; to measure from its area instead, give its full name.`);
  } else if (typed?.found ? !typed.split : typed?.places.length) {
    fromTyped();
  } else {
    const anchor = await findAgency(query, all);
    const byCity = all.find(a => (a.cities ?? []).some(c => c.toLowerCase().split(',')[0] === q));
    const from = anchor ?? byCity;
    centre = from?.center ?? null;
    if (from) { near = anchor?.name ?? query; centredOn = `the centre of ${from.name}'s area`; }
    else fromTyped();
  }
  if (!centre) return null;
  const at = { lat: centre[0], lon: centre[1] };
  const have = new Set((await availableAgencies()).map(a => a.slug));
  // CIV-3289: to the agency's nearest stop or route line end, so a corridor (ACE at Livermore, Hudson Link at White
  // Plains) counts where it runs, not only near its area centre. An agency with no route data here uses its centre.
  const placePointsBySlug = await agencyPlaces([...have]);
  const dist = (m: McpAgency) => {
    const points = placePointsBySlug[m.slug];
    if (points?.length) return nearestPointKm([at.lat, at.lon], points) ?? Infinity;
    return m.center ? metresBetween(at, { lat: m.center[0], lon: m.center[1] }) / 1000 : Infinity;
  };
  // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds are one row at its nearest feed's distance.
  const entries = groupAgencies(all).map(g => ({ name: agencyGroupName(g, a => a.name), region: groupHome(g).region ?? null, members: g.members, d: Math.min(...g.members.map(dist)), here: g.members.some(m => have.has(m.slug)) }));
  // CIV-5440 (Atlas-Internal#1691): the agencies left out by their data terms within the distance (from their area centre,
  // as no stops of theirs are served), so "near Poughkeepsie" says Dutchess County is held, as a name search does (#2135).
  const held = (await excludedCatalog()).map(a => ({ a, d: dist(a) })).filter(x => x.d <= km).sort((x, y) => x.d - y.d).map(x => x.a);
  return {
    near, centredOn, km, ...(notes.length ? { note: notes.join(' ') } : {}), serverHas: have.size, atlasHas: all.length,
    agencies: entries.filter(x => x.d <= km).sort((x, y) => x.d - y.d).map(x => ({ name: x.name, region: x.region, km: Math.round(x.d), here: x.here, members: x.members })),
    held,
  };
}


/**
 * #1518 (round 5 AG3): the other agencies on this server with a stop within ALONG_ROUTE_METRES of one of the route's stops
 * (STO in Gatineau beside OC Transpo's 7 downtown), so a question about a place's route names the other agencies there.
 * Agencies of the same group (shared/agencyGroups.ts) are left out: they are one network.
 */
export async function otherAgenciesAlong(agency: McpAgency, routeIds: readonly string[]): Promise<string[]> {
  const ids = new Set(routeIds);
  const own = ((await store.stops(agency.slug)) ?? []).filter(s => s.routeIds.some(id => ids.has(id)));
  if (!own.length) return [];
  const pts = own.map(s => [s.lat, s.lon] as [number, number]);
  const available = await availableAgencies();
  const groupOf = new Map(groupAgencies(available).flatMap(g => g.members.map(m => [m.slug, g] as const)));
  const ownGroup = groupOf.get(agency.slug);
  const places = await agencyPlaces(available.map(a => a.slug));
  // Place points are thinned to one per ~5 km cell, so a candidate is any agency with a point within 8 km of the route.
  const candidates = available.filter(m => m.slug !== agency.slug && groupOf.get(m.slug) !== ownGroup && (places[m.slug] ?? []).some(p => (nearestPointKm(p, pts) ?? Infinity) <= 8));
  const out = new Set<string>();
  for (const m of candidates) {
    const theirs = (await store.stops(m.slug)) ?? [];
    if (theirs.some(t => own.some(s => withinMetres(s, t, ALONG_ROUTE_METRES)))) out.add(agencyGroupName(groupOf.get(m.slug)!, x => x.name));
  }
  return [...out].sort();
}
