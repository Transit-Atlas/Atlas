import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { builtStampOf, configMismatches, missingLine, noFeedLine, pointerFrom, readProblem, readStamps } from './check-built-release-config';
import { publicNames } from '../../pipeline/publicLogNames';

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

const shown = new Set(['go', 'ttc', 'grt', 'edmonton', 'cut', 'old']);
const pointer = { releaseId: 'release-b', agencyPrefix: 'atlas/releases/release-b/agencies', agencyReuse: { grt: 'release-a' } };
const file = (before = 10, stamp = '"builtFrom":{"commit":"abc","feed":"f1"},') =>
  `{"type":"FeatureCollection","carriedService":{"out":{"204":{"name":"${'x'.repeat(before)}"}}},${stamp}"features":[]}`;
/** Storage holding these files; one given as an Error is refused. */
const storage = (files: Record<string, string | Error>) => async (key: string) => {
  const f = files[key.replace('atlas/releases/', '').replace('/agencies/', ' ')];
  if (f instanceof Error) throw f;
  return f ?? null;
};

describe('the config check tells a refused file from one that is not there (CIV-6659, CIV-7816)', () => {
  it('stops on a refused read and names the file, however many others were read', async () => {
    const read = await readStamps(['go', 'ttc'], pointer, storage({ 'release-b go.json': file(), 'release-b ttc.json': new Error('Access Denied') }));
    expect([...read.stamps.keys()]).toEqual(['go']);
    expect(read.missing).toEqual([]);
    expect(readProblem(read, shown)).toBe("1 agency files couldn't be read (atlas/releases/release-b/agencies/ttc.json: Access Denied).");
  });

  it('goes on without an agency the release has no file for, and says which', async () => {
    const read = await readStamps(['go', 'ttc', 'secret'], pointer, storage({ 'release-b go.json': file() }));
    expect(readProblem(read, shown)).toBeNull();
    expect(read.missing).toEqual(['secret', 'ttc']);
    expect(missingLine(read.missing, new Set(['go', 'ttc']))).toBe("2 agencies have no file in this release, so they weren't checked: ttc, 1 not on the public site.");
    expect(missingLine([], new Set(['go']))).toBeNull();
  });

  it('reads a reused agency in the release that holds it, and stops when it is missing there', async () => {
    const there = await readStamps(['grt'], pointer, storage({ 'release-a grt.json': file() }));
    expect(there.stamps.get('grt')).toEqual({ commit: 'abc', feed: 'f1' });
    const gone = await readStamps(['go', 'grt'], pointer, storage({ 'release-b go.json': file(), 'release-b grt.json': file() }));
    expect(readProblem(gone, shown)).toMatch(/release-a\/agencies\/grt\.json: isn't there/);
  });

  it('stops when no file is there at all, and on another release\'s manifest', async () => {
    expect(readProblem(await readStamps(['go', 'ttc'], pointer, storage({})), shown)).toMatch(/no agency file is in the release \(2 looked for\)/);
    expect(pointerFrom(JSON.stringify(pointer), 'release-b')).toEqual(pointer);
    expect(() => pointerFrom(JSON.stringify(pointer), 'release-c')).toThrow("release-b's, not release-c's");
    expect(() => pointerFrom('{}', 'release-c')).toThrow('no release');
  });

  it('never asks the public address, and has the publish\'s manifest in the workflow', () => {
    expect(readFileSync('scripts/ops/check-built-release-config.ts', 'utf8')).not.toMatch(/R2_PUBLIC_URL|fetch\(/);
    const steps = readFileSync('.github/workflows/publish-built-release.yml', 'utf8');
    expect(steps.indexOf('tmp/atlas-release-manifest.json')).toBeLessThan(steps.indexOf('run: npx tsx scripts/ops/check-built-release-config.ts'));
  });
});

describe('its log is public, so an agency that is not on the public site is only counted (CIV-7857)', () => {
  it('in every line that names agencies', async () => {
    const read = await readStamps(['go', 'secret'], pointer, storage({ 'release-b go.json': new Error('Access Denied'), 'release-b secret.json': new Error('no atlas/releases/release-b/agencies/secret.json') }));
    expect(readProblem(read, shown)).toBe("2 agency files couldn't be read (atlas/releases/release-b/agencies/go.json: Access Denied; 1 not on the public site).");
    expect(noFeedLine(new Map([['secret', null], ['ttc', null]]), shown)).toBe("2 agency files name no feed, so they weren't checked: ttc, 1 not on the public site.");
    expect(publicNames(['secret', 'ttc'], shown)).toBe('ttc, 1 not on the public site');
    expect(publicNames(['secret'], shown)).toBe('1 not on the public site');
    // Nothing the script prints lists agencies any other way.
    const script = readFileSync('scripts/ops/check-built-release-config.ts', 'utf8');
    expect(script.slice(script.indexOf('async function main()'))).not.toMatch(/(missing|unread|bad|unrecorded|none)\.join/);
  });

  it('in the publish step that builds the agency pages, too', () => {
    const script = readFileSync('scripts/build/build-agency-page-summaries.ts', 'utf8');
    const skipping = script.slice(script.indexOf('for (const a of preview)'), script.indexOf('const stopsCache'));
    expect(skipping).toContain('skipped ${preview.length} agencies');
    expect(skipping).not.toMatch(/console\.\w+\([^\n]*(slug|displayName)/);
  });
});

describe('the feed named past the first kilobyte (CIV-7783)', () => {
  it('is read behind carried-over service, and a wrong config is caught there', async () => {
    const { stamps } = await readStamps(['edmonton', 'long'], pointer, storage({ 'release-b edmonton.json': file(11_392), 'release-b long.json': file(5_000_000) }));
    expect(stamps.get('long')).toEqual({ commit: 'abc', feed: 'f1' });
    expect(configMismatches(new Map([['edmonton', stamps.get('edmonton')!]]), () => 'f0', () => [])).toEqual({ wrong: ['edmonton'], unrecorded: [] });
  });

  it('is never skipped without a word', async () => {
    const read = await readStamps(['cut', 'old'], pointer, storage({ 'release-b cut.json': '{"type":"FeatureCollection","carr', 'release-b old.json': file(10, '') }));
    expect(readProblem(read, shown)).toMatch(/cut\.json: no build stamp or routes in it/);
    expect(read.stamps.get('old')).toBeNull();
    expect(noFeedLine(new Map([['old', null], ['ttc', { feed: 'f1' }]]), shown)).toBe("1 agency files name no feed, so they weren't checked: old.");
    expect(noFeedLine(new Map([['ttc', { feed: 'f1' }]]), shown)).toBeNull();
  });
});
