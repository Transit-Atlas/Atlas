#!/usr/bin/env npx tsx
/**
 * CIV-6880: saves the archived feeds a cloud job asked for (run-heavy.sh --cloud --feed <slug>) to tmp/feeds/<slug>.zip.
 * It runs in its own step, the only one given the read-only archive keys; the job itself runs with none.
 *
 *   npx tsx scripts/ops/cloud-job-feeds.ts <tag-message file>
 *
 * feed=<slug> is the zip a rebuild reads today (reprocessArchivePick); feed=<slug>@<name> is that archived zip exactly
 * (gtfs/archive/<slug>/<name>.zip; <slug>--supplemental-<n>@<name> an extra feed's). With dry-run=<run id> in the same
 * message it is the version that run read, extra feeds too, and any other version stops the job (CIV-7280): the dry run's
 * files are saved first, by the step before. Read-only: writes nothing but tmp/feeds/.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import '../../pipeline/loadEnv.js';
import { listArchiveOnce } from '../../pipeline/archiveListingPin.js';
import { reprocessArchivePick, type ArchivePickAgency } from '../../pipeline/archivePick.js';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2.js';
import type { TimetableReport } from '../../pipeline/timetablesUsed.js';
import { agencyTodayYmd } from '../../shared/feedAvailability.js';
import { dryRunReports, feedRequests, feedsToRead } from './cloudJobFeeds.js';

const file = process.argv[2];
if (!file) { console.error('Usage: cloud-job-feeds.ts <tag-message file>'); process.exit(2); }
const message = readFileSync(file, 'utf8');
const index = JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: (ArchivePickAgency & { slug: string })[] };
const agencies = new Map(index.agencies.map(a => [a.slug, a]));
const reports = dryRunReports(message, existsSync).map(path => JSON.parse(readFileSync(path, 'utf8')) as TimetableReport);
/** CIV-7818: a job that asked for 40 agencies' feeds listed the archive 40 times, and a listing is billed like a write. */
const listArchive = listArchiveOnce(r2ListArchiveObjects);
let fromRun = 0;
for (const { feed, name, sha256, fromRun: pinned } of feedsToRead(feedRequests(message), reports)) {
  const prefix = `gtfs/archive/${feed}/`;
  let key = `${prefix}${name}.zip`, picked: Buffer | undefined;
  if (!name) {
    const agency = agencies.get(feed);
    if (!agency) throw new Error(`No agency ${feed} in config/agencies`);
    const pick = await reprocessArchivePick(await listArchive(prefix), agency, agencyTodayYmd(agency as never), r2GetArchiveBuffer);
    if (!pick) throw new Error(`${feed} has no archived feed`);
    if ('refuse' in pick) throw new Error(`${feed}: ${pick.refuse}`);
    key = pick.key;
    picked = pick.body;
  }
  const body = picked ?? await r2GetArchiveBuffer(key);
  if (!body) throw new Error(pinned ? "A timetable the dry run read is not in the archive any more" : `${key} is not in the archive`);
  if (sha256 && createHash('sha256').update(body).digest('hex') !== sha256) throw new Error("An archived timetable is not the file the dry run read: its contents changed");
  mkdirSync('tmp/feeds', { recursive: true });
  writeFileSync(`tmp/feeds/${feed}.zip`, body);
  if (pinned) fromRun += 1;
  else console.log(`tmp/feeds/${feed}.zip is ${key}`);
}
if (fromRun) console.log(`${fromRun} feeds saved in the versions the dry run read`);
