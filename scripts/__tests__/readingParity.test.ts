import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../src/hooks/useIntervalStats';
import { cardChartDisagreements } from '../audit/readingParity';
import { expectOnlyShrinks } from '../../shared/__tests__/onlyShrinks';

// CIV-3616 (refactor Phase 0, CIV-3534 §3): the route card and its hour chart read the same figure for a multi-branch
// direction (CIV-3515, CIV-1447). It can't pass today, so it is a baseline that can only shrink: each known
// disagreement is listed with the hours that differ, and a fix lowers its count. Before CIV-3515 (Pick A) the chart
// disagreed with the card in 186 direction-periods (CIV-3497); on the same release with today's code, 35.
// Fixture (CIV-3534 Phase 4; CIV-4567 refreshed it from release-mxk97oxm and left TTC out, which was 10 of its 14 MB):
// every feature, every day, of each multi-branch route the audit compares for OC Transpo, TransLink, MBTA, WMATA and
// SFMTA, from `tsx scripts/audit/reading-parity.mts --fixture`; on that release none disagree, so any new disagreement is
// a key the baseline lacks. The whole-release check runs the same script (CIV-4567: 670 agencies, only RIPTA 20 differs).
const fixture = JSON.parse(gunzipSync(readFileSync(join(__dirname, 'fixtures/reading-parity.json.gz'))).toString()) as Record<string, ShapeProperties[]>;

describe('route card and hour chart agree (CIV-3616)', () => {
  it('disagreeing hours per direction and period only shrink', () => {
    const found: Record<string, number> = {};
    for (const [slug, rows] of Object.entries(fixture)) {
      for (const d of cardChartDisagreements(slug, rows)) found[d.key] = Object.keys(d.hours).length;
    }
    expect(Object.keys(fixture).length).toBeGreaterThanOrEqual(5);
    expectOnlyShrinks('cardChartParity', found, { about: 'CIV-3616: direction-periods on every day (release-mx9g1u6i, CIV-3534 Phase 4) where the hour chart reads a different figure from the route card for a multi-branch direction; the count is the hours that differ. 186 before CIV-3515 (CIV-3497), 35 after, 0 on release-mx9g1u6i. Causes and fixes: CIV-3534 Phase 2 (one reader, routeReading.ts) and Phase 4.' });
  }, 60_000);
});
