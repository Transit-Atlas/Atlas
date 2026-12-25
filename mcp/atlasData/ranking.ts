import type { IndexedAgency, RankWait, RouteLabel } from '../../shared/mcpStore';
import { PERIOD_KEYS } from '../../shared/config';
import { type DayType } from '../../shared/rules/days';
import { readingPassesHeadwayFilter, type RouteFilterReading } from '../../shared/routeHeadwayFilter';
import { nameWords } from '../../shared/agencyNameMatch';
import { stripLeadingZeros } from '../../shared/routeMatch';
import { routeByNickname } from '../../shared/routeNicknames';
import { availableAgencies, hasWholeWords } from './catalog';
import { ROUTE_FILLER, hasPeriodWait } from './routes';
import { agencyIndex, rankAgencies } from './agencyModes';
import { store } from './state';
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


export { RAIL_MODE_LABELS, agencyIndex, kindOfAgency, modesMaybeRun, rankAgencies, rankAgencyOf } from './agencyModes';

/** Each route's wait in each part of the day, in the shared PERIOD_KEYS order. */
export const waitsOf = (routes: NonNullable<IndexedAgency['days'][DayType]>): Array<Array<RankWait>> => routes.map(r => PERIOD_KEYS.map(k => { const w = r.wait[k] ?? null; const b = r.breaks?.[k]; return w != null && b ? [w, b] : w; }));
export const labelsOf = (routes: NonNullable<IndexedAgency['days'][DayType]>): RouteLabel[] => routes.map(r => [r.route, r.name]);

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
const lineLabel = (line: string) => line.split('\t')[0];
const lineMatches = (line: string, q: string) => hasWholeWords(line.includes('\t') ? line.split('\t')[1] : line, q);

/** CIV-5764: whether a route-name line (routeNameLine) is a route whose short name is exactly this one ("29", not "129" or "29A"). */
export function lineRunsRoute(line: string, route: string): boolean {
  const raw = line.includes('\t') ? line.split('\t')[1] : line;
  // CIV-5279: leading zeros aside, as findRoute reads them (TransLink's 099 is typed 99).
  const plain = (n: string) => n.trim().toLowerCase().replace(/^0+(?=\d)/, ''), want = plain(route), got = plain(raw);
  return want !== '' && (got === want || got.startsWith(`${want} `));
}

type AgencyLines = { slug: string; name: string; region: string | null; lines: readonly string[] };
/** Each agency this server has schedules for (#1687), biggest network first, with its weekday route-name lines (routeNameLine). */
async function agencyRouteLines(): Promise<AgencyLines[]> {
  const have = new Set((await availableAgencies()).map(a => a.slug));
  if (store.routeNameText) {
    const [agencies, texts] = await Promise.all([rankAgencies(), store.routeNameText()]);
    return (agencies ?? []).filter(a => have.has(a.slug)).sort((x, y) => y.weekdayRoutes - x.weekdayRoutes)
      .map(a => ({ slug: a.slug, name: a.name, region: a.region, lines: (texts?.[a.slug] ?? '').split('\n').filter(Boolean) }));
  }
  return ((await agencyIndex()) ?? []).filter(a => have.has(a.slug)).sort((x, y) => (y.days.Weekday?.length ?? 0) - (x.days.Weekday?.length ?? 0))
    .map(a => ({ slug: a.slug, name: a.name, region: a.region ?? null, lines: (a.days.Weekday ?? []).map(r => routeNameLine(a, [r.route, r.name ?? null])) }));
}

/** A name's words, each number without its leading zeros (TransLink's 099 is typed 99). */
const plainWords = (text: string) => nameWords(text).map(w => (/^\d+$/.test(w) ? stripLeadingZeros(w) : w));
const lineWords = (line: string) => plainWords(line.includes('\t') ? line.split('\t')[1] : line);
/** A line named by the words typed: they are its whole name, its name after its number, or either without the word "Line". */
const isWholeName = (line: string, typed: readonly string[]) => {
  const bare = (w: readonly string[]) => w.filter(x => x !== 'line').join(' ');
  const words = lineWords(line), q = bare(typed);
  return !!q && (bare(words) === q || bare(words.slice(1)) === q);
};

