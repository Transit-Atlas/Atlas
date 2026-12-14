/**
 * Builds shared/data/agency-pages.json: the per-agency numbers behind the /agencies/<slug> pages.
 *
 * READ ONLY against the published data release (release.json plus each agency's route file);
 * nothing is written to R2. It is a heavy run (every public agency's full route file, around
 * 1.5 GB in total), so it is NOT part of `npm run build`. Run it after a data release, throttled:
 *
 *   nice -n 15 npx tsx scripts/build/build-agency-page-summaries.ts [slug ...]
 *
 * Each release route file is downloaded once into tmp/agency-pages-cache/<releaseId>/ and read from
 * there on later runs, so a run stopped by a fetch outage (on 2026-10-17 every fetch failed for
 * minutes after about 280 agencies) keeps what it got: run it again and only the missing files are
 * fetched. A file is saved only once fully read, so a partial download is never cached. Older
 * releases' cache folders are deleted at the start. `--no-cache` reads straight from the release.
 *
 * Passing slugs refreshes only those agencies and keeps the rest of the file. `--identity-only` just
 * re-reads names, cities and short names from config (no network). `--derived-only` (CIV-4914) rewrites only the files
 * that follow from the committed agency-pages.json (agency-page-slugs, page renames, atlas-coverage, area-page-slugs,
 * former-slugs and vercel.json's redirects) with this checkout's code: no network, no config read, agency-pages.json
 * itself untouched. The bot PRs run it on current main, so the counts follow main's rules, not the building commit's.
 * publish-data-release runs this automatically after a release goes public, failure-safe. The build reads the
 * committed file, so it works with R2 unreachable.
 *
 * Numbers are the map's own: a route's headway for a period is the value the frequency filter
 * compares (via routeListDisplay): the stretch selector's routeFilterHeadwayByPeriod, with the low end
 * of its range (stretchPeriodRange) kept as `shared` for the page text ("8–25 min"), or for releases
 * without it the worst direction's routeFilterHeadway. routeListDisplay also decides when a route
 * shows "limited" or no number. Nothing new is measured here; the service span is just
 * the first and last hour that the published per-hour headways cover on weekdays.
 */
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/config';
import { earliestFeedExpiry, type SupplementalFeedExpiryEntry } from '../../shared/feedAvailability';
import { effectiveMode } from '../../shared/modes';
import { routeGroupKey } from '../../shared/routeGroupKey';
import { normalizeRouteFilterFeatures } from '../../shared/routeHeadwayFilter';
import { routeReading } from '../../shared/routeReading';
import { hourlyHeadways, type WithHours } from '../../shared/routeReadingFields';
import type { ShapeProperties } from '../../src/hooks/useAgencyData';
import type { AgencyPageIdentity, AgencyPageRoute, AgencyPageSummary, AgencyPageSummaries } from '../../shared/agencyPages';
import { agencyShortLabel, trimRedundantCity } from '../../shared/agencyPages';
import { computeConnections, extractStops, type AgencyStops } from './agency-connections';
import { countryForRegion } from '../../shared/regionCountry';
import { agencyNames } from '../../shared/agencyName';
import { agencyShowsPublicly } from '../../shared/agencyShows';
import { compareRouteNumber } from '../../shared/sortCompare';
import { areasForStops, type AreaBoundaries } from '../../shared/areaBoundaries';
import { writeAreaPageList } from '../build-area-page-list';
import { atlasCoverageBySite } from '../../shared/agencyIndex';
import { writeAgencyIndexAndCatalogs } from '../agencyIndexGeneration';

const OUT = 'shared/data/agency-pages.json';
// Slugs with a page, small enough for the map bundle (the agency card links only to real pages).
const SLUGS_OUT = 'shared/data/agency-page-slugs.json';
const PAGE_RENAMES_OUT = 'shared/data/agency-page-renames.json';
// CIV-1724: how many agencies and which countries Atlas covers, for prose (shared/atlasCoverage.ts).
const COVERAGE_OUT = 'shared/data/atlas-coverage.json';
// CIV-274: official boundaries of the paged areas (scripts/build/build-area-boundaries.ts).
const BOUNDARIES = 'shared/data/area-boundaries.json';
// #1283: official boundaries of the states and provinces (scripts/build/build-region-boundaries.ts).
const REGION_BOUNDARIES = 'shared/data/region-boundaries.json';
const base = (process.env.R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '');
const only = new Set(process.argv.slice(2).filter(arg => !arg.startsWith('--')));

