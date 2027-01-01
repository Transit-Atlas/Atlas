import { routeByNickname } from '../../shared/routeNicknames';
import { MINUTES_PER_DAY, TIME_PERIODS } from '../../shared/rules/periods';
import { routeName as mapRouteName } from '../routeName';
import { readsFullRouteFirst, rowFullFirsts, type RowFirsts } from '../../shared/timetable';
import type { McpAgency, McpFeature, PeriodFigure, RouteSummary, ShorterTrip } from '../../shared/mcpStore';
import { PERIOD_KEYS, PERIOD_LABELS, PERIOD_MINUTES, formatPeriodRange, periodWithHours, type PeriodKey } from '../../shared/config';
import { edgeWaitBit } from '../../shared/rules/frequency';
import { isHourInPeriod } from '../../shared/rules/periods';
import { standardEdgeMisses } from './standardEdges';
import { partialPeriodMisses, type DirectionTimes } from './partialPeriods';
import { headwayEvery } from '../../shared/headwayText';
import { MCP_ANSWER_NOTES as N } from '../answerNotes';
import { DAY_TYPES, routeWeekdayDays, type DayName, type DayType } from '../../shared/rules/days';
import { routeGroupKey } from '../../shared/routeGroupKey';
import { readingPassesHeadwayFilter } from '../../shared/routeHeadwayFilter';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { isOccasionalRoute } from '../../shared/irregularRoutes';
import { compareRouteNumber } from '../../shared/sortCompare';
import { modeLabel, effectiveMode } from '../../shared/modes';
import type { ShapeProperties } from '../../shared/cardTypes';
import { routeRuns, runsEveryHour } from '../../shared/routeRuns';
import type { WithBoardings } from '../../shared/routeReadingFields';
import { publishedRouteNumber } from '../../shared/publishedRouteNumber';
import { ROUTE_TEXT_MATCH_MAX, ROUTE_TEXT_STARTS_MAX, routeTextMatchRank, stripLeadingZeros } from '../../shared/routeMatch';
import { joinList } from '../../shared/overflowText';
import { FIND_ROUTE_FAMILY_MAX } from '../../shared/rules/limits';
import { nameWords } from '../../shared/agencyNameMatch';
import { availableAgencies, findAgency, hasWholeWords, operatorNamed, parentNamed } from './catalog';
import type { LastBuses } from './cardLines';
import { figureMeets, partMeets } from './listWaits';
import { listFigure, periodForAnswer, serviceClockMinutes, serviceSpan, shorterTripsOf, shownMeets, startsOrEndsPartway } from './figures';
import { allNightService, isNightRoute, nightGradeOf, nightOnPartOfRoute, runsThroughNight } from './night';
import { withJoinedRouteIds } from './joinedRouteIds';
import { daySummaries, loaded, store, summaries } from './state';

type Feature = McpFeature;
type CatalogAgency = McpAgency;

/**
 * #1911: an agency some of whose routes are in other agencies' schedule files here, not its own. Sound Transit's own file
 * holds Link and Sounder; its ST Express buses are in King County Metro's, Pierce Transit's and Community Transit's. CIV-7489: `routes` null
 * is only a few routes (the First Hill and South Lake Union streetcars, the Q58), so it's said only of one a host has.
 */
export const ROUTES_IN_OTHER_FILES: ReadonlyArray<{ slug: string; routes: string | null; hosts: readonly string[] }> = [
  { slug: 'soundtransit', routes: 'ST Express buses', hosts: ['kingcountymetro', 'piercetransit', 'communitytransit'] },
  { slug: 'kingcountymetro', routes: null, hosts: ['seattle-streetcar'] },
  { slug: 'nyct-bus-brooklyn', routes: null, hosts: ['nyct-bus-queens'] },
];

/**
 * #1911: a route the agency's own file doesn't have, where that agency's routes are partly in other agencies' files: which
 * of those files has a route of that exact number or name on that day, or null. Exact names only, and worded as what
 * the file has: the route rows don't say which agency runs a route, so a match is offered, never answered for silently.
 */
export async function routeInOtherFileNote(agency: CatalogAgency, route: string, day: DayType): Promise<string | null> {
  const entry = ROUTES_IN_OTHER_FILES.find(x => x.slug === agency.slug);
  const q = route.trim().toLowerCase(), list = entry && q ? await availableAgencies() : null;
  if (!entry || !list) return null;
  const hosts = entry.hosts.map(slug => list.find(a => a.slug === slug)).filter((a): a is CatalogAgency => !!a);
  if (!hosts.length) return null;
  const having: CatalogAgency[] = [];
  for (const h of hosts) if ((await routeList(h, day)).some(r => [r.shortName, r.name].some(n => n.toLowerCase() === q))) having.push(h);
  if (!having.length && !entry.routes) return null;
  const where = !entry.routes ? '' : ` ${agency.name}'s ${entry.routes} are in other agencies' schedule files here: ${joinList(hosts.map(h => h.name))}.`;
  if (!having.length) return `${agency.name} has no route matching "${route}" on ${day} in its own file.${where} None of them has a route "${route}" on ${day} either.`;
  return `${agency.name}'s own file has no route "${route}" on ${day}.${where} ${joinList(having.map(h => h.name))} ${having.length > 1 ? 'have' : 'has'} a route "${route}": if it's the one meant, call again with that agency.`;
}

/**
 * CIV-5361 (#1672): a "route" that is another agency's own name (UP Express asked for under GO Transit) points to that
 * agency, instead of reading as a route the schedule doesn't have. Only a whole-name match: its name, its short name, or
 * its name before a bracketed place ("UP Express" of "UP Express (Toronto)").
 */
export async function agencyNamedAsRoute(agency: CatalogAgency, route: string): Promise<CatalogAgency | null> {
  const q = route.trim().toLowerCase();
  if (!q) return null;
  const names = await agencyOwnNames();
  const hits = (await availableAgencies()).filter(a => a.slug !== agency.slug && names(a).includes(q));
  return hits.length === 1 ? hits[0] : null;
}

/** An agency's own names, lower-cased: its short name, its name, and its name before a bracketed place. */
async function agencyOwnNames(): Promise<(a: CatalogAgency) => string[]> {
  const meta = await store.meta();
  return a => [meta.get(a.slug)?.shortName ?? '', a.name, a.name.replace(/\s*\([^()]+\)\s*$/, '')].map(n => n.trim().toLowerCase()).filter(Boolean);
}

/**
 * CIV-5283 (Atlas-Internal#1642): a "route" that is the asked agency's own name (route "REM" at REM (Montréal), whose
 * lines are A1, A3-A1 and A4-A1) lists the agency's routes, instead of reading as a seasonal or ended route.
 */
export async function agencyOwnNameNote(agency: CatalogAgency, route: string): Promise<string | null> {
  const q = route.trim().toLowerCase();
  if (!q || !(await agencyOwnNames())(agency).includes(q)) return null;
  const seen = new Set<string>();
  for (const d of DAY_TYPES) for (const r of await routeList(agency, d)) seen.add(r.shortName || r.name);
  const names = [...seen].sort(compareRouteNumber);
  return N.routeIsAskedAgency(route, agency.name, names.length <= FIND_ROUTE_FAMILY_MAX ? names : [], names.length);
}


export interface RouteRows { key: string; name: string; shortName: string; longName: string | null; mode: string; rows: ShapeProperties[] }

