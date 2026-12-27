import type { IndexedAgency, RankAgency, RankWait, RouteLabel } from '../../shared/mcpStore';
import { PERIOD_KEYS } from '../../shared/config';
import { type DayType } from '../../shared/rules/days';
import { readingPassesHeadwayFilter, type RouteFilterReading } from '../../shared/routeHeadwayFilter';
import { modeLabel } from '../../shared/modes';
import { MODE_DEFINITIONS, PEOPLE_MOVER_MODE, RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE, VIRTUAL_LRT_MODE } from '../../shared/rules/modes';
import { mayRedistribute } from '../../shared/rules/redistribution';
import { availableAgencies, hasWholeWords, withoutAccents } from './catalog';
import { hasPeriodWait } from './routes';
import { index, setIndex, store } from './state';
import { routeName as mapRouteName } from '../routeName';
import { cutList } from '../listCut.js';
import { MCP_ANSWER_NOTES } from '../answerNotes';

/** A ranking file's wait as a filter reading (RankWait). */
export function rankWaitReading(w: RankWait | undefined): RouteFilterReading {
  return Array.isArray(w) ? { wait: w[0], breaks: w[1] } : { wait: w ?? null, breaks: 0 };
}
/** Whether a ranking wait passes "every N or better" as the map's filter decides (figurePasses for the ranking files). */
export const rankWaitPasses = (w: RankWait | undefined, every: number): boolean => readingPassesHeadwayFilter(rankWaitReading(w), every);
/** A ranking wait's number, for sorting and showing. */
export const rankWaitValue = (w: RankWait | undefined): number | null => rankWaitReading(w).wait;
/** #1512: whether a ranking wait is a route running in the part of the day, by hasPeriodWait, the count routes_at_frequency gives (the files are built through it). */
export const rankWaitRuns = (w: RankWait | undefined): boolean => hasPeriodWait({ waitMinutes: rankWaitValue(w) });

// ---- Agency index for peers and rankings (CIV-1650 round 2) ----


/** Mode labels that are rail, from the shared mode list (shared/rules/modes.ts) by the rail-like ids and streetcar. */
export const RAIL_MODE_LABELS = new Set([...RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE.TRAM, PEOPLE_MOVER_MODE].map(id => modeLabel(id)));

/** The index, or null when it hasn't been built for the current data (mcp/buildIndex.ts). */
export async function agencyIndex(): Promise<IndexedAgency[] | null> {
  if (index == null) setIndex((await store.index())?.filter(a => mayRedistribute(a.slug)) ?? null);
  return index;
}

const FERRY = modeLabel(ROUTE_TYPE.FERRY);
/**
 * What an agency runs, for the bus, rail and ferry filters: rail when every weekday route is rail, ferry when every weekday
 * route is a ferry, else bus. CIV-2025: one train route no longer files an agency under rail (rail is read as ferry is).
 */
export function kindOfAgency(a: Pick<IndexedAgency, 'railRoutes' | 'days'>): 'bus' | 'rail' | 'ferry' {
  const weekday = a.days.Weekday ?? [];
  if (weekday.length === 0) return 'bus';
  return weekday.every(r => r.mode != null && RAIL_MODE_LABELS.has(r.mode)) ? 'rail' : weekday.every(r => r.mode === FERRY) ? 'ferry' : 'bus';
}
/** The ranking list's row for an indexed agency. */
export const rankAgencyOf = (a: IndexedAgency): RankAgency => {
  const occasional = (a.days.Weekday ?? []).flatMap((r, i) => (r.occasional ? [i] : []));
  return { slug: a.slug, name: a.name, region: a.region, country: a.country, partOf: a.partOf, railRoutes: a.railRoutes, weekdayRoutes: a.days.Weekday?.length ?? 0, kind: kindOfAgency(a), ...(occasional.length ? { occasional } : {}) };
};
/** Each route's wait in each part of the day, in the shared PERIOD_KEYS order. */
export const waitsOf = (routes: NonNullable<IndexedAgency['days'][DayType]>): Array<Array<RankWait>> => routes.map(r => PERIOD_KEYS.map(k => { const w = r.wait[k] ?? null; const b = r.breaks?.[k]; return w != null && b ? [w, b] : w; }));
export const labelsOf = (routes: NonNullable<IndexedAgency['days'][DayType]>): RouteLabel[] => routes.map(r => [r.route, r.name]);

