#!/usr/bin/env npx tsx
/**
 * CIV-7510: which Studio cities' files weren't made from the timetable on the live map, for studio-files-update.yml's daily catch-up. A
 * map update starts the rebuild itself; this finds what that missed: a release published another way, a run that broke before it built
 * anything, or one GitHub dropped while it waited.
 *
 *   npx tsx scripts/studio/studio-files-behind.ts      prints the cities, and writes `cities` for the next step
 *
 * A city is rebuilt from main's records, so only when those name the live map's timetable. When they don't, its update isn't merged yet
 * (or was never published) and the city waits; with the release out for more than DAYS_TO_MERGE days that fails, so somebody is told.
 * Read-only, two reads a city. Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, MCP_LIVE_BUCKET.
 */
import '../../shared/count-reads.mjs';
import { appendFileSync, readFileSync } from 'node:fs';
import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { getR2Client, privateLiveBucketName, r2Get } from '../../pipeline/r2';
import { liveBaselinePointer } from '../../pipeline/releaseDiffBaseline';
import { STUDIO_FILES_PREFIX, STUDIO_MAP_FEED } from '../../shared/studioFiles';
import { studioVehiclesFileName } from '../../shared/studioVehicles';
import { ranDirectly } from '../lib/ranDirectly';
import { readStamps } from '../ops/check-built-release-config';

export const DAYS_TO_MERGE = 2;

/** The timetable (its content key) on the live map, in main's record, and the one the stored files were made for. */
export interface CityFeeds { live: string | null; recorded: string | null; stored: string | null }

export function cityState({ live, recorded, stored }: CityFeeds): 'current' | 'rebuild' | 'wait' {
  if (live && live === stored) return 'current';
  return live && live === recorded ? 'rebuild' : 'wait';
}

/** The timetable a city's stored files were made for, or null when none are stored or their last rebuild didn't finish. */
async function storedFeed(slug: string): Promise<string | null> {
  try {
    const head = await getR2Client().send(new HeadObjectCommand({ Bucket: privateLiveBucketName(), Key: `${STUDIO_FILES_PREFIX}${studioVehiclesFileName(slug)}` }));
    return head.Metadata?.[STUDIO_MAP_FEED] ?? null;
  } catch (e) {
    if ((e as { name?: string }).name === 'NotFound') return null;
    throw e;
  }
}

async function main(): Promise<void> {
  const { agencies } = JSON.parse(readFileSync('config/studio-builds.json', 'utf8')) as { agencies: Record<string, { dryRunOnly?: boolean }> };
  const slugs = Object.keys(agencies).filter(s => !s.startsWith('_') && !agencies[s].dryRunOnly);
  const pointer = await liveBaselinePointer(r2Get);
  if (!pointer) throw new Error('the live release could not be read');
  const { stamps, unread } = await readStamps(slugs, pointer, r2Get);
  if (unread.size) throw new Error(`could not read the live file of ${[...unread.keys()].join(' ')}`);
  const cities: Record<ReturnType<typeof cityState>, string[]> = { current: [], rebuild: [], wait: [] };
  for (const slug of slugs) {
    const { lastFeedContentKey } = JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as { lastFeedContentKey?: string };
    cities[cityState({ live: stamps.get(slug)?.feed ?? null, recorded: lastFeedContentKey ?? null, stored: await storedFeed(slug) })].push(slug);
  }
  console.log(`Made from the live map's timetable: ${cities.current.length} of ${slugs.length}. To rebuild: ${cities.rebuild.join(' ') || 'none'}. Waiting for main's records: ${cities.wait.join(' ') || 'none'}.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `cities=${cities.rebuild.join(' ')}\n`);
  if (!cities.wait.length) return;
  const { generatedAt } = JSON.parse((await r2Get('atlas/release.json'))!) as { generatedAt: string };
  if (!(Date.now() - Date.parse(generatedAt) < DAYS_TO_MERGE * 86_400_000)) {
    console.error(`The live release is more than ${DAYS_TO_MERGE} days old and main's records still name another timetable for ${cities.wait.join(' ')}.`);
    process.exitCode = 1;
  }
}

if (ranDirectly(import.meta.url)) await main();