/** How find_route reads a route asked with no agency: by its number or short name, or (`byName`) by words of its name. */
export interface RunningRoute { agency: string; region: string | null; route: string; /** The agency's other routes the name fits. */ alsoRoutes?: string[]; alsoRoutesMore?: string }

/**
 * CIV-5764: every agency this server has schedules for that runs a weekday route with exactly this short name, biggest network
 * first, each with the route as the map names it; for a route asked with no agency (CIV-5695: ask which). CIV-5279: with none, the
 * short name inside words people add ("the L train", "Line 1"), then the routes whose name has the words typed ("Lakeshore West",
 * "Silver Line"), then those that have every telling word ("99 B-Line", "King streetcar"), a route of exactly that name first.
 */
export async function routeAskedAlone(route: string): Promise<{ byName: boolean; running: RunningRoute[] }> {
  const all = await agencyRouteLines();
  const typed = plainWords(route), telling = typed.filter(w => !ROUTE_FILLER.has(w));
  const rows = (fits: (line: string, a: AgencyLines) => boolean): RunningRoute[] => all.flatMap(a => {
    const named = [...new Set(a.lines.filter(l => fits(l, a)).sort((x, y) => Number(isWholeName(y, typed)) - Number(isWholeName(x, typed))).map(lineLabel))];
    const cut = cutList(named.slice(1), 5);
    return named.length ? [{ agency: a.name, region: a.region, route: named[0], ...(cut.rows.length ? { alsoRoutes: cut.rows } : {}), ...(cut.truncated ? { alsoRoutesMore: MCP_ANSWER_NOTES.routeNamesMore(cut.leftOut) } : {}) }] : [];
  });
  const byNumber = (n: string) => all.flatMap(a => { const l = a.lines.find(x => lineRunsRoute(x, routeByNickname(a.slug, route) ?? n)); return l ? [{ agency: a.name, region: a.region, route: lineLabel(l) }] : []; });
  const exact = byNumber(route);
  if (exact.length || !telling.length) return { byName: false, running: exact };
  const short = telling.length === 1 && (telling[0].length <= 2 || /^\d+$/.test(telling[0])) ? byNumber(telling[0]) : [];
  if (short.length) return { byName: false, running: short };
  // A number with a letter ("99 B-Line") is telling; a number alone was read above.
  if (!telling.some(w => w.length > 2 || (telling.length > 1 && /^\d+$/.test(w)))) return { byName: false, running: [] };
  const phrase = ` ${typed.join(' ')} `;
  const holding = rows(l => ` ${lineWords(l).join(' ')} `.includes(phrase) || isWholeName(l, typed));
  const found = holding.length ? holding : rows(l => { const have = new Set(lineWords(l)); return telling.every(w => have.has(w)); });
  const whole = new Set(all.filter(a => a.lines.some(l => isWholeName(l, telling))).map(a => a.name));
  return { byName: true, running: [...found.filter(x => whole.has(x.agency)), ...found.filter(x => !whole.has(x.agency))] };
}

/** Agencies with a weekday route whose name holds the text as whole words (#1682), each with up to six of those routes' names (finding a service brand such as Viva), those with a route whose name begins with it first (CIV-5279). */
export async function agenciesWithRouteName(text: string): Promise<Array<{ agency: string; routes: string[]; routesMore?: string }>> {
  const q = text.trim().toLowerCase(), typed = plainWords(q);
  const begins = (l: string) => [lineWords(l), lineWords(l).slice(1)].some(w => typed.length > 0 && typed.every((x, i) => w[i] === x));
  const found = (await agencyRouteLines()).flatMap(a => {
    const lines = a.lines.filter(line => lineMatches(line, q)), names = [...new Set(lines.map(lineLabel))];
    const cut = cutList(names, 6);
    return names.length ? [{ first: lines.some(begins), row: { agency: a.name, routes: cut.rows, ...(cut.truncated ? { routesMore: MCP_ANSWER_NOTES.routeNamesMore(cut.leftOut) } : {}) } }] : [];
  });
  return [...found.filter(x => x.first), ...found.filter(x => !x.first)].map(x => x.row);
}
