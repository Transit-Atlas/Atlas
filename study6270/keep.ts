/**
 * CIV-6270 one-off, not for merge: copies named timetable zips saved on this Mac into the private archive, where the
 * refresh looks for them. Adds files only: it never replaces or deletes one, and touches no public file.
 *   npx tsx study6270/keep.ts <folder> <slug>...            prints what it would add; contacts nothing
 *   npx tsx study6270/keep.ts <folder> --write <slug>...    adds them (needs the write keys and Ryan's yes)
 */
import { readFileSync } from 'node:fs';
import { peekFeedDates } from '../pipeline/feedDates.js';
import { peekFeedInfo } from '../pipeline/feedPeek.js';
import { feedZipProblem } from '../pipeline/feedZipCheck.js';
import { tryArchiveHeldFeed } from '../pipeline/archiveIfMissing.js';
import { r2GetArchiveBuffer, rawFeedArchiveKey } from '../pipeline/r2.js';

const [dir, ...rest] = process.argv.slice(2);
const write = rest.includes('--write');
const slugs = rest.filter(a => a !== '--write');
for (const slug of slugs) {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`bad slug ${slug}`);
  const buf = readFileSync(`${dir}/${slug}.zip`);
  const problem = await feedZipProblem(buf);
  if (problem) throw new Error(`${slug}: ${problem}`);
  const { feedExpiry, feedVersion } = await peekFeedInfo(buf);
  const { feedStart } = await peekFeedDates(buf);
  const key = `gtfs/archive/${slug}/${rawFeedArchiveKey(feedExpiry, feedVersion, buf)}.zip`;
  console.log(`${slug}: runs ${feedStart} to ${feedExpiry}, ${buf.length} bytes -> ${key}`);
  if (!write) continue;
  const added = await tryArchiveHeldFeed(slug, buf, feedExpiry, feedVersion, m => process.stdout.write(m));
  if (!added) { console.log(`${slug}: not added (already there, or the warning above)`); continue; }
  const back = await r2GetArchiveBuffer(added);
  console.log(`${slug}: ${back?.equals(buf) ? 'added and read back the same' : 'READ BACK DIFFERENT'}`);
}
