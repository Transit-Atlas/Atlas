// CIV-7315: a round saves what Atlas returned beside each call, so grading doesn't make every call again, and no private
// link is saved with it.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RUNNER = path.resolve(__dirname, 'run-round.py');
const LINK = 'https://mcp.example.test/t/made-up-token/mcp';

// Loads run-round.py with a fake claude printing `events`, and asks one question through a config-file server.
function ask(events: object[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'round-7315-'));
  const config = path.join(dir, 'config.json');
  writeFileSync(config, JSON.stringify({ mcpServers: { 'atlas-studio': { type: 'http', url: LINK } } }));
  const py = `
import importlib.util, json, argparse
spec = importlib.util.spec_from_file_location('rr', ${JSON.stringify(RUNNER)})
rr = importlib.util.module_from_spec(spec); spec.loader.exec_module(rr)
rr.meta_hosted = lambda *a: {}
ctx, meta, secrets, cleanups = rr.setup(argparse.Namespace(app='claude', server=${JSON.stringify(config)}, model=None, locked=True), 'out', False)
class P: stdout = '\\n'.join(json.dumps(e) for e in json.loads(${JSON.stringify(JSON.stringify(events))})); stderr = ''
rr.subprocess.run = lambda cmd, **kw: P()
tools, answer, raw, err, tries = rr.ask_until_answered('claude', 'Q?', ctx, secrets, pause=0)
for c in cleanups: c()
print(json.dumps(tools))
`;
  const p = spawnSync('python3', ['-I', '-B', '-c', py], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  expect(p.stderr).toBe('');
  return JSON.parse(p.stdout) as Array<{ name: string; input: unknown; return?: string }>;
}

const call = (id: string, route: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__atlas-studio__route_frequency', input: { route } }] } });
const returned = (id: string, content: unknown) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });

describe('run-round.py saves what each call returned (CIV-7315)', () => {
  it('pairs each return with its own call, whatever order they arrive in', () => {
    const tools = ask([call('a', '1'), call('b', '2'), returned('b', 'second'), returned('a', [{ type: 'text', text: 'first' }]), { type: 'result', result: 'ok' }]);
    expect(tools.map(t => t.return)).toEqual(['first', 'second']);
  });

  it('never saves the private link', () => {
    const tools = ask([call('a', '1'), returned('a', `see ${LINK} for more`), { type: 'result', result: 'ok' }]);
    expect(tools[0].return).toBe('see <tester link> for more');
  });
});
