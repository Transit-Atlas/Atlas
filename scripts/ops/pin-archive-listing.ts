#!/usr/bin/env npx tsx
/**
 * CIV-5172 (Atlas-Internal#1604): lists the raw-zip archive (gtfs/archive/) once and writes it to --out, so a dry run's
 * change and base sides pick each agency's zip from the same listing (ATLAS_ARCHIVE_LISTING, read by
 * reprocess-derived-artifacts, and since CIV-6370 every archive listing in the run, pipeline/r2.ts r2ListArchiveObjects).
 * dryrun-tag.yml's plan job runs it, and rebuild-release.yml pins one at the start of any run that wasn't given one.
 *
 *   npx tsx scripts/ops/pin-archive-listing.ts --out tmp/archive-listing.json
 *
 * Read-only: lists the archive bucket and writes nothing but the out file.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import '../../pipeline/loadEnv.js';
import { r2ListArchiveObjectsLive } from '../../pipeline/r2.js';
import { ARCHIVE_LISTING_PREFIX, serializeArchiveListing } from '../../pipeline/archiveListingPin.js';

const i = process.argv.indexOf('--out');
const out = i >= 0 ? process.argv[i + 1] : undefined;
if (!out) { console.error('Usage: pin-archive-listing.ts --out <file>'); process.exit(2); }
const listedAt = new Date();
const file = serializeArchiveListing(await r2ListArchiveObjectsLive(ARCHIVE_LISTING_PREFIX), listedAt);
if (!file.objects.some(o => o.key.endsWith('.zip'))) { console.error('The archive listing has no zips: stopping rather than pinning an empty archive.'); process.exit(1); }
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(resolve(out), JSON.stringify(file));
console.log(`Pinned ${file.objects.length} archive objects listed at ${file.listedAt} to ${out}`);
