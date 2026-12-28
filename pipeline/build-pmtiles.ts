import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
// loadEnv first so shared/config sees staging R2_PUBLIC_URL
import { LOADED_ENV_FILE } from './loadEnv.js';
import { putStoredJsonFile } from './compressedFiles';
import { IMMUTABLE_CACHE_CONTROL, r2Get, r2List, r2ListObjects, r2Put, r2PutFile, r2PublicUrl } from './r2';
import { BUILD_DIR, BUILT_RELEASE_FILE, RELEASE_AGENCIES_DIR, uploadedAsBuilt } from './builtRelease.js';
import { parseRunPrefixArg, stagedAgencySlugs } from './runArtifacts.js';
import { HELD_RUN_DIR, readHeldRun } from './heldRunFiles.js';
import { getAgencyArtifactUrls } from '../shared/config.js';
import { runWithConcurrency } from './utils.js';
import { runStopClustering } from './stopClustering.js';
import { prepareAgencyRouteFeaturesForTiles } from './prepareAgencyRoutesForTiles.js';
import { simplifyLine } from './geometry.js';
import { isBuiltIntoTiles } from './pmtilesCoverage.js';
import { assertRouteArtifactSchema, ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION } from '../shared/artifactSchema.js';
import { emptyAgencySections, withDayKeys, type AgencySections } from '../shared/agencySections.js';
import { AGENCY_DAY_FILES_VERSION, agencyDayFileName, splitAgencyDays } from '../shared/agencyDayFiles.js';
import { DAY_TYPES } from '../shared/rules/days.js';
import { emptyAgencyStopEdges } from '../shared/stopEdges.js';
import { RELEASE_POINTER_KEY, STRETCHES_SUFFIX } from '../shared/rules/paths.js';
import { RELEASE_TIMETABLES_VERSION, sharedTimetableKey } from '../shared/releaseTimetable.js';
import { copyTimetable, fetchBytes } from './releaseTimetableFile.js';
import { agencyReuseEnabled } from '../shared/rules/flags.js';
import { TIMETABLE_SUFFIX, type AgencyFilePointer } from '../shared/agencyReuse.js';
import { planAgencyReuse, type AgencyReusePlan } from './agencyReusePlan.js';
import { agencyReuseError, currentCodeVersion, RELEASE_STAMP_FIELD, releasePrefixOf, type ReleaseManifest } from './releaseGuard.js';
import { releasePreflight } from './releasePreflight.js';
import { planSearchIndex, readReleaseAgencies, uploadSearchIndex } from './searchIndex.js';
import { consumeDataRefreshMarker, dataRefreshGuardError, readDataRefreshMarker } from './dataRefreshMarker.js';
import { assertKnownFlags } from './cliFlags.js';
import type { Feature, FeatureCollection } from './pmtilesFeatures.js';
import { pickOverviewRouteProperties } from '../shared/pmtilesProps.js';
import { fetchJsonWithRetry } from './fetchJsonRetry.js';

console.log(`env: ${LOADED_ENV_FILE} (bucket=${process.env.R2_BUCKET_NAME ?? '?'})`);

async function writeGeoJsonFeatureCollection(filePath: string, features: Feature[]): Promise<void> {
  const stream = fs.createWriteStream(filePath, { encoding: 'utf8' });
  const write = (chunk: string): Promise<void> => new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      stream.off('drain', onDrain);
      reject(error);
    };
    const onDrain = () => {
      stream.off('error', onError);
      resolve();
    };
    stream.once('error', onError);
    if (stream.write(chunk)) {
      stream.off('error', onError);
      resolve();
    } else {
      stream.once('drain', onDrain);
    }
  });

  try {
    await write('{"type":"FeatureCollection","features":[');
    for (let i = 0; i < features.length; i++) {
      await write(`${i === 0 ? '' : ','}${JSON.stringify(features[i])}`);
    }
    await new Promise<void>((resolve, reject) => {
      stream.once('error', reject);
      stream.end(']}', resolve);
    });
  } catch (error) {
    stream.destroy();
    throw error;
  }
}

/**
 * Build the deliberately small route set used by the zoomed-out map. At those
 * zooms the user needs the network shape, not every bend in every route.
 * Every fact the filter and colour expressions read is the detailed routes' own
 * (pickOverviewRouteProperties), so a route reads the same either side of zoom 8.
 */
export function buildOverviewRoutes(routes: Feature[]): Feature[] {
  return routes.map(feature => ({
    ...feature,
    properties: pickOverviewRouteProperties(feature.properties ?? {}),
    geometry: feature.geometry?.type === 'LineString'
      ? {
          ...feature.geometry,
          coordinates: simplifyLine(feature.geometry.coordinates as number[][], 0.0015),
        }
      : feature.geometry,
  }));
}

/** Retry-After when the response gives one, else 1 s doubling (CIV-5603: the old local loop's backoff). */
const retryAfterOrDoubling = (attempt: number, res?: Response): number => {
  const retryAfter = Number(res?.headers.get('retry-after'));
  return Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
};

function fetchJson(url: string, retries = 5, missingOk = false): Promise<FeatureCollection | null> {
  return fetchJsonWithRetry<FeatureCollection>(url, { retries, missingOk, delayMs: retryAfterOrDoubling });
}

