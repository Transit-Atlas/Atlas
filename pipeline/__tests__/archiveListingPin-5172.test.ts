import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { ARCHIVE_LISTING_ENV, archiveLister, parseArchiveListing, pinnedArchiveObjects, serializeArchiveListing } from '../archiveListingPin';
import type { R2ObjectInfo } from '../r2';

// CIV-5172 (Atlas-Internal#1604): dry run 48888929976's base read Omaha's November zip and its change read one uploaded 33
// minutes after both sides started, so a feed difference showed as the code's. Both sides now pick from one listing.
const obj = (key: string, at: string): R2ObjectInfo => ({ key, lastModified: new Date(at), size: 10 });
const before = [
  obj('gtfs/archive/omahametro/20261212-a6d5ca34584041b8.zip', '2026-11-02T15:19:28Z'),
  obj('gtfs/archive/omaha/20261101-0000000000000000.zip', '2026-10-01T00:00:00Z'),
];
const uploadedDuringRun = obj('gtfs/archive/omahametro/20270313-27605477bd772bf4.zip', '2026-12-11T22:59:43Z');

describe('one archive listing for both dry-run sides (CIV-5172)', () => {
  const file = parseArchiveListing(JSON.stringify(serializeArchiveListing(before, new Date('2026-12-11T22:26:27Z'))));

  it('a side reads only the pinned listing, so a zip uploaded during the run reaches neither side', async () => {
    const live = vi.fn(async (prefix: string) => [...before, uploadedDuringRun].filter(o => o.key.startsWith(prefix)));
    const { list, pinnedAt } = archiveLister(live, { [ARCHIVE_LISTING_ENV]: '/pinned.json' }, () => JSON.stringify(file));
    expect(pinnedAt).toBe('2026-12-11T22:26:27.000Z');
    const keys = (await list('gtfs/archive/omahametro/')).map(o => o.key);
    expect(keys).toEqual(['gtfs/archive/omahametro/20261212-a6d5ca34584041b8.zip']);
    expect(live).not.toHaveBeenCalled();
  });

  it('keeps upload times and one agency per prefix (omaha is not omahametro)', () => {
    const [o] = pinnedArchiveObjects(file, 'gtfs/archive/omaha/');
    expect(pinnedArchiveObjects(file, 'gtfs/archive/omaha/')).toHaveLength(1);
    expect(o.lastModified?.toISOString()).toBe('2026-10-01T00:00:00.000Z');
  });

  it('reads the live archive without a pin, and stops on a pin it cannot read', async () => {
    const live = vi.fn(async () => before);
    expect(archiveLister(live, {}).pinnedAt).toBeNull();
    await archiveLister(live, {}).list('gtfs/archive/omaha/');
    expect(live).toHaveBeenCalledOnce();
    expect(() => archiveLister(live, { [ARCHIVE_LISTING_ENV]: '/x.json' }, () => '{"objects":[]}')).toThrow(ARCHIVE_LISTING_ENV);
    expect(() => archiveLister(live, { [ARCHIVE_LISTING_ENV]: '/x.json' }, () => { throw new Error('ENOENT'); })).toThrow('ENOENT');
  });

  it('the reprocess picks through the lister, and the workflows pass the plan\'s listing to both sides', () => {
    const reprocess = readFileSync('pipeline/reprocess-derived-artifacts.ts', 'utf8');
    const pick = reprocess.slice(reprocess.indexOf('async function selectArchiveKey'), reprocess.indexOf('function localArchivePath'));
    expect(pick).toContain('archiveListing.list(');
    expect(pick).not.toContain('r2ListArchiveObjects(');

    type Job = { outputs?: Record<string, string>; with?: Record<string, string>; steps?: Array<{ id?: string; name?: string; run?: string; if?: string; uses?: string }> };
    const tag = load(readFileSync('.github/workflows/dryrun-tag.yml', 'utf8')) as { jobs: Record<string, Job> };
    expect(tag.jobs.plan.outputs?.archive_listing).toContain('steps.listing.outputs.artifact');
    expect(tag.jobs.plan.steps?.find(s => s.id === 'listing')?.run).toContain('scripts/ops/pin-archive-listing.ts');
    expect(tag.jobs.build.with?.archive_listing).toBe('${{ needs.plan.outputs.archive_listing }}');

    const rebuild = load(readFileSync('.github/workflows/rebuild-release.yml', 'utf8')) as { on: { workflow_call: { inputs: Record<string, unknown> } }; jobs: Record<string, Job> };
    expect(rebuild.on.workflow_call.inputs.archive_listing).toBeTruthy();
    const steps = rebuild.jobs['dry-run'].steps ?? [];
    const pin = steps.findIndex(s => s.run?.includes('ATLAS_ARCHIVE_LISTING=') && s.if === 'inputs.archive_listing');
    const reprocessStep = steps.findIndex(s => s.id === 'reprocess');
    expect(pin).toBeGreaterThan(-1);
    expect(pin).toBeLessThan(reprocessStep);
    // CIV-6370: the publish job pins its own listing at its start (its lock, atlas-data-release, is the archive writer's
    // too), never a dry run's.
    const publish = JSON.stringify(rebuild.jobs.publish ?? {});
    expect(publish).toContain('scripts/ops/pin-archive-listing.ts');
    expect(publish).not.toContain('inputs.archive_listing');
  });
});
