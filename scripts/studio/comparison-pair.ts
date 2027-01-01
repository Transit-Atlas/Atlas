#!/usr/bin/env npx tsx
/**
 * CIV-7510: picks the two weeks of one city's schedule comparison (pipeline/comparisonWeeks.ts) from its saved timetables, and
 * saves the zips it needs where studio-builds.ts looks for them. Read-only: one listing of the city's folder in the archive, then
 * its files from the map's own back, until an older one can't change the answer.
 *
 *   npx tsx scripts/studio/comparison-pair.ts --slug <slug> --feeds <dir> --out <pair.json> [--also <mdb id>,<mdb id>]
 *
 * --also: MobilityDatabase datasets read as saved files too, for months our own archive doesn't have.
 *
 * Writes { pair: null } when the map's file has no ordinary week yet: the last comparison then stays.
 */
import '../../shared/count-reads.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { agencyProcessOptions, type AgencyFeedConfig } from '../../pipeline/agencyFeeds';
import { comparedDate, findComparison, holdsSeasonBefore, savedNewestFirst, NotFetchedError, savedWeeks, type SavedFile } from '../../pipeline/comparisonWeeks';
import { peekFeedDates } from '../../pipeline/feedDates';
import { mondayOf } from '../../pipeline/ordinaryService';
import { readPreparedFeed } from '../../pipeline/preparedFeed';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2';
import { archiveKeyEndDate } from '../../pipeline/sameSeasonFeed';
import { mapAnchor } from '../../pipeline/serviceDays';
import { studioSeason } from '../../shared/studioBeforeAfter';
import { arg } from '../lib/cliArg';
import { fetchMdb, mdbSavedAt } from './mdbFeed';

export interface PairFile { pair: { before: Side; after: Side; changed: number; of: number; otherSchedule: boolean; earlierSeason: boolean } | null }
interface Side { file: string; date: string }

async function main(): Promise<void> {
  const slug = arg('--slug'), feeds = arg('--feeds'), out = arg('--out');
  if (!slug || !feeds || !out) { console.error('Usage: comparison-pair.ts --slug <slug> --feeds <dir> --out <pair.json>'); process.exit(1); }
  const agency = JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as AgencyFeedConfig & { lastRawArchiveKey?: string | null };
  if (!agency.lastRawArchiveKey) throw new Error(`${slug} has no recorded timetable file`);
  const options = agencyProcessOptions(agency);

  const prefix = `gtfs/archive/${slug}/`;
  const also = arg('--also')?.split(',').filter(Boolean) ?? [];
  const files = savedNewestFirst<SavedFile & { at: number }>([
    ...(await r2ListArchiveObjects(prefix))
      .filter(o => o.key.endsWith('.zip') && !o.key.slice(prefix.length).includes('/'))
      .map(o => ({ at: o.lastModified?.getTime() ?? 0, name: basename(o.key, '.zip'), end: archiveKeyEndDate(o.key) })),
    ...also.map(id => ({ at: mdbSavedAt(id), name: id, end: null })),
  ]);
  const zip = async (file: SavedFile): Promise<Buffer> => {
    const path = join(feeds, slug, `${file.name}.zip`);
    if (existsSync(path)) return readFileSync(path);
    const body = await (also.includes(file.name) ? fetchMdb(file.name) : r2GetArchiveBuffer(`${prefix}${file.name}.zip`)).catch(() => null);
    if (!body) throw new NotFetchedError(`${file.name} could not be downloaded, so the last comparison stays`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    return body;
  };

  const mapMonday = mondayOf(mapAnchor());
  const say = (line: string) => console.log(`comparison-pair: ${slug}: ${line}`);
  say(`saved files, newest first: ${files.map(f => `${f.name} (${new Date(f.at).toISOString().slice(0, 10)})`).join(', ')}`);
  const { pair, weeks, unread } = await findComparison(files, {
    mapFile: agency.lastRawArchiveKey, mapMonday, say,
    read: async file => savedWeeks((await readPreparedFeed(await zip(file), undefined, options)).gtfs, file.name, { region: options.region, last: mapMonday }),
  });

  let found: PairFile['pair'] = null;
  const looked = `${files.length - unread.length} of ${files.length} saved files read`;
  if (pair) {
    const date = comparedDate(pair.after.monday), before = comparedDate(pair.before.monday), season = studioSeason(date);
    let earlierSeason = weeks.some(w => w.monday < pair.after.monday && studioSeason(comparedDate(w.monday)) === season);
    // Only asked where the page would say there is none.
    for (const file of unread) {
      if (earlierSeason || studioSeason(before) === season) break;
      const { feedStart, feedExpiry } = await peekFeedDates(await zip(file));
      earlierSeason = !!feedStart && !!feedExpiry && holdsSeasonBefore(feedStart, feedExpiry, date);
    }
    found = { before: { file: pair.before.file, date: before }, after: { file: pair.after.file, date }, changed: pair.changed, of: pair.of, otherSchedule: pair.otherSchedule, earlierSeason };
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ pair: found } satisfies PairFile, null, 1)}\n`);
  say(found
    ? `${found.before.date} (${found.before.file}) against ${found.after.date} (${found.after.file}): ${found.changed} of ${found.of} routes ran other start times${found.otherSchedule ? '' : ', under a tenth, so the oldest week saved'}; earlier week of that season saved: ${found.earlierSeason ? 'yes' : 'no'}; ${looked}`
    : `no ordinary week in the map's file to compare, so the last comparison stays; ${looked}`);
}

await main();
