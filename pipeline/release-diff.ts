#!/usr/bin/env npx tsx
/**
 * Read-only preview of the release diff gate for a local output directory
 * (e.g. tmp/derived-reprocess from a reprocess without --write). Compares each
 * <dir>/<slug>/<slug>.json with what users see now (the public release
 * snapshot, or atlas/<slug>.json for agencies outside the release such as
 * hidden ones), over public HTTPS. Never writes to R2 and needs no credentials.
 *
 * Run:
 *   npm run release-diff -- --new-dir tmp/derived-reprocess
 *   npm run release-diff -- --new-dir <dir> --archive-dir <zips> --only-slug ttc --allow ttc:headway-shift
 *   npm run release-diff -- --new-release release-abc123   # an uploaded, unpublished release, as publish would check it
 *
 * --archive-dir reads <slug>.zip for service dates; otherwise the registry's
 * lastFeedExpiry is used. Exits 1 when any agency would be blocked.
 */
import '../shared/count-reads.mjs';
import { configNames } from './agencyIdentity.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import './loadEnv.js';
import { R2_PUBLIC_URL } from '../shared/config.js';
import { peekFeedDates } from './feedDates.js';
import { isBuiltIntoTiles, type TileInclusionAgency } from './pmtilesCoverage.js';
import { runWithConcurrency } from './utils.js';
import { agencyTodayYmd } from '../shared/feedAvailability.js';
import { RELEASE_POINTER_KEY, releaseAgenciesPrefix, releasePrefixOf } from '../shared/rules/paths.js';
import { agencyPrefixFor, type AgencyFilePointer } from '../shared/agencyReuse.js';
import {
  applyOverrides,
  buildGateReport,
  cachedSummaryReader,
  evaluateRun,
  formatGateSummary,
  gateRunId,
  gateOverridesForRun,
  hiddenPeerReader,
  liveReleaseAgencies,
  publicBucketGetter,
  readLiveSummary,
  summarizeArtifact,
  unknownOverrideSlugs,
  writeGateReport,
  type GateCandidate,
} from './releaseDiff.js';
import { shownElsewhere, type ShownOnceAgency } from './shownOnce.js';
import { readsWhereHeld } from './releaseReadsOnDisk.js';
import { agencyShowsPublicly, type ShowsEntry } from '../shared/agencyShows.js';

const argv = process.argv.slice(2);
// CIV-5222: Ryan's approved holds (config/gate-approvals.json) count as --allow.
const overrides = gateOverridesForRun(argv);
const valueOf = (name: string) => overrides.rest.flatMap((arg, i, all) => (arg === name && all[i + 1] ? [all[i + 1]] : []));
const newDir = valueOf('--new-dir')[0];
const newRelease = valueOf('--new-release')[0];
const archiveDir = valueOf('--archive-dir')[0];
const onlySlugs = valueOf('--only-slug');