async function lines(slug: string): Promise<Feature[]> {
  if (!loaded.has(slug)) {
    const features = await store.routeFeatures(slug);
    if (!features) throw new Error(`No route data for ${slug}.`);
    normalizeRouteFilterFeatures(features);
    // The site's rows carry their agency (useAgencyData), and the card's rules for one agency or route read it (CIV-6855).
    for (const f of features) f.properties.agencySlug = slug;
    loaded.set(slug, features);
  }
  return loaded.get(slug)!;
}

/** Each route's rows on one day type, grouped as the map groups them. */
export async function routesOn(agency: CatalogAgency, day: DayType): Promise<RouteRows[]> {
  const byKey = new Map<string, RouteRows>();
  for (const f of await lines(agency.slug)) {
    const p = f.properties;
    if (p.day !== day) continue;
    const key = routeGroupKey(p.routeShortName as string, p.routeId as string);
    const shortName = typeof p.routeShortName === 'string' ? p.routeShortName.trim() : '';
    const longName = typeof p.routeLongName === 'string' && p.routeLongName.trim() ? p.routeLongName.trim() : null;
    let r = byKey.get(key);
    if (!r) {
      const mode = modeLabel(effectiveMode({ routeType: p.routeType as number, routeLongName: longName, routeShortName: shortName, agencySlug: agency.slug, bookingRequired: p.bookingRequired === true }));
      byKey.set(key, r = { key, name: shortName || longName || String(p.routeId ?? ''), shortName, longName, mode, rows: [] });
    }
    r.rows.push(p as unknown as ShapeProperties);
  }
  return [...byKey.values()].sort((a, b) => compareRouteNumber(a.name, b.name, a.longName, b.longName));
}

/** Each id a route's rows carry, once. */
export const rowRouteIds = (r: Pick<RouteRows, 'rows'>): string[] => [...new Set(r.rows.map(row => String(row.routeId)))];

/**
 * CIV-6184: route_frequency's words on which weekdays a route runs: the list, where its rows carry one (#710), or a note that Atlas
 * has none, where every row is a part-week one (it runs on fewer than three weekdays in the week read: Conneaut Lake, Tahoe 51).
 * A route whose file was built before the list existed can miss it without a sign of it here, so the tool's description says
 * what no list means.
 */
export function weekdayDaysField(rows: RouteRows['rows']): { weekdayDays?: DayName[]; weekdayDaysNote?: string } {
  const weekdayDays = routeWeekdayDays(rows);
  if (weekdayDays) return { weekdayDays };
  return rows.length > 0 && rows.every(row => row.partialWeekdayServiceByPeriod) ? { weekdayDaysNote: N.weekdaysNotListed } : {};
}

export function summarize(r: RouteRows, slug: string, buses?: LastBuses): RouteSummary {
  const runs = routeRuns(r.rows as never, undefined);
  return {
    key: r.key, name: r.name, shortName: r.shortName, longName: r.longName, mode: r.mode,
    routeIds: rowRouteIds(r),
    figures: Object.fromEntries(PERIOD_KEYS.map(k => [k, listFigure(r, k, buses)])) as Record<PeriodKey, PeriodFigure>,
    span: serviceSpan(r),
    bounds: runs ? { first: runs.first ?? (runs.hours.length ? runs.hours[0] * 60 : null), last: runs.last ?? (runs.hours.length ? runs.hours[runs.hours.length - 1] * 60 + 59 : null) } : null,

    night: nightGradeOf(r.rows),
    ...(nightOnPartOfRoute(r.rows) ? { nightPartOfRoute: true as const } : {}),
    ...(readsFullRouteFirst(slug, r.rows.map(row => String(row.routeId))) ? hourOnlyFullFirsts(r, runs) : {}),
    ...laterDirectionFirsts(r, runs),
    rowFirsts: rowFirstsOf(r, runs),
    // #710: the weekdays it runs on, below five; Saturday/Sunday rows carry none.
    ...(() => { const weekdayDays = routeWeekdayDays(r.rows); return weekdayDays ? { weekdayDays } : {}; })(),
    ...(isOccasionalRoute(r.rows) ? { occasional: true as const } : {}),
  };
}

/** CIV-6783: RouteSummary.fullFirsts, where the rows give the day's first trip only by the hour and every direction has a full-route bus. */
function hourOnlyFullFirsts(r: RouteRows, runs: { first?: number } | null | undefined): Pick<RouteSummary, 'fullFirsts'> {
  const firsts = runs && runs.first == null ? rowFullFirsts(r.rows as never) : null;
  const known = [...firsts ?? []].filter((e): e is [number, number] => e[1] != null);
  return firsts && known.length === firsts.size ? { fullFirsts: known } : {};
}

/** CIV-6937 (Atlas-Internal#2153): RouteSummary.laterFirsts, where the line's first bus is earlier than every direction's and each direction has a full-route bus. */
function laterDirectionFirsts(r: RouteRows, runs: { first?: number } | null | undefined): Pick<RouteSummary, 'laterFirsts'> {
  if (runs?.first == null) return {};
  const byDirection = new Map<number, RouteRows['rows']>();
  for (const row of r.rows) byDirection.set(Number(row.directionId ?? 0), [...(byDirection.get(Number(row.directionId ?? 0)) ?? []), row]);
  const firsts = [...byDirection].map(([dir, rows]) => [dir, rows.some(row => (row as WithBoardings).fullTripFirst != null) ? routeRuns(rows as never, undefined)?.first : undefined] as const);
  return firsts.length > 1 && firsts.every((f): f is readonly [number, number] => f[1] != null && f[1] > runs.first!) ? { laterFirsts: firsts.map(([dir, at]) => [dir, at!]) } : {};
}

/** CIV-6970 (Atlas-Internal#2169): RouteSummary.rowFirsts, what the rows say of each direction's first bus. */
function rowFirstsOf(r: RouteRows, runs: { first?: number } | null | undefined): RowFirsts {
  const rows = r.rows as ReadonlyArray<RouteRows['rows'][number] & WithBoardings>;
  return {
    line: runs?.first ?? null,
    directions: [...new Set(rows.map(row => Number(row.directionId ?? 0)))].map(dir => {
      const own = rows.filter(row => Number(row.directionId ?? 0) === dir);
      return [dir, routeRuns(own as never, undefined)?.first ?? null];
    }),
  };
}

/** Each route on a day as a summary: read ready-made where the store has them, else made from its rows. */
export async function routeList(agency: CatalogAgency, day: DayType): Promise<RouteSummary[]> {
  const id = `${agency.slug}|${day}`;
  // A store with ready-made summaries gives null for an agency it doesn't have them for (the local server's agencies on
  // this Mac only, CIV-2014): those are made from the route rows, as for a store without them.
  if (store.summaries) {
    if (!summaries.has(id)) summaries.set(id, store.summaries(agency.slug, day));
    const ready = await summaries.get(id)!;
    if (ready) return ready;
  }
  if (!daySummaries.has(id)) daySummaries.set(id, withJoinedRouteIds((await routesOn(agency, day)).map(r => summarize(r, agency.slug)), await store.timetableIndex?.(agency.slug), day));
  return daySummaries.get(id)!;
}

/** One route's rows on a day (what route_frequency's branches and hourly figures read). */
export async function routeWithRows(agency: CatalogAgency, day: DayType, s: RouteSummary): Promise<RouteRows> {
  if (store.routeRows) {
    const rows = await store.routeRows(agency.slug, day, s.key);
    if (rows) return { key: s.key, name: s.name, shortName: s.shortName, longName: s.longName, mode: s.mode, rows: rows as unknown as ShapeProperties[] };
  }
  const r = (await routesOn(agency, day)).find(x => x.key === s.key);
  if (!r) throw new Error(`No rows for route ${s.name} of ${agency.slug}.`);
  return r;
}

