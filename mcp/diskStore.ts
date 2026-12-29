/**
 * The local Atlas Studio MCP store (CIV-1840): reads the files on this Mac, exactly as the server did before the store
 * existed. Newest release cache first (tmp/agency-pages-cache/<release>/), then local dry-run output
 * (tmp/process-preview/<slug>/); ATLAS_MCP_DATA_DIR points at another folder.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parentAgency } from '../shared/parentAgencyList';
import type { StudioBeforeAfterFile } from '../shared/studioBeforeAfter';
import type { AgencyStopEdges } from '../shared/stopEdges';
import { studioVehiclesFileName, type StudioVehiclesFile } from '../shared/studioVehicles';
import { buildHistoryNetwork } from './historyNetwork';
import { placeCoords, splitTimetable, type Timetable, type TimetableIndex, type TimetableShard } from '../shared/timetable';
import type { AtlasStore, IndexedAgency, McpAgency, McpAgencyMeta, McpFeature, McpHistoryAgency, McpStop, McpStoppedRoute } from '../shared/mcpStore';
import { stopPeriodBitsOf } from '../shared/mcpStore';
import { ordinaryDaysOf, type OrdinaryService } from '../shared/ordinaryDays';
import type { DayType } from '../shared/rules/days';
import { agencyShows } from '../shared/agencyShows.js';
import { isRouteFeature, isStopFeature } from '../shared/routeGeometry.js';

/** The Atlas checkout the server reads (this file's repo by default). */
export const ATLAS_ROOT = resolve(process.env.ATLAS_ROOT ?? join(import.meta.dirname, '..'));

/** The newest schedule file on this Mac for an agency (Atlas-worktrees/_feeds/<slug>/), or null. */
export function feedFile(slug: string): string | null {
  const root = process.env.ATLAS_MCP_FEEDS_DIR ?? join(ATLAS_ROOT, '..', 'Atlas-worktrees', '_feeds');
  const dir = join(root, slug);
  if (!existsSync(dir)) return null;
  // Files are named by the date their service runs to (20271008-fresh.zip): the latest date is the newest schedule.
  // A copy made later can have a newer modified time than a newer schedule (Kingston), so the name decides, then the time.
  const dateOf = (n: string) => /^(\d{8})/.exec(n)?.[1] ?? '';
  const zips = readdirSync(dir).filter(n => n.endsWith('.zip'))
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || statSync(join(dir, a)).mtimeMs - statSync(join(dir, b)).mtimeMs);
  return zips.length ? join(dir, zips[zips.length - 1]) : null;
}

/**
 * A file Studio built for an agency (tmp/studio/<name>): in this checkout, else in the bundle worktree where Studio's dev
 * server builds them. One lookup for every tool, so schedule_changes and buses_needed agree on what exists (#1616).
 */
export function studioFile(name: string): string | null {
  for (const dir of [join(ATLAS_ROOT, 'tmp', 'studio'), join(ATLAS_ROOT, '..', 'Atlas-worktrees', 'bundle', 'tmp', 'studio')]) {
    const file = join(dir, name);
    if (existsSync(file)) return file;
  }
  return null;
}

type RouteFile = { features: Array<{ geometry: { type: string; coordinates?: [number, number] } | null; properties: Record<string, unknown> }>; stoppedRoutes?: McpStoppedRoute[]; ordinaryService?: OrdinaryService; routeLastDates?: Record<string, string> };

/**
 * Each agency with a route file on disk, and where it is. `releaseCache: false` leaves out the release cache
 * (tmp/agency-pages-cache), for the local server's cloud-first store: published data comes from the cloud (CIV-2014).
 */
export function routeFiles({ releaseCache = true }: { releaseCache?: boolean } = {}): Map<string, string> {
  const out = new Map<string, string>();
  const add = (slug: string, file: string) => { if (!out.has(slug) && existsSync(file)) out.set(slug, file); };
  const override = process.env.ATLAS_MCP_DATA_DIR;
  const dirs: Array<{ dir: string; nested: boolean }> = [];
  if (override) dirs.push({ dir: resolve(override), nested: false }, { dir: resolve(override), nested: true });
  const cache = join(ATLAS_ROOT, 'tmp/agency-pages-cache');
  if (releaseCache && existsSync(cache)) {
    const newest = readdirSync(cache).map(d => join(cache, d)).filter(d => statSync(d).isDirectory()).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
    if (newest) dirs.push({ dir: newest, nested: false });
  }
  dirs.push({ dir: join(ATLAS_ROOT, 'tmp/process-preview'), nested: true });
  for (const { dir, nested } of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (nested) add(name, join(dir, name, `${name}.json`));
      else if (/^[a-z0-9-]+\.json$/.test(name) && !/-(stops|corridors|trips|stops-meta|sections|stop-edges|stretches|shape-anomalies)\.json$/.test(name)) add(name.slice(0, -5), join(dir, name));
    }
  }
  return out;
}

