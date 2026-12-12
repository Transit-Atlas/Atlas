// CIV-4506 (#2311): a blank answer from a test-round app (13 Gemini answers in CIV-4418 round 1) is asked again,
// then fails loudly instead of being logged as an answer.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RUNNER = path.resolve(__dirname, 'run-round.py');

// Loads run-round.py as a module, swaps in a fake app whose replies come from `replies` (one per ask, in order),
// and runs one round of `questions`. setup, the tally and the pause between tries are stubbed out.
function round(replies: Array<{ answer: string | null; err?: string }>, questions = 1) {
  const dir = mkdtempSync(path.join(tmpdir(), 'run-round-blank-'));
  const qfile = path.join(dir, 'q.txt');
  writeFileSync(qfile, Array.from({ length: questions }, (_, i) => `Question ${i + 1}?`).join('\n'));
  const out = path.join(dir, 'round');
  const py = `
import importlib.util, json, sys, argparse
spec = importlib.util.spec_from_file_location('rr', ${JSON.stringify(RUNNER)})
rr = importlib.util.module_from_spec(spec); spec.loader.exec_module(rr)
replies = json.loads(${JSON.stringify(JSON.stringify(replies))})
asked = []
def fake(q, ctx):
    r = replies[min(len(asked), len(replies) - 1)]; asked.append(q)
    return [], r['answer'], '', r.get('err', '')
rr.ASK['fake'] = fake
rr.setup = lambda args, out, dry: ({}, lambda: {}, [], [])
rr.time.sleep = lambda s: None
args = argparse.Namespace(questions=${JSON.stringify(qfile)}, out=${JSON.stringify(out)}, resume=False, dry_run=False, app='fake', no_tally=True)
code = rr.run(args)
print('ASKED', len(asked))
sys.exit(code)
`;
  const p = spawnSync('python3', ['-I', '-B', '-c', py], { encoding: 'utf8' });
  const log = existsSync(`${out}.jsonl`) ? readFileSync(`${out}.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  return { code: p.status, stdout: p.stdout, stderr: p.stderr, log, asked: Number(/ASKED (\d+)/.exec(p.stdout)?.[1]) };
}

describe('run-round.py blank answers (CIV-4506)', () => {
  it('asks a blank answer again and logs the answer that comes back', () => {
    const r = round([{ answer: '' }, { answer: 'Every 10 minutes.' }]);
    expect(r.code).toBe(0);
    expect(r.asked).toBe(2);
    expect(r.log.map(l => l.answer)).toEqual(['Every 10 minutes.']);
  });

  it('fails loudly with exit 4 and logs nothing when every try is blank', () => {
    const r = round([{ answer: null }]);
    expect(r.code).toBe(4);
    expect(r.asked).toBe(3);
    expect(r.log).toEqual([]);
    expect(r.stderr).toContain('BLANK ANSWER');
    expect(r.stderr).toContain('questions [1]');
  });

  it('treats a whitespace-only answer as blank', () => {
    const r = round([{ answer: '  \n ' }]);
    expect(r.code).toBe(4);
    expect(r.log).toEqual([]);
  });

  it('goes on to the next question after a blank one', () => {
    const r = round([{ answer: '' }, { answer: '' }, { answer: '' }, { answer: 'Yes.' }], 2);
    expect(r.code).toBe(4);
    expect(r.log.map(l => l.q)).toEqual([2]);
  });

  it('still stops at once with exit 3 on a quota message, without retrying', () => {
    const r = round([{ answer: null, err: 'Error: quota exceeded' }]);
    expect(r.code).toBe(3);
    expect(r.asked).toBe(1);
    expect(r.log).toEqual([]);
  });
});