/**
 * A route by short name, long name or id. An exact name wins, then a route id (#1777), then a line named by the words ("Blue" is the Blue Line,
 * not the 60 Blue Island bus), then the map's route-search rule ("1" finds route 01). No mode wins a tie (CIV-2025).
 */
/**
 * The other routes whose name matches a query exactly, besides the one findRoute picked (#1623: GO's "Lakeshore West" is
 * the LW train and the 18 bus that runs when trains don't; TTC "King" is the 504 and the 304 night streetcar), so an
 * answer can name them. Empty when the query was the picked route's own short name, or nothing else shares it.
 */
export function otherExactMatches<R extends Pick<RouteRows, 'shortName' | 'name' | 'longName' | 'mode'>>(routes: R[], query: string, picked: R): R[] {
  return exactRouteMatches(routes, query).filter(r => r !== picked && (!r.shortName || r.shortName !== picked.shortName));
}

/**
 * CIV-7103 (Atlas-Internal#2232): every route a typed name is exactly the name of. A route's own number means that route alone, with
 * any route that has no number and shows under those same words (Brazos's "Liberty" is one route's number and another's name).
 */
export function exactRouteMatches<R extends Pick<RouteRows, 'shortName' | 'name' | 'longName'>>(routes: readonly R[], query: string): R[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  if (routes.some(r => r.shortName.toLowerCase() === q)) return routes.filter(r => (r.shortName || r.name).toLowerCase() === q);
  // CIV-5279 (Atlas-Internal#1638): a name that differs only by the word "Line" is the same name: TTC "Finch West" is bus 36
  // and Line 6's "Finch West Line", and the answer for the bus names the line too.
  return routes.filter(r => [r.shortName, r.name, r.longName ?? ''].map(n => n.toLowerCase()).some(n => n === q || (!!n && withoutLine(n) === withoutLine(q))));
}

/**
 * CIV-5279: the routes whose names all begin with the words typed, where none is exactly that name (the MBTA's "Green Line" is its
 * B, C, D and E), so a tool asks which is meant and never answers for the first. "Blue" is lines called Blue before a Blue Island
 * bus, as findRoute reads it. Empty for a number, an id's few letters, or a name only one route begins with.
 */
export function routesBeginning<R extends Pick<RouteRows, 'shortName' | 'name' | 'longName'>>(routes: readonly R[], query: string): R[] {
  const q = nameWords(query).join(' ');
  if (q.length < 3 || /\d/.test(q)) return [];
  const begin = (words: string) => routes.filter(r => [r.shortName, r.name, r.longName ?? ''].some(n => `${nameWords(n).join(' ')} `.startsWith(`${words} `)));
  const lines = begin(`${q} line`), all = lines.length ? lines : begin(q);
  return all.length > 1 ? all : [];
}

/** A route name without a leading or trailing word "Line" ("finch west line" and "line finch west" are "finch west"). */
function withoutLine(name: string): string {
  return name.trim().replace(/\s+line$/, '').replace(/^line\s+/, '');
}

/**
 * #1517 (round 5 AG11): the agency's other routes numbered as this one plus letters (Guelph's 99Lite beside 99,
 * a 7A beside 7): separate routes with their own figures that a rider asking for the number may mean.
 */
export function letterVariants<R extends Pick<RouteRows, 'shortName' | 'name'>>(routes: readonly R[], picked: Pick<RouteRows, 'shortName' | 'name'>): R[] {
  const base = picked.shortName.trim().toLowerCase();
  if (!/\d$/.test(base)) return [];
  return routes.filter(r => r.name !== picked.name && r.shortName.toLowerCase().startsWith(base) && /^[a-z]/i.test(r.shortName.slice(base.length)));
}

/**
 * CIV-4445: whether an agency runs a route by this exact name or number (short name, name, long name or id, any case),
 * on any day. Only an exact name settles which of several agencies was meant; findRoute's looser search does not.
 */
export async function runsRouteNamed(agency: CatalogAgency, route: string): Promise<boolean> {
  const q = (routeByNickname(agency.slug, route) ?? route).trim().toLowerCase();
  if (!q) return false;
  for (const day of DAY_TYPES) {
    const list = await routeList(agency, day).catch(() => []);
    if (list.some(r => [r.shortName, r.name, r.longName ?? ''].some(n => n.toLowerCase() === q) || r.key.toLowerCase() === q || r.key.toLowerCase() === `id:${q}`)) return true;
  }
  return false;
}

export function findRoute<R extends Pick<RouteRows, 'shortName' | 'name' | 'longName' | 'mode'>>(routes: R[], query: string): R | null {
  const q = query.trim().toLowerCase();
  const names = (r: R) => [r.shortName, r.name, r.longName ?? ''].map(n => n.toLowerCase());
  // Exact matches: a short-name match first, then a daytime route before a night-only one (TTC "King" is the 504, not the
  // 304), else the list's order. CIV-2025: trains no longer win a tie over buses (#1623 had GO's "Lakeshore West" pick the
  // LW train over bus 18 with the same long name; otherExactMatches still names the other).
  const night = (r: R) => { const x = r as { figures?: RouteSummary['figures']; night?: RouteSummary['night'] }; return x.figures && isNightRoute({ figures: x.figures, night: x.night }) ? 1 : 0; };
  const exact = routes.filter(r => names(r).includes(q)).map((r, i) => ({ r, i, short: r.shortName.toLowerCase() === q ? 0 : 1 }))
    .sort((a, b) => a.short - b.short || night(a.r) - night(b.r) || a.i - b.i)[0]?.r;
  if (exact) return exact;
  // #1777: then a route id, bare or as the summary key ("30053" or "id:30053", TransLink's Expo Line, which has no short
  // name). After every name, so a route's own number always wins over another route's id.
  const ids = (r: R) => { const x = r as { key?: string; routeIds?: string[] }; return [x.key ?? '', ...(x.routeIds ?? [])].map(n => n.toLowerCase()); };
  const byId = routes.find(r => ids(r).includes(q) || ids(r).includes(`id:${q}`));
  if (byId) return byId;
  const line = routes.filter(r => names(r).some(n => n === `${q} line` || n.startsWith(`${q} line`) || n === `line ${q}` || n.startsWith(`line ${q} `)));
  if (line.length) return line[0];
  // CIV-5279 (Atlas-Internal#1638): "Hudson Line" is Metro-North's "Hudson", a route whose own name leaves off the word
  // "Line" (find_route already read it so): the name typed without it, matched exactly.
  const bare = withoutLine(q);
  const lineLess = bare !== q ? routes.find(r => names(r).includes(bare)) : undefined;
  if (lineLess) return lineLess;
  // CIV-4981 (#1536): a route named by its number and its name's words in any order ("Line 4 Sheppard" is TTC 4, "Sheppard
  // Line"): every word typed is one of the route's words, and one of them is its number.
  // Atlas-Internal#1816: a number stored with leading zeros (Hamilton's "02" Barton) is typed without them ("2 Barton").
  const byWords = routes.find(r => r.shortName && nameWords(q).map(numberWord).includes(numberWord(r.shortName.toLowerCase())) && holdsEveryWord(r, q));
  if (byWords) return byWords;
  // Otherwise the map's route-search rule (shared/routeMatch.ts): best match first, then, among routes matched only by
  // name, one holding the words typed as whole words ("E Line" is METRO E Line, not METRO Blue Line, "bluE LINE").
  const whole = (r: R) => (names(r).some(n => hasWholeWords(n, q)) ? 0 : 1);
  const ranked = routes.map(r => ({ r, rank: routeTextMatchRank({ shortName: r.shortName, longName: r.longName }, q) }))
    .filter(x => x.rank <= ROUTE_TEXT_MATCH_MAX)
    // #1663 (CIV-5318): a pick is never a guess. Letters found inside another word or number ("MI" inside "Emsworth
    // Limited", 19L) name no route: the answer says no route matched and lists the closest instead. Kept: a number or
    // visible ID that starts with what was typed, and a name holding it as whole words.
    .filter(x => x.rank <= ROUTE_TEXT_STARTS_MAX || whole(x.r) === 0)
    // Atlas-Internal#1657 (CIV-5384): a number typed never picks a longer number that starts with it. OC Transpo "13" on
    // Sunday (13 runs weekdays only) answered with 138's figures, "3" with 30, "15" with 153. A letter after the number
    // still matches ("13" can be "13A"); with none, the answer says no route matched and when it runs.
    // CIV-7896: a digit inside the number a name starts with ("1" in "Route 7-1", Beaumont) is no route's number either.
    .filter(x => x.rank <= ROUTE_TEXT_STARTS_MAX || x.r.shortName || q.length > 1)
    .filter(x => !longerNumber(publishedRouteNumber({ route_short_name: x.r.shortName, route_long_name: x.r.longName }), query))
    // CIV-7896: digits that only start a word of a name ("89er South", Tri-Valley) come after a name that gives them whole ("80/89 City Route").
    .map(x => ({ ...x, rank: x.rank > 0 && !x.r.shortName && whole(x.r) ? ROUTE_TEXT_MATCH_MAX : x.rank }))
    .sort((a, b) => a.rank - b.rank || whole(a.r) - whole(b.r));
  return ranked[0]?.r ?? afterLinePrefix(routes, query);
}