/**
 * CIV-4523: the mode labels an agency may run, from its ranking row alone (one read on every server). The row tells rail
 * from bus routes, and a ferry-only agency, so those are ruled in or out; every other mode can't be ruled out from it.
 */
export function modesMaybeRun(a: RankAgency): Set<string> {
  const bus = a.weekdayRoutes > a.railRoutes && a.kind !== 'ferry';
  return new Set(MODE_DEFINITIONS.map(m => m.label as string).filter(l =>
    RAIL_MODE_LABELS.has(l) ? a.railRoutes > 0
      : l === modeLabel(ROUTE_TYPE.BUS) || l === modeLabel(ROUTE_TYPE.TROLLEYBUS) ? bus
      : l === modeLabel(ROUTE_TYPE.FERRY) ? a.kind !== 'rail'
      : true));
}

/** The agencies ranking reads, or null when the index hasn't been built. A hosted store gives them ready-made, without any agency's routes. */
export async function rankAgencies(): Promise<RankAgency[] | null> {
  if (store.rankAgencies) return (await store.rankAgencies())?.filter(a => mayRedistribute(a.slug)) ?? null;
  return (await agencyIndex())?.map(rankAgencyOf) ?? null;
}
/** Each agency's route waits on a day. */
export async function rankWaits(day: DayType): Promise<Record<string, Array<Array<RankWait>>>> {
  if (store.rankWaits) return (await store.rankWaits(day)) ?? {};
  return Object.fromEntries(((await agencyIndex()) ?? []).map(a => [a.slug, waitsOf(a.days[day] ?? [])]));
}
/**
 * An agency's route names on a day, in the order of its waits. CIV-4940: from the day's one file for every agency where the
 * release has it; one file per agency read past the hosted Worker's cap on reads a call ("Too many subrequests", #1522).
 */
export async function rankLabels(slug: string, day: DayType): Promise<RouteLabel[]> {
  const byDay = store.rankLabelsDay ? await store.rankLabelsDay(day) : null;
  if (byDay) return byDay[slug] ?? [];
  if (store.rankLabels) return (await store.rankLabels(slug))?.[day] ?? [];
  return labelsOf(((await agencyIndex())?.find(a => a.slug === slug))?.days[day] ?? []);
}
/** CIV-3507: each route's long name by its short name, every day type, in one read, so an answer can name it as the map does. */
export async function routeLongNames(slug: string): Promise<Map<string, string | null>> {
  const byDay: Partial<Record<DayType, RouteLabel[]>> = store.rankLabels ? ((await store.rankLabels(slug)) ?? {})
    : Object.fromEntries(Object.entries(((await agencyIndex())?.find(a => a.slug === slug))?.days ?? {}).map(([d, routes]) => [d, labelsOf(routes ?? [])]));
  const out = new Map<string, string | null>();
  for (const labels of Object.values(byDay)) for (const [route, name] of labels ?? []) if (!out.get(route)) out.set(route, name);
  return out;
}
/**
 * Atlas-Internal#1566: one line of the weekday route-name text: the route as the map labels it (routeName: "Metro E Line",
 * not the raw join "Metro E Line Metro E Line"), a tab, then the raw short and long names a search matches on. The build
 * (splitBuild) and the local reader both write it here; a line from an older build with no tab is its own label.
 */
export const routeNameLine = (agency: { slug: string; name: string }, [route, name]: RouteLabel): string =>
  `${mapRouteName(agency, route, name)}\t${route}${name && name !== route ? ` ${name}` : ''}`;
/** CIV-7460: the subway and light rail lines, which people call by their number ("Line 1" for Ottawa's 1), marked in the route-name text. */
const NUMBERED_LINE_MODES = new Set([ROUTE_TYPE.SUBWAY, VIRTUAL_LRT_MODE].map(id => modeLabel(id)));
const RAIL_MARK = 'rail';
/** An agency's route-name text: a routeNameLine for each of a day's routes, a subway or light rail line marked as one. */
export const routeNameLinesOf = (a: { slug: string; name: string }, routes: NonNullable<IndexedAgency['days'][DayType]>): string[] =>
  routes.map(r => routeNameLine(a, [r.route, r.name ?? null]) + (NUMBERED_LINE_MODES.has(r.mode as string) ? `\t${RAIL_MARK}` : ''));
