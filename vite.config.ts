import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { existsSync, statSync, createReadStream, readFileSync } from 'fs';
import { resolve } from 'path';
import { buildIdFromEnv } from './shared/buildId.ts';
import { DEFAULT_BETA_R2_PUBLIC_URL, DEFAULT_R2_PUBLIC_URL } from './shared/config.ts';
import { buildHistoryAgencyList, historyYearCounts } from './shared/historyEligibility.ts';
import { STUDIO_COVERAGE_DEV_URL, STUDIO_MANIFEST_DEV_URL, studioAgenciesFromFiles } from './shared/studioAgencies.ts';
import { studioFiles } from './local-api/studioFiles.ts';
import { RESEARCH_INDEX_DEV_URL } from './shared/internalResearch.ts';
import { MCP_TEST_TALLY_DEV_URL } from './shared/mcpTestTally.ts';
import { BUILD_STATS_DEV_URL } from './shared/buildStats.ts';
import { featuresForEnv, pickSwitches, type FlagsFile } from './scripts/featureFlags.ts';
import { writeAgencyIndexAndCatalogs } from './scripts/agencyIndexGeneration.ts';
import { devOnlyData } from './scripts/devOnlyData.ts';
import { devReleaseFiles } from './scripts/devReleaseFiles.ts';
import { editorialDrafts } from './scripts/editorialDrafts.ts';
import { REVIEW_CONTENT_TYPES, reviewBlockedPage, reviewFilePath, reviewIndexAction } from './scripts/reviewIndexPath.ts';

/**
 * CIV-2975: public/data/index.json and the catalogs aren't committed. The dev server (every `dev:*` script) writes them
 * from config/agencies when it starts and again whenever an agency file changes; `npm run build`'s prebuild writes them
 * for a build.
 */
const agencyData: Plugin = {
  name: 'atlas-agency-data',
  apply: 'serve',
  configureServer(server) {
    const root = server.config.root;
    const agenciesDir = resolve(root, 'config/agencies');
    const regenerate = () => {
      try {
        for (const path of writeAgencyIndexAndCatalogs(root)) server.config.logger.info(`agency data: wrote ${path}`);
      } catch (error) {
        server.config.logger.error(`agency data: could not regenerate from config/agencies: ${(error as Error).message}`);
      }
    };
    regenerate();
    server.watcher.add(agenciesDir);
    for (const event of ['add', 'change', 'unlink'] as const) {
      server.watcher.on(event, (file: string) => { if (file.startsWith(agenciesDir)) regenerate(); });
    }
  },
};

/** Modules that import maplibre-gl, pmtiles or deck.gl (CIV-977: kept out of the shared chunk). */
const MAP_MODULE = /[\\/]src[\\/](components[\\/]Interval[\\/](map[\\/]|MapCanvas)|components[\\/]Live[\\/]RouteMap|lib[\\/](mapStyle|pmtilesRetrySource|maplibreWorker)|apps[\\/]Interval)/;

// https://vitejs.dev/config/
// base: '/' for local dev and Vercel, '/Atlas/' for GitHub Pages
// Dev server only (never `vite build`, so Vercel and CI are unaffected): fail
// loudly when .env.local is missing, instead of starting a server whose map
// silently lacks the local settings. Worktrees symlink it to the main
// checkout's .env.dev-public (no R2 write keys), never to its full .env.local.
// Tools that only read this config (knip in `npm run check:unused`, run in CI) set ATLAS_SKIP_ENV_CHECK=1 (#1577).
function assertDevEnv(env: Record<string, string>): void {
  if (process.env.ATLAS_SKIP_ENV_CHECK === '1') return;
  const missing: string[] = [];
  if (!existsSync(resolve('.env.local'))) missing.push('.env.local file');
  if (!process.env.R2_PUBLIC_URL && !env.R2_PUBLIC_URL && !env.VITE_R2_PUBLIC_URL) missing.push('R2_PUBLIC_URL');
  if (missing.length === 0) return;
  const red = (text: string) => `\x1b[31m${text}\x1b[0m`;
  throw new Error(red([
    `[atlas] Dev env missing: ${missing.join(', ')}.`,
    'In a worktree, link the dev-only settings (no R2 write keys) from the main checkout:',
    '  ln -s <main checkout>/.env.dev-public .env.local',
    'New worktrees: scripts/ops/new-worktree.sh <name> <branch> does this for you.',
    'Set ATLAS_SKIP_ENV_CHECK=1 to start anyway.',
  ].join('\n')));
}