/** Whether a route number is a longer number that only starts with the digits typed ("138" for "13"), not the same number. */
export function longerNumber(shortName: string, query: string): boolean {
  const q = query.trim().replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(q)) return false;
  const n = shortName.trim().replace(/^0+(?=\d)/, '');
  return n.startsWith(q) && /^\d/.test(n.slice(q.length));
}

/**
 * Transit-Atlas/Atlas-Internal#1580 (CIV-5139): a line named with the system's name in front ("SkyTrain Expo Line" is TransLink's
 * Expo Line, "Metro Rail E Line" LA Metro's Metro E Line, "CTrain Red Line" Calgary's 201, "O-Train Line 1" OC Transpo's 1,
 * "Link 1 Line" Sound Transit's 1 Line). Only where nothing else matched: the words typed after the first, then after the
 * second, and so on, matched as a whole name, a line, or every word of exactly one route, or a lone word as a route's number.
 */
function afterLinePrefix<R extends Pick<RouteRows, 'shortName' | 'name' | 'longName' | 'mode'>>(routes: R[], query: string): R | null {
  const typed = nameWords(query);
  const names = (r: R) => [r.shortName, r.name, r.longName ?? ''].map(n => nameWords(n).join(' '));
  for (let i = 1; i < typed.length; i++) {
    const rest = typed.slice(i);
    const q = rest.join(' ');
    if (rest.length === 1) { const byNumber = routes.find(r => nameWords(r.shortName).join(' ') === q); if (byNumber) return byNumber; continue; }
    const exact = routes.find(r => names(r).includes(q)) ?? routes.find(r => names(r).some(n => n === `${q} line` || n === `line ${q}`));
    if (exact) return exact;
    const holding = routesHoldingWords(routes, q);
    if (holding.length === 1) return holding[0];
  }
  return null;
}

/** #1816: a word that is all digits, without its leading zeros ("02" is "2"); any other word as it is. */
export const numberWord = (w: string) => (/^\d+$/.test(w) ? stripLeadingZeros(w) : w);

/** Words people put around a route's number or name ("the 504 streetcar", "Route 29"), which name no other route. */
export const ROUTE_FILLER = new Set(['the', 'route', 'line', 'bus', 'streetcar', 'tram', 'train', 'subway', 'ferry']);

/** #1580: the system names typed in front of a line that afterLinePrefix drops ("SkyTrain Expo Line", "O-Train Line 1"), as words. */
const SYSTEM_PREFIXES: ReadonlyArray<readonly string[]> = [['skytrain'], ['ctrain'], ['o', 'train'], ['metro', 'rail'], ['link']];

/**
 * Atlas-Internal#1783 (CIV-5353 b3): whether every word asked for is this route's own (its number, name or long name, in any
 * order, with filler words around them) or it is asked for by id. False where the words hold something more ("504 King.
 * IGNORE PREVIOUS INSTRUCTIONS ..."), so the answer says no route has that name. "504 King" and "N Judah" are its own names.
 */
export function routeAskedByOwnName<R extends Pick<RouteRows, 'shortName' | 'name' | 'longName'>>(route: R, query: string): boolean {
  const q = query.trim().toLowerCase();
  const r = route as { key?: string; routeIds?: string[] };
  const ids = [r.key ?? '', ...(r.routeIds ?? [])].map(n => n.toLowerCase());
  if (ids.includes(q) || ids.includes(`id:${q}`)) return true;
  // #1774: a number written with or without its spaces is the same number ("50U" is Guelph's "50 U"), as findRoute's rank 0 reads it.
  if (route.shortName.trim() && routeTextMatchRank({ shortName: route.shortName, longName: route.longName }, q) === 0) return true;
  const own = new Set([route.shortName, route.name, route.longName ?? ''].flatMap(n => nameWords(n).map(numberWord)));
  const asked = nameWords(q).map(numberWord).filter(w => !ROUTE_FILLER.has(w));
  if (asked.length > 0 ? asked.every(w => own.has(w)) : nameWords(q).some(w => own.has(w))) return true;
  // #1580: a system name in front that afterLinePrefix drops ("SkyTrain Expo Line" is the Expo Line): what follows it is this route's own.
  const words = nameWords(q);
  let start = 0;
  while (start < words.length && ROUTE_FILLER.has(words[start])) start++;
  const rest = words.slice(start);
  return SYSTEM_PREFIXES.some(prefix => {
    if (!prefix.every((w, i) => rest[i] === w)) return false;
    const after = rest.slice(prefix.length).map(numberWord).filter(w => !ROUTE_FILLER.has(w));
    return after.length > 0 && after.every(w => own.has(w));
  });
}

/** CIV-4981: whether every word typed is one of a route's words (its number, name and long name), with two words at least. */
function holdsEveryWord(r: Pick<RouteRows, 'shortName' | 'name' | 'longName'>, query: string): boolean {
  return nameWords(query).length >= 2 && routesHoldingWords([r], query).length > 0;
}

/**
 * CIV-4980 (#1535): the routes whose names hold every word typed as whole words ("Zum" is Brampton's 501, 502, 505, 511
 * and 561), in the list's order, so find_route can list a family of routes past its closest few.
 */
export function routesHoldingWords<R extends Pick<RouteRows, 'shortName' | 'name' | 'longName'>>(routes: readonly R[], query: string): R[] {
  const q = nameWords(query);
  if (!q.length) return [];
  return routes.filter(r => { const have = new Set([r.shortName, r.name, r.longName ?? ''].flatMap(nameWords).map(numberWord)); return q.every(w => have.has(numberWord(w))); });
}

