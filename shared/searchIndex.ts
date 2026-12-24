/**
 * The every-agency search index (CIV-1048): route names and stop names for agencies the map has not
 * loaded. The pipeline writes it with each data release and the app reads it, so both sides use the
 * word keys defined here.
 *
 * Layout:
 * - `{releasePrefix}/search/routes.json`: every route, one file, for an app opened before the splits below (CIV-6264).
 * - `{releasePrefix}/search/index.json`: for each first character, the hash of a page that maps
 *   word keys to stop-split hashes; and each route split's hash.
 * - `atlas/search/pages/{hash}.json`, `atlas/search/stops/{hash}.json` and `atlas/search/routes/{hash}.json`:
 *   content-addressed, so a release uploads only the files that changed and older releases keep working.
 */
import { routeMatchTexts, routeQueryForms } from './routeMatch';
import { isSaintWord, searchFold } from './searchFold';

export const SEARCH_INDEX_VERSION = 1;
export const SEARCH_CONTENT_PREFIX = 'atlas/search';

/** Words too common to be worth a split of their own. */
export const SEARCH_COMMON_WORDS: ReadonlySet<string> = new Set((
  'and the ave avenue blvd boulevard street road drive hwy highway pkwy parkway way lane court place '
  + 'after before opp opposite north south east west northbound southbound eastbound westbound '
  + 'station center centre stop bay platform far near side corner'
).split(' '));

/** Words shorter than this are not indexed, and a query needs one word at least this long. */
export const SEARCH_MIN_WORD = 3;

/** The searchable words of a stop name or query, folded (lower case, no accents). */
export function searchWords(text: string): string[] {
  return searchFold(text).match(/[0-9a-z]+/g) ?? [];
}

/**
 * Words a stop name is filed under, and a query looked up by: long enough and not common. A name of common words only
 * ("North Station", "Bay St") is filed under each of them, so it's found from another city and while it is still being typed
 * ("north stat"); one or two short words ("96 St") under both joined. A common word's split holds only such names,
 * never every "... Station" (CIV-6193).
 */
export function indexedWords(name: string): string[] {
  const words = searchWords(name), long = words.filter(w => w.length >= SEARCH_MIN_WORD);
  const own = long.filter(w => !SEARCH_COMMON_WORDS.has(w)), joined = words.join('');
  return [...new Set(own.length ? own : long.length ? long : words.length <= 2 && joined.length >= SEARCH_MIN_WORD ? [joined] : [])];
}

/** Splits are divided by one more character while too large, up to keys this long. */
export const SEARCH_MAX_KEY = 6;

/**
 * The split a query reads. Each indexed word of the query names one key: its first three
 * characters, or more where that split was too large and was divided; a word that ends where its
 * split was divided is under `${word}_`. Of those, the smallest split wins, since every word of a
 * match is in the name. `sizeOf` gives a key's size in the release, or undefined when it has none.
 * Null when no word names a split (for example a common prefix not typed far enough into).
 */
export function queryStopKey(query: string, sizeOf: (key: string) => number | undefined): string | null {
  let best: { key: string; size: number } | null = null;
  // CIV-6427: a Saint word is spelled several ways in names, so the key comes from another word where there is one.
  const words = indexedWords(query), own = words.filter(w => !isSaintWord(w));
  for (const w of own.length ? own : words) {
    for (let len = SEARCH_MIN_WORD; len <= Math.min(w.length, SEARCH_MAX_KEY); len++) {
      const prefix = w.slice(0, len);
      const key = sizeOf(prefix) !== undefined ? prefix : len === w.length && sizeOf(`${prefix}_`) !== undefined ? `${prefix}_` : null;
      if (!key) continue;
      const size = sizeOf(key)!;
      if (!best || size < best.size) best = { key, size };
      break;
    }
  }
  return best?.key ?? null;
}

/** The page holding a key's hash: one page per first character. */
export function stopPageOf(key: string): string {
  return key.charAt(0);
}

/** A route split's key is this many characters; a query of one character reads a key of one. */
const ROUTE_KEY_LENGTH = 2;

