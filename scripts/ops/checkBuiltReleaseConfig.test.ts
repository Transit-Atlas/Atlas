import { describe, expect, it } from 'vitest';
import { builtStampOf, configMismatches, fetchProblem, noFeedLine, readStamp } from './check-built-release-config';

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
    expect(configMismatches(stamps, s => old[s] ?? null, s => [main(s)])).toEqual({ wrong: ['butler-county-rta', 'cata-state-college'], unrecorded: [] });
    // The refresh's config pull request (#2399).
    const refreshed: Record<string, string | null> = { 'cata-state-college': '326b7a22552d8838', ttc: null, 'butler-county-rta': 'aaaa' };
    expect(configMismatches(stamps, s => refreshed[s] ?? null, s => [main(s)])).toEqual({ wrong: [], unrecorded: [] });
  });

  it('lets a feed no config records through by name, but never one that differs (CIV-7787)', () => {
    // The December 21 rebuild named COTA's feed in its file; no refresh has recorded one since.
    const cota = new Map([['cota', { feed: 'aaaa', runId: '50726284437' }]]);
    expect(configMismatches(cota, () => null, () => [null])).toEqual({ wrong: [], unrecorded: ['cota'] });
    expect(configMismatches(cota, () => null, () => ['bbbb'])).toEqual({ wrong: [], unrecorded: ['cota'] });
    expect(configMismatches(cota, () => null, () => [null, 'aaaa'])).toEqual({ wrong: ['cota'], unrecorded: [] });
    expect(configMismatches(cota, () => 'bbbb', () => [])).toEqual({ wrong: ['cota'], unrecorded: [] });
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

describe('the feed named past the first kilobyte (CIV-7783)', () => {
  const file = (before: number, stamp = '"builtFrom":{"commit":"abc","feed":"f1"},') =>
    `{"type":"FeatureCollection","carriedService":{"out":{"204":{"name":"${'x'.repeat(before)}"}}},${stamp}"features":[]}`;
  const serve = (body: string, status = 206) => { const asked: number[] = []; return { asked, get: async (_: string, bytes: number) => { asked.push(bytes); return new Response(body.slice(0, bytes), { status }); } }; };

  it('is read behind carried-over service, and a wrong config is caught there', async () => {
    const edmonton = serve(file(11_392));
    const read = await readStamp('u', edmonton.get);
    expect(read).toEqual({ stamp: { commit: 'abc', feed: 'f1' } });
    expect(configMismatches(new Map([['edmonton', (read as { stamp: { feed: string } }).stamp]]), () => 'f0', () => [])).toEqual({ wrong: ['edmonton'], unrecorded: [] });
    expect(edmonton.asked).toHaveLength(1);
    const long = serve(file(100_000));
    expect(await readStamp('u', long.get)).toEqual({ stamp: { commit: 'abc', feed: 'f1' } });
    expect(long.asked).toHaveLength(2);
  });

  it('is never skipped without a word', async () => {
    await expect(readStamp('u', serve(file(5_000_000)).get)).rejects.toThrow(/no build stamp or routes/);
    expect(await readStamp('u', serve('', 404).get)).toEqual({ status: 404 });
    const none = await readStamp('u', serve(file(10, '')).get) as { stamp: null };
    expect(none).toEqual({ stamp: null });
    expect(noFeedLine(new Map([['old', none.stamp], ['ttc', { feed: 'f1' }]]))).toBe("1 agency files name no feed, so they weren't checked: old.");
    expect(noFeedLine(new Map([['ttc', { feed: 'f1' }]]))).toBeNull();
  });
});