const lineLabel = (line: string) => line.split('\t')[0];
const rawOf = (line: string) => (line.includes('\t') ? line.split('\t')[1] : line);
const lineMatches = (line: string, q: string) => hasWholeWords(withoutAccents(rawOf(line)), withoutAccents(q));

/** CIV-5764: whether a route-name line (routeNameLine) is a route whose short name is exactly this one ("29", not "129" or "29A"). */
export function lineRunsRoute(line: string, route: string): boolean {
  const raw = line.includes('\t') ? line.split('\t')[1] : line;
  const want = route.trim().toLowerCase(), got = raw.toLowerCase();
  return want !== '' && (got === want || got.startsWith(`${want} `));
}

/** A name as it's compared: no accents or capitals, a hyphen, slash or period is only a space ("Cote-des-Neiges"), and Saint is St ("St. Clair"). */
const nameTokens = (text: string) => withoutAccents(text).toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean).map(w => (w === 'saint' ? 'st' : w === 'sainte' ? 'ste' : w));
const withoutVehicle = (name: string) => name.replace(/\s+(bus|streetcar|tram|train|ferry|route|subway|subway line)$/i, '').trim();
const LINE_WORD = /\s+line$/i;
/** "Line Dufferin" is asked as "Dufferin line"; "Line 1" stays, for lineNumberAsked. */
const lineLast = (route: string) => route.trim().replace(/^(?:the\s+)?(?:line|ligne)\s+(\D+)$/i, (_, name: string) => (LINE_WORD.test(name) ? name : `${name} line`));

/** What's left when a name is only the words around one. */
const NO_NAME = /^(bus|route|train|subway|line|ligne)$/i;

/**
 * CIV-7392: the names to look for when a route is asked by name, the fullest first: "the KC Streetcar" is KC Streetcar before it is KC, and "the
 * Dufferin bus" is Dufferin. Null for a number, a short code ("29", "E") or no name at all ("the bus"), which only a route's short name answers.
 */
function routeNamesAsked(route: string): string[] | null {
  const full = route.trim().replace(/^the(\s+|$)/i, ''), cut = withoutVehicle(full), short = NO_NAME.test(cut) ? full : cut, turned = lineLast(short);
  if (/\d/.test(full) || full.length < 3 || NO_NAME.test(full)) return null;
  // "Line Blue" is only ever "Blue line", which finds both; French keeps its own order first ("Ligne verte").
  const first = /^line\s/i.test(full) && turned !== short ? [] : [full, short];
  // Cut to one or two letters ("KC", "E"), a name is only looked for whole.
  return [...new Set([...first, turned, turned.replace(LINE_WORD, '')])].filter((x, i) => i === 0 || (x.length > 2 && !NO_NAME.test(x)));
}

/** A route's name on its own, to tell the name asked from a longer one that holds it: without its number, "the" or the word line ("Hudson Line" is Metro-North's Hudson). */
const bareName = (text: string) => nameTokens(text.replace(/^\S*\d\S*\s+/, '').replace(/^the\s+/i, '').replace(LINE_WORD, '')).join(' ');
const isRouteNamed = (line: string, name: string) => bareName(rawOf(line)) === bareName(name);
/** Words that never run together: digits ("4 5th St" isn't 45th St), or a letter and line ("K Line" isn't Kline). */
const splitWrong = (words: string[]) => words.some((w, i) => i > 0 && ((/\d$/.test(words[i - 1]) && /^\d/.test(w)) || (words[i - 1].length === 1 && w === 'line')));
/** Whether a route's name (a route-name line, or plain text) holds the one asked as whole words, however they're spaced ("Health Line" for HealthLine). A line's letter can come first or last ("the E line", Green Line E). */
export function holdsName(line: string, name: string): boolean {
  const have = nameTokens(rawOf(line)), want = nameTokens(name);
  // A single letter is never run into the word beside it: "A Line" isn't La Linea, and "K line" isn't Kline.
  const letters = want.some(w => w.length === 1), row = (x: string[]) => have.some((_, i) => x.every((w, k) => have[i + k] === w));
  // "Health Line" is HealthLine and "Brown Line" a route called only Brownline, but "Sky Line" isn't Skyline Drive.
  const intoLine = want.length > 1 && want[want.length - 1] === 'line' && !/[a-z]Line\b/.test(rawOf(line)) && bareName(rawOf(line)) !== want.join('');
  const inside = (x: string[]) => x.length > 0 && (row(x) || (!letters && have.some((_, i) => { const joined = x.join(''); let run = '', k = i; for (; k < have.length && run.length < joined.length; k++) run += have[k]; return run === joined && !(intoLine && k === i + 1) && !splitWrong(have.slice(i, k)); })));
  return inside(want) || (LINE_WORD.test(name) && inside(['line', ...want.slice(0, -1)]));
}

