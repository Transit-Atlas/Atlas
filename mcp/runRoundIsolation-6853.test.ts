// CIV-6853: a test round saved a follow-up line in place of an answer, and a "normal" run read Atlas's code on the test
// Mac. The runner saves only a single final answer, and runs each app where an outside user's would be: nowhere near it.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RUNNER = path.resolve(__dirname, 'run-round.py');

// Loads run-round.py, swaps subprocess.run for a fake claude printing `events`, and asks one question.
function ask(events: object[], locked = false) {
  const py = `
import importlib.util, json, argparse, os
spec = importlib.util.spec_from_file_location('rr', ${JSON.stringify(RUNNER)})
rr = importlib.util.module_from_spec(spec); spec.loader.exec_module(rr)
ctx, meta, secrets, cleanups = rr.setup(argparse.Namespace(app='claude', server='local', model=None, locked=${locked ? 'True' : 'False'}), 'out', False)
seen = {}
class P: stdout = '\\n'.join(json.dumps(e) for e in json.loads(${JSON.stringify(JSON.stringify(events))})); stderr = ''
def fake(cmd, **kw):
    seen.update(cmd=cmd, cwd=str(kw['cwd']), files=os.listdir(kw['cwd']), env=kw['env']); return P()
rr.subprocess.run = fake
tools, answer, raw, err = rr.ask_claude('Q?', ctx)
for c in cleanups: c()
print(json.dumps({'answer': answer, **seen}))
`;
  const p = spawnSync('python3', ['-I', '-B', '-c', py], { encoding: 'utf8' });
  expect(p.stderr).toBe('');
  return JSON.parse(p.stdout) as { answer: string | null; cmd: string[]; cwd: string; files: string[]; env: Record<string, string> };
}

const result = (text: string, extra = {}) => ({ type: 'result', result: text, ...extra });
const after = (cmd: string[], flag: string) => cmd[cmd.indexOf(flag) + 1];

describe('run-round.py answers and isolation (CIV-6853)', () => {
  it('saves the one final answer', () => {
    expect(ask([result('Every 10 minutes.')]).answer).toBe('Every 10 minutes.');
  });

  it('saves nothing when a follow-up result arrives, or the run ends in an error or no result', () => {
    expect(ask([result('Every 10 minutes.'), result('It stands unchanged.')]).answer).toBeNull();
    expect(ask([result('API Error', { is_error: true })]).answer).toBeNull();
    expect(ask([]).answer).toBeNull();
  });

  it.each([[false, 'WebSearch,WebFetch,ToolSearch'], [true, '']])('runs (locked %s) in an empty folder with no local tools or settings', (locked, tools) => {
    const r = ask([result('ok')], locked);
    expect(r.files).toEqual([]);
    expect(path.basename(r.cwd)).toMatch(/^atlas-round-/);
    expect(after(r.cmd, '--tools')).toBe(tools);
    expect(after(r.cmd, '--setting-sources')).toBe('');
    expect(r.cmd).not.toContain('--add-dir');
    expect(r.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe('1');
    expect(r.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe('1');
  });
});