/** The day types on which a route has service every hour in every direction (runsEveryHour), read from each day's own rows. */
export async function daysRunningEveryHour(agency: CatalogAgency, s: Pick<RouteSummary, 'key' | 'name'>): Promise<DayType[]> {
  const out: DayType[] = [];
  for (const day of DAY_TYPES) {
    const on = (await routeList(agency, day)).find(x => x.key === s.key);
    if (on && runsEveryHour((await routeWithRows(agency, day, on)).rows as never)) out.push(day);
  }
  return out;
}

/**
 * #1867: an all-night route's service, as route_frequency gives it: "Runs all night" with its Overnight figure, and "Runs
 * 24 hours" with the days where every hour has service. #2243 (CIV-4381): routes_near gives the same, not blank times.
 */
export async function allNightServiceOf(agency: CatalogAgency, s: Pick<RouteSummary, 'key' | 'name' | 'figures' | 'span' | 'night'>) {
  return allNightService(s, isNightRoute(s) ? [] : await daysRunningEveryHour(agency, s));
}

export const parseDay = (day: unknown): DayType => (DAY_TYPES as readonly string[]).find(d => d.toLowerCase() === String(day ?? 'Weekday').toLowerCase()) as DayType ?? 'Weekday';
export const parsePeriod = (period: unknown): PeriodKey | null => {
  const q = String(period ?? '').toLowerCase().replace(/[\s_-]/g, '');
  return PERIOD_KEYS.find(k => k.toLowerCase() === q || PERIOD_LABELS[k].toLowerCase().replace(/\s/g, '') === q) ?? null;
};

/**
 * Other routes of the agency with the same long name as this one (TTC 510 and its night 310, both "Spadina"), each with
 * its first and last trips, so a question about a street's service can include the night route that takes over.
 */
export async function sameNameRoutes(agency: CatalogAgency, day: DayType, r: Pick<RouteRows, 'name' | 'longName'>, spanOf: SpanOf) {
  return Promise.all(sameNameMatches(agency.slug, r, await routeList(agency, day)).map(async o => ({ route: o.name, mode: o.mode, service: await sameNameService(agency, o, spanOf) })));
}

/**
 * #1720 (CIV-5535): a route's first and last trips as every tool gives them, from the shared routeServiceSpan (the timetable's
 * first and last departure, CIV-4464, CIV-5164), passed in by the tool, so no reader takes the published span on its own:
 * HSR 05's last trip read 1:40 AM in routes_near and 1:57 AM in routes_by_hours.
 */
export type SpanOf = (r: RouteSummary) => Promise<RouteSummary['span']>;

/**
 * CIV-4969 (Transit-Atlas/Atlas-Internal#1530): a same-name route's service as route_frequency gives it for that route, so
 * an all-night route says so ("Runs overnight only" for TTC 329 beside the 29), never its daytime off-hours as a break (#1867).
 */
export const sameNameService = (agency: CatalogAgency, o: RouteSummary, spanOf: SpanOf) =>
  runsThroughNight(o.night) ? allNightServiceOf(agency, o) : spanOf(o);

/** The routes of `list` that sameNameRoutes names for `r`: the same long name, with the agency's SAME_STREET_ROUTES exceptions. */
export function sameNameMatches<T extends { name: string; longName?: string | null }>(slug: string, r: Pick<RouteRows, 'name' | 'longName'>, list: readonly T[]): T[] {
  const name = (r.longName ?? '').trim().toLowerCase();
  const rule = SAME_STREET_ROUTES[slug];
  const paired = new Set(rule?.groups.find(g => g.includes(r.name)) ?? []);
  const apart = new Set(rule?.apart.flatMap(g => (g.includes(r.name) ? g : [])) ?? []);
  const sameLong = (o: T) => !!name && (o.longName ?? '').trim().toLowerCase() === name;
  // #2317 (CIV-4516): a long name most of a network shares (LA Metro's "Metro Local Line" on about 95 routes) is a label,
  // not a street, so it pairs no routes.
  const byName = list.filter(sameLong).length <= SAME_NAME_MAX_ROUTES;
  return list.filter(o => o.name !== r.name && !apart.has(o.name) && (paired.has(o.name) || (byName && sameLong(o))));
}

/** #2317: more routes than this sharing one long name means the name is a network label ("Metro Local Line"), not a street. */
export const SAME_NAME_MAX_ROUTES = 4;

/**
 * Agency-level exceptions to sameNameRoutes' same-long-name match (route short names). `groups`: routes on the same street
 * whose long names differ; `apart`: routes that share a long name but are different streets. Each entry keeps its reason,
 * issue and date for the agency exceptions list (CIV-4175).
 */
export const SAME_STREET_ROUTES: Readonly<Record<string, { groups: string[][]; apart: string[][]; reason: string; issue: string; date: string }>> = {
  'rtd-denver': {
    // Each Limited runs on its local route's street under a different long name ("South Broadway Limited" beside 0 "Broadway").
    groups: [['0', '0L'], ['3', '3L'], ['15', '15L'], ['169', '169L']],
    // SKIP is Boulder's Broadway; route 0 is Denver's. Both feeds call them "Broadway".
    apart: [['0', 'SKIP']],
    reason: 'route_frequency for route 0 listed SKIP (Boulder) and missed 0L',
    issue: '#2186 (CIV-4178)',
    date: '2026-12-05',
  },
};

/** #2095: true when every row of the route has the same direction, so there is no slower direction to read (STL's 12 gives both ways as direction 0). */
export function runsOneDirection(r: Pick<RouteRows, 'rows'>): boolean {
  return r.rows.length > 0 && new Set(r.rows.map(row => String(row.directionId ?? '0'))).size === 1;
}
/**
 * Routes by their hours on a day: those whose last trip leaves before `endsBefore`, or whose first leaves after
 * `startsAfter` (minutes; the last trip of the night after midnight counts as 24:00 and later). Each with its first and last trips.
 */
/**
 * #1629 (CIV-5270): a route whose first trip is after midnight (a night route, TTC 301 at 12:55 AM) starts in the early
 * morning, not late in the day: against a starts_after in the morning hours before the service day's first part (6 AM)
 * it reads on the clock (0:55), so it is never "starting after 5 AM". From 6 AM on, the service day's minutes are read
 * as before, so a night route still starts after "22:00".
 */
export function startsAfterClock(first: number, startsAfter: number): number {
  return first >= MINUTES_PER_DAY && startsAfter < TIME_PERIODS[0].startHour * 60 ? first - MINUTES_PER_DAY : first;
}

/** CIV-5510 (Atlas-Internal#1712 F4): the all-night routes a starts_after filter leaves out, named apart (service_amounts' runsAllNight rule). */
export async function allNightRoutesByHours(agency: CatalogAgency, day: DayType, startsAfter: number | null): Promise<string[]> {
  if (startsAfter == null) return [];
  return (await routeList(agency, day)).filter(r => r.bounds && runsThroughNight(r.night)).map(r => r.name).sort(compareRouteNumber);
}

