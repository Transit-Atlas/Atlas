/**
 * Transit-Atlas/Atlas-Internal#1523 (CIV-5199): the MCP page's error rates counted answers to bad input (no agency, route or
 * stop of that name) as errors. Tool code throws McpInputError for input, runTool marks it, both call logs keep it apart,
 * and the page's errors are failures only.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runTool, toolCallResult } from './rpc';
import { inputError } from '../shared/mcpInputError';
import { CALL_GROUPS_SQL, callTotals, groupCalls } from '../shared/mcpCallLog';

const dir = import.meta.dirname;
// The throws that are failures of the server, not answers to input.
const SERVER_THROWS = [/agency index has not been built/, /is not in the index/, /couldn't read its on-demand zones/, /can’t read this on-demand release/];

describe('bad input is kept apart from errors (#1523)', () => {
  it('runTool marks an input error, still as the tool\'s error, and not a failure', async () => {
    const bad = await runTool(() => { throw inputError('No agency matching "x".'); }, {});
    expect(bad).toMatchObject({ ok: false, badInput: true });
    expect(toolCallResult(bad)).toMatchObject({ isError: true });
    const failed = await runTool(() => { throw new TypeError('x is undefined'); }, {});
    expect(failed.badInput).toBeUndefined();
  });

  it('the logs count them apart', () => {
    const groups = groupCalls([{ client: 'c', tool: 't', ok: false, badInput: true, ms: 1 }, { client: 'c', tool: 't', ok: false, ms: 1 }, { client: 'c', tool: 't', ok: true, ms: 1 }]);
    expect(groups[0]).toMatchObject({ calls: 3, errors: 1, badInput: 1 });
    expect(callTotals(groups, 'tool')[0]).toMatchObject({ errors: 1, badInput: 1 });
    expect(CALL_GROUPS_SQL).toMatch(/ok = 0 AND COALESCE\(bad_input, 0\) = 0/);
    expect(readFileSync(join(dir, '../workers/atlas-mcp/migrations/0006_call_bad_input.sql'), 'utf8')).toMatch(/ALTER TABLE calls ADD COLUMN bad_input INTEGER NOT NULL DEFAULT 0/);
  });

  it('tool code throws no plain Error for input (guard)', () => {
    const files = ['tools.ts', 'toolHelpers.ts', 'tripData.ts', ...readdirSync(dir).filter(f => /Tools\.ts$/.test(f))];
    const plain = files.flatMap(f => readFileSync(join(dir, f), 'utf8').split('\n').filter(l => /throw new Error\(/.test(l) && !SERVER_THROWS.some(r => r.test(l))).map(l => `${f}: ${l.trim().slice(0, 100)}`));
    expect(plain).toEqual([]);
  });
});
