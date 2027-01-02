/**
 * The split release store (CIV-1840): the hosted Atlas Studio MCP reads small files instead of an agency's whole route
 * file (TTC's is 25 MB) and the whole ranking index and History, so each call parses little (the free plan allows 10 ms
 * of CPU a request). Per agency and day: a summary of every route (what the list tools read); per route and day: its rows
 * with the names of the stops they use (route_frequency); per agency: its stops and each route id's names. Release-wide:
 * the manifest, the public catalog (only the fields the tools use), agency short names, the ranking lists (agencies,
 * route waits per day, route names per agency), a text of weekday route names, and History per agency and route.
 * `read` fetches one file by its path under the release's mcp folder and gives null when there is none, so the same
 * store reads a folder on disk (tests, the build check), an R2 binding, static assets or a URL.
 */
import type { DayType } from './rules/days';
import type { ServiceDateTable } from './serviceDates';
import { unpackOrdinaryDays, type OrdinaryDaysFile } from './ordinaryDays';
import type { StudioBeforeAfterFile } from './studioBeforeAfter';
import type { StudioVehiclesFile } from './studioVehicles';
import type { HistoryNetwork } from './historyNetwork';
import type { TimetableIndex, TimetableShard } from './timetable';
import type { AgencyStopEdges } from './stopEdges';
import type { AtlasStore, McpAgency, McpAgencyMeta, McpHistoryRoute, McpStop, McpStoppedRoute, RankAgency, RankWait, RouteLabel, RouteSummary } from './mcpStore';
import { agencyShows } from './agencyShows';
import { storedText } from './storedText';

export type SplitRead = (path: string) => Promise<unknown | null>;

export interface SplitManifest { releaseId: string; builtAt: string; agencies: string[]; /** CIV-6257: how long caches may keep each of the folder's files, set once every file was sent that way. A folder without it is sent whole. */ cacheSeconds?: number;
  /**
   * CIV-6370: the file groups (mcpReuseGroup) this release did not upload because an earlier release already holds them
   * with the same content, each with the id of the release whose mcp/ folder holds them. Readers fetch those groups there.
   * CIV-7923: a file's own path may be named too, where another release than its group's holds it; it comes before the group's.
   */
  reuse?: Record<string, string>;
  /** CIV-7923: of a group in `reuse`, the files this release holds itself, or doesn't have, by their path in the group's folder. Never read from the holder. */
  ownFiles?: Record<string, string[]>;
  /** CIV-6370 fix 3: the per-route files sit in one pack file per agency (mcpPackOf); readers take each by its byte range. */
  packs?: boolean }

/** CIV-6370: what the hosted MCP's /health lists in `reads` once it follows a manifest's `reuse`; releases use it only then. */
export const MCP_READS_REUSE = 'mcp-reuse';
/** CIV-6370 fix 3: what /health lists once the hosted MCP reads pack files (a manifest's `packs`); releases pack only then. */
export const MCP_READS_PACKS = 'mcp-packs-by-content';
/** CIV-7923: what /health lists once the hosted MCP reads a manifest's `ownFiles`; releases share part of a group only then. */
export const MCP_READS_OWN_FILES = 'mcp-reuse-own-files';
/** CIV-7969: what /health lists once the hosted MCP reads a pack whose files are compressed (PackIndex `encoding`); releases compress only then. */
export const MCP_READS_COMPRESSED_PACKS = 'mcp-packs-br';
export const MCP_READER_FEATURES: readonly string[] = [MCP_READS_REUSE, MCP_READS_PACKS, MCP_READS_OWN_FILES, MCP_READS_COMPRESSED_PACKS];

