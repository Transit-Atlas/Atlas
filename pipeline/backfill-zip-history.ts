/**
 * One-off backfill from local zips (CIV-4866: was backfill-cdta-history.ts and backfill-gcrta-history.ts, which differed
 * only in slug, zip list and the name in the period-key regex): process an agency's historical GTFS zips in the order
 * given (oldest first), write history snapshots to atlas-archive, and archive each zip. Does NOT touch atlas/<slug>.json.
 * Writes to R2: run only with an explicit go-ahead. Reads each zip's end date with the shared peekFeedInfo (feedPeek.ts,
 * the date processing records, #1768), not the copies' own feed_info-only reader.
 *
 * Run: npx tsx pipeline/backfill-zip-history.ts <slug> <zip> [<zip> ...]
 * e.g. npx tsx pipeline/backfill-zip-history.ts gcrta "~/Downloads/gcrta Jun 27 2014.zip" "~/Downloads/gcrta 2016.zip"
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { pathToFileURL } from 'node:url';
import { config } from 'dotenv';
config({ path: resolve('.env.local') });
import { processGtfsBuffer } from './process-core.js';
import { r2PutArchive } from './r2.js';
import { writeBackfillSnapshot } from './historyBackfillSnapshot.js';
import { assertKnownFlags } from './cliFlags.js';
import { peekFeedInfo } from './feedPeek.js';

/**
 * The history period a zip is filed under: its feed end date, else its feed version, else the file name after the
 * agency's name ("gcrta Jun 27 2014.zip" -> "Jun-27-2014").
 */
export function backfillPeriodKey(path: string, slug: string, feedExpiry: string | null, feedVersion: string | null): string {
  const name = new RegExp(`.*${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i');
  return feedExpiry ?? feedVersion ?? path.replace(name, '').replace('.zip', '').trim().replace(/\s+/g, '-');
}

async function main() {
  const args = process.argv.slice(2);
  assertKnownFlags(args, {}); // CIV-3017: a mistyped flag must not turn into a real write
  const [slug, ...feeds] = args;
  if (!slug || feeds.length === 0) {
    console.error('Usage: npx tsx pipeline/backfill-zip-history.ts <slug> <zip> [<zip> ...]');
    process.exit(1);
  }
  if (!process.env.R2_ACCESS_KEY_ID) {
    console.error('Missing R2 credentials. Add R2_* vars to .env.local');
    process.exit(1);
  }

  for (const path of feeds) {
    console.log(`\nProcessing: ${path}`);
    const buf = readFileSync(path);
    const { feedExpiry, feedVersion } = await peekFeedInfo(buf);
    const periodKey = backfillPeriodKey(path, slug, feedExpiry, feedVersion);
    console.log(`  feed_end_date: ${feedExpiry ?? '(none)'} → periodKey: ${periodKey}`);

    const result = await processGtfsBuffer(buf, msg => process.stdout.write(`  ${msg}\n`), { slug });
    console.log(`  Processed ${result.featureCount} features`);

    const archiveKey = feedExpiry ?? feedVersion;
    if (archiveKey) {
      await r2PutArchive(`gtfs/archive/${slug}/${archiveKey}.zip`, buf, 'application/zip');
      console.log(`  Archived zip → gtfs/archive/${slug}/${archiveKey}.zip`);
    } else {
      console.log(`  [warn] No feed_end_date — zip not archived`);
    }

    const { changed, total } = await writeBackfillSnapshot(slug, result.geojson, periodKey);
    console.log(`  History: ${changed.length}/${total} routes changed (${changed.slice(0, 6).join(', ')}${changed.length > 6 ? '…' : ''})`);
  }

  console.log('\nDone. Run: npm run build-history');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch(err => { console.error(err); process.exit(1); });
