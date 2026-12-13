import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { matchSupplementalZip, supplementalCandidateOrder, supplementalPlanFor } from '../history-v2-fetch-pinned.js';
import { feedSetSha256 } from '../feedPeek.js';

// CIV-5040: history-rebuild refused SEPTA ("septa has supplemental feeds (google_rail.zip); pass --supplemental-zip-dir
// ... or --bus-only"). Each published period is now rebuilt as it was built: a bus-only sidecar with --bus-only, a merged
// one with the rail zip whose feed-set hash with the period's main zip is the sidecar's feedSha256.
const RAIL = 'https://www3.septa.org/developer/google_rail.zip';

describe('how a period of an agency with supplemental feeds is rebuilt (CIV-5040)', () => {
  it('splits periods by what their sidecar holds', () => {
    expect(supplementalPlanFor([], { key: 'k', routes: { a: {} } })).toBe('main-only');
    expect(supplementalPlanFor([RAIL], { key: 'k', routes: { '17': {} } })).toBe('bus-only');
    expect(supplementalPlanFor([RAIL], { key: 'k', routes: { '17': {} }, supplementalRoutes: { [RAIL]: [] } })).toBe('bus-only');
    expect(supplementalPlanFor([RAIL], { key: 'k', routes: { '17': {}, AIR: {} }, supplementalRoutes: { [RAIL]: ['AIR'] } })).toBe('merged');
    expect(supplementalPlanFor([RAIL], { key: 'k', routes: { AIR: {} }, supplementalRoutes: { [RAIL]: ['AIR'] } })).toBe('rail-only');
  });

  it('tries the rail zips ending on or after the period first, nearest first', () => {
    const keys = ['gtfs/archive/septa--supplemental-1/20240301-aaaa.zip', 'gtfs/archive/septa--supplemental-1/20250115-bbbb.zip',
      'gtfs/archive/septa--supplemental-1/20250601-cccc.zip', 'gtfs/archive/septa--supplemental-1/notes.txt'];
    expect(supplementalCandidateOrder(keys, '20241020').map(k => k.slice(k.lastIndexOf('/') + 1))).toEqual(['20250115-bbbb.zip', '20250601-cccc.zip', '20240301-aaaa.zip']);
  });

  it('takes the rail zip whose set hash with the main zip is the sidecar feedSha256, and none when nothing matches', async () => {
    const main = Buffer.from('bus feed');
    const zips: Record<string, Buffer> = { a: Buffer.from('rail 2024'), b: Buffer.from('rail 2025') };
    const read = async (k: string) => zips[k] ?? null;
    const target = feedSetSha256([main, zips.b]);
    expect((await matchSupplementalZip(main, target, ['a', 'b'], read))?.key).toBe('b');
    expect(await matchSupplementalZip(main, feedSetSha256([main, Buffer.from('other')]), ['a', 'b'], read)).toBeNull();
  });

  it('both workflow jobs rebuild bus-only periods with --bus-only and merged ones with the supplemental args', () => {
    const wf = readFileSync('.github/workflows/history-rebuild.yml', 'utf8');
    expect(wf.match(/supplemental-args\.txt/g)?.length).toBeGreaterThanOrEqual(3);
    expect(wf.match(/zips-bus-only/g)?.length).toBeGreaterThanOrEqual(3);
    expect(wf).toMatch(/EXTRA=\(--bus-only\)/);
  });
});