/**
 * CIV-6370 fix 3 (Ryan's R2 bill: about 40.8k per-route files and 4.0k History route files a release): the files kept in
 * one pack file per agency instead of one object each, with the pack's own folder so a release's reuse groups
 * (mcpReuseGroup) are unchanged. A pack is the files' JSON texts end to end, plain or each compressed (CIV-7969); `<pack>.json` names the pack file and gives
 * each one's byte offset and length by its name (its path below the folder the rule names). Null for a file never packed.
 * CIV-6257: the pack file is named by its content (rows-<hash>.pack), so the morning rebuild of a live release adds a new
 * pack beside the old one: a server still holding the old index keeps reading the pack that index was made for.
 */
const PACK_RULES: ReadonlyArray<[RegExp, string]> = [
  [/^(agencies\/[^/]+)\/rows\/(.+)$/, 'rows.pack'],
  [/^(agencies\/[^/]+)\/timetable\/(\d+\.json)$/, 'timetable.pack'],
  [/^(history\/[^/]+)\/(\d+\.json)$/, 'routes.pack'],
];
export function mcpPackOf(path: string): { pack: string; name: string } | null {
  for (const [rule, file] of PACK_RULES) { const m = rule.exec(path); if (m) return { pack: `${m[1]}/${file}`, name: m[2] }; }
  return null;
}
/** A pack's index file: the pack file beside it, and each packed file's [byte offset, byte length] by name. */
export const packIndexPath = (pack: string) => `${pack}.json`;
export interface PackIndex { pack: string; /** CIV-7969: each file in the pack is compressed on its own, and its place is that of its compressed bytes. Plain without it. */ encoding?: 'br'; files: Record<string, [number, number]> }
/** Whether a path is a pack file itself: a release sends these first, so an index never names a pack that isn't up. */
export const isPackFile = (path: string) => path.endsWith('.pack');
const packFilePath = (pack: string, file: string) => pack.slice(0, pack.lastIndexOf('/') + 1) + file;

/** Byte reads: the bytes at [offset, offset + length) of a file, or null when there is no such file. */
export type RangeRead = (path: string, offset: number, length: number) => Promise<Uint8Array | null>;

/**
 * A reader that takes a packed file from its pack when the release's manifest says it is packed (`packs`), and every other
 * file (and every file of a release without packs) as `read` does. Each pack's index is read once (again after a failure).
 */
export function packAware(read: SplitRead, readRange: RangeRead): SplitRead {
  let manifest: Promise<SplitManifest | null> | null = null;
  const indexes = new Map<string, Promise<PackIndex | null>>();
  const once = <T>(cache: () => Promise<T> | null, set: (p: Promise<T> | null) => void, make: () => Promise<T>) => {
    const p = cache() ?? make();
    set(p);
    p.catch(() => { if (cache() === p) set(null); });
    return p;
  };
  return async path => {
    const at = mcpPackOf(path);
    if (!at) return read(path);
    const m = await once(() => manifest, p => { manifest = p; }, () => read(splitPaths.manifest) as Promise<SplitManifest | null>);
    if (!m?.packs) return read(path);
    const index = await once(() => indexes.get(at.pack) ?? null, p => { if (p) indexes.set(at.pack, p); else indexes.delete(at.pack); }, () => read(packIndexPath(at.pack)) as Promise<PackIndex | null>);
    const entry = index?.files[at.name];
    if (!index || !entry) return null;
    const pack = packFilePath(at.pack, index.pack);
    const bytes = await readRange(pack, entry[0], entry[1]);
    if (bytes == null) throw new Error(`Reading ${path} from ${pack} failed: the pack is missing.`);
    return JSON.parse(storedText(bytes, index.encoding));
  };
}

function joined(parts: readonly Uint8Array[], length: number): Uint8Array {
  const all = new Uint8Array(length);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}

/**
 * Packs a release folder's files (path → JSON text): each packed file goes into its pack, with the pack's index beside it. `hash` names a pack by
 * its content, as stored. With `compress` (Brotli, CIV-7969) each file is compressed on its own, so one is still read without the rest.
 */
