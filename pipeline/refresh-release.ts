#!/usr/bin/env npx tsx
/**
 * Refresh one or more agencies, rebuild the complete verified data release,
 * and publish it only after the derived artifacts pass their checks.
 *
 * Usage:
 *   npm run refresh-release -- translink
 *   npm run refresh-release -- translink --force
 *   npm run refresh-release -- sct --allow sct:drop
 *   npm run refresh-release -- sct --wrong-service CIV-123
 *
 * Release diff gate overrides (--allow <slug>:<flag>, --allow-drop) go to both
 * refresh and publish-data-release, since publish compares the whole release
 * with the public one again.
 *
 * This is intentionally the recommended manual path for feed updates. The
 * lower-level build-pmtiles command only repackages already-published agency
 * artifacts; it never downloads GTFS feeds.
 */
import { execFileSync } from 'node:child_process';
import './loadEnv.js';
import { readRefreshRunResult } from './dataRefreshMarker.js';
import { overrideArgs, parseGateOverrides } from './releaseDiff.js';
import { assertKnownFlags } from './cliFlags.js';

assertKnownFlags(process.argv.slice(2), { '--force': 'flag', '--i-am-launching-country': 'flag', '--allow-drop': 'flag', '--allow': 'value', '--wrong-service': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
const args = process.argv.slice(2);
// CIV-7610: one release a day; another only for service that doesn't run, named by its Linear item (pipeline/releaseDayLimit.ts).
const wrongAt = args.indexOf('--wrong-service');
const wrongService = wrongAt >= 0 ? args.splice(wrongAt, 2) : [];
const overrides = parseGateOverrides(args);
if (overrides.errors.length) {
  console.error(overrides.errors.join('\n'));
  process.exit(1);
}
if (args.length === 0) {
  console.error('Usage: npm run refresh-release -- <agency-slug> [agency-slug ...] [--force]');
  process.exit(1);
}

function run(script: string, scriptArgs: string[] = []): void {
  console.log(`\n>>> npm run ${script}${scriptArgs.length ? ` -- ${scriptArgs.join(' ')}` : ''}`);
  execFileSync('npm', ['run', script, ...(scriptArgs.length ? ['--', ...scriptArgs] : [])], {
    stdio: 'inherit',
    env: process.env,
  });
}

run('release-day-limit', wrongService);
run('refresh', args);

const requestedSlugs = overrides.rest.filter(arg => !arg.startsWith('--')).sort();
process.env.PMTILES_REMOTE_SMOKE_SLUGS = requestedSlugs.join(',');
const refreshResult = readRefreshRunResult();
if (!refreshResult || !refreshResult.complete || refreshResult.requestedSlugs.join('\n') !== requestedSlugs.join('\n')) {
  const statuses = refreshResult
    ? Object.entries(refreshResult.statuses).map(([slug, status]) => `${slug}: ${status}`).join(', ')
    : 'no refresh result was written';
  throw new Error(`Refresh-release stopped before PMTiles: the requested batch was incomplete (${statuses}).`);
}
run('build-pmtiles', overrideArgs(overrides)); // checked before its upload, with the same reviewed holds as publish (CIV-7610)
run('verify-pmtiles-remote', []);
run('build-history');
run('publish-data-release', overrideArgs(overrides));

console.log('\nVerified Atlas data release published.');
