#!/usr/bin/env npx tsx
/**
 * CIV-1974: builds Atlas Studio's buses-needed and schedule-change files for every agency in config/studio-builds.json,
 * the files Studio's pages and the Studio MCP read (tmp/studio/<slug>-vehicles.json, tmp/studio/<slug>-before-after.json).
 * Runs in the cloud rebuild before the MCP files are built, so a release carries them without a run on a laptop.
 *
 *   npx tsx scripts/studio/studio-builds.ts [--dry-run] [--out tmp/studio] [--feeds <dir>] [--only ttc,mbta] [--follow-map]
 *
 * An agency marked dryRunOnly is built only with --dry-run (the rebuild's dry run), so its files are reported but never
 * published until Ryan OKs its values.
 *
 * --follow-map (CIV-7510): the two weeks compared are picked from the city's saved timetables (comparison-pair.ts), not read from
 * the config's fixed before and after, and a city whose map file has no ordinary week yet keeps its last comparison. The rebuild
 * after each map update (studio-files-update.yml) passes it, and the full rebuild once STUDIO_FILES_EACH_UPDATE is 1.
 *
 * Each feed is fetched once: an archived zip from the archive bucket (gtfs/archive/<slug>/<name>.zip, read only) or a
 * MobilityDatabase dataset (public). The builds themselves are scripts/studio/vehicles-needed.ts and scripts/audit/compare-feed-dates.ts,
 * run one at a time, or with STUDIO_BUILDS_CONCURRENCY=2 (the dry run, CIV-7191) two agencies at a time: the heavy ones in one
 * lane, the rest in the other (buildLanes), and an agency that failed is tried again alone. Writes only to --out; nothing goes
 * to R2. Exits 1 when any agency failed (the others are still written).
 */
import '../../shared/count-reads.mjs';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { studioMapFeedName } from '../../shared/studioFiles';
import { studioVehiclesFileName } from '../../shared/studioVehicles';
import { STUDIO_VEHICLES_PASS_DIR } from '../../pipeline/studioVehiclesFile';
import { HEAVY_SHARD_SLUGS } from '../../pipeline/reprocessShards';
import { arg } from '../lib/cliArg';
import type { PairFile } from './comparison-pair';
import { fetchMdb } from './mdbFeed';

type FeedSource = { archive: string } | { mdb: string };
/** No date: the side reads the week the pipeline picks for that feed, as the map does (an after side on the map's feed). */
type Side = { feed: FeedSource; date?: string };
/** compare-feed-dates' --before/--after value: the zip, with @date only when the side pins one. */
export const sideArg = (zip: string, side: Pick<Side, 'date'>): string => (side.date ? `${zip}@${side.date}` : zip);
/**
 * vehicles.feed and anchor are a fallback: buses needed reads the feed the map's current release processed (the
 * agency's lastRawArchiveKey) unless `pinned` holds it on purpose (CIV-3172).
 */
type AgencyBuild = { vehicles: { feed: FeedSource; anchor: string; pinned?: boolean }; before: Side; after: Side; dryRunOnly?: boolean };

/**
 * CIV-3172 (Ryan, "1"): the feed buses needed reads. The map's current feed (config/agencies/<slug>.json's
 * lastRawArchiveKey, archived at gtfs/archive/<slug>/) with today's rider week, so Fleet never lags the map; the pinned
 * feed and anchor only where the build says `pinned`, or where the agency has no recorded feed.
 */
export function vehiclesSource(slug: string, b: Pick<AgencyBuild, 'vehicles'>, agencyConfig: { lastRawArchiveKey?: string | null } | null): { feed: FeedSource; anchor: string | null; current: boolean } {
  if (!b.vehicles.pinned && agencyConfig?.lastRawArchiveKey) return { feed: { archive: agencyConfig.lastRawArchiveKey }, anchor: null, current: true };
  return { feed: b.vehicles.feed, anchor: b.vehicles.anchor, current: false };
}
const agencyConfigOf = (slug: string) => (existsSync(`config/agencies/${slug}.json`) ? JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as { lastRawArchiveKey?: string | null; lastFeedContentKey?: string | null } : null);

