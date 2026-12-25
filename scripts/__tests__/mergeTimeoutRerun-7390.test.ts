import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// CIV-7390: a busy Mac timed tests out, and merge-ready took that for a bad branch and started bisecting the batch.
// These run merge-batch-lib.sh's own run() with a stand-in runner that prints a saved vitest output for each call.
const LIB = resolve('scripts/ops/merge-batch-lib.sh');
const SLOW = 'TestTimeoutError: Test timed out in 5000ms.';
const WRONG = 'AssertionError: expected 1 to be 2';
const a = 'src/content/__tests__/curlyApostrophes.test.ts';
const b = 'src/content/__tests__/productNames.test.ts';

// vitest's own output (the cloud), and run-checks.sh's short summary of it (the Mac).
const whole = (fails: [string, string][], count = fails.length) => [
  `⎯⎯⎯⎯⎯⎯⎯ Failed Tests ${count} ⎯⎯⎯⎯⎯⎯⎯`, '',
  ...fails.flatMap(([file, error]) => [` FAIL  |node| ${file} > suite > ${error}`, error, ` ❯ ${file}:5:1`, '']),
  ` Test Files  1 failed (1)`, `      Tests  ${count} failed | 3 passed (${count + 3})`,
].join('\n');
const short = (fails: [string, string][], count = fails.length) => [
  ...fails.flatMap(([file, error]) => [`FAIL |node| ${file} > suite > ${error}`, `  ${error}`]),
  'Test Files  1 failed (1)', `Tests  ${count} failed | 3 passed (${count + 3})`,
].join('\n');

const dirs: string[] = [];
afterAll(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

function run(...outputs: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'merge-timeout-'));
  dirs.push(dir);
  outputs.forEach((text, i) => writeFileSync(join(dir, `out${i + 1}`), `${text}\n`));
  // Call n prints out<n> and fails; a call with no saved output passes.
  writeFileSync(join(dir, 'runner'), `#!/bin/bash\necho "$*" >> '${dir}/calls'\nn=$(($(wc -l < '${dir}/calls')))\n[ -f '${dir}'/out$n ] || exit 0\ncat '${dir}'/out$n; exit 1\n`);
  chmodSync(join(dir, 'runner'), 0o755);
  const script = [
    `for f in failure_lines timed_out_files rerun_timeouts run; do eval "$(sed -n "/^$f()/,/^}/p" '${LIB}')"; done`,
    `run '${dir}/runner' vitest run src; echo "status=$? failed=$FAILED"`,
  ].join('\n');
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { PATH: process.env.PATH!, TMPDIR: dir } });
  return { out: r.stdout + r.stderr, calls: readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') };
}

describe('a batch whose only failures are timeouts is run once more (CIV-7390)', () => {
  for (const [name, output] of [['vitest’s own output', whole], ['the short summary', short]] as const) {
    it(`${name}: only those files run again, the log says so, and a pass goes on`, () => {
      const r = run(output([[a, SLOW], [b, SLOW]]));
      expect(r.calls).toEqual(['vitest run src', `vitest run ${a} ${b}`]);
      expect(r.out).toContain('Every failed test ran out of time');
      expect(r.out).toContain('status=0 failed=\n');
    });

    it(`${name}: a real failure beside a timeout fails at once`, () => {
      const r = run(output([[a, SLOW], [b, WRONG]]));
      expect(r.calls).toHaveLength(1);
      expect(r.out).toContain('status=1');
    });

    it(`${name}: a failed test the log doesn't show counts as a real one`, () => {
      expect(run(output([[a, SLOW]], 2)).calls).toHaveLength(1);
    });
  }

  it('timing out again fails: once only', () => {
    const r = run(whole([[a, SLOW]]), whole([[a, SLOW]]));
    expect(r.calls).toHaveLength(2);
    expect(r.out).toContain('status=1');
  });

  it('a suite that failed to load, or an error outside any test, is not a timeout', () => {
    for (const extra of [' Failed Suites 1 ', ' Errors  1 error', 'Vitest caught 1 Unhandled Error']) {
      expect(run(`${whole([[a, SLOW]])}\n${extra}`).calls).toHaveLength(1);
    }
  });

  it('the related-tests run, which keeps its own log, gets the same', () => {
    expect(readFileSync(LIB, 'utf8')).toContain('rerun_timeouts "$checks" "$out"');
  });
});
