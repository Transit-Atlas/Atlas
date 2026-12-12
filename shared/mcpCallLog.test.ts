import { describe, expect, it } from 'vitest';
import { callTotals, clientInfoFrom, clientInfoOfSession, groupCalls, sessionClientSuffix } from './mcpCallLog';

describe('MCP call log (CIV-4222)', () => {
  it('carries the app name and version in the hosted session id', () => {
    const info = clientInfoFrom({ name: 'claude-ai', version: '0.1.0' });
    const id = `claude-AbC_d-9${sessionClientSuffix(info)}`;
    expect(id.split('-')[0]).toBe('claude');
    expect(clientInfoOfSession(id)).toEqual({ name: 'claude-ai', version: '0.1.0' });
  });
  it('an old or odd session id gives no app', () => {
    expect(clientInfoOfSession('claude-AbC')).toEqual({ name: null, version: null });
    expect(clientInfoOfSession('claude-AbC.%%%')).toEqual({ name: null, version: null });
    expect(clientInfoOfSession(null)).toEqual({ name: null, version: null });
    expect(sessionClientSuffix(clientInfoFrom({}))).toBe('');
  });
  it('totals calls by app and by tool', () => {
    const groups = groupCalls([
      { client: 'Claude Code', tool: 'route_now', ok: true, ms: 100 },
      { client: 'Claude Code', tool: 'route_now', ok: false, ms: 300 },
      { client: null, tool: 'list_agencies', ok: true, ms: 50 },
    ]);
    expect(callTotals(groups, 'client')).toEqual([
      { key: 'Claude Code', calls: 2, errors: 1, badInput: 0, averageMs: 200, maxMs: 300 },
      { key: null, calls: 1, errors: 0, badInput: 0, averageMs: 50, maxMs: 50 },
    ]);
    expect(callTotals(groups, 'tool').map(t => t.key)).toEqual(['route_now', 'list_agencies']);
  });
});