const args = process.argv.slice(2);
const out = resolve(arg('--out') ?? 'tmp/studio');
const feedsDir = resolve(arg('--feeds') ?? join(process.env.RUNNER_TEMP ?? 'tmp', 'studio-feeds'));
const only = arg('--only')?.split(/[\s,]+/).filter(Boolean);
const followMap = args.includes('--follow-map');
const dryRun = args.includes('--dry-run');

/**
 * CIV-3176: the buses-needed file the reprocess built in the same pass as the map's files (same feed, same week), when
 * this run has one and the build isn't pinned. Null otherwise (a resumed run, a refused agency, a Studio error in the
 * pass), and the file is built from the archived feed as before.
 */
export function passVehiclesFile(slug: string, b: Pick<AgencyBuild, 'vehicles'>, passDir = resolve(STUDIO_VEHICLES_PASS_DIR)): string | null {
  const file = join(passDir, studioVehiclesFileName(slug));
  return !b.vehicles.pinned && existsSync(file) ? file : null;
}

const config = JSON.parse(readFileSync('config/studio-builds.json', 'utf8')) as { agencies: Record<string, AgencyBuild> };

const feedName = (f: FeedSource): string => ('archive' in f ? f.archive : f.mdb);

async function fetchFeed(slug: string, feed: FeedSource): Promise<string> {
  const file = join(feedsDir, slug, `${feedName(feed)}.zip`);
  if (existsSync(file)) return file;
  mkdirSync(join(feedsDir, slug), { recursive: true });
  let body: Buffer | null;
  if ('archive' in feed) {
    const { r2GetArchiveBuffer } = await import('../../pipeline/r2');
    body = await r2GetArchiveBuffer(`gtfs/archive/${slug}/${feed.archive}.zip`);
  } else {
    body = await fetchMdb(feed.mdb);
  }
  if (!body) throw new Error(`${slug}: could not fetch ${feedName(feed)}`);
  writeFileSync(file, body);
  return file;
}

/** `told`: its own lines are shown too. */
function run(script: string, scriptArgs: string[], told = false): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn('npx', ['tsx', script, ...scriptArgs], { stdio: ['ignore', told ? 'inherit' : 'ignore', 'inherit'] });
    child.on('error', fail);
    child.on('close', status => (status === 0 ? done() : fail(new Error(`${script} exited ${status}`))));
  });
}

/**
 * CIV-7191: the agencies each lane builds, one after another. With two lanes the heavy agencies (the reprocess's own list)
 * have a lane to themselves, so two of them are never in memory at once (CIV-7106: each build may take up to 8 GB of 16).
 */
export function buildLanes(slugs: readonly string[], concurrency: number): string[][] {
  if (concurrency < 2) return [[...slugs]];
  return [slugs.filter(s => HEAVY_SHARD_SLUGS.includes(s)), slugs.filter(s => !HEAVY_SHARD_SLUGS.includes(s))].filter(l => l.length);
}

/**
 * CIV-7510: the two weeks picked for a city, or null when its last comparison stays. The config's MobilityDatabase files count as
 * saved ones: Guelph's spring and summer of 2026 are only there.
 */
async function pickedSides(slug: string, b: AgencyBuild): Promise<{ before: Side; after: Side; extra: string[] } | null> {
  const file = join(feedsDir, slug, 'pair.json');
  const also = [b.before, b.after].flatMap(s => ('mdb' in s.feed ? [s.feed.mdb] : []));
  await run('scripts/studio/comparison-pair.ts', ['--slug', slug, '--feeds', feedsDir, '--out', file, ...(also.length ? ['--also', also.join(',')] : [])], true);
  const { pair } = JSON.parse(readFileSync(file, 'utf8')) as PairFile;
  const side = (s: { file: string; date: string }): Side => ({ feed: also.includes(s.file) ? { mdb: s.file } : { archive: s.file }, date: s.date });
  return pair && { before: side(pair.before), after: side(pair.after), extra: ['--earlier-season', pair.earlierSeason ? 'yes' : 'no'] };
}

