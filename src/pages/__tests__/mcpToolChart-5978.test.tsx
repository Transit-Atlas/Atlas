// CIV-5978 (Ryan, of the MCP tools chart: "Thi could be shorter and also dynamic - why is it 6? should it be tools with more
// than x calls in the timeframe the page uses?"): the chart follows the page's day picker and shows every tool with at least
// MCP_TOOL_CHART_MIN_CALLS calls in those days, titled so, at half its old height.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_TOOL_CHART_MIN_CALLS, usageDayStartIso, usageWindowStartIso } from '../../../shared/mcpTesters';
import { CALL_GROUPS_SINCE_SQL, CALL_GROUPS_SQL, callsSinceOf } from '../../../shared/mcpCallLog';
import { MCP_DOCS } from '../../../shared/mcpDocsCopy';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the tools chart follows the page\'s days (CIV-5978)', () => {
  it('a day starts at Toronto midnight, and the window is the days the usage tiles show', () => {
    expect(usageDayStartIso('2026-12-15')).toBe('2026-12-15T05:00:00.000Z');
    expect(usageDayStartIso('2026-07-01')).toBe('2026-07-01T04:00:00.000Z');
    expect(usageWindowStartIso(14, new Date('2026-12-15T15:00:00Z'))).toBe('2026-12-02T05:00:00.000Z');
    expect(usageWindowStartIso(7, new Date('2026-12-16T03:00:00Z'))).toBe('2026-12-09T05:00:00.000Z');
  });

  it('the hosted and local totals take a `since`, and only an ISO time', () => {
    expect(CALL_GROUPS_SINCE_SQL).toBe(CALL_GROUPS_SQL.replace(' GROUP BY ', ' WHERE c.at >= ? GROUP BY '));
    expect(CALL_GROUPS_SINCE_SQL.match(/WHERE/g)).toHaveLength(1);
    expect(callsSinceOf('2026-12-02T05:00:00.000Z')).toBe('2026-12-02T05:00:00.000Z');
    for (const bad of ['2026-12-02', "x' OR 1=1", null]) expect(callsSinceOf(bad)).toBeNull();
    const worker = src('../../../workers/atlas-mcp/src/index.ts');
    expect(worker).toContain('env.DB.prepare(CALL_GROUPS_SINCE_SQL).bind(since)');
    expect(worker).toMatch(/\.\.\.\(since \? \{ since \} : \{\}\)/);
  });

  it('the chart shows tools with the shared minimum in the page\'s days, says so, at half height; each page shares one day choice', () => {
    expect(MCP_DOCS.calls.toolsWithCalls(MCP_TOOL_CHART_MIN_CALLS, 14)).toBe(`Tools with ${MCP_TOOL_CHART_MIN_CALLS}+ calls in 14 days`);
    const calls = src('../mcp/McpCalls.tsx');
    expect(calls).toContain('tools.filter(t => t.calls >= min)');
    expect(calls).toContain('const min = MCP_TOOL_CHART_MIN_CALLS;');
    expect(calls).toContain('const TOOL_CHART_HEIGHT = 190;');
    expect(calls).not.toMatch(/TOOLS_PLOTTED|height=\{380\}|topTools/);
    expect(calls).toContain('since=${encodeURIComponent(usageWindowStartIso(days))}');
    for (const page of ['../McpAnalyticsPage.tsx', '../McpTestingPage.tsx', '../McpAnalyticsCombinedPage.tsx']) {
      expect(src(page)).toContain('useUsageDays()');
      expect(src(page)).toMatch(/<Usage [^>]*days=\{days\} onDays=\{setDays\}/);
      expect(src(page)).toMatch(/<Calls [^>]*days=\{days\}/);
    }
  });
});