/** The splits a route is filed under: every pair of characters in what its search looks at, and each single one of its number. */
export function routeSplitKeys([, routeId, short, long]: SearchRoutesFile['routes'][number] | StoppedSearchRoute): string[] {
  const { number, name } = routeMatchTexts({ shortName: short, longName: long, visibleId: short || long ? '' : routeId });
  const keys = new Set(number.flatMap(text => [...text].filter(c => c !== ' ')));
  for (const text of [...number, ...name]) for (let i = 0; i + ROUTE_KEY_LENGTH <= text.length; i++) keys.add(text.slice(i, i + ROUTE_KEY_LENGTH));
  return [...keys];
}

/** The splits a query reads: one, or two where it starts with a zero or its first character stands alone ("04", "5 a"). */
export function queryRouteKeys(query: string): string[] {
  return [...new Set(routeQueryForms(query).map(form => form.slice(0, ROUTE_KEY_LENGTH)))].sort();
}

/** The order routes.json and every split list an agency's routes in. */
export function compareRouteRows(a: readonly [string, string, string], b: readonly [string, string, string]): number {
  return a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]);
}

/** Splits read together, as one file in routes.json's order, each route once. */
export function mergeRouteFiles(files: readonly SearchRoutesFile[]): SearchRoutesFile {
  if (files.length === 1) return files[0];
  const agencies = [...new Set(files.flatMap(f => f.agencies))].sort((a, b) => a.localeCompare(b));
  const at = new Map(agencies.map((slug, i) => [slug, i]));
  const merged = <R extends SearchRoutesFile['routes'][number] | StoppedSearchRoute>(listOf: (f: SearchRoutesFile) => readonly R[]): R[] => {
    const rows = new Map<string, R>();
    for (const f of files) for (const [agency, ...rest] of listOf(f)) {
      const row = [at.get(f.agencies[agency])!, ...rest] as unknown as R;
      rows.set(JSON.stringify(row), row);
    }
    return [...rows.values()].sort((a, b) => a[0] - b[0] || compareRouteRows([a[1], a[2], a[3]], [b[1], b[2], b[3]]));
  };
  const stopped = merged(f => f.stopped ?? []);
  return { v: SEARCH_INDEX_VERSION, agencies, routes: merged(f => f.routes), ...(stopped.length ? { stopped } : {}) };
}

/** routes.json, or one split of it (naming only its own agencies): one row per distinct route name per agency. */
export interface SearchRoutesFile {
  v: number;
  agencies: string[];
  /** [agency index, routeId, short name, long name, route type, lat, lon] */
  routes: Array<[number, string, string, string, number | null, number, number]>;
  /** CIV-6292: routes out for a holiday week or a break; left out when there are none. An older app reads `routes` alone. */
  stopped?: StoppedSearchRoute[];
}

/** [agency index, routeId, short name, long name, route type, lat, lon, the first day it runs again (YYYY-MM-DD)] */
export type StoppedSearchRoute = [number, string, string, string, number | null, number, number, string];

/** index.json: page hash per first character, and route-split hash per key (releases before CIV-6264 have no `routes`). */
export interface SearchIndexFile {
  v: number;
  pages: Record<string, string>;
  routes?: Record<string, string>;
}

/** A page: word key to [stop-split hash, split size in bytes]. */
export type SearchPageFile = Record<string, [string, number]>;

/** A stop split: agency slug to [name, stopId, lat, lon, stopId, lat, lon, ...] (one stop per kilometre-apart copy). */
export type SearchStopsFile = Record<string, Array<Array<string | number>>>;

export function searchRoutesKey(releasePrefix: string): string {
  return `${releasePrefix.replace(/\/$/, '')}/search/routes.json`;
}

export function searchIndexKey(releasePrefix: string): string {
  return `${releasePrefix.replace(/\/$/, '')}/search/index.json`;
}

export function searchPageKey(hash: string): string {
  return `${SEARCH_CONTENT_PREFIX}/pages/${hash}.json`;
}

export function searchRouteSplitKey(hash: string): string {
  return `${SEARCH_CONTENT_PREFIX}/routes/${hash}.json`;
}

export function searchStopsKey(hash: string): string {
  return `${SEARCH_CONTENT_PREFIX}/stops/${hash}.json`;
}