async function main(): Promise<void> {
  if (!newDir === !newRelease) throw new Error('Usage: npm run release-diff -- (--new-dir <dir> | --new-release <releaseId>) [--archive-dir <dir>] [--only-slug <slug>] [--allow <slug>:<flag>]');
  const index = JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as {
    agencies: Array<{ slug: string; center?: number[]; bbox?: number[]; lastFeedExpiry?: string | null; timezone?: string | null; excludeRouteShortNames?: string[] }>;
  };
  const errors = [...overrides.errors, ...unknownOverrideSlugs(overrides, index.agencies.map(a => a.slug))];
  if (errors.length) throw new Error(errors.join('\n'));

  const get = publicBucketGetter(R2_PUBLIC_URL);
  const release = JSON.parse((await get(RELEASE_POINTER_KEY)) ?? 'null') as AgencyFilePointer | null;
  // CIV-6370: each agency from the release folder that holds it.
  let livePrefixes = (slug: string) => [...(release?.agencyPrefix ? [agencyPrefixFor(release, slug)] : []), 'atlas'];
  const registry = new Map(index.agencies.map(a => [a.slug, a]));
  const keep = (slug: string) => onlySlugs.length === 0 || onlySlugs.includes(slug);
  let slugs: string[];
  const candidates: GateCandidate[] = [];
  if (newRelease) {
    // Same comparison as publish-data-release: release snapshots on both sides.
    const newPrefix = releaseAgenciesPrefix(newRelease);
    const newManifest = JSON.parse((await get(`${releasePrefixOf({ releaseId: newRelease })}/manifest.json`)) ?? 'null') as AgencyFilePointer | null;
    const newPointer: AgencyFilePointer = { releaseId: newRelease, agencyPrefix: newPrefix, agencyReuse: newManifest?.agencyReuse };
    console.log(`Comparing ${newPrefix} with ${R2_PUBLIC_URL} (${release?.releaseId ?? 'no public release'}).`);
    slugs = index.agencies.filter(a => isBuiltIntoTiles(a as TileInclusionAgency)).map(a => a.slug).filter(keep).sort();
    candidates.push(...await runWithConcurrency(slugs.map(slug => async () => ({
      slug,
      next: await readLiveSummary(slug, readsWhereHeld(newPointer, get), [agencyPrefixFor(newPointer, slug)]) ?? summarizeArtifact('{"features":[]}', null),
      service: { end: registry.get(slug)?.lastFeedExpiry ?? null, shownElsewhere: shownElsewhere(slug, index.agencies as ShownOnceAgency[]) },
      home: { center: registry.get(slug)?.center, names: configNames((registry.get(slug) ?? {}) as Record<string, unknown>) },
    })), 6));
    if (release?.agencyPrefix) livePrefixes = slug => [agencyPrefixFor(release, slug)];
  } else {
    console.log(`Comparing ${resolve(newDir)} with ${R2_PUBLIC_URL} (${release?.releaseId ?? 'no public release'}, then atlas/<slug>.json).`);
    slugs = readdirSync(resolve(newDir))
      .filter(slug => existsSync(resolve(newDir, slug, `${slug}.json`)))
      .filter(keep)
      .sort();
  }
  for (const slug of newRelease ? [] : slugs) {
    const stopsPath = resolve(newDir, slug, `${slug}-stops.json`);
    const next = summarizeArtifact(
      readFileSync(resolve(newDir, slug, `${slug}.json`), 'utf8'),
      existsSync(stopsPath) ? readFileSync(stopsPath, 'utf8') : null,
      slug,
    );
    const zipPath = archiveDir ? resolve(archiveDir, `${slug}.zip`) : null;
    const dates = zipPath && existsSync(zipPath) ? await peekFeedDates(readFileSync(zipPath), registry.get(slug)?.excludeRouteShortNames) : null;
    candidates.push({
      slug,
      next,
      service: { ...(dates ? { start: dates.feedStart, end: dates.feedExpiry } : { end: registry.get(slug)?.lastFeedExpiry ?? null }), shownElsewhere: shownElsewhere(slug, index.agencies as ShownOnceAgency[]) },
      home: { center: registry.get(slug)?.center, names: configNames((registry.get(slug) ?? {}) as Record<string, unknown>) },
    });
  }

  const flags = await evaluateRun({
    candidates,
    getLive: cachedSummaryReader(slug => readLiveSummary(slug, readsWhereHeld(release, get), livePrefixes(slug))),
    // Like publish: visible peers are the release itself, hidden/staged ones only warn.
    registry: newRelease ? index.agencies.filter(a => !agencyShowsPublicly(a as ShowsEntry)) : index.agencies,
    getHiddenLive: hiddenPeerReader(get),
    todayYmd: slug => agencyTodayYmd(index.agencies.find(a => a.slug === slug) ?? {}),
    allowMissingLive: true,
    liveListed: await liveReleaseAgencies(get),
  });
  const report = buildGateReport(gateRunId('preview'), 'release-diff (preview, read-only)', slugs, overrides, applyOverrides(flags, overrides));
  const paths = writeGateReport(report);
  console.log(formatGateSummary(report, paths));
  if (report.blocked.length) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
