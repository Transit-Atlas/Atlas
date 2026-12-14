import { describe, expect, it } from 'vitest';
import { fillDays, usageFromCalls } from '../mcpTesters';

// The MCP page's usage chart (Ryan, 2026-11-22: "Do both"): the fallback count from call logs, same rule as the server.
describe('MCP usage per day', () => {
  it('counts calls, and questions as distinct non-blank IDs within each day', () => {
    expect(usageFromCalls([
      { at: '2026-11-20T10:00:00Z', question_id: 'a' },
      { at: '2026-11-20T11:00:00Z', question_id: 'a' },
      { at: '2026-11-20T12:00:00Z', question_id: ' ' },
      { at: '2026-11-22T09:00:00Z', question_id: 'a' },
      { at: '2026-11-22T09:01:00Z', question_id: null },
    ])).toEqual([
      { date: '2026-11-20', calls: 3, questions: 1 },
      { date: '2026-11-21', calls: 0, questions: 0 },
      { date: '2026-11-22', calls: 2, questions: 1 },
    ]);
  });
  it('counts days in Toronto time, not UTC (CIV-4621)', () => {
    expect(usageFromCalls([
      { at: '2026-11-23T02:30:00Z', question_id: 'a' }, // 9:30 PM on the 22nd
      { at: '2026-11-23T05:30:00Z', question_id: 'b' }, // 12:30 AM on the 23rd
      { at: '2026-07-01T03:30:00Z', question_id: 'c' }, // 11:30 PM on June 30, daylight time
    ]).filter(d => d.calls)).toEqual([
      { date: '2026-06-30', calls: 1, questions: 1 },
      { date: '2026-11-22', calls: 1, questions: 1 },
      { date: '2026-11-23', calls: 1, questions: 1 },
    ]);
  });
  it('fills missing days across a month end and sorts', () => {
    expect(fillDays([{ date: '2026-12-01', calls: 1, questions: 1 }, { date: '2026-11-30', calls: 2, questions: 0 }]).map(d => d.date)).toEqual(['2026-11-30', '2026-12-01']);
    expect(fillDays([])).toEqual([]);
  });
});

// CIV-4622: friendly names for the call log's client names.
describe('MCP client names', () => {
  it('names a known client from the AI app list and counts every check client as one', async () => {
    const { mcpClientAppName, mcpClientKey, MCP_CHECKS_KEY } = await import('../mcpTestTally');
    const { MCP_APP_LABELS } = await import('../mcpAppLabels');
    expect(mcpClientAppName('claude-code')).toBe(MCP_APP_LABELS.claudeCodeCli);
    expect(mcpClientAppName('mystery-client')).toBeNull();
    expect(['check', 'chk', 'civ4418-grader'].map(mcpClientKey)).toEqual([MCP_CHECKS_KEY, MCP_CHECKS_KEY, MCP_CHECKS_KEY]);
    expect(mcpClientKey('mystery-client')).toBe('mystery-client');
    // Round 5's graders sent "g"; call-local.ts sends MCP_GRADER_CLIENT. Both are Atlas checks on the MCP page.
    const { MCP_GRADER_CLIENT } = await import('../mcpTestTally');
    expect(['g', MCP_GRADER_CLIENT].map(mcpClientKey)).toEqual([MCP_CHECKS_KEY, MCP_CHECKS_KEY]);
    expect(mcpClientKey(null)).toBeNull();
  });
});

describe('compact call time (CIV-4616)', () => {
  it('drops the year for this year only', async () => {
    const { recentDateTimeText } = await import('../dateText');
    const now = new Date(2026, 11, 8, 12, 0);
    expect(recentDateTimeText(new Date(2026, 11, 7, 6, 3).toISOString(), now)).toBe('Dec 7, 6:03 AM');
    expect(recentDateTimeText(new Date(2025, 10, 22, 1, 20).toISOString(), now)).toBe('Nov 22, 2025, 1:20 AM');
    expect(recentDateTimeText('nope', now)).toBeNull();
  });
});
