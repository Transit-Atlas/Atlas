/**
 * CIV-7187: which of an agency's lines can be checked at all, and the archived zip its published file was built from.
 * Shared by the release check (card-timetable.ts) and card-compare's --timetable (CIV-7307). The pipeline imports here
 * only fetch files and name a zip by its content key; neither reads a timetable.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ShowsEntry } from '../../../shared/agencyShows.js';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../../pipeline/r2.js';
import { zipContentKey } from '../../../pipeline/feedPeek.js';

export type Config = ShowsEntry & { slug: string; lastRawArchiveKey?: string } & Record<string, unknown>;
/** Settings under which the build reads more, or other, than the one archived zip: not checked rather than guessed. */
export const ADJUSTED = ['supplementalFeedUrls', 'preprocess', 'stopTimeFixes', 'tripSplits', 'stopIdsFromCodes'];
/** The route numbers the build rewrites: only their lines go unchecked. */
export const adjustedRoutes = (config: Config) => new Set([...(config.joinSplitTripRoutes as string[] | undefined ?? []), ...(config.routeSplits as { routeShortName: string }[] | undefined ?? []).map(r => r.routeShortName)]);
/** How many archived zips are tried, newest first, to find the one the release was built from. */
const ZIPS_TRIED = 8;

/** The zip whose content key the published file names, or why there is none: from a folder of <slug>.zip, else the archive. */
export async function builtZip(config: Config, feed: string, zips?: string): Promise<Buffer | string> {
  if (zips) {
    const path = join(zips, `${config.slug}.zip`);
    if (!existsSync(path)) return 'no zip given for this agency';
    const body = readFileSync(path);
    return zipContentKey(body) === feed ? body : 'the zip is not the one the release was built from';
  }
  const prefix = `gtfs/archive/${config.slug}/`;
  const objects = (await r2ListArchiveObjects(prefix)).filter(o => o.key.endsWith('.zip'))
    .sort((a, b) => Number(new Date(b.lastModified ?? 0)) - Number(new Date(a.lastModified ?? 0)));
  const keys = [...new Set([...(config.lastRawArchiveKey ? [`${prefix}${config.lastRawArchiveKey}.zip`] : []), ...objects.map(o => o.key)])];
  for (const key of keys.filter(k => objects.some(o => o.key === k)).slice(0, ZIPS_TRIED)) {
    const body = await r2GetArchiveBuffer(key);
    if (body && zipContentKey(body) === feed) return body;
  }
  return 'the zip the release was built from was not found in the archive';
}
