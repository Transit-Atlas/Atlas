/**
 * CIV-5721 (#2395): a History rebuild finds a period's zip by the hash its sidecar records, not the first zip by name.
 * An archive key ends with the first 16 hex of its zip's plain sha256; the sidecar's feedSha256 is feedSetSha256 (a
 * hash over each zip's hash), so it never matches a key. New sidecars also record mainZipSha256, matched from the keys;
 * older ones are checked after download (pickPeriodZipByFeedHash). History A rerun 49298956898 took "first of N" for 6.
 */
import { describe, expect, it } from 'vitest';
import { feedSetSha256, zipSha256 } from '../feedPeek.js';
import { rawFeedDigest } from '../r2.js';
import { pickPeriodZipByFeedHash, pickZipSource, skippedHashCheck } from '../history-v2-fetch-pinned.js';

const zipA = Buffer.from('first zip bytes');
const zipB = Buffer.from('second zip bytes');
const rail = Buffer.from('rail zip bytes');
const keyOf = (buf: Buffer) => `gtfs/archive/acme/20260301-${rawFeedDigest(buf)}.zip`;
// Sorted by name, so the "first by name" is whichever digest sorts first.
const keys = [keyOf(zipA), keyOf(zipB)].sort();
const [firstByName, secondByName] = keys;
const bufOf = (k: string) => (k === keyOf(zipA) ? zipA : zipB);
const read = async (k: string) => bufOf(k);

describe('History rebuild zip pick by recorded hash (CIV-5721)', () => {
  it('the key-only pick can\'t read feedSha256: two zips share the period key, first by name, and it says so', () => {
    const pick = pickZipSource('20260301', '20260215', undefined, keys, null);
    expect(pick.source).toMatchObject({ kind: 'r2', key: firstByName });
    expect(pick.source?.why).toContain('first of 2 by name; no hash match from the keys');
    expect(pick.candidates).toEqual(keys);
    // The old match: feedSha256's first 16 hex never end a key.
    expect(feedSetSha256([bufOf(secondByName)]).slice(0, 16)).not.toBe(rawFeedDigest(bufOf(secondByName)));
  });

  it('a sidecar recording mainZipSha256 picks the second zip from the keys alone', () => {
    const pick = pickZipSource('20260301', '20260215', zipSha256(bufOf(secondByName)), keys, null);
    expect(pick.source).toMatchObject({ kind: 'r2', key: secondByName, why: 'content hash in the key matches the sidecar mainZipSha256' });
    expect(pick.candidates).toEqual([secondByName]);
  });

  it('a main-only sidecar with only feedSha256 picks the second zip after download, and hands its bytes on', async () => {
    const base = pickZipSource('20260301', '20260215', undefined, keys, null);
    const { pick, buf } = await pickPeriodZipByFeedHash(base, feedSetSha256([bufOf(secondByName)]), read);
    expect(pick.source).toMatchObject({ kind: 'r2', key: secondByName });
    expect(pick.source?.why).toBe('its hash gives the sidecar feedSha256 (2 of 2 archived zips named by the period key)');
    expect(pick.candidates).toEqual([secondByName, firstByName]);
    expect(buf).toBe(bufOf(secondByName));
  });

  it('a sidecar with supplementals: the main zip alone can\'t make its feedSha256, so it falls back by name with the reason', async () => {
    const base = pickZipSource('20260301', '20260215', undefined, keys, null);
    const merged = feedSetSha256([bufOf(secondByName), rail]);
    const { pick, buf } = await pickPeriodZipByFeedHash(base, merged, read);
    expect(pick.source).toMatchObject({ kind: 'r2', key: firstByName });
    expect(pick.source?.why).toBe('archived zip named by the period key, first of 2 by name: no hash match (none of the 2 gives the sidecar feedSha256)');
    expect(buf).toBeUndefined();
    // Recording mainZipSha256 fixes it: the keys find the main zip whatever the supplementals are.
    expect(pickZipSource('20260301', '20260215', zipSha256(bufOf(secondByName)), keys, null).source).toMatchObject({ key: secondByName });
  });

  it('no hash match keeps the first by name and says no hash match; one candidate or no hash reads nothing', async () => {
    const base = pickZipSource('20260301', '20260215', undefined, keys, null);
    const { pick } = await pickPeriodZipByFeedHash(base, feedSetSha256([Buffer.from('some other feed')]), read);
    expect(pick.source).toMatchObject({ kind: 'r2', key: firstByName });
    expect(pick.source?.why).toContain('no hash match');
    expect(pick.candidates).toEqual(keys);
    let reads = 0;
    const counting = async (k: string) => { reads++; return bufOf(k); };
    await pickPeriodZipByFeedHash(base, undefined, counting);
    await pickPeriodZipByFeedHash(pickZipSource('20260301', '20260215', undefined, [keys[0]], null), feedSetSha256([zipA]), counting);
    expect(reads).toBe(0);
  });

  it('a skipped hash check says why in the source line; a single zip says nothing extra', async () => {
    const base = pickZipSource('20260301', '20260215', undefined, keys, null);
    const { pick } = await pickPeriodZipByFeedHash(base, undefined, read);
    expect(pick.source?.why).toContain('hash check skipped: the stored sidecar has no feedSha256');
    expect(skippedHashCheck(base, 'a merged period').source?.why).toMatch(/first of 2 by name; no hash match from the keys\); hash check skipped: a merged period$/);
    const one = pickZipSource('20260301', '20260215', undefined, [keys[0]], null);
    expect(skippedHashCheck(one, 'x')).toBe(one);
  });
});
