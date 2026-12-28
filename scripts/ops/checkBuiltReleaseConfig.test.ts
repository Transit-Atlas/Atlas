import { describe, expect, it } from 'vitest';
import { builtStampOf, configMismatches, fetchProblem } from './check-built-release-config';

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
    const main = (s: string) => ({ 'cata-state-college': '326b7a22552d8838', 'butler-county-rta': 'aaaa' } as Record<string, string>)[s] ?? null;
    expect(configMismatches(stamps, s => old[s] ?? null, main)).toEqual({ wrong: ['butler-county-rta', 'cata-state-college'], unrecorded: [] });
    // The refresh's config pull request (#2399).
    const refreshed: Record<string, string | null> = { 'cata-state-college': '326b7a22552d8838', ttc: null, 'butler-county-rta': 'aaaa' };
    expect(configMismatches(stamps, s => refreshed[s] ?? null, main)).toEqual({ wrong: [], unrecorded: [] });
  });

  it('lets a feed no config records through by name, but never one that differs (CIV-7787)', () => {
    // The December 21 rebuild named COTA's feed in its file; no refresh has recorded one since.
    const cota = new Map([['cota', { feed: 'aaaa', runId: '50726284437' }]]);
    expect(configMismatches(cota, () => null, () => null)).toEqual({ wrong: [], unrecorded: ['cota'] });
    expect(configMismatches(cota, () => null, () => 'bbbb')).toEqual({ wrong: [], unrecorded: ['cota'] });
    expect(configMismatches(cota, () => null, () => 'aaaa')).toEqual({ wrong: ['cota'], unrecorded: [] });
    expect(configMismatches(cota, () => 'bbbb', () => null)).toEqual({ wrong: ['cota'], unrecorded: [] });
  });
});

describe('the config check refuses when it read nothing (CIV-6659)', () => {
  it('fails when every fetch 404s (wrong release id or R2_PUBLIC_URL), and on any non-404 failure', () => {
    expect(fetchProblem(0, new Map([['ttc', '404'], ['go', '404']]))).toMatch(/no agency file/);
    expect(fetchProblem(40, new Map([['ttc', '403']]))).toMatch(/ttc: 403/);
    expect(fetchProblem(40, new Map([['ttc', 'fetch failed']]))).toMatch(/couldn't be read/);
  });
  it('passes when files were read and the rest are simply not in the release', () => {
    expect(fetchProblem(40, new Map([['hidden-agency', '404']]))).toBeNull();
    expect(fetchProblem(40, new Map())).toBeNull();
  });
});
