/**
 * CIV-6457 (Refactor everything, CIV-4858/CIV-5609): build-pmtiles' main() runs named stages, in this order, and no stage
 * grows back into main(). The stages' own lines moved unchanged (same features, order, tippecanoe arguments and uploads).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../build-pmtiles.ts', import.meta.url), 'utf8');
const main = source.slice(source.indexOf('async function main()'), source.indexOf('\n}\n', source.indexOf('async function main()')));

const STAGES = [
  'checkRefreshHandoff(',
  'selectAgencies(',
  'prepareBuildDirs(',
  'collectAgencyFeatures(',
  'buildTileArchives(',
  'verifyLocalCoverage(',
  'planSearchIndex(',
  'writeDryRunRelease(',
  'releasePreflight(', // CIV-7610: nothing goes up before every check that can refuse the release
  'saveBuiltRelease(',
  'uploadRelease(',
];

describe('build-pmtiles runs as named stages (CIV-6457)', () => {
  it('main() calls each stage once, in order', () => {
    const at = STAGES.map(s => main.indexOf(s));
    for (const [i, s] of STAGES.entries()) {
      expect(at[i], s).toBeGreaterThan(0);
      expect(main.indexOf(s, at[i] + 1), `${s} twice`).toBe(-1);
    }
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('the work itself stays in the stages, not main()', () => {
    for (const work of ['execSync(', 'r2PutFile(', 'fetchJson(', 'runWithConcurrency(', 'writeGeoJsonFeatureCollection(']) {
      expect(main, work).not.toContain(work);
    }
  });

  it('a dry run returns before anything is uploaded', () => {
    expect(main.indexOf('return;')).toBeGreaterThan(main.indexOf('writeDryRunRelease('));
    expect(main.indexOf('return;')).toBeLessThan(main.indexOf('uploadRelease('));
  });
});