type CatalogAgency = AgencyPageIdentity & SupplementalFeedExpiryEntry & { lastRefreshedAt?: string | null; listingEndedOn?: string | null; displayArea?: string; timezone?: string | null; noFeedEnd?: boolean; noFeedEndRolling?: boolean; timetableChangedAt?: string | null };
type Catalog = { agencies: CatalogAgency[] };
type Feature = { geometry: { type: string }; properties: Record<string, unknown> };

// CIV-315: release route files, cached per release so an interrupted full run can resume.
const CACHE_ROOT = 'tmp/agency-pages-cache';
const useCache = !process.argv.includes('--no-cache');

/** Delete every cached release but this one (each holds about 1.5 GB). */
export function pruneReleaseCache(releaseId: string, cacheRoot: string | null = useCache ? CACHE_ROOT : null): void {
  if (!cacheRoot || !existsSync(cacheRoot)) return;
  for (const dir of readdirSync(cacheRoot)) if (dir !== releaseId) rmSync(join(cacheRoot, dir), { recursive: true, force: true });
}

type RouteFile = { features: Feature[] };
const isRouteFile = (data: unknown): data is RouteFile => Array.isArray((data as RouteFile | null)?.features);

/**
 * One agency's route file from the release: the cached copy when there is one, else fetched and
 * cached. Only a complete file (it parses and has a features array) is cached; a leftover .part file
 * from a stopped run is never read.
 */
export async function getReleaseAgency(
  release: { releaseId: string; agencyPrefix: string },
  slug: string,
  cacheRoot: string | null = useCache ? CACHE_ROOT : null,
): Promise<RouteFile> {
  const url = `${base}/${release.agencyPrefix}/${slug}.json`;
  if (!cacheRoot) return (await fetchJson(url, isRouteFile)).data;
  const dir = join(cacheRoot, release.releaseId);
  const file = join(dir, `${slug}.json`);
  if (existsSync(file)) {
    try {
      const cached: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (isRouteFile(cached)) return cached;
    } catch {
      // unreadable: fetched again below
    }
    rmSync(file, { force: true });
  }
  const { text, data } = await fetchJson(url, isRouteFile);
  mkdirSync(dir, { recursive: true });
  // Write then rename, so a run stopped mid-write never leaves a truncated file behind.
  writeFileSync(`${file}.part`, text);
  renameSync(`${file}.part`, file);
  return data;
}

/** Fetch and parse, retrying a failed request, a bad status, unparseable JSON or a failed shape check alike. */
async function fetchJson<T>(url: string, check: (data: unknown) => data is T): Promise<{ text: string; data: T }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const text = await res.text();
      const data: unknown = JSON.parse(text);
      if (!check(data)) throw new Error(`Unexpected JSON shape for ${url}`);
      return { text, data };
    } catch (err) {
      lastError = err;
      if (attempt < 4) await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastError;
}

async function getJson<T>(url: string): Promise<T> {
  return (await fetchJson(url, (data: unknown): data is T => data != null)).data;
}