async function build(slug: string, b: AgencyBuild): Promise<boolean> {
  const madeFor = join(out, studioMapFeedName(slug)), mapFeed = agencyConfigOf(slug)?.lastFeedContentKey;
  rmSync(madeFor, { force: true });
  try {
    const fromPass = passVehiclesFile(slug, b);
    if (fromPass) {
      copyFileSync(fromPass, join(out, studioVehiclesFileName(slug)));
      console.log(`studio-builds: ${slug} buses needed from the reprocess's own pass (the map's feed and week)`);
    } else {
      const source = vehiclesSource(slug, b, agencyConfigOf(slug));
      const vehicles = await fetchFeed(slug, source.feed);
      // Without --anchor, vehicles-needed reads today's rider week, the one the current feed covers.
      await run('scripts/studio/vehicles-needed.ts', [vehicles, '--slug', slug, ...(source.anchor ? ['--anchor', source.anchor] : []), '--json', join(out, studioVehiclesFileName(slug))]);
      console.log(`studio-builds: ${slug} buses needed from ${feedName(source.feed)}${source.current ? ' (the map\'s current feed)' : ' (pinned)'}`);
    }
    const sides = followMap ? await pickedSides(slug, b) : { before: b.before, after: b.after, extra: [] };
    if (sides) {
      const before = await fetchFeed(slug, sides.before.feed);
      const after = await fetchFeed(slug, sides.after.feed);
      await run('scripts/audit/compare-feed-dates.ts', ['--slug', slug, '--before', sideArg(before, sides.before), '--after', sideArg(after, sides.after), '--json', join(out, `${slug}-before-after.json`), ...sides.extra]);
    }
    if (followMap && mapFeed) writeFileSync(madeFor, mapFeed);
    console.log(`studio-builds: ${slug} done`);
    return true;
  } catch (e) {
    console.error(`studio-builds: ${slug} failed: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

async function main(): Promise<void> {
  mkdirSync(out, { recursive: true });
  const builds = new Map<string, AgencyBuild>();
  for (const [slug, b] of Object.entries(config.agencies)) {
    if (slug.startsWith('_') || (only && !only.includes(slug))) continue;
    if (b.dryRunOnly && !dryRun) { console.log(`studio-builds: ${slug} skipped (dry run only)`); continue; }
    builds.set(slug, b);
  }
  const lanes = buildLanes([...builds.keys()], Number(process.env.STUDIO_BUILDS_CONCURRENCY ?? 1));
  const bad = new Set<string>();
  await Promise.all(lanes.map(async lane => {
    for (const slug of lane) if (!(await build(slug, builds.get(slug)!))) bad.add(slug);
  }));
  // Two at a time can run short of memory where one at a time doesn't: each failure gets one try alone before it counts.
  if (lanes.length > 1) {
    for (const slug of [...bad]) {
      console.log(`studio-builds: ${slug} trying again alone`);
      if (await build(slug, builds.get(slug)!)) bad.delete(slug);
    }
  }
  const failed = [...builds.keys()].filter(slug => bad.has(slug));
  if (failed.length) {
    console.error(`studio-builds: failed: ${failed.join(', ')}`);
    reportFailures(failed, dryRun);
    process.exit(1);
  }
}

/**
 * #1874: in the cloud rebuild, name the agencies whose files failed as a warning and on the run summary page. The step
 * runs with continue-on-error, so a log line alone went unseen when every schedule comparison failed in the 2026-11-26 publish.
 */
function reportFailures(failed: string[], dry: boolean): void {
  if (!process.env.GITHUB_ACTIONS) return;
  const line = `Studio files failed to build${dry ? ' (dry run)' : ''} for ${failed.join(', ')}: their schedule changes and buses needed are missing from the MCP files. See the step log.`;
  console.log(`::warning title=Studio files failed::${line}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) writeFileSync(summary, `### Studio files\n\n${line}\n`, { flag: 'a' });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('studio-builds.ts')) await main();
