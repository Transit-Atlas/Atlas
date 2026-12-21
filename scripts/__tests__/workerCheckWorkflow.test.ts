// Cloud worker checks (.github/workflows/worker-check-tag.yml): the "Run the check" step runs the tag's command and writes
// its exit code for run-checks.sh. A `vitest related` that finds no test file exits 0 in vitest; the step must fail it,
// or a chat reads an empty run as green (2026-12-10, 58 changed files, "No affected test files found").
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync('.github/workflows/worker-check-tag.yml', 'utf8');

/** The "Run the check" step's script, as the runner would get it. */
function runStepScript(): string {
  const start = workflow.indexOf('      - name: Run the check');
  const run = workflow.indexOf('        run: |', start);
  const end = workflow.indexOf('\n      - ', run);
  return workflow.slice(run + '        run: |\n'.length, end).split('\n').map(l => l.replace(/^ {10}/, '')).join('\n');
}

/** Runs the step with a stand-in npx that prints `printed` and exits `npxCode`; returns the exit code it wrote. */
function runStep(message: string, printed: string, npxCode = 0): { written: string; output: string } {
  return runStepWith(message, `printf '%s\\n' ${JSON.stringify(printed)}; exit ${npxCode}`);
}

/** Runs the step with a stand-in npx whose body is `script` (bash; $@ is npx's arguments). */
function runStepWith(message: string, script: string): { written: string; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'wcheck-'));
  writeFileSync(join(dir, 'tag-message.txt'), message);
  const bin = join(dir, 'bin');
  execFileSync('mkdir', ['-p', bin]);
  writeFileSync(join(bin, 'npx'), `#!/bin/bash\n${script}\n`);
  chmodSync(join(bin, 'npx'), 0o755);
  try {
    execFileSync('bash', ['-c', runStepScript()], { env: { ...process.env, RUNNER_TEMP: dir, PATH: `${bin}:${process.env.PATH}` }, stdio: 'pipe' });
  } catch { /* the step's own exit code is what's checked */ }
  return { written: readFileSync(join(dir, 'out', 'exit-code.txt'), 'utf8').trim(), output: readFileSync(join(dir, 'out', 'output.txt'), 'utf8') };
}

// CIV-6540: every test runs the step's bash script one to three times as real processes. On a loaded Mac each run can take
// seconds, so vitest's 5 s default failed them now and then; the budget is for the processes, not for slow code.
describe('worker-check-tag.yml', { timeout: 30_000 }, () => {
  it('fails a vitest related run that finds no test file', () => {
    const r = runStep('tool=vitest\narg=related\narg=src/a.ts\narg=--run\n', 'No affected test files found, exiting with code 0');
    expect(r.written).toBe('1');
    expect(r.output).toMatch(/found no test files/);
  });

  it('splits an argument line holding several paths, as zsh hands over an unsplit $VAR', () => {
    // The stand-in npx prints how many arguments it got after `vitest related` (two paths and --run make 3).
    const r = runStepWith('tool=vitest\narg=related\narg=src/a.ts src/b.ts\narg=--run\n', 'echo " Test Files  $(( $# - 2 )) passed"; exit 0');
    expect(r.written).toBe('0');
    expect(r.output).toMatch(/Test Files {2}3 passed/);
  });

  it('passes a related run that found and passed its tests', () => {
    expect(runStep('tool=vitest\narg=related\narg=src/a.ts\narg=--run\n', ' Test Files  3 passed (3)').written).toBe('0');
  });

  it('keeps a failing check failed, and leaves other tools alone', () => {
    expect(runStep('tool=vitest\narg=run\narg=src/a.test.ts\n', ' Test Files  1 failed (1)', 1).written).toBe('1');
    expect(runStep('tool=tsc\narg=--noEmit\n', '', 0).written).toBe('0');
  });

  // CIV-5074: the stand-in npx fails only the guard pass (a `vitest run` over the whole guard list, 100+ files).
  const failGuards = 'if [ "$2" = run ] && [ $# -gt 100 ]; then echo "GUARD PASS $(( $# - 2 ))"; exit 1; fi; echo " Test Files  1 passed"';

  it('runs the guard set after a vitest check, and fails the check when a guard fails', () => {
    const r = runStepWith('tool=vitest\narg=related\narg=src/a.ts\narg=--run\n', failGuards);
    expect(r.output).toMatch(/Running the guard set: \d+ files/);
    expect(r.output).toMatch(/GUARD PASS \d+/);
    expect(r.written).toBe('1');
  });

  it('skips the guard set for tsc, a whole-suite run, and ATLAS_SKIP_GUARD_SET=1', () => {
    for (const message of [
      'tool=tsc\narg=--noEmit\n',
      'tool=vitest\narg=run\n',
      'tool=vitest\nenv=ATLAS_SKIP_GUARD_SET=1\narg=run\narg=src/a.test.ts\n',
    ]) {
      const r = runStepWith(message, failGuards);
      expect(r.output).not.toMatch(/guard set/);
      expect(r.written).toBe('0');
    }
  });

  it('refuses a tool other than vitest or tsc', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wcheck-'));
    writeFileSync(join(dir, 'tag-message.txt'), 'tool=bash\narg=-c\n');
    expect(() => execFileSync('bash', ['-c', runStepScript()], { env: { ...process.env, RUNNER_TEMP: dir }, stdio: 'pipe' })).toThrow();
  });
});
