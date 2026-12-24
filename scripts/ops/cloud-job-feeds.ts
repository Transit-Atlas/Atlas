#!/usr/bin/env npx tsx
/**
 * CIV-6880: saves the archived feeds a cloud job asked for (run-heavy.sh --cloud --feed <slug>) to tmp/feeds/<slug>.zip.
 * It runs in its own step, the only one given the read-only archive keys; the job itself runs with none.
 *
 *   npx tsx scripts/ops/cloud-job-feeds.ts <tag-message file>
 *
 * feed=<slug> is the zip a rebuild reads today (reprocessArchivePick); feed=<slug>@<name> is that archived zip exactly
 * (gtfs/archive/<slug>/<name>.zip), an agency's second feed included (<slug>--supplemental-1@<name>). Read-only: writes nothing but tmp/feeds/.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import '../../pipeline/loadEnv.js';
import { reprocessArchivePick, type ArchivePickAgency } from '../../pipeline/archivePick.js';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2.js';
import { agencyTodayYmd } from '../../shared/feedAvailability.js';
import { feedRequests } from './cloudJobFeeds.js';

const file = process.argv[2];
if (!file) { console.error('Usage: cloud-job-feeds.ts <tag-message file>'); process.exit(2); }
const index = JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: (ArchivePickAgency & { slug: string })[] };
const agencies = new Map(index.agencies.map(a => [a.slug, a]));
for (const { slug, name } of feedRequests(readFileSync(file, 'utf8'))) {
  // An agency's second feed (Washington's rail) is archived as <slug>--supplemental-<n>, and has to be named exactly.
  const agency = agencies.get(name ? slug.replace(/--supplemental-\d+$/, '') : slug);
  if (!agency) throw new Error(`No agency ${slug} in config/agencies`);
  const prefix = `gtfs/archive/${slug}/`;
  let key = `${prefix}${name}.zip`;
  if (!name) {
    const pick = await reprocessArchivePick(await r2ListArchiveObjects(prefix), agency, agencyTodayYmd(agency as never), r2GetArchiveBuffer);
    if (!pick) throw new Error(`${slug} has no archived feed`);
    if ('refuse' in pick) throw new Error(`${slug}: ${pick.refuse}`);
    key = pick.key;
  }
  const body = await r2GetArchiveBuffer(key);
  if (!body) throw new Error(`${key} is not in the archive`);
  mkdirSync('tmp/feeds', { recursive: true });
  writeFileSync(`tmp/feeds/${slug}.zip`, body);
  console.log(`tmp/feeds/${slug}.zip is ${key}`);
}
