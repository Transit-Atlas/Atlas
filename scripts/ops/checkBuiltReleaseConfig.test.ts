import { describe, expect, it } from 'vitest';
import { builtStampOf, configMismatches } from './check-built-release-config';

describe('publish-built-release config check (CIV-5946)', () => {
  it('reads the builtFrom stamp at the head of an agency file, and none from an older file', () => {
    expect(builtStampOf('{"type":"FeatureCollection","atlasSchemaVersion":2,"builtFrom":{"commit":"6cf9b41","runId":"49482416968","feed":"326b7a22552d8838"},"features":[{"type":"Feature","geometry":{"type":"LineString","coordinates":[[-77.9')).toEqual({ commit: '6cf9b41', runId: '49482416968', feed: '326b7a22552d8838' });
    expect(builtStampOf('{"type":"FeatureCollection","atlasSchemaVersion":2,"features":[{"type":"Feature"')).toBeNull();
  });

  it('flags a config older than the build (cata-state-college, run 49496216334) and passes the refresh pull request\'s config', () => {
    const stamps = new Map([
      ['cata-state-college', { feed: '326b7a22552d8838', runId: '49482416968' }],
      ['ttc', null],
      ['butler-county-rta', { feed: 'aaaa' }],
    ]);
    // The commit the refresh started from: CATA's config has no content key yet, Butler's records its old feed.
    const old: Record<string, string | null> = { 'cata-state-college': null, ttc: null, 'butler-county-rta': 'bbbb' };
    expect(configMismatches(stamps, s => old[s] ?? null)).toEqual(['butler-county-rta', 'cata-state-college']);
    // The refresh's config pull request (#2399).
    const refreshed: Record<string, string | null> = { 'cata-state-college': '326b7a22552d8838', ttc: null, 'butler-county-rta': 'aaaa' };
    expect(configMismatches(stamps, s => refreshed[s] ?? null)).toEqual([]);
  });
});
