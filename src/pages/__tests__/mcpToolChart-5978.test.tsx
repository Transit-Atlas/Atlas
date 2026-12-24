// CIV-5978 (Ryan, of the MCP tools chart: "Thi could be shorter and also dynamic - why is it 6? should it be tools with more
// than x calls in the timeframe the page uses?"): the chart follows the page's day picker and shows every tool with at least
// MCP_TOOL_CHART_MIN_CALLS calls in those days, titled so, at half its old height.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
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
    expect(callsSinceOf('2026-12-02T05:00:00.000Z')).toBe('2026-12-02T05:00:00.000Z');
    for (const bad of ['2026-12-02', "x' OR 1=1", null]) expect(callsSinceOf(bad)).toBeNull();
    const worker = src('../../../workers/atlas-mcp/src/index.ts');
    expect(worker).toContain('env.DB.prepare(CALL_GROUPS_SINCE_SQL).bind(since)');
    expect(worker).toMatch(/\.\.\.\(since \? \{ since \} : \{\}\)/);
  });

  it('both queries run on the real tables, and leave our own checks out of both windows (CIV-5974)', () => {
    // Required at run time: the bundler doesn't know this built-in module.
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    const dir = join(import.meta.dirname, '../../../workers/atlas-mcp/migrations');
    for (const f of readdirSync(dir).filter(x => x.endsWith('.sql')).sort()) db.exec(readFileSync(join(dir, f), 'utf8'));
    const add = db.prepare(`INSERT INTO calls (at, tester, tool, args, ok, result, ms, internal_check) VALUES (?, ?, ?, '{}', 1, '', 5, ?)`);
    add.run('2026-12-01T12:00:00.000Z', 'a', 'find_route', 0);
    add.run('2026-12-10T12:00:00.000Z', 'a', 'find_route', 0);
    add.run('2026-12-01T12:00:00.000Z', 'a', 'find_route', 1);
    add.run('2026-12-10T12:00:00.000Z', 'a', 'find_route', 1);
    expect(db.prepare(CALL_GROUPS_SQL).all().map(r => r.calls)).toEqual([2]);
    expect(db.prepare(CALL_GROUPS_SINCE_SQL).all('2026-12-02T05:00:00.000Z').map(r => r.calls)).toEqual([1]);
    db.close();
  });

  it('the chart shows tools with the shared minimum in the page\'s days, says so, at half height; each page shares one day choice', () => {
    expect(MCP_DOCS.calls.toolsWithCalls(MCP_TOOL_CHART_MIN_CALLS, 14)).toBe(`Tools with ${MCP_TOOL_CHART_MIN_CALLS}+ calls in 14 days`);
    const calls = src('../mcp/McpCalls.tsx');
    expect(calls).toContain('tools.filter(t => t.calls >= min)');
    expect(calls).toContain('const min = MCP_TOOL_CHART_MIN_CALLS;');
    expect(calls).toContain('const TOOL_CHART_HEIGHT = 190;');
    // CIV-6955: on a phone the chart is taller, so a dot's popup fits inside it.
    expect(calls).toContain('height={phone ? undefined : TOOL_CHART_HEIGHT}');
    expect(calls).not.toMatch(/TOOLS_PLOTTED|height=\{380\}|topTools/);
    expect(calls).toContain('since=${encodeURIComponent(usageWindowStartIso(days))}');
    for (const page of ['../McpAnalyticsPage.tsx', '../McpTestingPage.tsx']) {
      expect(src(page)).toContain('useUsageDays()');
      expect(src(page)).toMatch(/<Overview [^>]*days=\{days\} onDays=\{setDays\}/);
      expect(src(page)).toMatch(/<Calls [^>]*days=\{days\}/);
    }
  });
});
