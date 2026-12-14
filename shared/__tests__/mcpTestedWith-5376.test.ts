import { describe, expect, it } from 'vitest';
import { AI_APPS, MCP_TEST_TALLY, PLANNER_AI_APPS, TALLY_HARNESS_APPS, testedWithApps } from '../mcpTestTally';

// CIV-5376 (Ryan, 2026-12-13: "2 but like idk nobod will ever use cursor with it"): "Tested with" lists planner apps only,
// each with a graded round in the tally, and its score is the tally's own.
describe('testedWithApps (CIV-5376)', () => {
  it('no coding tool or the raw API is a planner app', () => {
    for (const app of PLANNER_AI_APPS) {
      expect(TALLY_HARNESS_APPS).not.toContain(app);
      expect(AI_APPS.find(a => a.tally === app)?.app ?? '').not.toMatch(/Code|CLI|Cursor|API/);
    }
  });
  it('every app listed has a graded round in the tally, with that round\'s score', () => {
    for (const row of testedWithApps()) {
      const day = MCP_TEST_TALLY.days.find(d => d.date === row.date && AI_APPS.find(a => a.tally === d.app)?.app === row.app);
      expect(day && day.scored > 0).toBe(true);
      expect([row.passed, row.scored]).toEqual([day!.passed, day!.scored]);
    }
  });
  it('an app with no graded round is left out', () => {
    expect(testedWithApps({ ...MCP_TEST_TALLY, days: MCP_TEST_TALLY.days.map(d => ({ ...d, scored: 0 })) })).toEqual([]);
  });
});