export function agencyPageSummary(
  features: Feature[],
  slug: string,
  lastRefreshedAt: string | null,
  /** CIV-274: each route is tagged with the paged areas where enough of its stops are. */
  boundaries?: AreaBoundaries,
  /** #1283: and with the states and provinces, by the same rule. */
  regionBoundaries?: AreaBoundaries,
): Pick<AgencyPageSummary, 'routeCount' | 'routes' | 'span' | 'lastRefreshedAt' | 'sat' | 'sun'> {
  const lines = features.filter(f => f.geometry?.type === 'LineString' && f.properties.day === 'Weekday');
  normalizeRouteFilterFeatures(lines);
  const routes = new Map<string, AgencyPageRoute>();
  let first = Infinity;
  let last = -Infinity;
  // Per route: its direction/branch rows, so the numbers come from the shared list rule (routeListDisplay:
  // the map's number, the slower direction's; "limited" when it runs but has no trustworthy cadence).
  const rows = new Map<string, ShapeProperties[]>();
  const keyOfRouteId = new Map<string, string>();
  for (const f of lines) {
    const p = f.properties;
    const key = routeGroupKey(p.routeShortName, p.routeId);
    if (p.routeId != null) keyOfRouteId.set(String(p.routeId), key);
    const shortName = typeof p.routeShortName === 'string' ? p.routeShortName.trim() : '';
    const longName = typeof p.routeLongName === 'string' && p.routeLongName.trim() ? p.routeLongName.trim() : null;
    const prev = routes.get(key);
    routes.set(key, {
      name: prev?.name ?? (shortName || longName || String(p.routeId ?? '')),
      shortName: prev?.shortName ?? shortName,
      longName: prev?.longName ?? longName,
      mode: prev?.mode ?? effectiveMode({ routeType: p.routeType as number, routeLongName: longName, routeShortName: shortName, agencySlug: slug, bookingRequired: p.bookingRequired === true }),
      midday: null, am: null, pm: null, evening: null, overnight: null,
    });
    (rows.get(key) ?? rows.set(key, []).get(key)!).push(p as unknown as ShapeProperties);
    const hours = hourlyHeadways(p as WithHours) as Record<string, number | null> | undefined;
    for (const [h, v] of Object.entries(hours ?? {})) {
      if (v == null) continue;
      first = Math.min(first, Number(h));
      last = Math.max(last, Number(h));
    }
  }
  for (const [key, r] of routes) {
    const ps = rows.get(key)!;
    const cols = [['midday', 'midday'], ['am', 'amPeak'], ['pm', 'pmPeak'], ['evening', 'evening'], ['overnight', 'overnight']] as const;
    const limited: NonNullable<AgencyPageRoute['limited']> = [];
    const noRegular: NonNullable<AgencyPageRoute['noRegular']> = [];
    const shared: NonNullable<AgencyPageRoute['shared']> = {};
    const edge: NonNullable<AgencyPageRoute['edge']> = {};
    const text: NonNullable<AgencyPageRoute['text']> = {};
    for (const [col, period] of cols) {
      // The agency pages' bands and summaries read the filter's number (CIV-1447 left them on it; the lists read the card).
      // CIV-2953: the route's one reading (shared/routeReading.ts).
      const reading = routeReading(ps, period);
      const d = reading.filterDisplay;
      r[col] = d.headway;
      if (d.limited) limited.push(col);
      if (d.noRegular) noRegular.push(col);
      if (d.sharedHeadway != null) shared[col] = d.sharedHeadway;
      if (d.edge) edge[col] = d.edge;
      // CIV-1300: the page reads what the map's lists read (the route card), where that differs from the filter's number.
      const shown = reading.text(true);
      if (shown != null && shown !== reading.filterText(true)) text[col] = shown;
    }
    if (limited.length) r.limited = limited;
    if (noRegular.length) r.noRegular = noRegular;
    if (Object.keys(shared).length) r.shared = shared;
    if (Object.keys(edge).length) r.edge = edge;
    if (Object.keys(text).length) r.text = text;
  }
  if (boundaries || regionBoundaries) {
    // A route's stops: the stop points that list it, over every direction and branch it runs on weekdays.
    const stopsOf = new Map<string, Array<[number, number]>>();
    for (const f of features) {
      if (f.geometry?.type !== 'Point') continue;
      const c = (f.geometry as unknown as { coordinates?: [number, number] }).coordinates;
      if (!Array.isArray(c) || c.length < 2) continue;
      const keys = new Set(((f.properties.routeIds as string[] | undefined) ?? []).map(id => keyOfRouteId.get(String(id))).filter((k): k is string => !!k));
      for (const k of keys) (stopsOf.get(k) ?? stopsOf.set(k, []).get(k)!).push([c[0], c[1]]);
    }
    for (const [key, r] of routes) {
      if (boundaries) r.areas = areasForStops(stopsOf.get(key) ?? [], boundaries);
      if (regionBoundaries) r.regions = areasForStops(stopsOf.get(key) ?? [], regionBoundaries);
    }
  }
  const hasDay = (day: string) => features.some(f => f.geometry?.type === 'LineString' && f.properties.day === day
    && Object.values((hourlyHeadways(f.properties as WithHours) as Record<string, number | null> | undefined) ?? {}).some(v => v != null));
  const list = [...routes.values()].sort((a, b) => compareRouteNumber(a.name, b.name, a.longName, b.longName));
  return {
    routeCount: list.length,
    routes: list,
    span: Number.isFinite(first) ? { first, last } : null,
    lastRefreshedAt,
    sat: hasDay('Saturday'),
    sun: hasDay('Sunday'),
  };
}

