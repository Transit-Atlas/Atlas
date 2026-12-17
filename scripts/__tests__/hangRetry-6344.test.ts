// CIV-6344: twice on 2026-12-16 a merge-check group hung silently for 40-60 minutes after its merges. Cloud checks now
// run under a time limit and once more on a hang (scripts/ops/hang-retry.sh), and the post-merge setup steps each
// have their own limit and say their name (scripts/ops/step-limit.sh). The Mac has no `timeout`; the scripts run the
// command as before there, so the behaviour tests run where `timeout` exists (the cloud checks).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const HANG_RETRY = resolve('scripts/ops/hang-retry.sh');
const STEP_LIMIT = resolve('scripts/ops/step-limit.sh');
const hasTimeout = spawnSync('bash', ['-c', 'command -v timeout']).status === 0;

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'hang-'));
  execFileSync('bash', ['-c', 'git init -q && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m base'], { cwd: dir });
  return dir;
}

/**
 * Runs hang-retry with a 2-second limit on `script` (bash). Paths reach the shell only as arguments, never inside its
 * text: "$1" is the count file (it counts the tries), "$2" is step-limit.sh.
 */
function retry(script: string): { code: number | null; out: string; result: string; tries: number } {
  const dir = repo();
  const count = `${dir}-count`;
  const result = `${dir}-result`;
  const r = spawnSync('bash', [HANG_RETRY, 'types', '1', result, '--', 'bash', '-c', `echo x >> "$1"; ${script}`, 'hang-test', count, STEP_LIMIT], {
    cwd: dir, env: { ...process.env, HANG_RETRY_SECONDS: '2' }, encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout + r.stderr, result: existsSync(result) ? readFileSync(result, 'utf8') : '', tries: readFileSync(count, 'utf8').split('\n').filter(Boolean).length };
}

// Each hang costs its 2-second limit, so these take a few seconds.
describe.skipIf(!hasTimeout)('a cloud check that hangs runs once more, then stops naming the part (CIV-6344)', { timeout: 20_000 }, () => {
  it('passes a normal failure straight through, without a second try', () => {
    const r = retry('exit 3');
    expect([r.code, r.tries, r.result]).toEqual([3, 1, '']);
  });

  it('runs a check that hung once again, and keeps its result', () => {
    const r = retry('[ "$(grep -c x "$1")" -ge 2 ] && exit 0; sleep 10');
    expect(r.tries).toBe(2);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/types hung \(the whole check passed 1 min\); running it again once/);
  });

  it('stops after a second hang and says which part hung', () => {
    const r = retry('sleep 10');
    expect([r.code, r.tries]).toEqual([1, 2]);
    expect(r.result).toMatch(/^stop types hung twice: the whole check passed 1 min/);
  });

  it('treats a setup step that hit its own limit as a hang, naming the step', () => {
    const r = retry('GITHUB_ACTIONS=1 STEP_LIMIT_SECONDS=1 "$2" --quiet sleep 5; exit 1');
    expect([r.code, r.tries]).toEqual([1, 2]);
    expect(r.result).toMatch(/^stop types hung twice: 'sleep 5' passed 1s/);
  });
});

describe('time limits on the cloud checks (CIV-6344)', () => {
  const merge = readFileSync('.github/workflows/merge-check-tag.yml', 'utf8');
  const worker = readFileSync('.github/workflows/worker-check-tag.yml', 'utf8');

  it('runs each merge-check group, each branch-alone check and the worker check through hang-retry', () => {
    expect(merge).toMatch(/hang-retry\.sh "\$\{\{ matrix\.group \}\}" "\$LIMIT"/);
    expect(merge).toMatch(/hang-retry\.sh "branch \$\{\{ matrix\.index \}\} alone" 30/);
    expect(worker.match(/hang-retry\.sh/g)).toHaveLength(2);
  });

  it('puts the post-merge setup steps under step-limit', () => {
    for (const f of ['scripts/ops/regenerate-generated.sh', 'scripts/ops/shrink-baselines.sh']) expect(readFileSync(f, 'utf8'), f).toMatch(/step-limit\.sh --quiet/);
  });

  it('keeps every job limit at two tries plus setup, never the old hour', () => {
    expect(merge).not.toMatch(/timeout-minutes: 60\b/);
    expect(worker).not.toMatch(/timeout-minutes: 60\b/);
  });

  it('runs the command once, as before, where there is no timeout command (the Mac)', () => {
    const dir = repo();
    const bin = join(dir, 'bin');
    execFileSync('mkdir', ['-p', bin]);
    for (const tool of ['git', 'bash', 'head', 'mktemp', 'rm', 'cat']) {
      const at = spawnSync('bash', ['-c', 'command -v "$1"', 'which', tool], { encoding: 'utf8' }).stdout.trim();
      if (at) execFileSync('ln', ['-s', at, join(bin, tool)]);
    }
    writeFileSync(join(dir, 'r.txt'), '');
    const r = spawnSync(join(bin, 'bash'), [HANG_RETRY, 'types', '1', join(dir, 'r.txt'), '--', join(bin, 'bash'), '-c', 'exit 5'], { cwd: dir, env: { PATH: bin }, encoding: 'utf8' });
    expect(r.status).toBe(5);
  });
});