/** CIV-6457: the refresh-to-PMTiles guard: a real build needs a fresh refresh unless --allow-stale-data says otherwise. */
function checkRefreshHandoff(dryRun: boolean, allowStaleData: boolean): void {
  if (!dryRun && !allowStaleData) {
    const guardError = dataRefreshGuardError(readDataRefreshMarker());
    if (guardError) {
      throw new Error(`${guardError} Use --allow-stale-data only for an explicitly intentional repack.`);
    }
    console.log('Data refresh handoff verified; building PMTiles from freshly refreshed artifacts.');
  } else if (allowStaleData) {
    console.warn('WARNING: --allow-stale-data bypasses the refresh-to-PMTiles guard.');
  }
}

/** CIV-6457: the agencies this build reads (every one, or the --only-slug sample of a dry run). */
function selectAgencies(dryRun: boolean): { onlySlugs: string[]; agencies: any[] } {
  console.log(`Loading agency index from public/data/index.json...`);
  const index = JSON.parse(fs.readFileSync('public/data/index.json', 'utf-8')) as { agencies: any[] };
  // Local sample builds: `--dry-run --only-slug ttc --only-slug yrt` builds tiles for just those
  // agencies (a size/render check that never touches R2). The coverage check needs the full set, so
  // it is skipped for a sample.
  const onlySlugs = process.argv.flatMap((arg, i) => (arg === '--only-slug' ? [process.argv[i + 1]] : []));
  if (onlySlugs.length > 0 && !dryRun) throw new Error('--only-slug builds a partial map, so it only works with --dry-run.');
  const agencies = onlySlugs.length > 0
    ? (index.agencies || []).filter(agency => onlySlugs.includes(agency.slug))
    : index.agencies || [];
  
  console.log(`Found ${agencies.length} agencies to process.`);
  return { onlySlugs, agencies };
}

/** CIV-6457: the build folder and its empty release-agencies folder. */
function prepareBuildDirs(): { tmpDir: string; releaseAgencyDir: string } {
  const tmpDir = path.resolve(BUILD_DIR);
  fs.mkdirSync(tmpDir, { recursive: true });
  const releaseAgencyDir = path.join(tmpDir, RELEASE_AGENCIES_DIR);
  fs.rmSync(releaseAgencyDir, { recursive: true, force: true });
  fs.mkdirSync(releaseAgencyDir, { recursive: true });
  fs.rmSync(path.join(tmpDir, BUILT_RELEASE_FILE), { force: true }); // an older build's is never uploaded in place of this one's
  return { tmpDir, releaseAgencyDir };
}

interface AgencyReadContext {
  staged: Set<string>;
  sourcePrefix: string | null | undefined;
  localPreviewDir: string | null;
  /** CIV-7610: the rebuild's agency files are still on this machine, not under sourcePrefix. */
  heldFiles: boolean;
  releaseId: string;
  releaseAgencyDir: string;
  routesByAgency: Feature[][];
  stopsByAgency: Feature[][];
  failedRouteFetches: string[];
  /** CIV-7775: the agencies whose timetable is in the release. */
  timetables: string[];
}