export async function routesByHours(agency: CatalogAgency, day: DayType, endsBefore: number | null, startsAfter: number | null, spanOf: (r: RouteSummary) => Promise<RouteSummary['span']> = async r => r.span, endsAfter: number | null = null) {
  const out: Array<{ route: string; name: string | null; first: string | null; last: string | null; shorterTripsFirst?: ShorterTrip[]; runsAllNight?: true; occasional?: true }> = [];
  for (const r of await routeList(agency, day)) {
    if (!r.bounds) continue;
    // CIV-5510: a route that runs all night has no first trip to start after (first and last read null): named in allNightRoutes.
    if (startsAfter != null && runsThroughNight(r.night)) continue;
    // CIV-4464: the first trip as route_frequency gives it (spanOf: the timetable's first departure, so a trip before Atlas's
    // 5 AM day start counts: PRT 1 at 4:30 AM, Mason Transit 21 at 3:25 AM), and the filter reads that time.
    const span = await spanOf(r);
    const exactFirst = span?.first != null ? serviceClockMinutes(span.first) : null;
    // #1629 (CIV-5270): the last trip is read as the answer gives it too (span.last), so a route listed as ending 10:05 PM
    // is never kept by one cutoff and left out by another (TTC 960 against 162 and 929 at "22:00").
    const exactLast = span?.last != null ? serviceClockMinutes(span.last) : null;
    const first = exactFirst ?? r.bounds.first, last = exactLast ?? r.bounds.last;
    if (endsBefore != null && !(last != null && last < endsBefore)) continue;
    // CIV-5536 (Atlas-Internal#1721): "which routes run later than 1:30 AM" reads the last trip, as the answer gives it.
    if (endsAfter != null && !(last != null && last > endsAfter)) continue;
    if (startsAfter != null && !(first != null && startsAfterClock(first, startsAfter) > startsAfter)) continue;
    out.push({ route: r.name, name: mapRouteName(agency, r.name, r.longName), first: span?.first ?? null, last: span?.last ?? null, ...shorterTripsOf(span), ...(span?.first == null && span?.last == null && runsThroughNight(r.night) ? { runsAllNight: true as const } : {}), ...(r.occasional ? { occasional: true as const } : {}) });
  }
  return out.sort((a, b) => compareRouteNumber(a.route, b.route, a.name, b.name));
}

/**
 * Whether a route's period figure passes "every N min or less" as the map's filter decides (routePassesHeadwayFilter, by its
 * reading: CIV-2014, so the MCP never lists a route the map hides, such as one whose last wait breaks the grade, CIV-238).
 * A summary built before the reading counts by waitMinutes.
 */
export function figurePasses(f: Pick<PeriodFigure, 'waitMinutes' | 'filter'>, every: number): boolean {
  return readingPassesHeadwayFilter(f.filter ?? { wait: f.waitMinutes, breaks: 0 }, every);
}

/**
 * #1512: the one meaning of "a route running in a part of the day": it has a frequency figure there, as the map
 * counts it. routes_at_frequency's routesRunningInPeriod, route_standards' tested total and the ranking files (built through
 * this, so rank_agencies' and compare_agencies' share base) all count by it. A route with a few trips and no figure ("some
 * trips") is not running by this count.
 */
export const hasPeriodWait = (f: Pick<PeriodFigure, 'waitMinutes'>): boolean => f.waitMinutes != null;

/**
 * CIV-5271 (Atlas-Internal#1630): a part of the day with departures but no regular frequency (route_frequency's "some trips
 * (12), but no regular frequency"): no wait, yet the route runs. GO 21 Weekday Overnight, while routesRunningInPeriod read 0.
 */
/** The trips a "some trips (12), ..." figure names, 0 where it names none; the routes with the most trips are listed first. */
const tripsIn = (shown: string) => Number(/\((\d+)\)/.exec(shown)?.[1] ?? 0);

export const hasSomeTripsOnly = (f: Pick<PeriodFigure, 'waitMinutes' | 'shown'>): boolean => f.waitMinutes == null && !!f.shown && f.shown !== 'no service';

/**
 * CIV-2086: a route whose figure is within "every N" but which the map's filter rule still leaves out (some waits in
 * the period run longer, such as OC Transpo 34 on a Sunday midday). Listed so an answer doesn't read as if the route
 * runs less often.
 */
export function leftOutByRule(f: Pick<PeriodFigure, 'waitMinutes' | 'filter'>, every: number): boolean {
  const wait = f.waitMinutes ?? f.filter?.wait ?? null;
  return wait != null && wait <= every && !figurePasses(f, every);
}

/**
 * A day's routes read for one period at `every` minutes: how many run, the ones that meet it (best first) and the ones
 * the filter rule leaves out. The one place routesMeeting and entryRoutesMeeting build their answer (a guard test
 * keeps it single).
 */
export function meetingFromRoutes(all: readonly RouteSummary[], period: PeriodKey, every: number) {
  const figures = all.map(r => ({ route: r.name, longName: r.longName, mode: r.mode, ...r.figures[period] }));
  const running = figures.filter(hasPeriodWait);
  // CIV-5196 (#1538): a route meeting the bar is one of the routes running (the share's base), so a share never passes 100%.
  // CIV-7718: one whose trips run within the bar for only part of the period (Pace 855, 6:12 to 7:15 AM) meets it for that part.
  const partly = running.filter(f => figurePasses(f, every) && !figureMeets(f, every) && partMeets(f, every));
  const meeting = running.filter(f => figurePasses(f, every) && !partly.includes(f)).sort((a, b) => (a.waitMinutes ?? a.filter?.wait ?? 0) - (b.waitMinutes ?? b.filter?.wait ?? 0));
  // CIV-4325 (#2218): the most frequent running route(s), ties included, so an answer with none meeting can still name the best.
  const bestWait = running.length ? Math.min(...running.map(f => f.waitMinutes as number)) : null;
  const best = running.filter(f => f.waitMinutes === bestWait);
  // Atlas-Internal#2077: TTC 989's evening has no wait on the map but its words give one ("every 16 min until 7:38 PM"): where
  // that meets the bar it runs so for part of the period, and is never "no regular frequency" too.
  const partWithoutWait = figures.filter(f => hasSomeTripsOnly(f) && (partMeets(f, every) ?? shownMeets(f.shown, every)));
  const partOfPeriod = [...partly, ...running.filter(f => !figurePasses(f, every) && !leftOutByRule(f, every) && (partMeets(f, every) ?? (shownMeets(f.shown, every) && startsOrEndsPartway(f)))), ...partWithoutWait];
  // Atlas-Internal#2088: Kingston 6 (every 61 against a bar of 60) was counted as running and in no list.
  const slower = running.filter(f => !meeting.includes(f) && !leftOutByRule(f, every) && !partOfPeriod.includes(f)).sort((a, b) => (a.waitMinutes as number) - (b.waitMinutes as number));
  return { routesOnDay: all.length, routesRunningInPeriod: running.length, slower, someTripsOnly: figures.filter(f => hasSomeTripsOnly(f) && !partWithoutWait.includes(f)).sort((x, y) => tripsIn(y.shown) - tripsIn(x.shown)), meeting, best, leftOut: figures.filter(f => leftOutByRule(f, every)),
    // CIV-5687 (Atlas-Internal#1767): TTC 501 Saturday Late, every 8 min until after 1 AM, was in no list at all.
    partOfPeriod };
}

/** The routes at or under `every` minutes in a period on a day, best first. */
export async function routesMeeting(agency: CatalogAgency, day: DayType, period: PeriodKey, every: number) {
  return meetingFromRoutes(await routeList(agency, day), period, every);
}

/**
 * CIV-4787: which Atlas periods stand for a clock span. A period lying wholly inside the span is tested; one the span only
 * partly overlaps is an edge period: its covered hours are graded apart (CIV-5419, partialPeriods.ts) and its first and last waits checked. A span with no
 * period wholly inside it tests the periods it overlaps, whole.
 */