const VEHICLE_WORDS = new Set(['the', 'bus', 'streetcar', 'tram', 'train', 'ferry', 'route', 'subway']);
const withoutZeros = (word: string) => (/^0+\d/.test(word) ? word.replace(/^0+/, '') : word);
const numberedTokens = (text: string) => nameTokens(text).map(withoutZeros);

const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** CIV-7460: N where a route is asked as "Line N" ("Ligne N", "N Line", "Line1", "Line One"), else null. */
function lineNumberAsked(route: string): string | null {
  const [a, b, more] = numberedTokens(route.replace(/\b(line|ligne)(\d)/i, '$1 $2')).filter(w => !VEHICLE_WORDS.has(w) && !['metro', 'number', 'la'].includes(w)).map(w => (NUMBER_WORDS.includes(w) ? String(NUMBER_WORDS.indexOf(w) + 1) : w));
  const isLine = (w: string) => w === 'line' || w === 'ligne', isN = (w: string) => /^\d{1,3}$/.test(w);
  return !a || !b || more ? null : isLine(a) && isN(b) ? b : isN(a) && b === 'line' ? a : null;
}
/** CIV-7460 (Strategy, 2026-12-27): whether a route is Line N: `first`, called Line N or numbered N on rails; `named`, N with a name that ends in line (Spokane's 1 City Line), never a street (1 State Line Ave). */
function isLineNumber(line: string, n: string): 'first' | 'named' | null {
  const words = numberedTokens(rawOf(line)), all = [...numberedTokens(lineLabel(line)), '|', ...words];
  if (all.some((w, i) => (w === 'line' || w === 'ligne') && all[i + 1] === n) || (words[0] === n && (words[1] === 'line' || line.split('\t')[2] === RAIL_MARK))) return 'first';
  return words[0] === n && words[words.length - 1] === 'line' ? 'named' : null;
}
/** CIV-7460: whether a route has the number asked and every other word asked in its name ("99 B-Line" for TransLink's 99 Broadway B-Line), or holds it all as asked. */
function isNumberAndName(line: string, asked: string): boolean {
  const want = numberedTokens(asked).filter(w => !VEHICLE_WORDS.has(w)), have = numberedTokens(rawOf(line));
  return (want.includes(have[0]) && /\d/.test(have[0]) && want.every(w => have.includes(w))) || holdsName(line, want.join(' ')) || holdsName(line, asked);
}
/** Whether a name with a number in it says more than the number ("99 B-Line", "Line 4 Sheppard", "111th"; not "Route 66"). */
const saysMoreThanNumber = (route: string) => nameTokens(route).some(w => !/^\d+$/.test(w) && !VEHICLE_WORDS.has(w));

/** The longest route name looked for; a longer text is no route's name. */
const ROUTE_ASKED_LONGEST = 120;
/** `number`: the number or letter the answer is about, without the words around it ("7" for "the 7 train"). `unsure`: the one agency found has a route that only comes close to the name asked. */
type RouteAsked = { running: RunningRoute[]; name: string | null; asked: string[]; near?: boolean; number?: string; unsure?: true; numbered?: { n: string; others: number } };
type RunningRoute = { agency: string; region: string | null; route?: string; routes?: string[]; routesMore?: string };
/**
 * CIV-5764: every agency this server has schedules for that runs a weekday route with exactly this short name, biggest
 * network first, each with the route as the map names it; for a route number asked with no agency (CIV-5695: ask which).
 * CIV-7392: asked by name, the agencies whose routes hold the name too (TTC 29 Dufferin), with up to six of those routes; the ones with a route of just that
 * name come first, so ten big networks' King George or King Street never hide a small one's King. `name` is what the matches hold, null for a number; `asked`, the names to look for among routes on a break; `near`, some are called only the name without the word line (MARTA's Red for "Red line").
 */