/** CIV-6457: one agency's files: copied into the release (stamped) and its route and stop features kept in its own slot. */
async function readAgencyFiles(agency: any, agencyIndex: number, ctx: AgencyReadContext): Promise<void> {
  const { staged, sourcePrefix, heldFiles, releaseId, releaseAgencyDir, routesByAgency, stopsByAgency, failedRouteFetches } = ctx;
  const slug = agency.slug;
  // Some valid feeds do not publish feed_end_date, so refresh records an empty
  // lastFeedExpiry even though it has published the agency artifacts. Use the
  // refresh marker as the second signal instead of treating an empty expiry as
  // proof that there is nothing to include.
  if (!isBuiltIntoTiles(agency)) {
    console.log(`Skipping ${slug}: not production-visible or has no published refresh marker.`);
    return;
  }
  const arts = getAgencyArtifactUrls(slug);
  const isStaged = staged.has(slug);
  const stagedUrl = (suffix: string) => r2PublicUrl(`${sourcePrefix}/${slug}${suffix}.json`);
  const url = isStaged ? stagedUrl('') : agency.url || arts.url;
  const stopsUrl = isStaged ? stagedUrl('-stops') : agency.stopsUrl || arts.stopsUrl;
  const corridorsUrl = isStaged ? stagedUrl('-corridors') : agency.corridorsUrl || arts.corridorsUrl;
  const sectionsUrl = isStaged ? stagedUrl('-sections') : arts.sectionsUrl;
  const stopEdgesUrl = isStaged ? stagedUrl('-stop-edges') : arts.stopEdgesUrl;
  const stretchesUrl = isStaged ? stagedUrl(STRETCHES_SUFFIX) : arts.stretchesUrl;
  const localPreviewDir = isStaged && heldFiles ? path.resolve(HELD_RUN_DIR) : ctx.localPreviewDir;
  const missingStaged = (fileUrl: string) => { if (isStaged) failedRouteFetches.push(`${slug}: ${fileUrl} (staged)`); };
  console.log(`Processing agency: ${slug}...`);

  // 1. Routes
  let routeFeatures: any[] = [];
  if (url) {
    const localPath = localPreviewDir ? path.join(localPreviewDir, slug, `${slug}.json`) : null;
    const data = localPath && fs.existsSync(localPath)
      ? JSON.parse(fs.readFileSync(localPath, 'utf8')) as FeatureCollection
      : await fetchJson(url, 5);
    if (data && data.features) {
      assertRouteArtifactSchema(data, `${slug}.json`);
      routeFeatures = data.features;
      (data as unknown as Record<string, unknown>)[RELEASE_STAMP_FIELD] = releaseId;
      fs.writeFileSync(path.join(releaseAgencyDir, `${slug}.json`), JSON.stringify(data));
      // CIV-5061: the same file split by day type, so the home page's first view reads one day (agencyDayFiles.ts).
      const split = splitAgencyDays(data as unknown as Parameters<typeof splitAgencyDays>[0]);
      fs.writeFileSync(path.join(releaseAgencyDir, agencyDayFileName(slug, 'shared')), JSON.stringify(split.shared));
      for (const day of DAY_TYPES) fs.writeFileSync(path.join(releaseAgencyDir, agencyDayFileName(slug, day)), JSON.stringify(split.days[day]));
      routesByAgency[agencyIndex].push(...prepareAgencyRouteFeaturesForTiles(data.features, slug));
    } else if (!data) {
      if (isStaged) {
        missingStaged(url);
      } else if (agency.pmtilesPending) {
        console.warn(`  Skipping ${slug}: marked "pmtilesPending" (no route data published yet — excluded from fail-closed check, not from the map once it is).`);
      } else {
        failedRouteFetches.push(`${slug}: ${url}`);
      }
    }
  }

  // 2. Stops
  if (stopsUrl) {
    const localPath = localPreviewDir ? path.join(localPreviewDir, slug, `${slug}-stops.json`) : null;
    const data = localPath && fs.existsSync(localPath)
      ? JSON.parse(fs.readFileSync(localPath, 'utf8')) as FeatureCollection
      : await fetchJson(stopsUrl);
    if (data) {
      fs.writeFileSync(path.join(releaseAgencyDir, `${slug}-stops.json`), JSON.stringify(data));
      let stopFeatures: any[] = [];
      if (data.features) {
        // Old GeoJSON format
        stopFeatures = data.features;
      } else if (typeof data === 'object') {
        // New compact index format: Record<stopId, {name, lat, lon}>
        stopFeatures = Object.entries(data).map(([stopId, s]: [string, any]) => ({
          type: 'Feature',
          properties: { stopId, name: s.name || '', agencySlug: slug },
          geometry: { type: 'Point', coordinates: [parseFloat(s.lon), parseFloat(s.lat)] }
        }));
      }
      stopFeatures.forEach(f => {
        f.properties = f.properties || {};
        f.properties.agencySlug = slug;
        if (Array.isArray(f.properties.routes)) {
          f.properties.routes = f.properties.routes.join(',');
        }
        stopsByAgency[agencyIndex].push(f);
      });
    } else {
      missingStaged(stopsUrl);
    }
  }

  // 3. Corridors: published with the release for the agency JSON, but no longer drawn from tiles
  // (nothing reads a corridors tile layer), so they are not collected for the tile build.
  if (corridorsUrl) {
    const localPath = localPreviewDir ? path.join(localPreviewDir, slug, `${slug}-corridors.json`) : null;
    const data = localPath && fs.existsSync(localPath)
      ? JSON.parse(fs.readFileSync(localPath, 'utf8')) as FeatureCollection
      : await fetchJson(corridorsUrl);
    if (data && data.features) {
      fs.writeFileSync(path.join(releaseAgencyDir, `${slug}-corridors.json`), JSON.stringify(data));
    } else {
      missingStaged(corridorsUrl);
    }
  }

  // 4. Sections (CIV-321): the beta section colours' fields, kept out of the route file. An agency
  // not processed since then has none, and gets an empty one; stamped like the route file so publish
  // can check it, and with each day's fingerprint, so the app can use it with one day file (CIV-7673).
  {
    const localPath = localPreviewDir ? path.join(localPreviewDir, slug, `${slug}-sections.json`) : null;
    const data = localPath && fs.existsSync(localPath)
      ? JSON.parse(fs.readFileSync(localPath, 'utf8')) as Record<string, unknown>
      : await fetchJson(sectionsUrl, 5, !isStaged) as unknown as Record<string, unknown> | null;
    if (data && data.sections) {
      data[RELEASE_STAMP_FIELD] = releaseId;
      fs.writeFileSync(path.join(releaseAgencyDir, `${slug}-sections.json`), JSON.stringify(withDayKeys(data as unknown as AgencySections, routeFeatures)));
    } else if (!data) {
      missingStaged(sectionsUrl);
      // No sections file published yet: the release still carries an empty one (#1192).
      if (!isStaged) {
        fs.writeFileSync(path.join(releaseAgencyDir, `${slug}-sections.json`), JSON.stringify({ ...emptyAgencySections(), [RELEASE_STAMP_FIELD]: releaseId }));
      }
    }
  }

  // 5. Stop edges (CIV-4437): each row's per-stop first / last / count, fetched when a stop card opens. Stamped like the
  // sections file; an agency not processed since then gets an empty one, so the app and the MCP never request a file the
  // release lacks (the readers use the rows' own times).
  {
    const localPath = localPreviewDir ? path.join(localPreviewDir, slug, `${slug}-stop-edges.json`) : null;
    const data = localPath && fs.existsSync(localPath)
      ? JSON.parse(fs.readFileSync(localPath, 'utf8')) as Record<string, unknown>
      : await fetchJson(stopEdgesUrl, 5, !isStaged) as unknown as Record<string, unknown> | null;
    if (data && data.edges) {
      data[RELEASE_STAMP_FIELD] = releaseId;
      fs.writeFileSync(path.join(releaseAgencyDir, `${slug}-stop-edges.json`), JSON.stringify(data));
    } else if (!data) {
      missingStaged(stopEdgesUrl);
      if (!isStaged) {
        fs.writeFileSync(path.join(releaseAgencyDir, `${slug}-stop-edges.json`), JSON.stringify({ ...emptyAgencyStopEdges(), [RELEASE_STAMP_FIELD]: releaseId }));
      }
    }
  }

  // 6. Stretches (CIV-1092): the "Combine shared stretches" lines of every day type, stamped like the stop edges. An agency
  // not processed since then gets an empty collection, so the app never requests a file the release lacks.
  {
    const localPath = localPreviewDir ? path.join(localPreviewDir, slug, `${slug}${STRETCHES_SUFFIX}.json`) : null;
    const data = localPath && fs.existsSync(localPath)
      ? JSON.parse(fs.readFileSync(localPath, 'utf8')) as Record<string, unknown>
      : await fetchJson(stretchesUrl, 5, !isStaged) as unknown as Record<string, unknown> | null;
    if (data && data.features) {
      data[RELEASE_STAMP_FIELD] = releaseId;
      fs.writeFileSync(path.join(releaseAgencyDir, `${slug}${STRETCHES_SUFFIX}.json`), JSON.stringify(data));
    } else if (!data) {
      missingStaged(stretchesUrl);
      if (!isStaged) {
        fs.writeFileSync(path.join(releaseAgencyDir, `${slug}${STRETCHES_SUFFIX}.json`), JSON.stringify({ type: 'FeatureCollection', features: [], [RELEASE_STAMP_FIELD]: releaseId }));
      }
    }
  }

  // 7. Timetable (CIV-7775): copied as it is. A staged run made with the timetable upload off (ATLAS_TIMETABLE_UPLOAD=0) has none
  // under its prefix: the shared one stands in, said in the log. A held run's is always on this machine, so one missing stops the build. An agency with no timetable at all has no file.
  {
    const name = `${slug}${TIMETABLE_SUFFIX}.json`;
    const localPath = localPreviewDir ? path.join(localPreviewDir, slug, name) : null;
    const local = async () => (localPath && fs.existsSync(localPath) ? fs.readFileSync(localPath) : null);
    const staged = async () => (isStaged && !heldFiles ? fetchBytes(stagedUrl(TIMETABLE_SUFFIX), retryAfterOrDoubling) : null);
    const shared = async () => {
      if (isStaged && heldFiles) throw new Error(`${slug}: no ${name} in ${HELD_RUN_DIR}, where the reprocess leaves every agency's.`);
      if (isStaged) console.warn(`  [warn] ${slug}: this run has no timetable for it; the release takes the shared one.`);
      return fetchBytes(r2PublicUrl(sharedTimetableKey(slug)), retryAfterOrDoubling);
    };
    if (await copyTimetable(path.join(releaseAgencyDir, name), [local, staged, shared])) ctx.timetables.push(slug);
  }
}

