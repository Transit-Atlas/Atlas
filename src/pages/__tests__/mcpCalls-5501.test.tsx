/**
 * CIV-5501 (Ryan picked 1: a Version tab on Calls, unnamed clients as "Unknown app"; "call it Claude Web"; "coloums should
 * be the same width in all the chats on the page"): plain app names from one map, one Unknown app row, totals by version,
 * and one shared figure width on the MCP results tables.
 */
import { describe, expect, it } from 'vitest';
import { PAGE_FIGURE_COLUMN_REM } from '../../components/ui/DataTable';
import { CALL_GROUPS_SQL, callTotals, groupCalls } from '../../../shared/mcpCallLog';
import { MCP_CHECKS_KEY, MCP_UNKNOWN_APP_KEY, mcpClientAppName, mcpClientKey } from '../../../shared/mcpTestTally';
import { modelColumns, testColumns, versionColumns } from '../mcpTestColumns';

describe('Calls by app and version (CIV-5501)', () => {
  it('names every app "App · Platform" from the one label map (CIV-5527)', () => {
    expect(mcpClientAppName('Anthropic/ClaudeAI')).toBe('Claude · Web');
    expect(mcpClientAppName('Anthropic/API')).toBe('Claude · API');
    expect(mcpClientAppName('claude-code')).toBe('Claude Code · CLI');
    expect(mcpClientAppName('codex-mcp-client')).toBe('Codex · CLI');
    expect(mcpClientAppName('antigravity-client')).toBe('Gemini · CLI');
    expect(mcpClientAppName('Gemini')).toBe('Gemini · Web');
    expect(mcpClientAppName('Cursor')).toBe('Cursor · CLI');
  });
  it('counts bare client names as Unknown app, and keeps the check clients as checks', () => {
    for (const raw of ['mcp', 't', 'MCP', 'ab']) expect(mcpClientKey(raw)).toBe(MCP_UNKNOWN_APP_KEY);
    expect(mcpClientKey('g')).toBe(MCP_CHECKS_KEY);
    expect(mcpClientKey('claude-code')).toBe('claude-code');
    expect(mcpClientKey(null)).toBeNull();
  });
  it('totals calls per Atlas Studio version, hosted (by SQL) and local alike', () => {
    expect(CALL_GROUPS_SQL).toContain('server_version AS version');
    expect(CALL_GROUPS_SQL).toMatch(/GROUP BY client_name, tool, server_version/);
    const groups = groupCalls([
      { client: 'a', tool: 'x', ok: true, ms: 1, serverVersion: '0.33.8' },
      { client: 'b', tool: 'x', ok: false, ms: 1, serverVersion: '0.33.8' },
      { client: 'a', tool: 'x', ok: true, ms: 1, serverVersion: '0.33.9' },
    ]);
    expect(callTotals(groups, 'version').map(t => [t.key, t.calls, t.errors])).toEqual([['0.33.8', 2, 1], ['0.33.9', 1, 0]]);
    expect(callTotals(groups, 'client').map(t => [t.key, t.calls])).toEqual([['a', 2], ['b', 1]]);
  });
  it('every figure column on the test-results tabs is at the one shared width', () => {
    for (const cols of [testColumns, modelColumns, versionColumns] as { width?: number }[][]) {
      for (const col of cols.slice(1)) expect(col.width).toBe(PAGE_FIGURE_COLUMN_REM);
    }
  });
});
