import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { backfillPeriodKey } from '../backfill-zip-history';

// CIV-4866: one local-zip history backfill replaces the CDTA and GCRTA copies, filing each zip under the same period.
describe('backfill-zip-history (CIV-4866)', () => {
  const old = (slug: string, path: string) => path.replace(new RegExp(`.*${slug}\\s*`, 'i'), '').replace('.zip', '').trim().replace(/\s+/g, '-');
  it('files a zip with no feed_info under the same period key the per-agency copies did', () => {
    for (const [slug, path] of [
      ['cdta', '/Users/ryan/Downloads/cdta Jun 24 2016.zip'], ['cdta', '/Users/ryan/Downloads/cdta Jul 07 2024.zip'],
      ['gcrta', '/Users/ryan/Downloads/gcrta Jun 27 2014.zip'], ['gcrta', '/Users/ryan/Downloads/gcrta 2016.zip'], ['gcrta', '/Users/ryan/Downloads/gcrta june 2 2022.zip'],
    ]) expect(backfillPeriodKey(path, slug, null, null)).toBe(old(slug, path));
    expect(backfillPeriodKey('/x/gcrta 2016.zip', 'gcrta', null, null)).toBe('2016');
  });
  it('prefers the feed end date, then the feed version', () => {
    expect(backfillPeriodKey('/x/cdta 2016.zip', 'cdta', '20161231', 'v9')).toBe('20161231');
    expect(backfillPeriodKey('/x/cdta 2016.zip', 'cdta', null, 'v9')).toBe('v9');
  });
  it('the per-agency copies are gone, so a new agency uses this script instead of a copy', () => {
    for (const slug of ['cdta', 'gcrta']) expect(existsSync(new URL(`../backfill-${slug}-history.ts`, import.meta.url))).toBe(false);
  });
});