/** CIV-6457: every agency's files read (six at a time), merged in the agency list's order, and the stops grouped. */
async function collectAgencyFeatures(agencies: any[], read: Omit<AgencyReadContext, 'routesByAgency' | 'stopsByAgency' | 'failedRouteFetches' | 'timetables'>): Promise<{ allRoutes: Feature[]; allStops: Feature[] }> {
  const allRoutes: Feature[] = [];
  const allStops: Feature[] = [];
  // CIV-5690: each agency's features are kept in its own slot and merged in the agency list's order after the
  // downloads, so the tiles don't depend on which of the parallel downloads finished first (stop grouping breaks
  // ties by list position, and tippecanoe's densest-drop reads feature order).
  const routesByAgency: Feature[][] = agencies.map(() => []);
  const stopsByAgency: Feature[][] = agencies.map(() => []);
  const failedRouteFetches: string[] = [];
  const timetables: string[] = [];

  const downloadTasks = agencies.map((agency, agencyIndex) => () => readAgencyFiles(agency, agencyIndex, { ...read, routesByAgency, stopsByAgency, failedRouteFetches, timetables }));

  // R2 can return 429s when all agency artifacts are fetched at once. Keep
  // this deliberately below the verification command's concurrency and fail
  // before upload if a route artifact still cannot be fetched.
  await runWithConcurrency(downloadTasks, 6);
  console.log(`Timetables in the release: ${timetables.length} agencies.`);
  for (const list of routesByAgency) for (const f of list) allRoutes.push(f);
  for (const list of stopsByAgency) for (const f of list) allStops.push(f);
  routesByAgency.length = 0;
  stopsByAgency.length = 0;

  if (failedRouteFetches.length > 0) {
    throw new Error(
      `Could not fetch ${failedRouteFetches.length} route artifact(s); refusing to upload incomplete PMTiles:\n` +
      failedRouteFetches.join('\n'),
    );
  }

  console.log(`Collected features — routes: ${allRoutes.length}, stops: ${allStops.length}`);
  if (allRoutes.length === 0) console.warn("WARNING: 0 routes features — routes layer will be missing from PMTiles!");
  if (allStops.length === 0) console.warn("WARNING: 0 stops features — stops layer will be missing from PMTiles!");

  if (allStops.length > 0) {
    // One dot per stop group at middle zoom; every stop in a group is within 250 m of its dot (#1147).
    const groups = runStopClustering(allStops);
    console.log(`Stop groups: ${groups} for ${allStops.length} stops.`);
  }
  return { allRoutes, allStops };
}

