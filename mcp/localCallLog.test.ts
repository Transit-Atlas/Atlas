import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_CHECK_CLIENTS, MCP_GRADER_CLIENT } from '../shared/mcpTestTally';
import { callLogDir, localCallGroups, recordCall } from './localCallLog';

const call = (at: string, ok: boolean) => ({ at, client: 'claude-code', clientVersion: '2.1.0', tool: 'route_now', args: { agency: 'TTC' }, questionId: 'q1', ok, error: ok ? null : 'No route 999', ms: 40, serverVersion: '0.33.0' });

describe('local MCP call log (CIV-4222)', () => {
  it('writes one line per call in a file per month and adds them up', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'calls-')), 'mcp-calls');
    recordCall(dir, call('2026-12-05T10:00:00.000Z', true));
    recordCall(dir, call('2026-12-05T10:01:00.000Z', false));
    recordCall(dir, call('2027-01-02T10:00:00.000Z', true));
    expect(readFileSync(join(dir, '2026-12.jsonl'), 'utf8').trim().split('\n')).toHaveLength(2);
    expect(localCallGroups(dir)).toEqual([{ client: 'claude-code', tool: 'route_now', version: '0.33.0', tags: 'internal', calls: 3, errors: 1, badInput: 0, totalMs: 120, maxMs: 40 }]);
  });
  it("leaves our own checks out of every total, in both windows (CIV-5974)", () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'calls-')), 'mcp-calls');
    for (const client of [...MCP_CHECK_CLIENTS, null]) recordCall(dir, { ...call('2026-12-05T10:00:00.000Z', true), client });
    expect(localCallGroups(dir)).toEqual([]);
    recordCall(dir, call('2026-12-05T10:00:00.000Z', true));
    expect(localCallGroups(dir)?.map(g => [g.client, g.calls])).toEqual([['claude-code', 1]]);
    expect(localCallGroups(dir, '2026-12-01T00:00:00.000Z')?.map(g => g.calls)).toEqual([1]);
    // The plain-node check scripts can't import the name: they name themselves with the same one.
    for (const f of ['goldenRun.mjs', 'figureCheck.mjs']) expect(readFileSync(join(import.meta.dirname, f), 'utf8'), f).toContain(`clientInfo: { name: '${MCP_GRADER_CLIENT}'`);
  });
  it('can be pointed elsewhere or turned off', () => {
    expect(callLogDir({ ATLAS_MCP_CALL_LOG: 'off' })).toBeNull();
    expect(callLogDir({ ATLAS_MCP_CALL_LOG: '/tmp/x' })).toBe('/tmp/x');
    expect(callLogDir({})).toMatch(/_reports\/mcp-calls$/);
    expect(localCallGroups(null)).toBeNull();
  });
});