/** The release the route files on disk belong to: the name of the newest release cache folder (release-xxxx), or null when they come from local dry-run output. */
export function cachedReleaseId(): string | null {
  const cache = join(ATLAS_ROOT, 'tmp/agency-pages-cache');
  if (!existsSync(cache)) return null;
  const newest = readdirSync(cache).map(d => join(cache, d)).filter(d => statSync(d).isDirectory()).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  return newest ? newest.split('/').pop()! : null;
}

/** Where the ranking index sits: next to the route files it was built from, so a new release gets a new index. */
export function indexFile(): string | null {
  const any = [...routeFiles().values()][0];
  return any ? join(dirname(any), '_mcp-index.json') : null;
}

/** Writes the ranking index next to the route files (mcp/buildIndex.ts). */
export function writeIndexFile(index: IndexedAgency[]): string | null {
  const file = indexFile();
  if (file) writeFileSync(file, JSON.stringify(index));
  return file;
}

export function diskStore({ releaseCache = true }: { releaseCache?: boolean } = {}): AtlasStore & { allHistory(): Promise<McpHistoryAgency[] | null> } {
  let catalog: McpAgency[] | null = null;
  let meta: Map<string, McpAgencyMeta> | null = null;
  let index: IndexedAgency[] | null = null;
  let history: McpHistoryAgency[] | null = null;
  // The route file list, scanned once per store: a build reads it for every agency (route file, timetable and stop
  // edges), and rescanning the folder each time reread thousands of names. available() rescans, so a folder that
  // gains a file while this store lives is still listed as before.
  let files: Map<string, string> | null = null;
  const fileMap = (refresh = false): Map<string, string> => {
    if (refresh || !files) files = routeFiles({ releaseCache });
    return files;
  };
  // CIV-3205: an agency's timetable, next to its route file (<slug>-timetable.json), split as the release splits it.
  const timetables = new Map<string, { index: TimetableIndex; shards: TimetableShard[] } | null>();
  const timetableOf = async (slug: string) => {
    if (!timetables.has(slug)) {
      const file = fileMap().get(slug)?.replace(/\.json$/, '-timetable.json');
      timetables.set(slug, file && existsSync(file) ? splitTimetable(JSON.parse(readFileSync(file, 'utf8')) as Timetable, placeCoords(await store.stops(slug))) : null);
    }
    return timetables.get(slug)!;
  };
  const allHistory = async (): Promise<McpHistoryAgency[] | null> => {
    if (history) return history;
    const file = process.env.ATLAS_MCP_HISTORY_FILE ?? join(ATLAS_ROOT, 'tmp/history-cache/history-config.json');
    if (!existsSync(file)) return null;
    const j = JSON.parse(readFileSync(file, 'utf8'));
    history = (Array.isArray(j) ? j : j.agencies) as McpHistoryAgency[];
    return history;
  };
  const features = new Map<string, RouteFile['features']>();
  const stopLists = new Map<string, McpStop[]>();
  const stopped = new Map<string, McpStoppedRoute[]>();
  const ordinary = new Map<string, Record<string, DayType[]> | null>();
  const lastDays = new Map<string, Record<string, string> | null>();
  /** A route file read once. Features and stops come from one read, as before. */
  const read = (slug: string): RouteFile['features'] | null => {
    if (!features.has(slug)) {
      const file = fileMap().get(slug);
      if (!file) return null;
      const j = JSON.parse(readFileSync(file, 'utf8')) as RouteFile;
      features.set(slug, j.features);
      stopped.set(slug, j.stoppedRoutes ?? []);
      lastDays.set(slug, j.routeLastDates ?? null);
      ordinary.set(slug, j.ordinaryService ? ordinaryDaysOf(j.ordinaryService) : null);
    }
    return features.get(slug)!;
  };
  const store: AtlasStore & { allHistory(): Promise<McpHistoryAgency[] | null> } = {
    freeReads: true,
    async catalog() {
      catalog ??= (JSON.parse(readFileSync(join(ATLAS_ROOT, 'public/data/catalog-public.json'), 'utf8')) as { agencies: McpAgency[] }).agencies.filter(a => agencyShows(a.slug, 'map', 'public'));
      return catalog;
    },
    async available() { return new Set(fileMap(true).keys()); },
    async meta() {
      if (!meta) {
        meta = new Map();
        for (const a of await this.catalog()) {
          let cfg: { shortName?: string; parentAgency?: string; timezone?: string; formerNames?: string[]; fullNames?: string[]; searchAliases?: string[]; directionLabels?: Record<string, Record<string, string>>; directionHeadsigns?: Record<string, Record<string, string>>; lastOpenStopNames?: boolean } = {};
          try { cfg = JSON.parse(readFileSync(join(ATLAS_ROOT, 'config/agencies', `${a.slug}.json`), 'utf8')); } catch { /* no config */ }
          meta.set(a.slug, { shortName: String(cfg.shortName ?? ''), parentAgency: cfg.parentAgency ? parentAgency(cfg.parentAgency)?.name ?? cfg.parentAgency : null, timezone: cfg.timezone ?? null, ...(cfg.formerNames?.length ? { formerNames: cfg.formerNames } : {}), ...(cfg.fullNames?.length ? { fullNames: cfg.fullNames } : {}), ...(cfg.searchAliases?.length ? { searchAliases: cfg.searchAliases } : {}), ...(cfg.directionLabels && Object.keys(cfg.directionLabels).length ? { directionLabels: cfg.directionLabels } : {}), ...(cfg.directionHeadsigns && Object.keys(cfg.directionHeadsigns).length ? { directionHeadsigns: cfg.directionHeadsigns } : {}), ...(cfg.lastOpenStopNames === true ? { lastOpenStopNames: true } : {}) });
        }
      }
      return meta;
    },
    async routeFeatures(slug) { return (read(slug)?.filter(isRouteFeature) as McpFeature[] | undefined) ?? null; },
    async stops(slug) {
      const all = read(slug);
      if (!all) return null;
      // Made once: the TTC's list takes a moment, and making Studio's files asks for it for every route (CIV-7530).
      if (!stopLists.has(slug)) stopLists.set(slug, all.filter(isStopFeature).map((f): McpStop => ({
        id: String(f.properties.stopId), name: String(f.properties.stopName ?? ''), lon: f.geometry!.coordinates![0], lat: f.geometry!.coordinates![1], routeIds: ((f.properties.routeIds as string[] | undefined) ?? []).map(String), ...(f.properties.parentStation ? { parent: String(f.properties.parentStation) } : {}), ...stopPeriodBitsOf(f.properties),
      })));
      return [...stopLists.get(slug)!];
    },
    async stoppedRoutes(slug) { read(slug); return stopped.get(slug) ?? null; },
    async ordinaryDays(slug) { read(slug); return ordinary.get(slug) ?? null; },
    async routeLastDays(slug) { read(slug); return lastDays.get(slug) ?? null; },
    async index() {
      if (index) return index;
      const file = indexFile();
      if (!file || !existsSync(file)) return null;
      index = JSON.parse(readFileSync(file, 'utf8')) as IndexedAgency[];
      return index;
    },
    async historyIndex(slug) {
      const ag = (await allHistory())?.find(a => a.slug === slug);
      return ag ? ag.routes.map(r => [r.routeShortName, r.routeName ?? null]) : null;
    },
    async historyRoute(slug, i) { return (await allHistory())?.find(a => a.slug === slug)?.routes[i] ?? null; },
    async comparison(slug) {
      const file = studioFile(`${slug}-before-after.json`);
      return file ? JSON.parse(readFileSync(file, 'utf8')) as StudioBeforeAfterFile : null;
    },
    async vehicles(slug) {
      const file = studioFile(studioVehiclesFileName(slug));
      return file ? JSON.parse(readFileSync(file, 'utf8')) as StudioVehiclesFile : null;
    },
    async stopEdges(slug) {
      const file = fileMap().get(slug)?.replace(/\.json$/, '-stop-edges.json');
      return file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as AgencyStopEdges : null;
    },
    async timetableIndex(slug) { return (await timetableOf(slug))?.index ?? null; },
    async timetableShard(slug, n) { return (await timetableOf(slug))?.shards[n]?.places ?? null; },
    async newestFeedName(slug) { const f = feedFile(slug); return f ? basename(f) : null; },
    allHistory,
    // CIV-3206: built from the History file this checkout reads, as the release build builds it.
    async historyNetwork(slug) { const ag = (await allHistory())?.find(x => x.slug === slug); return ag ? buildHistoryNetwork(ag) : null; },
    evict(slug) { features.delete(slug); stopLists.delete(slug); stopped.delete(slug); ordinary.delete(slug); timetables.delete(slug); },
  };
  return store;
}