export async function agenciesRunningRoute(asked: string): Promise<RouteAsked> {
  // Quotes around a letter and a hyphen before a vehicle word are only how it's written: "the 'L'", "L-train".
  const route = asked.trim().replace(/["\u201c\u201d]|(?<=^|\s)['\u2018]|['\u2019](?=\s|$)/g, '').replace(/-(?=(?:train|line|bus|streetcar|subway)$)/i, ' ').replace(/^la\s+(?=ligne\s)/i, '');
  if (route.length > ROUTE_ASKED_LONGEST) return { running: [], name: asked, asked: [] };
  const found = await namedOrNumbered(route), full = route.replace(/^the\s+/i, '');
  if (found.running.length !== 1 || found.numbered || found.running[0].routes) return found;
  // One agency, but its route isn't called what was asked ("GO bus" and Johnson City's GO, "SkyTrain" and Phoenix's PHX Sky Train): it's asked about, not answered for.
  const have = nameTokens(found.running[0].route ?? ''), want = nameTokens(withoutVehicle(full)), holds = (words: string[]) => have.some((_, i) => words.every((w, k) => have[i + k] === w)), row = holds(want);
  const letters = /^[a-z]{1,2}$/i.test(withoutVehicle(full)) && withoutVehicle(full) !== asked.trim() && (withoutVehicle(full) === full || !holds(nameTokens(full)));
  return !/\d/.test(route) && (letters || (!row && !(LINE_WORD.test(full) && have.includes(want.join(''))))) ? { ...found, unsure: true } : found;
}
async function namedOrNumbered(route: string): Promise<RouteAsked> {
  const names = routeNamesAsked(route), n = lineNumberAsked(route);
  if (n) {
    const lines = await runningRoute(route, null, l => isLineNumber(l, n), l => isLineNumber(l, n) === 'first'), { running: plain } = await runningRoute(n, null);
    if (!lines.running.length) return { running: plain, name: null, asked: [], numbered: { n, others: 0 } };
    const listed = new Set(lines.running.map(x => x.agency));
    return { running: lines.running, name: `Line ${n}`, asked: [], near: true, numbered: { n, others: plain.filter(x => !listed.has(x.agency)).length } };
  }
  if (!names) {
    // "The L" and "the 29 bus" are the L and the 29.
    const bare = withoutVehicle(route.trim().replace(/^the\s+/i, '')).replace(/^(?:(?:bus route|bus|train|streetcar|tram|subway|route(?=\s+(?:number|no\.?\s|#)))\s+)?(?:(?:number|no\.?)\s+|#\s*)?(?=\d)/i, ''), asked = await runningRoute(route, null), only = asked.running.length > 0 || bare === route.trim();
    const { running } = only ? asked : await runningRoute(bare, null);
    if (running.length || !/\d/.test(route) || !saysMoreThanNumber(route)) return { running, name: null, asked: [], ...(only || !running.length ? {} : { number: bare }) };
    const full = withoutVehicle(route.trim().replace(/^the\s+/i, '')), noLine = full.replace(/^(?:line|ligne)\s+/i, '');
    for (const name of new Set([full, noLine])) {
      const { running } = await runningRoute(route, null, l => isNumberAndName(l, name));
      if (running.length) return { running, name, asked: [route] };
    }
    return { running: [], name: full, asked: [route] };
  }
  // "The A train" and "the A line" are a route A as well as one called A-train or A Line: a letter is asked both ways.
  const letter = lineLast(withoutVehicle(names[0])).replace(LINE_WORD, '');
  if (letter && letter.length < 3 && letter !== names[0]) {
    const called = (l: string) => [...names, `${letter} line`].some(name => holdsName(l, name)), onRails = /\s(train|subway)$/i.test(route);
    // A train is a rail line before it's a bus route of that letter: New York's A before the A Line buses.
    const { running } = await runningRoute(route, null, l => called(l) || lineRunsRoute(l, letter), l => (onRails ? holdsName(l, names[0]) || l.split('\t')[2] === RAIL_MARK : called(l)));
    return { running, name: names[0], asked: [names[0]], near: running.length > 0 };
  }
  for (const [i, name] of names.entries()) {
    const { running, near, whole } = await runningRoute(route, name);
    // No route is called "Yonge line", only Yonge: then every route that holds Yonge is meant, not just the ones that are that and nothing more.
    if (!running.length || (!whole && i < names.length - 1)) continue;
    // The agencies whose route is called only the name without its last word come after ("the Red bus" is a route Red too). One that only holds it (Hudson St, for Metro-North's Hudson Line) comes too once the question is already which agency.
    const last = names[names.length - 1], alsoAt = (found: RunningRoute[]) => found.filter(x => !running.some(r => r.agency === x.agency));
    const called = i === names.length - 1 ? [] : alsoAt((await runningRoute(route, null, l => isRouteNamed(l, last))).running);
    const others = i < names.length - 1 && running.length + called.length > 1 ? alsoAt((await runningRoute(route, last)).running) : [];
    return { running: [...running, ...others], name, asked: [name], near: near || others.length > 0 };
  }
  return { running: [], name: names[names.length - 1], asked: names };
}
/** The agencies running a route `named` or, with `is`, one it keeps (`first`: the ones to list first); with neither, one whose short name is exactly the route asked. */
async function runningRoute(route: string, named: string | null, is?: (line: string) => unknown, first?: (line: string) => boolean): Promise<{ running: RunningRoute[]; near: boolean; whole: boolean }> {
  const exact = new Set<string>(); let near = false, whole = false;
  const inOrder = (all: RunningRoute[]) => ({ running: [...all.filter(x => exact.has(x.agency)), ...all.filter(x => !exact.has(x.agency))], near, whole });
  const have = new Set((await availableAgencies()).map(a => a.slug));
  const pick = (a: { name: string; region: string | null }, lines: readonly string[]) => {
    if (!named && !is) {
      const line = lines.find(l => l && lineRunsRoute(l, route));
      return line ? [{ agency: a.name, region: a.region, route: lineLabel(line) }] : [];
    }
    // Every match, never only the first that begins with the words: "King Shuttle" would hide 504 King.
    const { routes, routesMore } = routesNamed(lines, l => { if (is) return !!is(l); if (holdsName(l, named!)) return (whole = true); return isRouteNamed(l, named!) && (near = true); });
    if (!routes.length) return [];
    if (lines.some(l => l && (is ? first?.(l) : isRouteNamed(l, named!)))) exact.add(a.name);
    return [{ agency: a.name, region: a.region, ...(routes.length === 1 ? { route: routes[0] } : { routes }), ...(routesMore ? { routesMore } : {}) }];
  };
  if (store.routeNameText) {
    const [agencies, texts] = await Promise.all([rankAgencies(), store.routeNameText()]);
    return inOrder((agencies ?? []).filter(a => have.has(a.slug)).sort((x, y) => y.weekdayRoutes - x.weekdayRoutes)
      .flatMap(a => pick(a, (texts?.[a.slug] ?? '').split('\n'))));
  }
  return inOrder(((await agencyIndex()) ?? []).filter(a => have.has(a.slug)).sort((x, y) => (y.days.Weekday?.length ?? 0) - (x.days.Weekday?.length ?? 0))
    .flatMap(a => pick({ name: a.name, region: a.region ?? null }, routeNameLinesOf(a, a.days.Weekday ?? []))));
}

/** Up to six of these route-name lines' routes that `holds` keeps, with what was left out. */
function routesNamed(lines: readonly string[], holds: (line: string) => boolean): { routes: string[]; routesMore?: string } {
  const cut = cutList([...new Set(lines.filter(line => line && holds(line)).map(lineLabel))], 6);
  return { routes: cut.rows, ...(cut.truncated ? { routesMore: MCP_ANSWER_NOTES.routeNamesMore(cut.leftOut) } : {}) };
}

/** Agencies with a weekday route whose name holds the text as whole words (#1682), each with up to six of those routes' names (finding a service brand such as Viva). */
export async function agenciesWithRouteName(text: string): Promise<Array<{ agency: string; routes: string[]; routesMore?: string }>> {
  const q = text.trim().toLowerCase();
  // #1687: only agencies this server has schedules for, so a pointer never leads to "no data here".
  const have = new Set((await availableAgencies()).map(a => a.slug));
  const found = (agency: string, lines: readonly string[]) => {
    const named = routesNamed(lines, l => lineMatches(l, q) || isRouteNamed(l, q));
    return named.routes.length ? [{ agency, ...named }] : [];
  };
  if (store.routeNameText) {
    const [agencies, texts] = await Promise.all([rankAgencies(), store.routeNameText()]);
    return (agencies ?? []).filter(a => have.has(a.slug)).flatMap(a => found(a.name, (texts?.[a.slug] ?? '').split('\n')));
  }
  return ((await agencyIndex()) ?? []).filter(a => have.has(a.slug)).flatMap(a => found(a.name, (a.days.Weekday ?? []).map(r => routeNameLine(a, [r.route, r.name ?? null]))));
}