/** CIV-6457: the merged layers written, built with tippecanoe and joined into atlas.pmtiles, plus the overview archive. */
async function buildTileArchives(tmpDir: string, allRoutes: Feature[], allStops: Feature[], releaseId: string): Promise<{ pmtilesPath: string; overviewRoutesPm: string; overviewPmtilesPath: string }> {
  // No per-feature minimum zoom (#1250): the one written here as a property was never read by
  // tippecanoe, and the zoomed-out map hides slower routes with the runtime zoom rule
  // (MAP_ZOOM_HEADWAY_STEPS), which follows the chosen period and the filter's own number.

  // Write temporary files
  const routesPath = path.join(tmpDir, 'routes.geojson');
  const stopsPath = path.join(tmpDir, 'stops.geojson');
  const pmtilesPath = path.join(tmpDir, 'atlas.pmtiles');
  const overviewRoutesPath = path.join(tmpDir, 'overview-routes.geojson');
  const overviewPmtilesPath = path.join(tmpDir, 'atlas-overview.pmtiles');

  console.log(`Writing merged GeoJSON layers to temp directory...`);
  await Promise.all([
    writeGeoJsonFeatureCollection(routesPath, allRoutes),
    writeGeoJsonFeatureCollection(stopsPath, allStops),
    writeGeoJsonFeatureCollection(overviewRoutesPath, buildOverviewRoutes(allRoutes)),
  ]);
  // CIV-5544: nothing below reads the merged lists again; empty them so their features can be
  // garbage-collected before tippecanoe runs (a full rebuild peaked near the Node heap limit).
  allRoutes.length = 0;
  allStops.length = 0;

  // Build each layer separately (avoids tippecanoe memory pressure on large inputs),
  // then merge into a single atlas.pmtiles with tile-join.
  const routesPm = path.join(tmpDir, 'routes.pmtiles');
  const stopsPm = path.join(tmpDir, 'stops.pmtiles');
  const overviewRoutesPm = path.join(tmpDir, 'overview-routes.pmtiles');

  console.log("Building routes.pmtiles ...");
  // --no-tile-size-limit: never drop routes due to tile size — dense cities like GTHA
  // would otherwise lose 95%+ of routes at low zoom levels.
  execSync(`tippecanoe -o "${routesPm}" -z14 --no-tile-size-limit -l routes "${routesPath}" --force`, { stdio: 'inherit' });

  console.log("Building stops.pmtiles ...");
  execSync(`tippecanoe -o "${stopsPm}" -z14 --drop-densest-as-needed -l stops "${stopsPath}" --force`, { stdio: 'inherit' });

  console.log("Building atlas-overview.pmtiles ...");
  execSync(`tippecanoe -o "${overviewRoutesPm}" -z7 --no-tile-size-limit -n "${releaseId}" -l routes "${overviewRoutesPath}" --force`, { stdio: 'inherit' });

  console.log("Merging into atlas.pmtiles via tile-join ...");
  execSync(`tile-join -o "${pmtilesPath}" --force --no-tile-size-limit --name="${releaseId}" "${routesPm}" "${stopsPm}"`, { stdio: 'inherit' });

  // CIV-7610: the build stays on disk until its upload, through History and the MCP files, so what only made the tiles goes now.
  for (const f of [routesPath, stopsPath, overviewRoutesPath, routesPm, stopsPm]) fs.rmSync(f, { force: true });

  const size = fs.statSync(pmtilesPath).size;
  console.log(`atlas.pmtiles size: ${(size/1024/1024).toFixed(1)} MB`);
  const overviewSize = fs.statSync(overviewRoutesPm).size;
  console.log(`atlas-overview.pmtiles size: ${(overviewSize/1024/1024).toFixed(1)} MB`);
  return { pmtilesPath, overviewRoutesPm, overviewPmtilesPath };
}