/** The agency's own config file: the source for its short name, label place and primary area. */
function readConfig(slug: string): { shortName?: string; labelPlace?: string; displayArea?: string; parentAgency?: string; pageSlug?: string; pageTitleQualifier?: string } {
  try {
    return JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8'));
  } catch {
    return {};
  }
}

/** Primary city: the config's displayArea when set, else the first city the agency lists. */
export function primaryCity(a: { displayArea?: string; cities?: string[]; region?: string; name: string }): string {
  return a.displayArea?.trim() || a.cities?.[0]?.split(',')[0]?.trim() || a.region || a.name;
}

/**
 * "TTC (Toronto)": short name (else the display name) plus a place in brackets.
 * - `labelPlace` in the agency config wins ("YRT (York Region)"); an empty one drops the bracket.
 * - Otherwise the place is the config's displayArea, else the first city the agency lists, but that
 *   city is dropped when the name already names a region, county or district ("Durham Region
 *   Transit"), since the first city is then often just where the stops happen to be densest.
 */
export function displayNameFor(a: CatalogAgency & { shortName?: string; labelPlace?: string }): string {
  const { primary, secondary } = agencyNames({ name: a.name, cities: a.cities, displayArea: a.displayArea }).card;
  const base = a.shortName ?? primary;
  if (a.labelPlace !== undefined) return trimRedundantCity(a.labelPlace ? `${base} (${a.labelPlace})` : base);
  if (a.shortName) return trimRedundantCity(`${a.shortName} (${primaryCity(a)})`);
  if (!a.displayArea && REGIONAL_NAME.test(primary)) return primary;
  return trimRedundantCity(secondary ? `${primary} (${secondary})` : primary);
}

const REGIONAL_NAME = /\b(Region|Regional|County|Counties|District|Area|Corridor|Municipality|Rural)\b/i;

function identityFor(a: CatalogAgency) {
  const cfg = readConfig(a.slug);
  const full = { ...a, shortName: cfg.shortName, labelPlace: cfg.labelPlace, displayArea: cfg.displayArea ?? a.displayArea };
  return {
    slug: a.slug,
    name: a.name,
    region: a.region,
    displayName: displayNameFor(full),
    city: primaryCity(full),
    country: countryForRegion(a.region) ?? undefined,
    center: a.center,
    bbox: a.bbox,
    websiteUrl: a.websiteUrl,
    // CIV-1277: its parent agency, and the page URL and title qualifier of a member whose slug the parent's page takes.
    ...(cfg.parentAgency ? { parentAgency: cfg.parentAgency } : {}),
    ...(cfg.pageSlug ? { pageSlug: cfg.pageSlug } : {}),
    ...(cfg.pageTitleQualifier ? { pageTitleQualifier: cfg.pageTitleQualifier } : {}),
    // Every feed's end, as the map reads it (earliestFeedExpiry): a supplemental rail feed that ends first ends the page's schedule too.
    validThrough: earliestFeedExpiry(a),
    ...(a.timezone ? { timezone: a.timezone } : {}),
    ...(a.listingEndedOn ? { listingEndedOn: a.listingEndedOn } : {}),
    // CIV-3115: no end date given, and when the timetable last changed.
    ...(a.noFeedEnd ? { noFeedEnd: true } : {}),
    ...(a.noFeedEnd && a.noFeedEndRolling ? { noFeedEndRolling: true } : {}),
    ...(a.timetableChangedAt ? { timetableChangedAt: a.timetableChangedAt } : {}),
  };
}

/** Write via a temp file and rename, so a crash never leaves a half-written summary. */
function writeAtomic(file: string, contents: string): void {
  writeFileSync(`${file}.tmp`, contents);
  renameSync(`${file}.tmp`, file);
}