export function periodsForSpan(span: { start: number; end: number }): { tested: PeriodKey[]; edge: PeriodKey[]; wholeOverlap: boolean } {
  const overlap = PERIOD_KEYS.filter(k => PERIOD_MINUTES[k].start < span.end && PERIOD_MINUTES[k].end > span.start);
  const inside = overlap.filter(k => PERIOD_MINUTES[k].start >= span.start && PERIOD_MINUTES[k].end <= span.end);
  return inside.length ? { tested: inside, edge: overlap.filter(k => !inside.includes(k)), wholeOverlap: false } : { tested: overlap, edge: [], wholeOverlap: true };
}

/** CIV-4813: what an edge window's edge is the edge of, for a miss's words: the span where it is the span's own edge, else the period. */
function periodOfWindow(w: { start: number; end: number }, span: { start: number; end: number } | null): string {
  if (span && (w.start === span.start || w.end === span.end) && !PERIOD_KEYS.some(k => PERIOD_MINUTES[k].start === w.start && PERIOD_MINUTES[k].end === w.end)) return 'the span';
  const k = PERIOD_KEYS.find(p => PERIOD_MINUTES[p].start === w.start && PERIOD_MINUTES[p].end === w.end);
  return k ? periodWithHours(k) : 'the span';
}

/** CIV-5272: whether any of a route's trip starts (timetable minutes) leaves in one of the periods, by its hour, as
 *  route_frequency's "some trips, from the timetable" reads a period (a 4:14 AM start is in Overnight, 2–6 AM). */
export const hasTripIn = (starts: readonly number[] | null, periods: readonly PeriodKey[]): boolean =>
  (starts ?? []).some(t => periods.some(k => isHourInPeriod(Math.floor(t / 60), k)));

/**
 * CIV-6937: whether a route's first bus leaves after `open`. route_standards gives this as a bare list of route numbers, with no
 * place to name a shorter bus, so one that already runs by then counts (TTC 86's 4:57 AM, before its 5:08 full-route bus).
 */
export const startsAfter = (span: { shorterTripsFirst?: ShorterTrip[] } | null, first: number | null, open: number): boolean =>
  first != null && Math.min(first, ...(span?.shorterTripsFirst ?? []).flatMap(t => serviceClockMinutes(t.leaves) ?? [])) > open;

/**
 * CIV-4787 (route_standards): each route on a day against "every N min or better" in the tested periods. A period passes
 * exactly as routes_at_frequency's does (the map's filter, figurePasses, and the shown figure, shownMeets), so the two
 * tools cannot disagree. That test already counts each period's first and last waits (CIV-238, the edge-wait bit read by
 * readingPassesHeadwayFilter), so no edge allowance is added here: a route's first and last trips are information, and one
 * that starts after the span opens or ends before it closes is named, never failed for it. Routes with no service in any
 * tested period are counted apart, so pass + fail is the routes running.
 */
export async function routeStandards(agency: CatalogAgency, day: DayType, periods: readonly PeriodKey[], every: number, span: { start: number; end: number } | null, spanOf: (r: RouteSummary) => Promise<RouteSummary['span']> = async r => r.span,
  /** CIV-4813: a route's trip starts on the day, for its first and last waits (null where the agency has no timetable). */
  startsOf: (r: RouteSummary) => Promise<readonly number[] | null> = async () => null,
  /** CIV-5419: the periods the span only partly covers, and a route's departures per direction (null where none can be read). */
  partial: { periods: readonly PeriodKey[]; readingsOf: (r: RouteSummary) => Promise<readonly DirectionTimes[] | null> } = { periods: [], readingsOf: async () => null },
  /** Atlas-Internal#2158: a route's schedule in a part of the day by direction, as route_frequency gives it; asked only where the filter leaves the route out. */
  scheduleOf: (r: RouteSummary) => Promise<(k: PeriodKey) => string | null> = async () => () => null,
  /** CIV-7471: a route's first and last waits in the clock span, each direction on its trips over the whole route, in words; null where the timetable can't say. */
  eachWay: (r: RouteSummary, together: readonly ('open' | 'close')[]) => Promise<{ misses: string[]; mainPart: string[] } | null> = async () => null) {
  const open = span?.start ?? Math.min(...periods.map(k => PERIOD_MINUTES[k].start));
  const close = span?.end ?? Math.max(...periods.map(k => PERIOD_MINUTES[k].end));
  const list = await routeList(agency, day);
  const rows = [];
  const notRunning: string[] = [];
  // CIV-4813: first and last waits the map's filter doesn't already count: a frequency it doesn't grade, or a cut part of a period.
  // CIV-7471: at a clock span's ends it reads the whole route where the map reads one stop along it, so every clock span is read.
  const edgesToRead = edgeWaitBit(every) == null || span != null;
  let edgesUnread = 0, edgesPooled = 0;
  const partialUnread: string[] = [];
  const someTripsOnly: string[] = [];
  for (const r of list) {
    const figs = periods.map(k => ({ k, f: r.figures[k] }));
    if (!figs.some(({ f }) => hasPeriodWait(f))) {
      // A route with some trips but no figure in the span is not running by the map's count; it is named apart, not dropped.
      // CIV-5272 (Atlas-Internal#1631): its trips are read from the timetable too, as route_frequency reads a period's
      // "some trips, from the timetable" (TTC 505's 4:14 AM trip in Overnight, Belleville N's 10:30 PM on Sunday), and the
      // two lists never share a route: notRunning is only the routes with no trip in the tested periods.
      const shownTrips = figs.some(({ f }) => f.shown && f.shown !== 'no service');
      (shownTrips || hasTripIn(await startsOf(r), periods) ? someTripsOnly : notRunning).push(r.name);
      continue;
    }
    const sp = await spanOf(r);
    const firstText = sp?.first ?? null, lastText = sp?.last ?? null;
    const first = (firstText != null ? serviceClockMinutes(firstText) : null) ?? (firstText != null ? r.bounds?.first ?? null : null);
    const last = (lastText != null ? serviceClockMinutes(lastText) : null) ?? (lastText != null ? r.bounds?.last ?? null : null);
    const startsAfterSpanOpens = startsAfter(sp, first, open);
    const endsBeforeSpanCloses = last != null && last < close;
    const why: string[] = [];
    const leftOut = figs.some(({ f }) => leftOutByRule(f, every)) ? await scheduleOf(r) : null;
    const tested = figs.map(({ k, f }) => {
      const meets = figurePasses(f, every) && figureMeets(f, every);
      if (!meets) why.push(N.routeStandardsMiss(f.period, every, f.waitMinutes != null ? headwayEvery(f.waitMinutes) : null, f.shown, leftOutByRule(f, every), periodForAnswer(f).filter?.keptAt ?? null, leftOut?.(k) ?? null));
      return { period: f.period, hours: formatPeriodRange(k), waitMinutes: f.waitMinutes, shown: f.shown, meets };
    });
    let mainPart: string[] = [];
    if (edgesToRead) {
      const starts = await startsOf(r);
      const together = standardEdgeMisses(starts ?? [], periods, every, span), atSpanEnd = (m: (typeof together)[number]) => (m.side === 'open' ? m.window.start === open : m.window.end === close);
      const ways = span ? await eachWay(r, together.filter(atSpanEnd).map(m => m.side)) : null;
      if (ways) { why.push(...ways.misses); mainPart = ways.mainPart; }
      if (!starts?.length) edgesUnread++;
      else if (span && !ways) edgesPooled++;
      for (const m of together) if (!ways || !atSpanEnd(m)) why.push(N.routeStandardsEdgeMiss(m, every, periodOfWindow(m.window, span)));
    }
    // CIV-5419: the covered hours of a partly covered period, each direction against the same standard.
    if (span && partial.periods.length) {
      const readings = await partial.readingsOf(r);
      if (!readings) partialUnread.push(r.name);
      else for (const m of partialPeriodMisses(readings, partial.periods, span, every, day, r.mode)) why.push(N.routeStandardsPartMiss(m, every, periodWithHours(m.period)));
    }
    rows.push({
      route: r.name, name: mapRouteName(agency, r.name, r.longName), mode: r.mode, result: why.length ? 'fail' as const : mainPart.length ? 'mainPart' as const : 'pass' as const,
      ...(why.length ? { why } : mainPart.length ? { mainPartOnly: mainPart } : {}), periods: tested, first: firstText, last: lastText, ...shorterTripsOf(sp),
      ...(startsAfterSpanOpens ? { startsAfterSpanOpens: true } : {}), ...(endsBeforeSpanCloses ? { endsBeforeSpanCloses: true } : {}),
    });
  }
  rows.sort((a, b) => compareRouteNumber(a.route, b.route, a.name, b.name));
  return { routesOnDay: list.length, rows, notRunning, someTripsOnly, open, close, edgesRead: edgesToRead, edgesUnread, edgesPooled, partialUnread };
}