/** CIV-6457: the full-coverage check on the local archive (a --only-slug sample skips it). */
function verifyLocalCoverage(onlySlugs: string[], pmtilesPath: string, releaseAgencyDir: string): void {
  // Verify the complete archive locally before uploading it. The same check
  // over R2 requires tens of thousands of range requests and can fail because
  // of transient object-store/network errors, even when the archive is sound.
  if (onlySlugs.length === 0) {
    console.log('Verifying full PMTiles coverage locally before upload...');
    execSync('npm run verify-pmtiles-coverage', {
      stdio: 'inherit',
      env: { ...process.env, PMTILES_LOCAL_PATH: pmtilesPath, PMTILES_AGENCY_ARTIFACT_DIR: releaseAgencyDir },
    });
  } else {
    console.log('Sample build: skipping the full-coverage check.');
  }
}

type SearchPlan = ReturnType<typeof planSearchIndex>;

/** CIV-6457: a dry run leaves the search index, the overview archive and a preview manifest in tmp/. */
async function writeDryRunRelease(search: SearchPlan, releaseId: string, pmtilesPath: string, overviewRoutesPm: string, overviewPmtilesPath: string, releaseAgencyDir: string): Promise<void> {
  const searchDir = path.resolve('tmp/search-index');
  fs.rmSync(searchDir, { recursive: true, force: true });
  for (const f of search.files) {
    fs.mkdirSync(path.dirname(path.join(searchDir, f.key)), { recursive: true });
    fs.writeFileSync(path.join(searchDir, f.key), f.body);
  }
  console.log(`Dry run search index: ${searchDir}`);
  // CIV-6370: what the real upload would write, so a dry run can measure the R2 writes a release costs.
  const agencyFiles = fs.readdirSync(releaseAgencyDir).length;
  console.log(`Dry run R2 writes: ${agencyFiles} agency files + 2 tile archives + 1 manifest + up to ${search.files.length} search files (those not already in R2).`);
  // Phase 2: what ATLAS_AGENCY_REUSE=1 would upload instead (reads only; measured whether the switch is on or not).
  const reusePlan = await agencyReusePlanFor(releaseAgencyDir);
  if (reusePlan) console.log(`Dry run with agency reuse: ${reusePlan.send.length} agency files to upload; ${Object.keys(reusePlan.reuse).length} agencies (${reusePlan.kept} files) taken from earlier releases.`);
  console.log(`Dry run complete: ${pmtilesPath}`);
  fs.copyFileSync(overviewRoutesPm, overviewPmtilesPath);
  fs.writeFileSync(
    path.resolve('tmp/atlas-preview-manifest.json'),
    JSON.stringify({
      releaseId,
      routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
      tileRulesVersion: TILE_RULES_VERSION,
      pmtilesKey: 'atlas.pmtiles',
      overviewPmtilesKey: 'atlas-overview.pmtiles',
      agencyPrefix: 'atlas/preview-agencies',
      agencyDayFiles: AGENCY_DAY_FILES_VERSION,
      generatedAt: new Date().toISOString(),
    }, null, 2),
  );
  console.log(`Dry run overview complete: ${overviewPmtilesPath}`);
}

/** The release's manifest, as the upload writes it and the checks before the upload read it. */
function releaseManifestFor(releaseId: string, releasePrefix: string, sourcePrefix: string | null | undefined): ReleaseManifest & { agencyDayFiles: number } {
  return {
    releaseId,
    generatedAt: new Date().toISOString(),
    routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
    tileRulesVersion: TILE_RULES_VERSION,
    codeVersion: currentCodeVersion(),
    pmtilesKey: `${releasePrefix}/atlas.pmtiles`,
    overviewPmtilesKey: `${releasePrefix}/atlas-overview.pmtiles`,
    agencyPrefix: `${releasePrefix}/agencies`,
    // CIV-5061: every agency's route file is also split by day (agencyDayFiles.ts); the app reads the day files only then.
    agencyDayFiles: AGENCY_DAY_FILES_VERSION,
    // CIV-7775: and its timetable is beside it, so what reads a release never pairs it with another week's trips.
    agencyTimetables: RELEASE_TIMETABLES_VERSION,
    // CIV-2995: the staged run it was built from, so prune-runs keeps that run while this release is kept.
    ...(sourcePrefix ? { sourcePrefix } : {}),
  };
}

/** CIV-7610: a checked release waiting in the build folder: what to upload, so the upload can be a later step, or finished by a later run. */
export interface BuiltRelease {
  manifest: ReleaseManifest;
  /** The agency files to upload, by name in release-agencies/ (those taken from an earlier release left out). */
  agencyFiles: string[];
  searchFiles: SearchPlan['files'];
}