function writeOutputs(out: AgencyPageSummaries): void {
  writeAtomic(OUT, JSON.stringify(out) + '\n');
  // Every agency gets a page, including ones with no regular midday service (CIV-965).
  writeAtomic(SLUGS_OUT, JSON.stringify(out.agencies.map(a => a.slug)) + '\n');
  // CIV-1277: members whose page moved off their slug, for every agency page link (shared/pagePaths.ts).
  writeAtomic(PAGE_RENAMES_OUT, JSON.stringify(Object.fromEntries(out.agencies.filter(a => a.pageSlug).map(a => [a.slug, a.pageSlug]).sort(([x], [y]) => x!.localeCompare(y!)))) + '\n');
  writeAtomic(COVERAGE_OUT, JSON.stringify(atlasCoverageBySite(out.agencies)) + '\n');
  // Which areas have a page follows from the agencies (two or more): the map card's list and the vercel.json redirects.
  writeAreaPageList(out);
}

/**
 * CIV-4717: the beta catalog the pages are built from, generated from config/agencies first (it only rewrites files that
 * changed), so the build no longer fails on a checkout where `npm run build:agency-data` hasn't run.
 */
export function readBetaCatalog(root = '.'): Catalog {
  mkdirSync(join(root, 'public/data'), { recursive: true });
  writeAgencyIndexAndCatalogs(root);
  return JSON.parse(readFileSync(join(root, 'public/data/catalog-beta.json'), 'utf8')) as Catalog;
}

/**
 * CIV-5515 (#1715): the release carries only agencies the public site shows, so a preview-only agency (Metz, shows: preview)
 * 404'd on every publish and was logged as a failure "kept from the previous run". Split them out before fetching: the targets
 * are fetched; a preview-only agency keeps its previous entry (beta builds still list it) and is neither fetched nor counted as failed.
 */
export function splitReleaseTargets<T extends { slug: string } & Parameters<typeof agencyShowsPublicly>[0]>(agencies: T[], only: ReadonlySet<string>): { targets: T[]; preview: T[] } {
  const targets: T[] = [];
  const preview: T[] = [];
  for (const a of agencies) {
    if (only.size > 0 && !only.has(a.slug)) continue;
    (agencyShowsPublicly(a) ? targets : preview).push(a);
  }
  return { targets, preview };
}

