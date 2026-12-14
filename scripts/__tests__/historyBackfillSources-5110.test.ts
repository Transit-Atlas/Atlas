import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { listPeriods } from '../history/backfillSources.mjs';

const HASH = 'a'.repeat(64);
const config = JSON.parse(readFileSync(new URL('../../config/history-backfill-sources.json', import.meta.url), 'utf8'));

describe('history backfill sources (CIV-5110)', () => {
  it('reads both the legacy string and the { url, sha256 } shapes, skipping notes', () => {
    expect(
      listPeriods({ _note: 'x', _anchorMonth: 10, '20240101': 'https://a.test/a.zip', '20250101': { url: 'https://a.test/b.zip', sha256: HASH } }),
    ).toEqual([
      { stem: '20240101', url: 'https://a.test/a.zip', sha256: null },
      { stem: '20250101', url: 'https://a.test/b.zip', sha256: HASH },
    ]);
  });

  it('rejects a malformed sha256, url or period key', () => {
    expect(() => listPeriods({ '20240101': { url: 'https://a.test/a.zip', sha256: 'abc' } })).toThrow(/sha256/);
    expect(() => listPeriods({ '20240101': { url: 'https://a.test/a.zip', sha256: HASH.toUpperCase() } })).toThrow(/sha256/);
    expect(() => listPeriods({ '20240101': { sha256: HASH } })).toThrow(/url/);
    expect(() => listPeriods({ '2024': 'https://a.test/a.zip' })).toThrow(/period key/);
    expect(() => listPeriods(undefined, 'nope')).toThrow(/nope/);
  });

  it('every configured agency parses, and the legacy agencies stay unpinned strings', () => {
    for (const [slug, entry] of Object.entries(config)) expect(listPeriods(entry as Record<string, unknown>, slug).length).toBeGreaterThan(0);
    for (const slug of ['nashvillemta', 'kingston', 'indygo', 'yrt']) {
      expect(listPeriods(config[slug], slug).every((p) => p.sha256 === null)).toBe(true);
    }
  });

  it('the mbta entry has 13 pinned zips, each with a well-formed hash and a unique period key', () => {
    const periods = listPeriods(config.mbta, 'mbta');
    expect(periods).toHaveLength(13);
    for (const p of periods) {
      expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(p.url).toBe(`https://cdn.mbtace.com/archive/${p.stem}.zip`);
    }
    expect(new Set(periods.map((p) => p.sha256)).size).toBe(13);
    expect(config.mbta._note).toContain('CIV-5110');
  });
});
