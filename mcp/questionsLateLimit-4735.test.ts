import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AGENCY_ON_TIME_WINDOWS } from '../shared/rules/live';
import { atlasInternalForTests, QUESTIONS_FILE } from '../scripts/lib/atlasInternal';

// CIV-4735: QUESTIONS.md's must-includes said TTC lateness was "more than 5½ minutes", while route_reliability rightly gives
// the TTC's own limit (more than 5 minutes, CIV-2222). A line about a TTC route that gives 5½ must also say it's Atlas's
// default for agencies without their own limit.
describe('question bank: the late limit for agencies with their own (CIV-4735)', () => {
  it('the TTC still publishes its own limit, so this guard still applies', () => {
    expect(Object.keys(AGENCY_ON_TIME_WINDOWS)).toContain('ttc');
  });
  it.runIf(atlasInternalForTests('the question bank late-limit guard'))('no TTC question line gives 5½ minutes as its late limit', () => {
    // Retired questions keep their wording as it was.
    const lines = readFileSync(QUESTIONS_FILE(), 'utf8').split('\n## Retired questions')[0].split('\n');
    const ttc = /\b(TTC|50[1-9]|51[0-2])\b/;
    const bad = lines.filter(l => ttc.test(l) && /5½/.test(l) && !/own limit|without one|5 or 5½/.test(l));
    expect(bad).toEqual([]);
  });
});
