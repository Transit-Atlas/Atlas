import { stampRebuiltFrom } from '../feedRecord';
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { builtFeedOf, buildStamp } from '../agencyFeeds';

// CIV-5516: the full rebuild stamps each agency's settings key (so CIV-5468's check has a baseline), and every agency file
// records the commit (and run) that built it.
describe('build stamps (CIV-5516)', () => {
  it('an agency file names the commit and run that built it', () => {
    expect(buildStamp({ GITHUB_SHA: 'abc123', GITHUB_RUN_ID: '42' }, () => null)).toEqual({ builtFrom: { commit: 'abc123', runId: '42' } });
    expect(buildStamp({}, () => 'def456')).toEqual({ builtFrom: { commit: 'def456' } });
    expect(buildStamp({}, () => null)).toEqual({});
  });
  it('CIV-5570: the stamp names the feed the file was built from, and omits what it cannot read', async () => {
    const zip = async (text: string) => Buffer.from(await new JSZip().file('routes.txt', text).generateAsync({ type: 'uint8array' }));
    const [a, b] = [await zip('route_id\n1\n'), await zip('route_id\n2\n')];
    const feeds = builtFeedOf(a, [b]);
    expect(feeds.feed).toMatch(/^[0-9a-f]{16}$/);
    expect(feeds.supplementalFeeds).toHaveLength(1);
    expect(builtFeedOf(a, []).supplementalFeeds).toBeUndefined();
    expect(builtFeedOf(Buffer.from('not a zip'), [])).toEqual({});
    expect(buildStamp({ GITHUB_SHA: 'abc' }, () => null, feeds)).toEqual({ builtFrom: { commit: 'abc', ...feeds } });
  });
  it('the agency file carries the stamp', () => {
    const src = readFileSync('pipeline/agencyFeeds.ts', 'utf8');
    expect(src).toMatch(/const builtFeed = builtFeedOf\(primaryBuf, /);
    expect(src).toMatch(/atlasSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, \.\.\.buildStamp\(process\.env, gitHead, builtFeed\)/);
  });
  it('the full rebuild records the settings key it built with, in the meta and the agency config', () => {
    const src = readFileSync('pipeline/reprocess-derived-artifacts.ts', 'utf8');
    // CIV-7788: one function stamps both, with the feed they were built from beside the settings (feedRecord.ts).
    expect(src).toMatch(/const from = \{ .*configKey: processConfigKey\(agency\), contentKey: dates\.contentKey, mapFeed: gateInputs\.get\(row\.slug\)\?\.live\?\.builtFeed/);
    expect(src).toMatch(/stampRebuiltFrom\(agency, from\);/);
    expect(src).toMatch(/stampRebuiltFrom\(source, from\);/);
    // CIV-7339: and whether that feed leaves stop times blank.
    expect(src).toMatch(/const from = \{ .*blankStopTimes: dates\.blankStopTimes \}/);
    expect(src).toMatch(/processedExpiries\.set\(agency\.slug, [\s\S]*?blankStopTimes: result\.blankStopTimes \}\)/);
    const target: { slug: string; lastProcessConfigKey?: string } = { slug: 'example' };
    stampRebuiltFrom(target, { feedQuality: undefined, configKey: 'k9', contentKey: null, mapFeed: null, feedVersion: null, fileDate: null });
    expect(target.lastProcessConfigKey).toBe('k9');
  });
});
