#!/usr/bin/env npx tsx
/**
 * migrate-gtfs-archive.ts — upload existing local GTFS zips to the atlas-archive R2 bucket.
 *
 * Walks a local directory of GTFS zip files, peeks at feed_info.txt inside each to get
 * the service end date, and uploads to gtfs/archive/{slug}/{feedExpiry}.zip.
 *
 * Usage:
 *   npm run migrate-archive                                    → scans default GTFS path
 *   npm run migrate-archive -- /path/to/gtfs                  → custom directory
 *   npm run migrate-archive -- --dry-run                      → preview without uploading
 *   npm run migrate-archive -- /path/to/gtfs --dry-run
 *
 * Requires R2_ARCHIVE_BUCKET_NAME and R2_* credentials in .env.local.
 */
import { readdirSync, statSync, readFileSync } from 'fs';
import { resolve, join, basename, extname } from 'path';
import { config } from 'dotenv';
import { r2PutArchive } from './r2.js';
import { GTFS_ARCHIVE_DIR } from './gtfsArchivePath.js';
import { assertKnownFlags } from './cliFlags.js';
import { peekFeedInfoRow } from './feedPeek.js';

config({ path: resolve('.env.local') });

const DEFAULT_GTFS_DIR = GTFS_ARCHIVE_DIR;

assertKnownFlags(process.argv.slice(2), { '--dry-run': 'flag' }); // CIV-3017: a mistyped flag must not turn into a real write
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const dirArg = args.find(a => !a.startsWith('--'));
const gtfsDir = dirArg ?? DEFAULT_GTFS_DIR;

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[()[\]]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function walkZips(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkZips(full));
    } else if (entry.endsWith('.zip')) {
      results.push(full);
    }
  }
  return results;
}

async function main() {
  console.log(`Scanning: ${gtfsDir}${dryRun ? ' (dry run)' : ''}\n`);

  const zips = walkZips(gtfsDir);
  console.log(`Found ${zips.length} zip files\n`);

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const zipPath of zips) {
    const filename = basename(zipPath, extname(zipPath));
    const slug = slugify(filename);
    const buf = readFileSync(zipPath);

    // Sanity check
    if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      console.log(`  SKIP (not a zip) ${zipPath}`);
      skipped++;
      continue;
    }

    const { feedExpiry, feedVersion } = await peekFeedInfoRow(buf);
    const archiveKey = feedExpiry ?? feedVersion;

    if (!archiveKey) {
      console.log(`  SKIP (no feed_end_date or feed_version) ${slug}`);
      skipped++;
      continue;
    }

    // Use gtfs/historical/ prefix (not gtfs/archive/) — local filenames don't match
    // Atlas agency slugs, so keep them separate from pipeline-generated archives.
    const r2Key = `gtfs/historical/${slug}/${archiveKey}.zip`;
    const kb = Math.round(buf.length / 1024);

    if (dryRun) {
      console.log(`  [dry] ${r2Key}  (${kb} KB, from: ${filename})`);
      uploaded++;
      continue;
    }

    try {
      await r2PutArchive(r2Key, buf, 'application/zip');
      console.log(`  OK  ${r2Key}  (${kb} KB)`);
      uploaded++;
    } catch (e) {
      console.log(`  FAIL ${r2Key} — ${e instanceof Error ? e.message : e}`);
      failed++;
    }
  }

  console.log(`\n  ${uploaded} uploaded, ${skipped} skipped, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
