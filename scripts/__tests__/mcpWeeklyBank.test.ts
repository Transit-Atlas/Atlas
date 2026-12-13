/**
 * CIV-3199: mcp/weekly-bank.py, run end to end against a stand-in `claude` (no AI, no network): it asks the Core 12
 * plus the draw, logs each tool call with its raw answer, grades, and the trend check calls a drop only when it is one.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const SCRIPT = join(ROOT, 'mcp/weekly-bank.py');
const dir = mkdtempSync(join(tmpdir(), 'weekly-bank-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// The stand-in: a chat that calls one tool and answers, and a grader that fails Core 12's F7 and passes the rest.
const fake = `#!/usr/bin/env python3
import json, sys
args = sys.argv[1:]
prompt = args[-1]
if 'stream-json' in args:
    print(json.dumps({'type': 'assistant', 'message': {'content': [{'type': 'tool_use', 'id': 't1', 'name': 'mcp__atlas-studio__route_frequency', 'input': {'agency': 'X', 'route': '1'}}]}}))
    print(json.dumps({'type': 'user', 'message': {'content': [{'type': 'tool_result', 'tool_use_id': 't1', 'content': [{'type': 'text', 'text': 'every 15 secret-link'}]}]}}))
    print(json.dumps({'type': 'result', 'result': 'Every 15 minutes.'}))
else:
    fail = "Edmonton's route 4" in prompt
    print(json.dumps({'result': json.dumps({'pass': not fail, 'why': 'missed the gap' if fail else 'fine'})}))
`;
writeFileSync(join(dir, 'claude'), fake);
chmodSync(join(dir, 'claude'), 0o755);
const py = (args: string[], env: Record<string, string> = {}) =>
  execFileSync('python3', [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, HOME: dir, ...env } });

describe('weekly question bank (CIV-3199)', () => {
  it('asks the Core 12 and the draw, logs each tool call with its raw answer, and grades', () => {
    py(['run', '--out', join(dir, 'bank'), '--n', '3'], { ATLAS_MCP_TESTS_LINK: 'https://example.invalid/secret-link' });
    const summary = JSON.parse(readFileSync(join(dir, 'bank/summary.json'), 'utf8'));
    expect(summary.asked).toBe(12 - summary.coreRetired.length + 3);
    expect(summary.coreFails).toEqual(['F7']);
    expect(summary.passed).toBe(summary.asked - 1);
    expect(summary.server).toBe('hosted');
    const log = readFileSync(join(dir, 'bank/log.jsonl'), 'utf8');
    const first = JSON.parse(log.split('\n')[0]);
    expect(first.calls[0]).toMatchObject({ tool: 'mcp__atlas-studio__route_frequency', args: { agency: 'X', route: '1' } });
    expect(first.calls[0].answer).toContain('every 15');
    expect(first.answer).toBe('Every 15 minutes.');
    expect(log).not.toContain('https://example.invalid/secret-link');
  });

  it('calls a drop on 5 points under the last 4 weeks\' median, or a Core 12 fail, and not otherwise', () => {
    const trend = (score: number, coreFails: string[], history: number[]) => {
      writeFileSync(join(dir, 's.json'), JSON.stringify({ week: '2026-W51', score, passed: 1, graded: 1, asked: 1, server: 'hosted', model: 'sonnet', graderModel: 'sonnet', coreFails, fails: [] }));
      writeFileSync(join(dir, 'h.json'), JSON.stringify(history.map(s => ({ score: s }))));
      return JSON.parse(py(['trend', '--summary', join(dir, 's.json'), '--history', join(dir, 'h.json')]));
    };
    expect(trend(85, [], [70, 90, 90, 90, 90]).drop).toBe(true);
    expect(trend(86, [], [70, 90, 90, 90, 90]).drop).toBe(false);
    expect(trend(95, ['F7'], [90]).drop).toBe(true);
    expect(trend(50, [], []).drop).toBe(false);
  });
});
