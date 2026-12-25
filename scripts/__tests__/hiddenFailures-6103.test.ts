import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/**
 * CIV-6103: a workflow must not look green when something in it failed. Two guards, both reading the workflows as text
 * (listed in scripts/ops/guard-tests.txt):
 * 1. Every step that can hide a failure is listed in scripts/ops/hidden-failures.json with how many it hides and why.
 * 2. The merge check's run is red when its verdict isn't a pass.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
type Step = { name?: string; uses?: string; run?: string; 'continue-on-error'?: unknown };
type Job = { steps?: Step[]; 'continue-on-error'?: unknown };
type Yml = { jobs?: Record<string, Job>; runs?: Job };
type Allowed = Record<string, Record<string, { hides: number; why: string }>>;

/** `|| true`, `|| :`, `|| echo`, `|| printf`, `|| exit 0`, `set +e`, and `|| { ... }` that neither exits nor records it. */
const hiddenInScript = (run: string) => {
  const code = run.replace(/^\s*#.*$/gm, '').replace(/\\\n/g, ' ').replace(/\$\{[^}]*\}/g, '$v');
  const plain = code.match(/\|\|\s*(?:(?:true|echo|printf)\b|:(?=\s|;|$)|exit 0\b)|\bset \+\w*e/g)?.length ?? 0;
  const blocks = [...code.matchAll(/\|\|\s*\{([^}]*)\}/g)].filter(m => !/\b(exit|return|\w+=(1|false))\b/.test(m[1])).length;
  return plain + blocks;
};
const soft = (value: unknown) => (value !== undefined && value !== false ? 1 : 0);
// No version in an unnamed step's key, so an action's update doesn't count as a new step.
const keyOf = (s: Step) => s.name ?? s.uses?.replace(/@.*/, '') ?? s.run?.trim().split('\n')[0] ?? 'unnamed';

const hidersIn = (yml: Yml) => {
  const found: Record<string, number> = {};
  const add = (key: string, n: number) => { if (n) found[key] = (found[key] ?? 0) + n; };
  for (const [name, job] of Object.entries(yml.jobs ?? { action: yml.runs ?? {} })) {
    add(`job ${name}`, soft(job['continue-on-error']));
    for (const s of job.steps ?? []) add(keyOf(s), soft(s['continue-on-error']) + hiddenInScript(s.run ?? ''));
  }
  return found;
};
const read = (path: string) => load(readFileSync(join(ROOT, path), 'utf8')) as Yml;
const files: [string, string][] = [
  ...readdirSync(join(ROOT, '.github/workflows')).filter(f => /\.ya?ml$/.test(f)).map((f): [string, string] => [f, `.github/workflows/${f}`]),
  ...readdirSync(join(ROOT, '.github/actions')).map((d): [string, string] => [`${d}/action.yml`, `.github/actions/${d}/action.yml`]),
];
const allowed = JSON.parse(readFileSync(join(ROOT, 'scripts/ops/hidden-failures.json'), 'utf8')) as Allowed;

describe('a workflow step that hides a failure is listed with its reason', () => {
  it('every such step is in scripts/ops/hidden-failures.json, and nothing there is out of date', () => {
    const now = Object.fromEntries(files.map(([name, path]) => [name, hidersIn(read(path))]).filter(([, found]) => Object.keys(found).length));
    const listed = Object.fromEntries(Object.entries(allowed).map(([file, steps]) => [file, Object.fromEntries(Object.entries(steps).map(([step, e]) => [step, e.hides]))]));
    expect(now, 'Let the step fail, or list it in scripts/ops/hidden-failures.json: how many failures it hides, and why that is safe').toEqual(listed);
  });

  it('every reason says something', () => {
    for (const [file, steps] of Object.entries(allowed)) for (const [step, e] of Object.entries(steps)) expect(e.why.trim().length, `${file}: ${step}`).toBeGreaterThan(20);
  });

  it('sees each way of hiding a failure, and not the ways that still fail', () => {
    for (const run of ['x || true', 'x || :', 'x || echo "failed"', 'x || exit 0', 'x \\\n  || true', 'set +e', 'set +eu', 'x || { echo "::warning::no"; }']) expect(hiddenInScript(run), run).toBe(1);
    for (const run of ['x || exit 1', 'x || { echo no; exit 1; }', 'x || rc=1', 'x || { tail log; ok=false; }', 'x || { echo "${a[*]}"; exit 1; }', '# x || true', 'set -euo pipefail', '[ a ] || [ b ]']) expect(hiddenInScript(run), run).toBe(0);
    expect(hidersIn({ jobs: { a: { 'continue-on-error': true, steps: [{ uses: 'x/y@v1', 'continue-on-error': true }, { run: 'ls', 'continue-on-error': false }] } } })).toEqual({ 'job a': 1, 'x/y': 1 });
  });
});

