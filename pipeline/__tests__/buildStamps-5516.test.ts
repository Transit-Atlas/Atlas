import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { buildStamp } from '../agencyFeeds';

// CIV-5516: the full rebuild stamps each agency's settings key (so CIV-5468's check has a baseline), and every agency file
// records the commit (and run) that built it.
describe('build stamps (CIV-5516)', () => {
  it('an agency file names the commit and run that built it', () => {
    expect(buildStamp({ GITHUB_SHA: 'abc123', GITHUB_RUN_ID: '42' }, () => null)).toEqual({ builtFrom: { commit: 'abc123', runId: '42' } });
    expect(buildStamp({}, () => 'def456')).toEqual({ builtFrom: { commit: 'def456' } });
    expect(buildStamp({}, () => null)).toEqual({});
  });
  it('the agency file carries the stamp', () => {
    expect(readFileSync('pipeline/agencyFeeds.ts', 'utf8')).toMatch(/atlasSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, \.\.\.buildStamp\(\),/);
  });
  it('the full rebuild records the settings key it built with, in the meta and the agency config', () => {
    const src = readFileSync('pipeline/reprocess-derived-artifacts.ts', 'utf8');
    expect(src).toMatch(/agency\.lastProcessConfigKey = configKey;/);
    expect(src).toMatch(/source\.lastProcessConfigKey = configKey;/);
  });
});
