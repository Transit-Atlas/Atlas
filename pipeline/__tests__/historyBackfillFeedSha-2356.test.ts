/**
 * #2356: the History backfill records feedSha256 on a new period, as the refresh does (main zip, then the supplemental
 * zips in the agency's supplementalFeedUrls order), so a later rebuild can match the period's rail zip. A pinned
 * rebuild keeps the published top-level fields: a published file with no hash gets none.
 * Real MDOT MTA bus + subway fixture (fixtures/mdot-mta-bus-rail), run through the backfill script itself.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipDir } from './fixtureZip';
import { feedSetSha256, zipSha256 } from '../feedPeek.js';

// The repo's own tsx, not `npx tsx`, which can reach the npm cache or the network (CIV-2976 T4).
const TSX = resolve(__dirname, '../../node_modules/.bin/tsx');
const ROOT = resolve(__dirname, '../..');
const FIXTURE = join(__dirname, 'fixtures/mdot-mta-bus-rail');
const METRO_URL = 'https://mdotmta-gtfs.s3.amazonaws.com/mdotmta_gtfs_metro.zip';
const LIGHTRAIL_URL = 'https://mdotmta-gtfs.s3.amazonaws.com/mdotmta_gtfs_lightrail.zip';
const ZIP = '20260301.zip';

let tmp: string;
let bus: Buffer, metro: Buffer, lightrail: Buffer;
const backfill = (...args: string[]) => execFileSync(TSX, ['pipeline/backfill-history-v2.ts', '--slug', 'mta-maryland', '--zip-dir', join(tmp, 'zips'), ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ATLAS_HEADLINE_FROM_TRUNK: '1' } });
const sidecarIn = (dir: string) => JSON.parse(readFileSync(join(dir, 'history-v2/mta-maryland/20260301.json'), 'utf8'));

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'backfill-feedsha-'));
  bus = await zipDir(join(FIXTURE, 'bus'));
  metro = await zipDir(join(FIXTURE, 'metro-subway'));
  // A second rail zip with other bytes, so the hash shows the order (its ids are prefixed below).
  const z = await JSZip.loadAsync(metro);
  z.file('feed_note.txt', 'light rail stand-in\n');
  lightrail = await z.generateAsync({ type: 'nodebuffer' });
  for (const [dir, buf] of [['zips', bus], ['metro', metro], ['lightrail', lightrail]] as const) {
    mkdirSync(join(tmp, dir), { recursive: true });
    writeFileSync(join(tmp, dir, ZIP), buf);
  }
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('History backfill feedSha256 (#2356)', () => {
  it('a new bus-only period records the main zip\'s hash', () => {
    backfill('--out-dir', join(tmp, 'bus-only'), '--bus-only');
    expect(sidecarIn(join(tmp, 'bus-only')).feedSha256).toBe(feedSetSha256([bus]));
    expect(sidecarIn(join(tmp, 'bus-only')).mainZipSha256).toBe(zipSha256(bus));
  }, 120_000);

  it('a new merged period records main then rail zips in the agency\'s supplementalFeedUrls order, whatever the argument order', () => {
    backfill('--out-dir', join(tmp, 'merged'),
      '--supplemental-zip-dir', `${METRO_URL}=${join(tmp, 'metro')}`,
      '--supplemental-zip-dir', `${LIGHTRAIL_URL}=${join(tmp, 'lightrail')}`,
      '--supplemental-id-prefix', `${LIGHTRAIL_URL}=lr-`);
    const sc = sidecarIn(join(tmp, 'merged'));
    // config/agencies/mta-maryland.json lists light rail first, then metro.
    expect(sc.feedSha256).toBe(feedSetSha256([bus, lightrail, metro]));
    expect(sc.feedSha256).not.toBe(feedSetSha256([bus, metro, lightrail]));
    // CIV-5721: the main zip's own hash, matched against its archive key by a later rebuild.
    expect(sc.mainZipSha256).toBe(zipSha256(bus));
    expect(Object.keys(sc.supplementalRoutes ?? {}).length).toBeGreaterThan(0);
  }, 120_000);

  it('a pinned rebuild keeps the published top-level fields: no hash is added', () => {
    const published = sidecarIn(join(tmp, 'bus-only'));
    delete published.feedSha256;
    mkdirSync(join(tmp, 'published/history-v2/mta-maryland'), { recursive: true });
    writeFileSync(join(tmp, 'published/history-v2/mta-maryland/20260301.json'), JSON.stringify(published));
    backfill('--out-dir', join(tmp, 'pinned'), '--bus-only', '--pin-from', join(tmp, 'published'));
    const rebuilt = sidecarIn(join(tmp, 'pinned/full-rebuild'));
    expect(rebuilt.feedSha256).toBeUndefined();
    expect(rebuilt.refDate).toBe(published.refDate);
  }, 120_000);
});