/** CIV-7610: decides what the release uploads and leaves it in the build folder (BUILT_RELEASE_FILE). Uploads nothing. */
async function saveBuiltRelease(search: SearchPlan, manifest: ReleaseManifest, releaseAgencyDir: string, tmpDir: string): Promise<BuiltRelease> {
  // CIV-6370 phase 2: with ATLAS_AGENCY_REUSE=1, agencies whose files match where the live release serves them (stamp left
  // out) are not uploaded; the manifest names their holder. Off, or when the plan can't be made, every file is uploaded.
  const reusePlan = agencyReuseEnabled(process.env.ATLAS_AGENCY_REUSE) ? await agencyReusePlanFor(releaseAgencyDir) : null;
  if (reusePlan && Object.keys(reusePlan.reuse).length) {
    manifest.agencyReuse = reusePlan.reuse;
    console.log(`Agency reuse: uploading ${reusePlan.send.length} agency files; ${Object.keys(reusePlan.reuse).length} agencies (${reusePlan.kept} files) taken from earlier releases.`);
  }
  const agencyFiles = reusePlan && Object.keys(reusePlan.reuse).length ? reusePlan.send : fs.readdirSync(releaseAgencyDir);
  const built: BuiltRelease = { manifest, agencyFiles, searchFiles: search.files };
  fs.writeFileSync(path.join(tmpDir, BUILT_RELEASE_FILE), JSON.stringify(built));
  return built;
}

/**
 * CIV-6457: the immutable release uploaded (archives, agency files, search index, manifest); the pointer is not moved.
 * CIV-7610: a file its folder in R2 already holds as built is not sent again, so a broken upload picks up where it stopped.
 */
export async function uploadRelease({ manifest: releaseManifest, agencyFiles, searchFiles }: BuiltRelease, tmpDir: string): Promise<void> {
  const { releaseId, agencyPrefix } = releaseManifest;
  const releaseAgencyDir = path.join(tmpDir, RELEASE_AGENCIES_DIR);
  const inR2 = new Map((await r2ListObjects(`${releasePrefixOf(releaseManifest)}/`)).map(o => [o.key, o] as const));
  const missing = (key: string, filePath: string, json = false) => !uploadedAsBuilt(filePath, inR2.get(key), json);
  console.log(`Uploading immutable data release ${releaseId}...`);
  // The release id is in the key, so these archives never change: let browsers and the edge keep
  // tile ranges loaded straight from the data domain (#840).
  for (const [key, filePath] of [[releaseManifest.pmtilesKey, path.join(tmpDir, 'atlas.pmtiles')], [releaseManifest.overviewPmtilesKey, path.join(tmpDir, 'overview-routes.pmtiles')]]) {
    if (missing(key, filePath)) await r2PutFile(key, filePath, 'application/octet-stream', { cacheControl: IMMUTABLE_CACHE_CONTROL });
  }
  const releaseFiles = agencyFiles
    .map(filename => ({ filename, path: path.join(releaseAgencyDir, filename) }))
    .filter(f => missing(`${agencyPrefix}/${f.filename}`, f.path, true));
  if (inR2.size) console.log(`Finishing an earlier upload: ${agencyFiles.length - releaseFiles.length} of ${agencyFiles.length} agency files are already up.`);
  await runWithConcurrency(
    releaseFiles.map(({ filename, path: filePath }) => async () => {
      await putStoredJsonFile(`${agencyPrefix}/${filename}`, filePath);
    }),
    6,
  );
  const searchUpload = await uploadSearchIndex(searchFiles, {
    listKeys: r2List,
    put: async (key, body, immutable) => { await r2Put(key, body, 'application/json', immutable ? { cacheControl: IMMUTABLE_CACHE_CONTROL } : {}); },
    runWithConcurrency,
  });
  console.log(`Search index: uploaded ${searchUpload.uploaded} files, ${searchUpload.skipped} already in R2.`);
  await r2Put(`${releasePrefixOf(releaseManifest)}/manifest.json`, JSON.stringify(releaseManifest, null, 2));
  // Leave the manifest locally for the coverage check and the final publish step.
  // The public pointer is intentionally not updated here: a release is not active
  // until its immutable PMTiles archive passes verification.
  fs.writeFileSync(
    path.resolve('tmp/atlas-release-manifest.json'),
    JSON.stringify(releaseManifest, null, 2),
  );
  consumeDataRefreshMarker();
  console.log(`Immutable release uploaded: ${releaseId}. Run coverage verification, then publish the pointer.`);
}

/** CIV-7610: --upload-built: uploads the release a --build-only run left in the build folder, already checked there. */
async function uploadBuiltRelease(): Promise<void> {
  const tmpDir = path.resolve(BUILD_DIR);
  const file = path.join(tmpDir, BUILT_RELEASE_FILE);
  if (!fs.existsSync(file)) throw new Error(`No ${file}: run build-pmtiles --build-only first.`);
  await uploadRelease(JSON.parse(fs.readFileSync(file, 'utf8')) as BuiltRelease, tmpDir);
}