async function main() {
  // CIV-4914 (#2336): a bot PR built its files on an older commit, so atlas-coverage.json counted by the old rules.
  if (process.argv.includes('--derived-only')) {
    if (!existsSync(OUT)) throw new Error(`No ${OUT} to derive from`);
    writeOutputs(JSON.parse(readFileSync(OUT, 'utf8')) as AgencyPageSummaries);
    console.log(`Rewrote the files derived from ${OUT}`);
    return;
  }
  const catalog = readBetaCatalog();
  const previous: AgencyPageSummaries | null = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
  const boundaries: AreaBoundaries | undefined = existsSync(BOUNDARIES) ? JSON.parse(readFileSync(BOUNDARIES, 'utf8')) : undefined;
  const regionBoundaries: AreaBoundaries | undefined = existsSync(REGION_BOUNDARIES) ? JSON.parse(readFileSync(REGION_BOUNDARIES, 'utf8')) : undefined;

  // --identity-only: refresh names, cities and short names from config with no network.
  if (process.argv.includes('--identity-only')) {
    if (!previous) throw new Error(`No ${OUT} to update`);
    const byslug = new Map(catalog.agencies.map(a => [a.slug, a]));
    writeOutputs({ ...previous, agencies: previous.agencies.map(p => (byslug.has(p.slug) ? { ...p, ...identityFor(byslug.get(p.slug)!) } : p)) });
    console.log(`Updated names and cities for ${previous.agencies.length} agencies in ${OUT}`);
    return;
  }

  const release = await getJson<{ releaseId: string; generatedAt: string; agencyPrefix: string }>(`${base}/atlas/release.json?t=${Date.now()}`);
  pruneReleaseCache(release.releaseId);
  const prevBySlug = new Map((previous?.agencies ?? []).map(a => [a.slug, a]));
  const keep = new Map(only.size && previous ? previous.agencies.map(a => [a.slug, a]) : []);
  const { targets, preview } = splitReleaseTargets(catalog.agencies, only);
  const results = new Map<string, AgencyPageSummary>();
  for (const a of preview) {
    const old = prevBySlug.get(a.slug);
    if (old) results.set(a.slug, { ...old, ...identityFor(a) });
    console.log(`skipped (preview) ${a.slug}: not in the public release${old ? '; kept its previous entry' : ''}`);
  }
  const stopsCache = new Map<string, AgencyStops>();
  const failed: string[] = [];
  const kept: string[] = [];
  let done = 0;
  const queue = [...targets];
  async function worker() {
    for (let a = queue.shift(); a; a = queue.shift()) {
      try {
        const data = await getReleaseAgency(release, a.slug);
        const { stopCount, stops } = extractStops(data.features);
        stopsCache.set(a.slug, stops);
        results.set(a.slug, { ...identityFor(a), ...agencyPageSummary(data.features, a.slug, a.lastRefreshedAt ?? null, boundaries, regionBoundaries), stops: stopCount });
      } catch (err) {
        // Keep the previous numbers for an agency that failed, rather than dropping its page.
        failed.push(a.slug);
        const old = prevBySlug.get(a.slug);
        if (old) { results.set(a.slug, { ...old, ...identityFor(a) }); kept.push(a.slug); }
        console.warn(`FAILED ${a.slug}: ${(err as Error).message}${old ? ' (kept the previous numbers)' : ''}`);
      }
      if (++done % 25 === 0) console.log(`${done}/${targets.length}`);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  // A mostly failed run means the data was unreachable, not that agencies are gone: write nothing.
  if (failed.length > Math.max(5, targets.length * 0.1)) {
    throw new Error(`${failed.length} of ${targets.length} agencies failed; summary files left untouched${useCache ? ` (the ${targets.length - failed.length} fetched are cached: run again to fetch only the rest)` : ''}`);
  }
  // Connections: needs every nearby agency's stops. A full run already has them all; a limited run also
  // loads the agencies whose bounding box touches a target's.
  const t0 = Date.now();
  if (only.size) {
    const pad = 0.02;
    const touches = (x: CatalogAgency, y: CatalogAgency) => !!x.bbox && !!y.bbox
      && x.bbox[0] - pad <= y.bbox[2] && x.bbox[2] + pad >= y.bbox[0] && x.bbox[1] - pad <= y.bbox[3] && x.bbox[3] + pad >= y.bbox[1];
    const near = catalog.agencies.filter(b => !stopsCache.has(b.slug) && targets.some(t => touches(t, b)));
    const nearQueue = [...near];
    await Promise.all([0, 1, 2].map(async () => {
      for (let b = nearQueue.shift(); b; b = nearQueue.shift()) {
        try {
          const data = await getReleaseAgency(release, b.slug);
          stopsCache.set(b.slug, extractStops(data.features).stops);
        } catch (err) {
          console.warn(`neighbour ${b.slug} skipped for connections: ${(err as Error).message}`);
        }
      }
    }));
  }
  const names = new Map(catalog.agencies.map(a => [a.slug, agencyShortLabel({ displayName: identityFor(a).displayName })]));
  const connections = computeConnections(stopsCache, results.keys(), slug => names.get(slug) ?? slug);
  for (const [slug, list] of connections) {
    const r = results.get(slug)!;
    if (list.length) r.connections = list; else delete r.connections;
  }
  console.log(`Connections for ${connections.size} agencies in ${((Date.now() - t0) / 1000).toFixed(1)}s from ${stopsCache.size} loaded agencies`);
  const merged = new Map([...keep, ...results]);
  const out: AgencyPageSummaries = {
    releaseId: release.releaseId,
    generatedAt: release.generatedAt,
    agencies: [...merged.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
  };
  writeOutputs(out);
  console.log(`Wrote ${OUT}: ${out.agencies.length} agencies, release ${release.releaseId}${kept.length ? `; ${kept.length} kept from the previous run: ${kept.join(', ')}` : ''}${failed.length > kept.length ? `; ${failed.length - kept.length} failed with no previous entry: ${failed.filter(s => !kept.includes(s)).join(', ')}` : ''}`);
}

if (process.argv[1]?.endsWith('build-agency-page-summaries.ts')) await main();
