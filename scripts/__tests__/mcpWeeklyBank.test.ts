/**
 * CIV-3199: mcp/weekly-bank.py, run end to end against a stand-in `claude` (no AI, no network): it asks the Core 12
 * plus the draw, logs each tool call with its raw answer, grades, and the trend check calls a drop only when it is one.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { atlasInternalDir } from '../lib/atlasInternal';
import { MCP_ORIGIN, MCP_WORKERS_DEV_ORIGIN } from '../../shared/rules/paths';

const ROOT = resolve(import.meta.dirname, '../..');
const SCRIPT = join(ROOT, 'mcp/weekly-bank.py');
const dir = mkdtempSync(join(tmpdir(), 'weekly-bank-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// The stand-in: a chat that calls one tool and answers, and a grader that fails Core 12's F7 and passes the rest.
// CIV-6505: the tool result is long, with its last words past any old cut-off; the grader reads its prompt on stdin
// and fails any answer whose tool result it can't see to the end.
const fake = `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
prompt = args[-1] if 'stream-json' in args else sys.stdin.read()
if 'stream-json' in args:
    print(json.dumps({'type': 'system', 'subtype': 'init', 'mcp_servers': [{'name': 'atlas-studio', 'status': os.environ.get('FAKE_MCP', 'connected')}]}))
    if os.environ.get('FAKE_SAY_URL'):
        url = json.load(open(args[args.index('--mcp-config') + 1]))['mcpServers']['atlas-studio']['url']
        open(os.path.join(os.environ['HOME'], 'asked-url'), 'w').write(url)
        print(json.dumps({'type': 'assistant', 'message': {'content': [{'type': 'tool_use', 'id': 't1', 'name': 'mcp__atlas-studio__find_route', 'input': {}}]}}))
        print(json.dumps({'type': 'result', 'result': 'asked ' + url})); sys.exit(0)
    if os.environ.get('FAKE_NO_CALLS'):
        print(json.dumps({'type': 'result', 'result': 'From memory: every 10 minutes.'})); sys.exit(0)
    print(json.dumps({'type': 'assistant', 'message': {'content': [{'type': 'tool_use', 'id': 't1', 'name': 'mcp__atlas-studio__route_frequency', 'input': {'agency': 'X', 'route': '1'}}]}}))
    print(json.dumps({'type': 'user', 'message': {'content': [{'type': 'tool_result', 'tool_use_id': 't1', 'content': [{'type': 'text', 'text': 'every 15 secret-link ' + 'x' * 30000 + ' END-OF-RESULT'}]}]}}))
    print(json.dumps({'type': 'result', 'result': 'Every 15 minutes.'}))
else:
    fail = "Edmonton's route 4" in prompt or 'END-OF-RESULT' not in prompt
    print(json.dumps({'result': json.dumps({'pass': not fail, 'why': 'missed the gap' if fail else 'fine'})}))
`;
writeFileSync(join(dir, 'claude'), fake);
chmodSync(join(dir, 'claude'), 0o755);
// The draw asks the hosted MCP which version it runs: here no address answers, so it uses this copy's own (CIV-7888).
writeFileSync(join(dir, 'no-answer.mjs'), "globalThis.fetch = async () => new Response('', { status: 404 });\n");
const py = (args: string[], env: Record<string, string> = {}) =>
  execFileSync('python3', [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, HOME: dir, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${pathToFileURL(join(dir, 'no-answer.mjs')).href}`, ATLAS_INTERNAL_DIR: atlasInternalDir(), ...env } });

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
    expect(first.calls[0].answer).toContain('END-OF-RESULT');
    expect(first.answer).toBe('Every 15 minutes.');
    expect(log).not.toContain('https://example.invalid/secret-link');
  });

  // CIV-5719: Cloudflare challenges GitHub's machines at the MCP's own domain, so the run asks the same Worker's other address there.
  it.each([
    ['on GitHub', { GITHUB_ACTIONS: 'true' }, MCP_WORKERS_DEV_ORIGIN],
    ['anywhere else', { GITHUB_ACTIONS: '' }, MCP_ORIGIN],
  ])('asks the hosted MCP at the address that answers %s, and logs neither link', (_, env, origin) => {
    const out = join(dir, `address-${env.GITHUB_ACTIONS}`);
    py(['run', '--out', out, '--n', '0'], { ATLAS_MCP_TESTS_LINK: `${MCP_ORIGIN}/t/secret-token/mcp`, FAKE_SAY_URL: '1', ...env });
    expect(readFileSync(join(dir, 'asked-url'), 'utf8')).toBe(`${origin}/t/secret-token/mcp`);
    const log = readFileSync(join(out, 'log.jsonl'), 'utf8');
    expect(log).toContain('<tester link>');
    expect(log).not.toContain('secret-token');
  });

  // CIV-5714: a run whose Atlas server never connected scored 0 of 47 and filed a drop; now it fails and records nothing.
  it.each([
    ['the server does not connect', { FAKE_MCP: 'failed' }, "didn't connect"],
    ['no question makes a tool call', { FAKE_NO_CALLS: '1' }, 'No question made an Atlas tool call'],
  ])('fails loudly with no score when %s', (_, env, said) => {
    const out = join(dir, `void-${Object.keys(env)[0]}`);
    let err: { status?: number; stdout?: string } = {};
    try { py(['run', '--out', out, '--n', '1'], { ATLAS_MCP_TESTS_LINK: 'https://example.invalid/secret-link', ...env }); } catch (e) { err = e as typeof err; }
    expect(err.status).toBe(3);
    expect(err.stdout).toContain(said);
    expect(err.stdout).not.toContain('secret-link');
    expect(existsSync(join(out, 'summary.json'))).toBe(false);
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
