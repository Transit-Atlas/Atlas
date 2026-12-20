/**
 * CIV-6363: the hosted MCP's Live files for every agency but the TTC are built in Studio's Live run from the analysis it has
 * just done, instead of analysing every agency again in live-report-refresh.yml (41-49 min a day). The TTC's are still
 * built right after Live's report publishes. Between them every agency is built once, and neither run drops the other's.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { readStudioAnalysed, studioAnalysedEntry } from '../studioLiveRun';
import { liveIndexWithKeptAgencies } from '../../mcp/liveData';

const read = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');

describe("the MCP's Live files reuse Studio's analysis (CIV-6363)", () => {
  it("Studio's record of an agency's analysis reads back as it was made; anything unreadable is nothing analysed", () => {
    const entry = studioAnalysedEntry({ outDir: '/w/out', shortOf: new Map([['R1', '1']]), routes: new Map([['R1', { file: '/w/out/a-R1-segments.json', generatedAt: '2026-12-17T12:00:00Z' }]]) });
    expect(readStudioAnalysed(JSON.stringify({ a: entry }))).toEqual({ a: { outDir: '/w/out', shortOf: [['R1', '1']], routes: [['R1', '/w/out/a-R1-segments.json', '2026-12-17T12:00:00Z']] } });
    expect(readStudioAnalysed('not json')).toEqual({});
    expect(readStudioAnalysed('[]')).toEqual({});
  });

  it('every agency is built by exactly one run: the TTC after the report publishes, the rest in Studio\'s run', () => {
    expect(read('.github/workflows/live-report-refresh.yml')).toContain('mcp/releaseLivePrivate.ts --days 15 --only ttc ');
    const studio = read('.github/workflows/studio-live-refresh.yml');
    expect(studio).toContain('mcp/releaseLivePrivate.ts --days 15 --except ttc --work "$RUNNER_TEMP/mcp-live"\n          --analysed "$RUNNER_TEMP/studio-live/analysed.json"');
    expect(read('scripts/studio/studio-live-cloud.ts')).toContain("writeFileSync(join(work, 'analysed.json'), JSON.stringify(analysed));");
  });

  it("each run keeps the other's agencies as the index is when it writes, not when it started", () => {
    const src = read('mcp/releaseLivePrivate.ts');
    const reread = src.indexOf('const latest = JSON.parse(await getText(PRIVATE, liveIndexPath)');
    expect(reread).toBeGreaterThan(0);
    expect(reread).toBeLessThan(src.indexOf('await put(liveIndexPath, index);'));
    const latest = { generatedAt: 't', agencies: { ttc: { figures: true, routes: 200 }, kingston: { figures: true, routes: 20 } } };
    expect(liveIndexWithKeptAgencies(latest, ['ttc', 'kingston'], ['kingston'])).toEqual({ ttc: { figures: true, routes: 200 } });
  });
});
