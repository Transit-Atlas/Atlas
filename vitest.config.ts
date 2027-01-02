import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { searchForWorkspaceRoot } from 'vite';
import { editorialDir, editorialDrafts, editorialStoriesDir } from './scripts/editorialDrafts.js';
import SlowFirstSequencer from './scripts/ci/testOrder.js';
import { SLOW_TEST_TIMEOUT_MS } from './scripts/ops/slowTestTimeout.js';

// CIV-5082: the research drafts' own tests, run from the Atlas-Editorial checkout when this Mac has one (never on GitHub).
const draftStories = process.env.GITHUB_ACTIONS ? null : editorialStoriesDir();

// CIV-5856: the tests that read the private Atlas-Internal checkout (scripts/ci/internal-repo-tests.txt, the one list;
// ci.yml's `internal-tests` job runs the same file). CI's sharded test job never checks that repo out, so it sets
// ATLAS_SKIP_INTERNAL_TESTS=1 to exclude them there.
const internalRepoTests = process.env.ATLAS_SKIP_INTERNAL_TESTS
    ? readFileSync(resolve(import.meta.dirname, 'scripts/ci/internal-repo-tests.txt'), 'utf8').split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean)
    : [];

// Only tests that use a page need a DOM. Running everything else under plain Node instead of
// jsdom cuts its run time by about three quarters (CIV-1017).
//
// The rule, by file name:
// - *.test.tsx (React components) and *.dom.test.ts (hooks and browser helpers that use
//   document, window, localStorage or testing-library) run under jsdom;
// - every other *.test.ts, in src too, runs under Node.
// A Node test that touches the page fails loudly (document or window is not defined): rename it
// to *.dom.test.ts.
export default defineConfig({
    plugins: [editorialDrafts('serve'), react()],
    // CIV-4558: a worktree's node_modules is a link to another checkout's, so its real path sits outside this root and
    // Vite refused the MapLibre worker ("Denied ID ...maplibre-gl-worker.mjs?worker&url"). Allow node_modules where it really is.
    server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), realpathSync(resolve(import.meta.dirname, 'node_modules'))] } },
    // CIV-5878: the Workers runtime's own module, for a Worker's named entrypoint, stands in under Node.
    resolve: { alias: { 'cloudflare:workers': resolve(import.meta.dirname, 'workers/testing/cloudflareWorkers.ts') } },
    test: {
        globals: true,
        // CIV-6187: the slow files start first, and CI's parts get an even share of them.
        sequence: { sequencer: SlowFirstSequencer },
        // CIV-6037: a test says itself which pipeline switches are on; unset ones are meant (assertPublishFlagsSet).
        // CIV-7887: a map update runs the tests with its own settings; blank here, so they see what every other run sees (testsOwnSettings-7887).
        env: { ATLAS_PUBLISH_FLAGS: 'none', ATLAS_RELEASE_READS: '', ATLAS_STORE_COMPRESSED: '', ATLAS_COMPRESS_PACKS: '', ATLAS_ARCHIVE_LISTING: '' },
        // CIV-2975: generates public/data/index.json and the catalogs, which aren't committed.
        // CIV-7888: the second fails the run for a connection to storage after its test file had ended.
        // CIV-8045: the first gives the run its own temp folder, deleted at the end; it goes first so the others use it too.
        globalSetup: ['./src/test/runTempFolder.ts', './src/test/agencyDataSetup.ts', './src/test/refusedAtEnd.ts'],
        projects: [
            {
                extends: true,
                test: {
                    name: 'dom',
                    environment: 'jsdom',
                    include: ['src/**/*.test.tsx', 'src/**/*.dom.test.ts'],
                    setupFiles: ['./src/test/noRealStorage.ts', './src/test/clearRunClock.ts', './src/test/setup.ts', './scripts/ops/guardTimeout.ts'],
                },
            },
            {
                extends: true,
                test: {
                    name: 'node',
                    environment: 'node',
                    include: [
                        'src/**/*.test.ts',
                        'shared/**/*.test.ts',
                        'mcp/**/*.test.ts',
                        'scripts/**/*.test.ts',
                        'api/**/*.test.ts',
                        'local-api/**/*.test.ts',
                        'workers/**/*.test.ts',
                    ],
                    exclude: [...configDefaults.exclude, '**/*.dom.test.ts', ...internalRepoTests],
                    setupFiles: ['./src/test/noRealStorage.ts', './src/test/clearRunClock.ts', './scripts/ops/guardTimeout.ts'],
                },
            },
            {
                // CIV-5076: pipeline tests run whole GTFS fixtures through processGtfsBuffer (real feeds up to 6 MB of
                // stop_times), which takes seconds on a loaded Mac or runner. Their own project gives them room instead
                // of vitest's 5 s default, which timed out main's CI on the LA Metro 105 rush tests (2026-12-11).
                extends: true,
                test: {
                    name: 'pipeline',
                    environment: 'node',
                    include: ['pipeline/**/*.test.ts'],
                    setupFiles: ['./src/test/noRealStorage.ts', './src/test/clearRunClock.ts'],
                    testTimeout: SLOW_TEST_TIMEOUT_MS,
                    hookTimeout: 60_000,
                },
            },
            ...(draftStories ? [{
                extends: true,
                test: {
                    name: 'drafts',
                    environment: 'jsdom',
                    dir: resolve(editorialDir(), 'site'),
                    include: ['**/*.test.{ts,tsx}'],
                    setupFiles: [resolve(import.meta.dirname, 'src/test/noRealStorage.ts'), resolve(import.meta.dirname, 'src/test/clearRunClock.ts'), resolve(import.meta.dirname, 'src/test/setup.ts')],
                },
            }] : []),
        ],
    },
});
