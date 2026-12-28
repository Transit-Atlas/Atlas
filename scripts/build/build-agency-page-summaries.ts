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
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_POINTER_KEY } from '../../shared/rules/paths';
import type { AgencyPageSummary, AgencyPageSummaries } from '../../shared/agencyPages';
import { agencyShortLabel } from '../../shared/agencyPages';
import { computeConnections, extractStops, type AgencyStops } from './agency-connections';
import { agencyShowsPublicly } from '../../shared/agencyShows';
import type { AreaBoundaries } from '../../shared/areaBoundaries';
import { writeAreaPageList } from '../build-area-page-list';
import { atlasCoverageBySite } from '../../shared/agencyIndex';
import { writeAgencyIndexAndCatalogs } from '../agencyIndexGeneration';
import { getReleaseAgency, readReleaseJson, pruneReleaseCache, useCache } from './agencyPageRelease';
import { agencyPageSummary } from './agencyPageSummary';
import { identityFor, type CatalogAgency } from './agencyPageIdentity';
import { type AgencyFilePointer } from '../../shared/agencyReuse';
import { agencyTodayYmd } from '../../shared/feedAvailability';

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
const only = new Set(process.argv.slice(2).filter(arg => !arg.startsWith('--')));

type Catalog = { agencies: CatalogAgency[] };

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

  const release = await readReleaseJson<AgencyFilePointer & { generatedAt: string }>(RELEASE_POINTER_KEY);
  pruneReleaseCache(release.releaseId);
  const prevBySlug = new Map((previous?.agencies ?? []).map(a => [a.slug, a]));
  const keep = new Map(only.size && previous ? previous.agencies.map(a => [a.slug, a]) : []);
  const { targets, preview } = splitReleaseTargets(catalog.agencies, only);
  const results = new Map<string, AgencyPageSummary>();
  for (const a of preview) {
    const old = prevBySlug.get(a.slug);
    if (old) results.set(a.slug, { ...old, ...identityFor(a) });
  }
  // Counted, not named (CIV-7857): the publish's log is public and these agencies aren't.
  if (preview.length) console.log(`skipped ${preview.length} agencies that aren't in the public release`);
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
        results.set(a.slug, { ...identityFor(a), ...agencyPageSummary(data.features, a.slug, a.lastRefreshedAt ?? null, boundaries, regionBoundaries, data.resumingRoutes, agencyTodayYmd(a)), stops: stopCount });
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
  if (kept.length) console.log(`::warning::${kept.length} agency pages keep their old numbers, because the release's file couldn't be read: ${kept.join(', ')}`);
  console.log(`Wrote ${OUT}: ${out.agencies.length} agencies, release ${release.releaseId}${kept.length ? `; ${kept.length} kept from the previous run: ${kept.join(', ')}` : ''}${failed.length > kept.length ? `; ${failed.length - kept.length} failed with no previous entry: ${failed.filter(s => !kept.includes(s)).join(', ')}` : ''}`);
}

if (process.argv[1]?.endsWith('build-agency-page-summaries.ts')) await main();