export function packFiles<C extends string | Uint8Array = string>(files: ReadonlyArray<readonly [string, string]>, hash: (content: NoInfer<C>) => string, compress: ((text: string) => C) | null = null): Array<[string, string | C]> {
  const out: Array<[string, string | C]> = [];
  const packs = new Map<string, { parts: Array<string | Uint8Array>; index: PackIndex['files']; at: number }>();
  const encoder = new TextEncoder();
  for (const [path, text] of [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const at = mcpPackOf(path);
    if (!at) { out.push([path, text]); continue; }
    const p = packs.get(at.pack) ?? packs.set(at.pack, { parts: [], index: {}, at: 0 }).get(at.pack)!;
    const part = compress ? compress(text) : text;
    const length = typeof part === 'string' ? encoder.encode(part).length : part.length;
    p.index[at.name] = [p.at, length];
    p.parts.push(part);
    p.at += length;
  }
  for (const [pack, p] of packs) {
    const content = (compress ? joined(p.parts as Uint8Array[], p.at) : p.parts.join('')) as C;
    const file = pack.slice(pack.lastIndexOf('/') + 1).replace(/\.pack$/, `-${hash(content)}.pack`);
    out.push([packFilePath(pack, file), content], [packIndexPath(pack), JSON.stringify({ pack: file, ...(compress ? { encoding: 'br' as const } : {}), files: p.index } satisfies PackIndex)]);
  }
  return out;
}

/**
 * CIV-6370: the unit a release may take whole from an earlier release instead of uploading it again: an agency's folder
 * (agencies/<slug>), its history folder (history/<slug>) or its rank labels file. Null for the release-wide files (the
 * manifest, catalog, meta, places, stopped routes, rankings), which every release uploads.
 */
export function mcpReuseGroup(path: string): string | null {
  const m = /^(agencies|history)\/([^/]+)\//.exec(path);
  if (m) return `${m[1]}/${m[2]}`;
  return /^rank\/labels\/[^/]+\.json$/.test(path) ? path : null;
}

/** The release a file is read from when that isn't the manifest's own: the holder of its group, unless the file is one of the release's own (CIV-7923). */
export function mcpHolderOf(m: Pick<SplitManifest, 'reuse' | 'ownFiles'> | null | undefined, path: string): string | null {
  const group = mcpReuseGroup(path), holder = group ? m?.reuse?.[group] : undefined, alone = group ? m?.reuse?.[path] : undefined;
  if (alone) return alone;
  return holder && !m!.ownFiles?.[group!]?.includes(path.slice(group!.length + 1)) ? holder : null;
}

/** CIV-6370: a release's mcp base with another release's id in its place; null when the base isn't a release's mcp folder. */
export function otherReleaseMcpBase(base: string, releaseId: string): string | null {
  const m = /^(.*\/releases\/)[^/]+(\/mcp)\/?$/.exec(base);
  return m ? `${m[1]}${releaseId}${m[2]}` : null;
}

/** A stop as the stops file writes it: [id, name, longitude, latitude, route ids, parent station (#1778, where it has one)]. */
/** id, name, lon, lat, routeIds, parent (null when none but bits follow), routePeriodBits (CIV-5730; absent in older releases). */
export type SplitStop = [string, string, number, number, string[], (string | null)?, number[]?];
/** A route's rows file: the rows, the names of the stops they use by stop id, and those stops' parent stations (#1778). */
export interface SplitRows { rows: Array<Record<string, unknown>>; names: Record<string, string>; parents?: Record<string, string> }

/** Where each file sits under the release's mcp folder. One place, used by the build and the store. */
/** The files the MCP release build stages beside each agency's route file (<slug>-<name>.json), for the disk store to read:
 * the timetable (CIV-3205) and the stop edges (CIV-4437; staged since CIV-5390, when stop_frequency was found without them). */
export const MCP_ROUTE_SIDECARS = ['timetable', 'stop-edges'] as const;
export const splitPaths = {
  manifest: 'manifest.json',
  catalog: 'catalog.json',
  meta: 'meta.json',
  rankAgencies: 'rank/agencies.json',
  rankWaits: (day: DayType) => `rank/waits-${day}.json`,
  rankLabels: (slug: string) => `rank/labels/${slug}.json`,
  rankLabelsDay: (day: DayType) => `rank/labels-${day}.json`,
  routeNameText: 'rank/route-names.json',
  places: 'places.json',
  stoppedRoutes: 'stopped-routes.json',
  serviceDates: 'service-dates.json',
  ordinaryDays: 'ordinary-days.json',
  routeLastDays: 'route-last-days.json',
  historyIndex: (slug: string) => `history/${slug}/index.json`,
  historyRoute: (slug: string, i: number) => `history/${slug}/${i}.json`,
  historyNetwork: (slug: string) => `history/${slug}/network.json`,
  historyYears: 'history/years.json',
  summary: (slug: string, day: DayType) => `agencies/${slug}/summary-${day}.json`,
  stops: (slug: string) => `agencies/${slug}/stops.json`,
  routeNames: (slug: string) => `agencies/${slug}/routes.json`,
  rows: (slug: string, day: DayType, key: string) => `agencies/${slug}/rows/${day}/${encodeURIComponent(key)}.json`,
  comparison: (slug: string) => `agencies/${slug}/comparison.json`,
  vehicles: (slug: string) => `agencies/${slug}/vehicles.json`,
  stopEdges: (slug: string) => `agencies/${slug}/stop-edges.json`,
  timetableIndex: (slug: string) => `agencies/${slug}/timetable/index.json`,
  timetableShard: (slug: string, n: number) => `agencies/${slug}/timetable/${n}.json`,
};

/**
 * A JSON file read over HTTP: null when it isn't there (404, or 403 from a bucket that hides missing keys when
 * `missingAs403`), an error naming the path when the read fails. Every MCP reader of published files uses it (CIV-1864).
 */
export async function jsonOrNull<T = unknown>(res: Response, path: string, missingAs403 = false): Promise<T | null> {
  if (res.status === 404 || (missingAs403 && res.status === 403)) return null;
  if (!res.ok) throw new Error(`Reading ${path} failed (${res.status}).`);
  return res.json() as Promise<T>;
}

/**
 * A file's URL under a base. Each part of the path is encoded once more, because a file's name can itself hold an
 * encoded route key (rows/Weekday/id%3A30053.json, TransLink's Expo Line) and a server decodes the URL before it looks
 * the file up; unencoded, the read asked for id:30053.json and found nothing (CIV chain test, 2026-11-21).
 */
export const splitUrl = (base: string, path: string) => `${base.replace(/\/$/, '')}/${path.split('/').map(encodeURIComponent).join('/')}`;

/** Reads files from a base URL (the published release's mcp folder). Works in Node and in a Worker. */
export function urlReader(base: string, init?: RequestInit, get: typeof fetch = fetch): SplitRead {
  const readAt = async (from: string, path: string) => jsonOrNull(await get(splitUrl(from, path), init), path);
  // CIV-6370 fix 3: a packed file is one byte range of its pack, asked for with a Range header (the bucket binding's
  // bucketGet and Cloudflare's cache both serve one).
  const rangeAt = async (from: string, path: string, offset: number, length: number) => {
    const headers = new Headers(init?.headers);
    headers.set('Range', `bytes=${offset}-${offset + length - 1}`);
    const res = await get(splitUrl(from, path), { ...init, headers });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Reading ${path} failed (${res.status}).`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // A server that ignores Range sends the whole file (200): take the range from it.
    return res.status === 206 ? bytes : bytes.subarray(offset, offset + length);
  };
  // CIV-6370: the manifest says which file groups sit in an earlier release's folder; it is read once (again after a
  // failure) and every other read waits for it, so a reused file is never looked for where it isn't.
  let manifest: Promise<SplitManifest | null> | null = null;
  const readManifest = () => {
    const p = manifest ?? (manifest = readAt(base, splitPaths.manifest) as Promise<SplitManifest | null>);
    p.catch(() => { if (manifest === p) manifest = null; });
    return p;
  };
  const fromOf = (m: SplitManifest | null, path: string) => {
    const holder = mcpHolderOf(m, path);
    return (holder ? otherReleaseMcpBase(base, holder) : null) ?? base;
  };
  return packAware(async path => {
    const m = await readManifest();
    if (path === splitPaths.manifest) return m;
    return readAt(fromOf(m, path), path);
  }, async (path, offset, length) => rangeAt(fromOf(await readManifest(), path), path, offset, length));
}

/** How long the table of what each date runs is kept before it is read again. */
const SERVICE_DATES_KEPT_MS = 15 * 60_000;

/** The store over a reader. Each file but service-dates.json is read once per store; a new release is a new store. */
export function splitStore(read: SplitRead): AtlasStore {
  // A one-time read (the manifest) is kept once it succeeds. One that failed, or that an ended request started and so
  // can't be awaited in a Worker, is read again: before, a failed manifest read stayed failed for the store's whole life
  // (round 5 call log, 2026-12-09: rank_agencies answered "promise created by a request that has since ended" 7 times).
  const once = <T>(fn: () => Promise<T>) => {
    let p: Promise<T> | null = null;
    const begin = () => { const q = fn(); p = q; q.catch(() => { if (p === q) p = null; }); return q; };
    return async (): Promise<T> => {
      const q = p;
      if (!q) return begin();
      try { return await q; } catch { if (p === q) p = null; return begin(); }
    };
  };
  const memo = new Map<string, Promise<unknown | null>>();
  // A failed read is forgotten, so the next call reads again. A read started by an earlier request that has since ended
  // can't be awaited in a Worker ("This promise was created by a request that has since ended"), so one that fails
  // is read again here once (CIV chain test, 2026-11-21: one too-large rank_agencies call broke the call after it).
  const start = (path: string) => {
    const p = read(path);
    memo.set(path, p);
    p.catch(() => { if (memo.get(path) === p) memo.delete(path); });
    return p;
  };
  const get = async <T>(path: string): Promise<T | null> => {
    const cached = memo.get(path);
    if (!cached) return start(path) as Promise<T | null>;
    try { return (await cached) as T | null; } catch {
      if (memo.get(path) === cached) memo.delete(path);
      return start(path) as Promise<T | null>;
    }
  };
  /** A file read without keeping it, or the kept one where another answer has read it. */
  const pass = async <T>(path: string): Promise<T | null> => (memo.has(path) ? get<T>(path) : (await read(path)) as T | null);
  let dates: { at: number; table: ServiceDateTable | null } | null = null;
  const manifest = once(async () => { const m = await get<SplitManifest>(splitPaths.manifest); if (!m) throw new Error('This release has no MCP files.'); return m; });
  return {
    async catalog() { return ((await get<McpAgency[]>(splitPaths.catalog)) ?? []).filter(a => agencyShows(a.slug, 'map', 'public')); },
    async available() { return new Set((await manifest()).agencies); },
    async meta() { return new Map(Object.entries((await get<Record<string, McpAgencyMeta>>(splitPaths.meta)) ?? {})); },
    async routeFeatures() { return null; },
    async stops(slug) {
      const stops = await get<SplitStop[]>(splitPaths.stops(slug));
      return stops ? stops.map(([id, name, lon, lat, routeIds, parent, routePeriodBits]): McpStop => ({ id, name, lon, lat, routeIds, ...(parent ? { parent } : {}), ...(routePeriodBits ? { routePeriodBits } : {}) })) : null;
    },
    async stoppedRoutes(slug) { return (await get<Record<string, McpStoppedRoute[]>>(splitPaths.stoppedRoutes))?.[slug] ?? null; },
    async ordinaryDays(slug) { const lines = (await get<OrdinaryDaysFile>(splitPaths.ordinaryDays))?.[slug]; return lines ? unpackOrdinaryDays(lines) : null; },
    async routeLastDays(slug) { return (await get<Record<string, Record<string, string>>>(splitPaths.routeLastDays))?.[slug] ?? null; },
    async agenciesWithStopped() { return new Set(Object.keys((await get<Record<string, McpStoppedRoute[]>>(splitPaths.stoppedRoutes)) ?? {})); },
    // CIV-7507: the daily job sends this one after the release's other files, with nothing else changed, so it is read again every so often. A read that fails keeps the last one.
    async serviceDates() {
      if (dates && Date.now() - dates.at < SERVICE_DATES_KEPT_MS) return dates.table;
      memo.delete(splitPaths.serviceDates);
      try { dates = { at: Date.now(), table: await get<ServiceDateTable>(splitPaths.serviceDates) }; } catch (e) { if (!dates) throw e; }
      return dates.table;
    },
    async index() { return null; },
    async historyIndex(slug) { return get<Array<[string, string | null]>>(splitPaths.historyIndex(slug)); },
    async historyRoute(slug, i) { return get<McpHistoryRoute>(splitPaths.historyRoute(slug, i)); },
    async historyNetwork(slug) { return get<HistoryNetwork>(splitPaths.historyNetwork(slug)); },
    async historyYears() { return get<Record<string, number[]>>(splitPaths.historyYears); },
    async comparison(slug) { return get<StudioBeforeAfterFile>(splitPaths.comparison(slug)); },
    async vehicles(slug) { return get<StudioVehiclesFile>(splitPaths.vehicles(slug)); },
    async stopEdges(slug) { return get<AgencyStopEdges>(splitPaths.stopEdges(slug)); },
    async timetableIndex(slug) { return get<TimetableIndex>(splitPaths.timetableIndex(slug)); },
    async timetableShard(slug, n) { return (await get<TimetableShard>(splitPaths.timetableShard(slug, n)))?.places ?? null; },
    async summaries(slug, day) { return get<RouteSummary[]>(splitPaths.summary(slug, day)); },
    async routeRows(slug, day, key) { return (await get<SplitRows>(splitPaths.rows(slug, day, key)))?.rows ?? null; },
    unkept: {
      async routeRows(slug, day, key) { return (await pass<SplitRows>(splitPaths.rows(slug, day, key)))?.rows ?? null; },
      async timetableShard(slug, n) { return (await pass<TimetableShard>(splitPaths.timetableShard(slug, n)))?.places ?? null; },
    },
    async stopNames(slug, day, key) { return (await get<SplitRows>(splitPaths.rows(slug, day, key)))?.names ?? null; },
    async stopParents(slug, day, key) { return (await get<SplitRows>(splitPaths.rows(slug, day, key)))?.parents ?? {}; },
    async routeNames(slug) { return get<Array<[string, string, string | null, string]>>(splitPaths.routeNames(slug)); },
    async rankAgencies() { return get<RankAgency[]>(splitPaths.rankAgencies); },
    async rankWaits(day) { return get<Record<string, Array<Array<RankWait>>>>(splitPaths.rankWaits(day)); },
    async rankLabels(slug) { return get<Partial<Record<DayType, RouteLabel[]>>>(splitPaths.rankLabels(slug)); },
    async rankLabelsDay(day) { return get<Record<string, RouteLabel[]>>(splitPaths.rankLabelsDay(day)); },
    async routeNameText() { return get<Record<string, string>>(splitPaths.routeNameText); },
    async agencyPlaces() { return get<Record<string, Array<[number, number]>>>(splitPaths.places); },
    evict(slug) { for (const k of [...memo.keys()]) if (k.startsWith(`agencies/${slug}/`)) memo.delete(k); },
  };
}