export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (command === 'serve' && !isPreview && !process.env.VITEST) assertDevEnv(env);
  // Prefer process.env so `ATLAS_ENV=staging` / `VITE_R2_PUBLIC_URL=…` (npm run
  // dev:staging) can point the /atlas-data proxy at the staging bucket without
  // editing .env.local. Fall back to Vite-loaded env, then prod default.
  const r2Target = (
    process.env.VITE_R2_PUBLIC_URL
    || process.env.R2_PUBLIC_URL
    || env.VITE_R2_PUBLIC_URL
    || env.R2_PUBLIC_URL
    || DEFAULT_R2_PUBLIC_URL
  ).replace(/\/$/, '');
  const betaR2Target = (
    process.env.VITE_BETA_R2_PUBLIC_URL
    || env.VITE_BETA_R2_PUBLIC_URL
    || DEFAULT_BETA_R2_PUBLIC_URL
  ).replace(/\/$/, '');
  // The inline script in index.html starts the release lookup before the app code loads. It must use
  // the same data URL the app resolves (VITE_R2_PUBLIC_URL, else the default); dev builds leave the
  // placeholder alone and the script does nothing.
  const clientR2Url = (process.env.VITE_R2_PUBLIC_URL || env.VITE_R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '');
  // CIV-1402: every build writes /flags.json, what this build has switched on, computed by shared/config.ts
  // from the same env values the app was built with. `npm run flags` reads it from each site.
  const flagsJson: Plugin = {
    name: 'atlas-flags-json',
    apply: 'build',
    async generateBundle() {
      const viteEnv = loadEnv(mode, process.cwd(), 'VITE_');
      const { mode: atlasMode, features } = await featuresForEnv({ ...viteEnv, MODE: mode, DEV: false, PROD: true });
      const commit = process.env.VERCEL_GIT_COMMIT_SHA || undefined;
      const file: FlagsFile = { mode: atlasMode, features, switches: pickSwitches(viteEnv), ...(commit ? { commit } : {}) };
      this.emitFile({ type: 'asset', fileName: 'flags.json', source: `${JSON.stringify(file, null, 2)}\n` });
    },
  };
  const earlyDataUrl: Plugin = {
    name: 'early-data-url',
    apply: 'build',
    transformIndexHtml: html => html
      .replace('__ATLAS_R2_PUBLIC_URL__', clientR2Url)
      // Map tiles always come from the public domain (see PMTILES_PUBLIC_URL in src/lib/dataRelease.ts).
      .replace('__ATLAS_PMTILES_URL__', (process.env.VITE_PMTILES_PUBLIC_URL || env.VITE_PMTILES_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '')),
  };
  // Local dry-run artifacts are opt-in so ignored, potentially stale files cannot silently
  // replace the live R2 data during ordinary localhost testing.
  const useLocalPreviews = (
    process.env.VITE_USE_LOCAL_PREVIEWS
    || env.VITE_USE_LOCAL_PREVIEWS
  ) === 'true';
  if (process.env.ATLAS_ENV === 'staging' || /pub-5f1c48f86b024c42a8d174a4a5dd69ca/.test(r2Target)) {
    console.log(`[vite] /atlas-data proxy → ${r2Target} (staging)`);
  }

  // Dev-only: serve locally dry-run-built PMTiles archives (see
  // `npm run build-pmtiles-incremental -- <slug> --dry-run`) instead of proxying
  // to production R2, so a not-yet-published agency's map tiles can be previewed
  // before ever writing to the live bucket. Falls through to the normal proxy
  // when no override file is present (the common case) -- see docs/ADDING_AGENCIES.md.
  const PMTILES_PREVIEW_PATH = resolve('tmp/atlas-pmtiles-preview.pmtiles');
  const PREVIEW_MANIFEST_PATH = resolve('tmp/atlas-preview-manifest.json');
  const PREVIEW_AGENCY_DIR = resolve('tmp/geojson-build/release-agencies');
  const localPmtilesPreview: Plugin = {
    name: 'local-pmtiles-preview',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        if (pathname === '/atlas-data/atlas/release.json') {
          if (!existsSync(PREVIEW_MANIFEST_PATH)) return next();
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          createReadStream(PREVIEW_MANIFEST_PATH).pipe(res);
          return;
        }
        const agencyMatch = /^\/atlas-data\/atlas\/preview-agencies\/([\w-]+\.json)$/.exec(pathname);
        if (agencyMatch) {
          const candidate = resolve(PREVIEW_AGENCY_DIR, agencyMatch[1]);
          if (!existsSync(candidate)) return next();
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          createReadStream(candidate).pipe(res);
          return;
        }
        const isOverview = pathname === '/atlas-data/atlas-overview.pmtiles';
        if (pathname !== '/atlas-data/atlas.pmtiles' && !isOverview) return next();
        // A local PMTiles file without its matching release manifest is unsafe:
        // it would be paired with live agency JSON and recreate map/card drift.
        if (!existsSync(PREVIEW_MANIFEST_PATH)) return next();
        const previewPath = isOverview
          ? resolve('tmp/atlas-overview-pmtiles-preview.pmtiles')
          : PMTILES_PREVIEW_PATH;
        if (!existsSync(previewPath)) return next();

        const { size } = statSync(previewPath);
        const range = req.headers.range;
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', 'application/octet-stream');
        // Without this, the browser can cache individual byte-range responses
        // indefinitely (no ETag/Last-Modified to invalidate against), so
        // rebuilding this file mid-session can silently keep serving stale
        // tile data even after a hard reload.
        res.setHeader('Cache-Control', 'no-store');

        if (!range) {
          res.setHeader('Content-Length', String(size));
          createReadStream(previewPath).pipe(res);
          return;
        }

        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match) { res.statusCode = 416; res.end(); return; }
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? parseInt(match[2], 10) : size - 1;
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        createReadStream(previewPath, { start, end }).pipe(res);
      });
    },
  };

  // Dev-only (configureServer never runs in a build): a review folder's link without /index.html opens its page,
  // not Atlas's 404 page (CIV-3882). CIV-4723: public/_review is a link to the one shared folder, Atlas-worktrees/_review.
  const REVIEW_DIR = resolve('public/_review');
  const reviewIndex: Plugin = {
    name: 'review-index',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const action = reviewIndexAction(req.url ?? '', name => existsSync(resolve(REVIEW_DIR, name, 'index.html')));
        if (action && 'redirect' in action) {
          res.statusCode = 301;
          res.setHeader('Location', action.redirect);
          return res.end();
        }
        // CIV-4723: serve the file straight from the shared review folder, so a page added after the server started
        // shows without a restart (Vite's public-file list doesn't see it through the public/_review link).
        const file = reviewFilePath(action ? action.rewrite : req.url ?? '', REVIEW_DIR);
        if (!file || !existsSync(file) || !statSync(file).isFile()) return next();
        // CIV-5104: a page over the picture cap (reviewPictureCap.ts) is not shown, however its pictures were made: the
        // server shows the reason instead, so it can't reach Ryan unchecked.
        const blocked = reviewBlockedPage(file, REVIEW_DIR, () => readFileSync(file, 'utf8'), statSync(file).mtimeMs);
        if (blocked) {
          res.statusCode = 409;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          return res.end(blocked);
        }
        res.setHeader('Content-Type', REVIEW_CONTENT_TYPES[file.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        createReadStream(file).pipe(res);
      });
    },
  };

  // Dev-only (configureServer never runs in a build): serve tmp/dev-history-v2 at /dev-history-v2 for the
  // History v2 fixtures (`npm run history-v2:fixtures`). The UI reads it only when VITE_HISTORY_V2_BASE is set.
  const HISTORY_V2_FIXTURES = resolve('tmp/dev-history-v2');
  const historyV2Fixtures: Plugin = {
    name: 'history-v2-fixtures',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/dev-history-v2\/([\w./-]+\.json)$/.exec((req.url ?? '').split('?')[0]);
        if (!m || m[1].includes('..')) return next();
        const file = resolve(HISTORY_V2_FIXTURES, m[1]);
        if (!file.startsWith(HISTORY_V2_FIXTURES) || !existsSync(file)) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        createReadStream(file).pipe(res);
      });
    },
  };

  // Dev-only (configureServer never runs in a build): serve Atlas Studio's <slug>-vehicles.json (buses needed, CIV-1693)
  // and <slug>-before-after.json (Schedules, CIV-1715) at /dev-studio/<name>. CIV-1974: they are built in the cloud
  // rebuild and read from the private Live bucket (local-api/studioFiles.ts), so nothing is built on the Mac; STUDIO_DIR
  // (e.g. tmp/studio after a local build) reads a folder instead.
  // Dev-only (configureServer never runs in a build): CIV-5123's /internal Research page rows, read from the
  // Atlas-Internal and Atlas-Editorial indexes on this Mac (local-api/researchIndex.ts, imported only when asked).
  const researchIndex: Plugin = {
    name: 'research-index',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== RESEARCH_INDEX_DEV_URL) return next();
        const { readResearchIndex } = await import('./local-api/researchIndex.ts');
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(readResearchIndex()));
      });
    },
  };

  // Dev-only: CIV-6006's Build stats figures, saved on this Mac by the scheduled job (scripts/ops/save-build-stats.ts).
  const buildStats: Plugin = {
    name: 'build-stats',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== BUILD_STATS_DEV_URL) return next();
        const { savedBuildStats } = await import('./local-api/build-stats.ts');
        const saved = savedBuildStats();
        res.statusCode = saved == null ? 404 : 200;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(saved ?? '{}');
      });
    },
  };

  // Dev-only: CIV-5229's MCP Analytics test table, built from the saved rounds when the page loads (local-api/mcpTestTallyLive.ts).
  const mcpTestTally: Plugin = {
    name: 'mcp-test-tally',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== MCP_TEST_TALLY_DEV_URL) return next();
        try {
          const { readLiveTally } = await import('./local-api/mcpTestTallyLive.ts');
          const tally = readLiveTally();
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(tally));
        } catch {
          res.statusCode = 503; // the page keeps the committed tally
          res.end();
        }
      });
    },
  };

  const studioFixtures: Plugin = {
    name: 'studio-fixtures',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        if (path !== STUDIO_MANIFEST_DEV_URL && path !== STUDIO_COVERAGE_DEV_URL && !path.startsWith('/dev-studio/')) return next();
        const files = studioFiles();
        // The agency menu's list: every agency with a built Schedule Changes file (shared/studioAgencies.ts).
        if (path === STUDIO_MANIFEST_DEV_URL) {
          const names = await files.list();
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ agencies: studioAgenciesFromFiles(names) }));
          return;
        }
        // CIV-1871: the coverage page's facts: which agencies have each Studio file, and the Live coverage files the
        // daily mcp-live job writes to the private bucket. CIV-2914: from the cloud, never tmp/ on this Mac.
        if (path === STUDIO_COVERAGE_DEV_URL) {
          const names = await files.list();
          const { readMcpCoverage } = await import('./local-api/mcp-coverage.ts');
          const coverage = await readMcpCoverage();
          // Distinct History years for every archived agency, from the published history-config.json (the file the MCP reads).
          // CIV-5814: History's agencies from the same file, by the rule the committed list is built with (v2, real years
          // only), so the page never waits on a hand rebuild of shared/data/history-agencies.json.
          let historyYears: Record<string, number> = {};
          let historySlugs: string[] | undefined;
          try {
            const r = await fetch(`${DEFAULT_R2_PUBLIC_URL}/atlas/history-config.json`);
            if (r.ok) {
              const rows = await r.json();
              historyYears = historyYearCounts(rows);
              historySlugs = buildHistoryAgencyList(rows, { realYearsOnly: true }).slugs;
            }
          } catch { /* unreachable: the page shows no year counts */ }
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({
            historyYears,
            historySlugs,
            studio: studioAgenciesFromFiles(names),
            vehicles: names.map(f => /^([\w-]+)-vehicles\.json$/.exec(f)?.[1]).filter(Boolean),
            coverage,
          }));
          return;
        }
        const m = /^\/dev-studio\/([\w-]+-(?:vehicles|before-after)\.json)$/.exec(path);
        const text = m ? await files.read(m[1]) : null;
        if (text == null) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(text);
      });
    },
  };

  // Dev-only (configureServer never runs in a build): serve tmp/dev-context/context.pmtiles at
  // /dev-context/context.pmtiles (byte ranges) for the population/income context layer trial (CIV-482).
  // The UI reads it only when VITE_CONTEXT_LAYER_URL is set.
  const CONTEXT_FILE = resolve('tmp/dev-context/context.pmtiles');
  const contextLayerFixture: Plugin = {
    name: 'context-layer-fixture',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== '/dev-context/context.pmtiles' || !existsSync(CONTEXT_FILE)) return next();
        const { size } = statSync(CONTEXT_FILE);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
        if (!req.headers.range || !match) { res.setHeader('Content-Length', String(size)); createReadStream(CONTEXT_FILE).pipe(res); return; }
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? parseInt(match[2], 10) : size - 1;
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        createReadStream(CONTEXT_FILE, { start, end }).pipe(res);
      });
    },
  };

  // Dev-only: serve an agency's dry-run process artifacts (see `npm run process
  // -- <feed> <slug> ... --dry-run`) instead of proxying to R2, whenever a local
  // preview file exists for that exact filename — same override-if-present,
  // fall-through-otherwise philosophy as localPmtilesPreview above. Lets a
  // candidate agency (even one already added to public/data/index.json for local
  // testing) be looked at locally before anything is uploaded. Clear
  // tmp/process-preview/<slug>/ to go back to fetching that slug's real R2 data.
  const PROCESS_PREVIEW_DIR = resolve('tmp/process-preview');
  const localAgencyDataPreview: Plugin = {
    name: 'local-agency-data-preview',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        // getAgencyDataUrl() builds `${R2_PUBLIC_URL}/atlas/<slug>...json`, and in
        // dev R2_PUBLIC_URL is same-origin `/atlas-data` (see getR2PublicUrl in
        // shared/config.ts) -- so the real request path always has this extra
        // `atlas/` segment. Matching without it meant this middleware silently
        // never intercepted anything, falling through to the R2 proxy (a 404 for
        // any not-yet-published agency) for the entire time it's existed.
        // Published data releases load agency JSON from `atlas/releases/<id>/agencies/`
        // (dataReleaseAgencyUrl); the same local file overrides that path too, so a
        // reprocessed agency can be looked at on the release's live tiles.
        const match = /^\/atlas-data\/atlas\/(?:releases\/[\w-]+\/agencies\/)?([\w-]+\.json)$/.exec(pathname);
        if (!match) return next();
        const filename = match[1];
        const slug = filename.replace(/-(stops-meta|stops|corridors|trips|sections|stop-edges|stretches)\.json$/, '').replace(/\.json$/, '');
        const candidate = resolve(PROCESS_PREVIEW_DIR, slug, filename);
        if (!existsSync(candidate)) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        createReadStream(candidate).pipe(res);
      });
    },
  };

  return {
    define: {
      // Vercel provides the commit that produced each deployment. The beta client uses this
      // value to tell whether an already-open tab is running an older build.
      __ATLAS_BUILD_ID__: JSON.stringify(
        buildIdFromEnv(process.env) ?? 'local',
      ),
    },
    base: process.env.GITHUB_ACTIONS ? '/Atlas/' : '/',
    plugins: [
      // CIV-5082: research drafts come from the Atlas-Editorial checkout, on the dev server only.
      editorialDrafts(command),
      devOnlyData,
      react(),
      tailwindcss(),
      earlyDataUrl,
      flagsJson,
      agencyData,
      reviewIndex,
      historyV2Fixtures,
      studioFixtures,
      researchIndex,
      mcpTestTally,
      buildStats,
      contextLayerFixture,
      ...(useLocalPreviews ? [localPmtilesPreview, localAgencyDataPreview] : []),
      // CIV-7770: after the previews, which stand in for the release's own files.
      devReleaseFiles(r2Target, DEFAULT_R2_PUBLIC_URL),
    ],
    // MapLibre spawns its worker as `type: 'module'` (see src/lib/mapStyle.ts).
    worker: {
      format: 'es',
      plugins: () => [devOnlyData],
    },
    build: {
      rollupOptions: {
        output: {
          // Map/render libraries change far less often than app code — keeping
          // them in their own file lets returning visitors reuse the cached
          // copy instead of re-downloading it on every deploy.
          // CIV-977: every file is a request to Vercel (about 40 on a first visit). Libraries stay in their own long-cached
          // files; small shared app modules are grouped.
          codeSplitting: {
            groups: [
              // CIV-7914: deck.gl loads parts of itself on demand, so Vite's own loader would land in its file, and every page would
              // then load all of deck.gl. Only a build with Live has that file.
              ...(env.VITE_LIVE_ENABLED === 'true' ? [{ name: 'preload', test: /vite[\\/]preload-helper/, priority: 40 }] : []),
              { name: 'maplibre', test: /node_modules[\\/]maplibre-gl/, priority: 30 },
              // CIV-7914: with the libraries only deck.gl uses, so no other page loads them once Live is switched on.
              { name: 'deck', test: /node_modules[\\/](@(deck|luma|math|loaders|probe)\.gl|probe\.gl|mjolnir\.js|apache-arrow|flatbuffers|astronomy-engine|cdt2d|robust-|two-(sum|product)|splaytree|binary-search-bounds|@mapbox[\\/]martini)/, priority: 30 },
              // #1697: only map code reads tiles; kept out of vendor so other pages don't load them before first paint.
              { name: 'pmtiles', test: /node_modules[\\/](pmtiles|fflate)[\\/]/, priority: 30 },
              // CIV-3836: Sentry loads only where error reports are on (production with a DSN), so it stays out of vendor.
              { name: 'sentry', test: /node_modules[\\/]@sentry[\\/]/, priority: 30 },
              { name: 'vendor', test: /node_modules/, priority: 20 },
              // Small modules (under 10 kB each) shared by two or more chunks: one file instead of a dozen 1-2 kB ones.
              // Bigger shared modules keep their own chunks, so a page never downloads another page's code.
              // CIV-7753: the limit is on the module itself, not on what it imports, which comes along whatever its size (devOnlyData.ts checks).
              // Map code stays out: it imports maplibre, and grouping it would load the map library on every page.
              { name: 'shared', test: (id: string) => /[\\/](src|shared)[\\/]/.test(id) && !MAP_MODULE.test(id), minShareCount: 3, maxModuleSize: 10000, priority: 10 },
            ],
          },
        },
      },
    },
    // MapLibre 6 loads its worker from a sibling file next to the module;
    // Vite's dep pre-bundling drops that file, so routes never render in dev.
    // CIV-4907: one React, always. The 5182 page went white with "Invalid hook call" after merges: every worktree links
    // the main checkout's node_modules, so every worktree's dev server shared (and rewrote) one bundled-dependency
    // folder, node_modules/.vite, under the running 5182 server. Each checkout now keeps its own, and a server re-bundling
    // mid-session (a dependency a merge just added) is rarer: every app file is scanned at start, React's entry points
    // are bundled up front, and React resolves to one copy.
    cacheDir: resolve('tmp/vite-deps'),
    resolve: {
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      exclude: ['maplibre-gl'],
      entries: ['index.html', 'src/**/*.{ts,tsx}', '!src/**/__tests__/**', '!src/**/*.test.{ts,tsx}', '!src/prerender.tsx'],
      include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client', 'react-router'],
    },
    server: {
      port: 5100,
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${process.env.ATLAS_API_PORT ?? 5001}`, // LOCAL_API_HOST (CIV-6079)
          changeOrigin: true,
        },
        // R2 blocks browser CORS from localhost — proxy artifact fetches in dev.
        '/atlas-data': {
          target: r2Target,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/atlas-data/, ''),
        },
        '/beta-data': {
          target: betaR2Target,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/beta-data/, ''),
        },
      },
      historyApiFallback: true,
    },
  };
});
