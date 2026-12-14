/** CIV-5343: one test for "an edge with a from or an until", folded from 17 copies; the same answer as the old inline test. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { edgeHasTimes } from '../periodEdge';

const old = (e: { from?: number | null; until?: number | null } | null | undefined) => !!e && (e.from != null || e.until != null);

describe('edgeHasTimes (CIV-5343)', () => {
  it('answers as the inline test did for every shape', () => {
    const cases = [null, undefined, { every: 15 }, { every: 15, from: 0 }, { every: 15, until: 1200 }, { every: 15, from: 360, until: 1200 },
      { every: 15, from: null as unknown as number }, { every: 15, until: undefined }];
    for (const c of cases) expect(edgeHasTimes(c), JSON.stringify(c)).toBe(old(c));
  });
  it('no file writes the test out by hand again', () => {
    for (const f of ['shared/rowTrips.ts', 'shared/stopRoutes.ts', 'shared/periodEdgeWords.ts', 'shared/effectiveHeadway.ts', 'shared/routeListDisplay.ts', 'shared/rowHeadwayRules.ts', 'src/pages/AgencyPage.tsx', 'pipeline/feedCompare.ts']) {
      const code = readFileSync(f, 'utf8');
      expect(code, f).not.toMatch(/(\w+)\.from != null \|\| \1\.until != null|(\w+)\.from == null && \2\.until == null/);
    }
  });
});
