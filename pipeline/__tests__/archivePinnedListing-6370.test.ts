import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ARCHIVE_LISTING_ENV, serializeArchiveListing } from '../archiveListingPin';
import { r2ListArchiveObjects } from '../r2';
import { takeRefused } from '../../src/test/noRealStorage';

// The missing bucket is what these two check, so asking for it is no mistake here (CIV-7888).
const bucketAsked = () => expect(new Set(takeRefused())).toEqual(new Set(['R2_ARCHIVE_BUCKET_NAME asked for']));

const saved = { pin: process.env[ARCHIVE_LISTING_ENV], bucket: process.env.R2_ARCHIVE_BUCKET_NAME };
afterEach(() => {
  if (saved.pin === undefined) delete process.env[ARCHIVE_LISTING_ENV]; else process.env[ARCHIVE_LISTING_ENV] = saved.pin;
  if (saved.bucket === undefined) delete process.env.R2_ARCHIVE_BUCKET_NAME; else process.env.R2_ARCHIVE_BUCKET_NAME = saved.bucket;
});

describe('a run with one pinned archive listing lists nothing again (CIV-6370)', () => {
  it('reads an agency folder from the pin, without a bucket or a request', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pin-6370-'));
    const file = join(dir, 'listing.json');
    const at = new Date('2026-12-18T12:00:00Z');
    writeFileSync(file, JSON.stringify(serializeArchiveListing([
      { key: 'gtfs/archive/ttc/2026-12-01-abc.zip', lastModified: at, size: 10 },
      { key: 'gtfs/archive/ttc-trips/2026-12-01-def.zip', lastModified: at, size: 11 },
      { key: 'gtfs/archive/yrt/2026-11-01-ghi.zip', lastModified: null, size: 12 },
    ], at)));
    process.env[ARCHIVE_LISTING_ENV] = file;
    delete process.env.R2_ARCHIVE_BUCKET_NAME; // a live listing would throw for the missing bucket
    expect((await r2ListArchiveObjects('gtfs/archive/ttc/')).map(o => o.key)).toEqual(['gtfs/archive/ttc/2026-12-01-abc.zip']);
    expect((await r2ListArchiveObjects('gtfs/archive/yrt/'))[0]).toMatchObject({ size: 12, lastModified: null });
    // Outside the pinned prefix it lists the bucket as before.
    await expect(r2ListArchiveObjects('gtfs/live-surface/')).rejects.toThrow(/R2_ARCHIVE_BUCKET_NAME/);
    bucketAsked();
  });

  it('with no pin it lists the bucket', async () => {
    delete process.env[ARCHIVE_LISTING_ENV];
    delete process.env.R2_ARCHIVE_BUCKET_NAME;
    await expect(r2ListArchiveObjects('gtfs/archive/ttc/')).rejects.toThrow(/R2_ARCHIVE_BUCKET_NAME/);
    bucketAsked();
  });

  it('the check right before an archive write reads the live archive, and every rebuild run pins one listing', () => {
    expect(readFileSync('pipeline/archiveIfMissing.ts', 'utf8')).toContain('listArchive: prefix => r2ListArchiveObjectsLive(prefix)');
    const yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    expect(yml.match(/name: Pin one archive listing for this run/g)).toHaveLength(2);
    expect(yml).toContain("if: ${{ !inputs.archive_listing }}");
  });
});