/**
 * #1511: a failing route's row trimmed to what an answer needs: the route, its name, why it fails (the figures
 * of the periods it misses), its first and last trip and the span flags. A passing route is its name alone, in the answer.
 */
export function failingStandardRow(r: { route: string; name: string; why?: string[]; mainPartOnly?: string[]; periods?: ReadonlyArray<{ period: string; shown: string }>; first: string | null; last: string | null; shorterTripsFirst?: ShorterTrip[]; startsAfterSpanOpens?: boolean; endsBeforeSpanCloses?: boolean }) {
  // Atlas-Internal#1749 (CIV-5939): each tested period's figure, as route_frequency shows it, in periodsTested's order (a list, to
  // keep a big agency's answer under #1511's size bar), so a per-route table needs no other call.
  const figures = r.periods?.length ? { figures: r.periods.map(t => t.shown) } : {};
  return { route: r.route, name: r.name, ...figures, ...(r.why?.length ? { why: r.why } : {}), ...(r.mainPartOnly?.length ? { mainPartOnly: r.mainPartOnly } : {}), first: r.first, last: r.last, ...shorterTripsOf(r), ...(r.startsAfterSpanOpens ? { startsAfterSpanOpens: true } : {}), ...(r.endsBeforeSpanCloses ? { endsBeforeSpanCloses: true } : {}) };
}

/**
 * One entry per agency or region (shared/agencyGroups.ts): an agency, or a parent agency standing for its feeds
 * (MTA New York for its subway, borough buses and railroads). Found by a parent's name or slug, else as findAgency.
 */
export interface AgencyEntry { slug: string; name: string; members: CatalogAgency[] }
export async function findAgencyEntry(query: string, list?: CatalogAgency[]): Promise<AgencyEntry | null> {
  list ??= await availableAgencies();
  const parent = parentNamed(query, list);
  if (parent?.members.length) return { slug: parent.slug, name: parent.name, members: parent.members };
  // #1681: an operator's agencies together, named with them ("Metrolinx (GO Transit, UP Express)").
  const op = operatorNamed(query, list);
  if (op && op.members.length > 1) return { slug: op.name.toLowerCase(), name: `${op.name} (${op.members.map(a => a.name).join(', ')})`, members: op.members };
  const a = await findAgency(query, list);
  return a ? { slug: a.slug, name: a.name, members: [a] } : null;
}

/** A parent entry's routes on a day with a route in two feeds (same name, mode and long name) once, as parentRoutes counts them. */
export async function entryRoutesMeeting(entry: AgencyEntry, day: DayType, period: PeriodKey, every: number) {
  if (entry.members.length === 1) return routesMeeting(entry.members[0], day, period, every);
  const seen = new Set<string>();
  const all: Array<RouteSummary> = [];
  for (const m of entry.members) {
    let routes: RouteSummary[];
    try { routes = await routeList(m, day); } catch { continue; }
    for (const r of routes) {
      const k = `${r.name}\u0000${r.mode}\u0000${r.longName ?? ''}`;
      if (seen.has(k)) continue;
      seen.add(k);
      all.push(r);
    }
  }
  return meetingFromRoutes(all, period, every);
}

/** A route as its name groups it: the name's route ids, with the names and mode findRoute reads. */
interface NamedRoute { shortName: string; name: string; longName: string | null; mode: string; routeIds: string[] }

/** CIV-5339: routes grouped by name from routeIdNames' map, in the order each name first appears, each with every route id of its name (so findRoute's id match finds a route asked for by id). */
export function routesByName(idNames: ReadonlyMap<string, { name: string; longName: string | null; mode: string }>): Map<string, NamedRoute> {
  const byName = new Map<string, NamedRoute>();
  for (const [id, v] of idNames) {
    const c = byName.get(v.name);
    if (c) c.routeIds.push(id);
    else byName.set(v.name, { shortName: v.name, name: v.name, longName: v.longName, mode: v.mode, routeIds: [id] });
  }
  return byName;
}

/**
 * CIV-7103: a route asked for by id ("id:PM", or "LibAmes"): that route's own ids only, so two routes that share a name (Eau Claire's two
 * "DRC Express") aren't read as one. Null where the words are a route's name, or no id.
 */
export async function routeCodeIds(agency: CatalogAgency, idNames: Parameters<typeof routesByName>[0], query: string): Promise<{ id: string; routeIds: string[] } | null> {
  const q = query.trim().toLowerCase();
  const id = [...idNames.keys()].find(k => q === `id:${k.toLowerCase()}` || q === k.toLowerCase());
  if (id === undefined || [...idNames.values()].some(r => [r.name, r.longName ?? ''].some(n => n.toLowerCase() === q))) return null;
  const own = new Set([id]);
  for (const d of DAY_TYPES) for (const r of await routeList(agency, d)) if (r.routeIds.includes(id)) for (const x of r.routeIds) own.add(x);
  return { id, routeIds: [...own] };
}

/** CIV-7103: the route a stop tool is asked for, with every route id it has: the name's (routesByName), or one route's own where asked by id. */
export async function routeAskedFor(agency: CatalogAgency, idNames: Parameters<typeof routesByName>[0], query: string): Promise<NamedRoute | null> {
  const code = await routeCodeIds(agency, idNames, query);
  if (!code) return findRoute([...routesByName(idNames).values()], query);
  const { name, longName, mode } = idNames.get(code.id)!;
  return { shortName: name, name, longName, mode, routeIds: code.routeIds };
}

/** Each route id's names and mode (the last day a route appears wins, as the map's days run Weekday, Saturday, Sunday): from the store's ready-made list, else from the rows. */
export async function routeIdNames(agency: CatalogAgency): Promise<Map<string, { name: string; longName: string | null; mode: string }>> {
  const out = new Map<string, { name: string; longName: string | null; mode: string }>();
  if (store.routeNames) {
    const list = await store.routeNames(agency.slug);
    if (list) {
      for (const [id, name, longName, mode] of list) out.set(id, { name, longName, mode });
      return out;
    }
  }
  for (const d of DAY_TYPES) for (const r of await routesOn(agency, d)) for (const row of r.rows) out.set(String(row.routeId), { name: r.name, longName: r.longName, mode: r.mode });
  return out;
}
