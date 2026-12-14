import { describe, expect, it } from 'vitest';
import { included, MCP_INCLUDE_DEFAULT, TAGS_SQL, tagsOfLink, tallyFor, usageDaysFor } from '../mcpInclude';
import { automatedTallyApp, MCP_CHECK_CLIENTS, tagsOfLocalClient, type McpTestTally } from '../mcpTestTally';
import { CALL_GROUPS_SQL, groupCalls } from '../mcpCallLog';

// CIV-5502 (Ryan: "multiselect drop down? like "include" or smth with "Internal" "Automation" and "External""): External,
// Internal and Automation are tags (a link can be Internal and Automated); a call counts when any of its tags is picked,
// and once.
describe('MCP Include tags (CIV-5502)', () => {
  it('starts with External only', () => expect(MCP_INCLUDE_DEFAULT).toEqual(['external']));

  it('tags a hosted link by its kind, plus Automation when ticked', () => {
    expect(tagsOfLink('tester', false)).toBe('external');
    expect(tagsOfLink('agency', 0)).toBe('external');
    expect(tagsOfLink('internal', false)).toBe('internal');
    expect(tagsOfLink('internal', true)).toBe('internal,automation');
    expect(tagsOfLink('tester', 1)).toBe('external,automation');
  });

  it('tags the same way in the hosted SQL, and the call totals group by it', () => {
    expect(TAGS_SQL).toBe("(CASE WHEN t.kind = 'internal' THEN 'internal' ELSE 'external' END || CASE WHEN t.automated = 1 THEN ',automation' ELSE '' END)");
    expect(CALL_GROUPS_SQL).toContain(`${TAGS_SQL} AS tags`);
    expect(CALL_GROUPS_SQL).toContain('LEFT JOIN testers t ON t.name = c.tester');
    expect(CALL_GROUPS_SQL).toMatch(/GROUP BY .*tags/);
  });

  it('tags every local call Internal, and the check clients Automation too', () => {
    for (const c of MCP_CHECK_CLIENTS) expect(tagsOfLocalClient(c)).toBe('internal,automation');
    expect(tagsOfLocalClient('claude-code')).toBe('internal');
    const groups = groupCalls([
      { client: 'claude-code', tool: 'route_now', ok: true, ms: 10 },
      { client: 'check', tool: 'route_now', ok: true, ms: 10 },
    ], tagsOfLocalClient);
    expect(groups.map(g => g.tags).sort()).toEqual(['internal', 'internal,automation']);
  });

  it('counts a row when any of its tags is picked, and a row with no tags always', () => {
    expect(included(['external'], 'internal,automation')).toBe(false);
    expect(included(['automation'], 'internal,automation')).toBe(true);
    expect(included(['internal'], 'internal,automation')).toBe(true);
    expect(included(['external'], undefined)).toBe(true);
  });

  it('adds up the tag sets with a picked tag, counting a call with two picked tags once', () => {
    const days = [{ date: '2026-12-12', calls: 9, questions: 4 }, { date: '2026-12-13', calls: 5, questions: 2 }];
    const byTags = {
      external: [{ date: '2026-12-12', calls: 2, questions: 1 }],
      internal: [{ date: '2026-12-12', calls: 3, questions: 1 }, { date: '2026-12-13', calls: 5, questions: 2 }],
      'internal,automation': [{ date: '2026-12-12', calls: 4, questions: 2 }],
    };
    expect(usageDaysFor({ days, byTags }, ['external'])).toEqual([{ date: '2026-12-12', calls: 2, questions: 1 }, { date: '2026-12-13', calls: 0, questions: 0 }]);
    expect(usageDaysFor({ days, byTags }, ['automation'])).toEqual([{ date: '2026-12-12', calls: 4, questions: 2 }, { date: '2026-12-13', calls: 0, questions: 0 }]);
    expect(usageDaysFor({ days, byTags }, ['internal', 'automation'])).toEqual([{ date: '2026-12-12', calls: 7, questions: 3 }, { date: '2026-12-13', calls: 5, questions: 2 }]);
    expect(usageDaysFor({ days, byTags }, ['external', 'internal', 'automation'])).toEqual(days);
    expect(usageDaysFor({ days }, ['external'])).toBe(days);
  });

  it('shows no test rounds for External alone, every round with Internal, the Claude API rounds with Automation alone', () => {
    expect(automatedTallyApp('Claude API')).toBe(true);
    expect(automatedTallyApp('Claude')).toBe(false);
    const part = (q: number) => ({ apps: [], days: [], notCounted: [], models: [], questions: [], versions: [{ version: '1', questions: q, scored: 0, passed: 0, failed: 0 }] });
    const tally: McpTestTally = { ...part(3), automation: part(2) };
    expect(tallyFor(tally, ['external'])).toBeNull();
    expect(tallyFor(tally, ['external', 'internal'])).toBe(tally);
    expect(tallyFor(tally, ['automation'])).toBe(tally.automation);
    const old = part(3);
    expect(tallyFor(old, ['automation'])).toBe(old);
  });
});
