import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { cloudFiles, namingLines } from './publicReads';

/**
 * CIV-7840: a cloud job reads our files from storage (pipeline/r2.ts r2Get, with the read-only keys), never at their public
 * address, which can refuse GitHub's machines. Eight steps took a refusal for "nothing there" (CIV-7817).
 *
 * Every file a cloud job loads that names a public address: how many of its lines do, and why that's all right. This list only
 * shrinks: a job that asks there for the first time uses r2Get instead. Lower a number, or drop a file, when lines go.
 */
const ASKS_THERE: Record<string, [lines: number, why: string]> = {
  'pipeline/verify-pmtiles-remote.ts': [1, 'on purpose: tests the map tiles as visitors get them'],
  'pipeline/verify-pmtiles-coverage.ts': [3, 'on purpose: tests the map tiles as visitors get them'],
  'pipeline/livePmtiles.ts': [1, 'on purpose: finds the map tiles those two test'],
  'scripts/ops/uptime-check.ts': [1, "on purpose: tests the address itself, and reads the bucket another way when refused"],
  '.github/scripts/check-data-landed.mjs': [3, "the beta bucket's own address for the on-demand list, a refusal is a problem raised; the live pointer is handed over from storage"],
  'mcp/currentRelease.ts': [1, 'the question generator, started by hand, stops when refused'],
  'mcp/macAgencies.ts': [3, 'the question generator, started by hand, stops when refused'],
  'scripts/prerender-routes.ts': [1, 'site builds get no keys: refused, a Live link preview has its title only, with a warning'],
  'scripts/build/build-history-agency-list.ts': [1, 'site builds get no keys: the daily deploy hands the list over from storage, and the health check raises an old one'],
  'scripts/build/agencyPageRelease.ts': [1, 'storage with keys; CI has none, and the health check makes its comparison from storage'],
  'pipeline/build-pmtiles.ts': [3, 'the map build: CIV-8205 reads a refused file from storage'],
  'pipeline/publish-data-release.ts': [2, 'the publish, stops when refused: CIV-7853 moves it to storage'],
  'pipeline/releasePreflight.ts': [2, 'the checks before the upload, stop when refused: CIV-7853 moves them to storage'],
  'scripts/audit/check-sign-directions.ts': [1, "MiWay's sign check, fails when refused: CIV-7817 reads storage with keys"],
};
/** These name an address, but ask nothing there in the cloud. */
const NEVER_ASKS: Record<string, [lines: number, why: string]> = {
  'shared/rules/paths.ts': [2, 'the addresses themselves'],
  'shared/config.ts': [14, 'the addresses themselves'],
  'shared/count-reads.mjs': [1, 'counts the reads made there'],
  'pipeline/r2.ts': [7, "gives a stored file's address back"],
  'pipeline/releaseDiffBaseline.ts': [1, 'defines publicBucketGetter; its callers are listed'],
  'scripts/audit/audit-agency-identity.ts': [1, 'storage with keys; public for a run by hand'],
  'scripts/audit/audit-card-text.ts': [1, 'storage with keys; public for a run by hand'],
  'scripts/audit/card-timetable.ts': [1, 'storage with keys; public for a run by hand'],
  'scripts/feeds/backfill-cities.ts': [1, 'storage with keys; public for a run by hand'],
  'pipeline/fareOverrides.ts': [1, 'storage with keys; public for a dry run by hand'],
  'scripts/records/change-record.ts': [1, 'storage with --from-r2, which the jobs pass; public for a run by hand'],
  'scripts/feeds/trips-file-summary.ts': [1, 'its job passes --no-live'],
  'mcp/gate/gate.ts': [1, 'asks only when its saved answers are made again, by hand'],
  'mcp/liveData.ts': [1, "the jobs use its file names, and the gate test its saved answers"],
  'mcp/onDemandTools.ts': [1, 'the gate test answers from its saved answers'],
  'local-api/publishedFiles.ts': [1, "the Live report loads it, and asks only for a route with no analysis, which it then leaves out either way"],
  'vite.config.ts': [13, "the address the site's own pages use, and the dev server"],
  '.github/workflows/cloudflare-site-test.yml': [1, 'the address the test site is built with'],
  '.github/workflows/vercel-daily-deploy.yml': [2, 'the beta bucket, for the on-demand upload'],
  '.github/scripts/publish-on-demand-beta.sh': [2, 'the beta bucket, for the on-demand upload'],
  'scripts/ops/cloud-job.sh': [3, "a worker's own test run, which reads a copy made once a day"],
};

describe('cloud jobs read our files from storage, not at the public address (CIV-7840)', () => {
  const files = cloudFiles(new Set(execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n')));

  it('finds what the jobs run: workflows, npm scripts, shell scripts, started scripts and imports', () => {
    expect(files).toEqual(expect.arrayContaining([
      '.github/workflows/refresh-feeds.yml', '.github/actions/change-record/action.yml', 'scripts/audit/check-sign-directions.ts',
      'pipeline/build-pmtiles.ts', '.github/scripts/publish-on-demand-beta.sh', 'mcp/splitRelease.ts', 'pipeline/r2.ts',
    ]));
  });

  it('only the listed files name a public address, on no more lines than listed', () => {
    const now = Object.fromEntries(files.map(f => [f, namingLines(f)] as const).filter(([, n]) => n > 0));
    const listed = Object.fromEntries(Object.entries({ ...ASKS_THERE, ...NEVER_ASKS }).map(([f, [n]]) => [f, n]));
    expect(now, 'Read our files with r2Get (pipeline/r2.ts) and the read-only keys. If lines went, lower the number here.').toEqual(listed);
  });

  it('catches a new read, in a script or in a workflow step', () => {
    expect(namingLines('scripts/made-up.ts', "import { R2_PUBLIC_URL } from '../shared/config';\n// R2_PUBLIC_URL\nawait fetch(`${R2_PUBLIC_URL}/atlas/release.json`);")).toBe(1);
    expect(namingLines('scripts/made-up.ts', "const url = getAgencyDataUrl('ttc');")).toBe(1);
    const step = (run: string) => namingLines('.github/workflows/made-up.yml', `        run: ${run}\n        env:\n          R2_PUBLIC_URL: \${{ secrets.R2_PUBLIC_URL }}\n          # R2_PUBLIC_URL`);
    expect(step('npx tsx scripts/made-up.ts')).toBe(0);
    expect(step('curl -sf "$R2_PUBLIC_URL/atlas/release.json"')).toBe(1);
    expect(step('curl -sf https://data.transitatlas.fyi/atlas/release.json')).toBe(1);
    expect(namingLines('.github/workflows/made-up.yml', 'DATA: ${{ secrets.R2_PUBLIC_URL }}')).toBe(1); // under another name
  });
});