async function main() {
  assertKnownFlags(process.argv.slice(2), { '--dry-run': 'flag', '--allow-stale-data': 'flag', '--only-slug': 'value', '--source-prefix': 'value', '--held-files': 'flag', '--allow': 'value', '--allow-drop': 'flag', '--build-only': 'flag', '--upload-built': 'flag' }); // CIV-3017: a mistyped flag must not turn into a real write
  if (process.argv.includes('--upload-built')) return uploadBuiltRelease();
  const dryRun = process.argv.includes('--dry-run');
  const allowStaleData = process.argv.includes('--allow-stale-data');
  checkRefreshHandoff(dryRun, allowStaleData);
  const localPreviewDir = process.env.ATLAS_LOCAL_PREVIEW_DIR
    ? path.resolve(process.env.ATLAS_LOCAL_PREVIEW_DIR)
    : null;
  if (dryRun) {
    console.log('Dry run: building PMTiles locally without uploading to R2.');
  }
  // One ID stamps the tiles and every agency snapshot of this build, so
  // publish-data-release can prove they were built together.
  const releaseId = `${dryRun ? 'local' : 'release'}-${Date.now().toString(36)}`;
  const { onlySlugs, agencies } = selectAgencies(dryRun);
  // CIV-522: a rebuild's agency files sit under its run prefix until the release is public. Those
  // agencies are read from there, and a staged file that cannot be read fails the build: falling
  // back to the top-level copy would ship the last release's data under this release's stamp.
  const sourcePrefix = parseRunPrefixArg(process.argv.slice(2), '--source-prefix');
  // CIV-7610: with --held-files they are still in the reprocess's folder, sent only after this build's checks.
  const heldFiles = process.argv.includes('--held-files');
  const staged = heldFiles ? new Set(readHeldRun(sourcePrefix).slugs) : sourcePrefix
    ? stagedAgencySlugs(await r2List(`${sourcePrefix}/`), sourcePrefix, agencies.map(agency => agency.slug))
    : new Set<string>();
  if (sourcePrefix) console.log(`Reading ${staged.size} agencies from ${heldFiles ? HELD_RUN_DIR : sourcePrefix}/; the others from their published files.`);

  const { tmpDir, releaseAgencyDir } = prepareBuildDirs();
  const { allRoutes, allStops } = await collectAgencyFeatures(agencies, { staged, sourcePrefix, localPreviewDir, heldFiles, releaseId, releaseAgencyDir });
  const { pmtilesPath, overviewRoutesPm, overviewPmtilesPath } = await buildTileArchives(tmpDir, allRoutes, allStops, releaseId);
  verifyLocalCoverage(onlySlugs, pmtilesPath, releaseAgencyDir);

  // Route and stop names for every agency, so search finds agencies the map has not loaded (CIV-1048).
  const releasePrefix = `atlas/releases/${releaseId}`;
  const search = planSearchIndex(readReleaseAgencies(releaseAgencyDir), releasePrefix);
  console.log(`Search index: ${search.stats.routes} routes, ${search.stats.splits} stop splits in ${search.stats.pages} pages.`);

  if (dryRun) {
    await writeDryRunRelease(search, releaseId, pmtilesPath, overviewRoutesPm, overviewPmtilesPath, releaseAgencyDir);
    return;
  }
  const releaseManifest = releaseManifestFor(releaseId, releasePrefix, sourcePrefix);
  // CIV-7610: every check that can refuse the release runs before its first file goes up.
  await releasePreflight({ manifest: releaseManifest, agencyDir: releaseAgencyDir, argv: process.argv.slice(2), indexAgencies: agencies });
  const built = await saveBuiltRelease(search, releaseManifest, releaseAgencyDir, tmpDir);
  if (process.argv.includes('--build-only')) {
    console.log(`Built and checked, nothing uploaded: ${releaseId}. Upload it with build-pmtiles --upload-built.`);
    return undefined;
  }
  await uploadRelease(built, tmpDir);

  // Cleanup
  console.log(`Cleaning up temporary files...`);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('Build complete!');
}

/**
 * CIV-6370 phase 2: the agency reuse plan for this build's agencies/ folder against the live pointer, or null (with a
 * warning) when the pointer or the comparison can't be read, so the build uploads everything as before.
 */
async function agencyReusePlanFor(releaseAgencyDir: string): Promise<AgencyReusePlan | null> {
  try {
    const raw = await r2Get(RELEASE_POINTER_KEY);
    const pointer = raw ? JSON.parse(raw) as Partial<AgencyFilePointer> : null;
    if (!pointer?.releaseId || !pointer.agencyPrefix) { console.warn('Agency reuse: no live pointer to compare with; uploading every agency file.'); return null; }
    const bad = agencyReuseError(pointer);
    if (bad) { console.warn(`Agency reuse: the live pointer's ${bad} Uploading every agency file.`); return null; }
    const built = new Map(fs.readdirSync(releaseAgencyDir).map(name => [name, () => fs.readFileSync(path.join(releaseAgencyDir, name), 'utf8')] as const));
    return await planAgencyReuse(built, pointer as AgencyFilePointer, {
      list: async prefix => (await r2List(`${prefix}/`)).map(key => key.slice(prefix.length + 1)).filter(name => !name.includes('/')),
      get: r2Get,
      runWithConcurrency,
    });
  } catch (err) {
    console.warn(`Agency reuse: could not compare with the live release (${err instanceof Error ? err.message : err}); uploading every agency file.`);
    return null;
  }
}

if (process.argv[1] && (process.argv[1].endsWith('build-pmtiles.ts') || process.argv[1].endsWith('build-pmtiles.js'))) {
  main().catch(err => {
    console.error('Fatal error in build-pmtiles pipeline:', err);
    process.exit(1);
  });
}