describe("the merge check's run is red when its verdict isn't a pass", () => {
  const steps = read('.github/workflows/merge-check-tag.yml').jobs!.result.steps! as (Step & { if?: string })[];
  const colour = steps.find(s => s.name === 'Fail the run unless every branch passed')!;
  const run = (result: string | null) => {
    const dir = mkdtempSync(join(tmpdir(), 'verdict-'));
    try {
      mkdirSync(join(dir, 'result'));
      if (result !== null) writeFileSync(join(dir, 'result/result.txt'), result);
      writeFileSync(join(dir, 'tag-message.txt'), 'base=abc\nmerge=111 fix/one CIV-1\nmerge=222 fix/two CIV-2\n');
      const r = spawnSync('bash', ['-e', '-c', colour.run!], { encoding: 'utf8', env: { PATH: process.env.PATH, RUNNER_TEMP: dir } });
      return { code: r.status, out: r.stdout };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it('runs last, after the result is uploaded, so the scripts that read it still get it', () => {
    expect(steps.at(-1)).toBe(colour);
    expect(steps.at(-2)!.name).toBe('Upload the result');
    expect(colour.if).toBe('always()');
  });

  it('green only when every branch passed', () => {
    expect(run('pass 0\npass 1\ntree abc\nfinal def\n').code).toBe(0);
  });

  it('red, naming the branch and the check, when one failed beside one that passed', () => {
    const r = run('pass 0\nfail 1 lint\ntree abc\n');
    expect(r.code).toBe(1);
    expect(r.out).toContain('::error::fix/two fails lint');
    expect(r.out).not.toContain('fix/one');
  });

  it('passes over the lines that say why a check failed (CIV-6282)', () => {
    const r = run('pass 0\nfail 1 lint\nlog 1 src/a.ts:3 unused\ntree abc\n');
    expect(r.code).toBe(1);
    expect(r.out).not.toContain('Unknown line');
  });

  it('red when the run stopped, gave no verdict, or wrote a line nobody knows', () => {
    expect(run('stop setup failed (install)\n')).toMatchObject({ code: 1, out: expect.stringContaining('setup failed (install)') });
    for (const nothing of [null, '', 'tree abc\n']) expect(run(nothing)).toMatchObject({ code: 1, out: expect.stringContaining('no verdict') });
    expect(run('pass 0\nmaybe 1\n').code).toBe(1);
  });

  it('merge-ready.sh and worker-merge-check.sh wait for the checks to end and read the artifact, never the colour', () => {
    const lib = readFileSync(join(ROOT, 'scripts/ops/merge-batch-lib.sh'), 'utf8');
    expect(lib).toContain('while [ "$status" != completed ]');
    expect(lib).toContain('[ "$status" = completed ] || ! gh_checks_done "$run_id" || status=completed');
    expect(lib).toContain('gh_download "$dir" result.txt "$run_id" -n merge-check-result');
    // CIV-6282: cloud_run_failure runs only when there is no result file, to name the job that failed; it never gives a verdict.
    const explains = /^cloud_run_failure\(\) \{\n[\s\S]*?^\}$/m;
    expect(lib).toMatch(explains);
    for (const f of ['merge-batch-lib.sh', 'merge-ready.sh', 'worker-merge-check.sh', 'merge-check-cloud.sh']) {
      expect(readFileSync(join(ROOT, 'scripts/ops', f), 'utf8').replace(explains, ''), f).not.toMatch(/--exit-status|\bconclusion\b/);
    }
  });
});
