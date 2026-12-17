// CIV-6344: twice on 2026-12-16 a merge-check group hung silently for 40-60 minutes after its merges. Cloud checks now
// run under a time limit and once more on a hang (scripts/ops/hang-retry.sh), and the post-merge setup steps each
// have their own limit and say their name (scripts/ops/step-limit.sh). The Mac has no `timeout`; the scripts run the
// command as before there, so the behaviour tests run where `timeout` exists (the cloud checks).
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPTS = ['scripts/ops/hang-retry.sh', 'scripts/ops/step-limit.sh'];
const hasTimeout = spawnSync('bash', ['-c', 'command -v timeout']).status === 0;

/**
 * A throwaway repo holding committed copies of the two scripts. Every command below runs in it by relative path (code
 * scanning alerts #78, #79): no path is ever built into a command, and the tries and result land in .git/, which the
 * retry's checkout and clean leave alone.
 */
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'hang-'));
  mkdirSync(join(dir, 'scripts/ops'), { recursive: true });
  for (const f of SCRIPTS) { writeFileSync(join(dir, f), readFileSync(f, 'utf8')); chmodSync(join(dir, f), 0o755); }
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base'], { cwd: dir });
  return dir;
}

/** Runs hang-retry with a 2-second limit on `script` (bash); .git/hang-count counts the tries. */
function retry(script: string): { code: number | null; out: string; result: string; tries: number } {
  const dir = repo();
  const r = spawnSync('bash', ['scripts/ops/hang-retry.sh', 'types', '1', '.git/hang-result', '--', 'bash', '-c', `echo x >> .git/hang-count; ${script}`], {
    cwd: dir, env: { ...process.env, HANG_RETRY_SECONDS: '2' }, encoding: 'utf8',
  });
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  return { code: r.status, out: r.stdout + r.stderr, result: read('.git/hang-result'), tries: read('.git/hang-count').split('\n').filter(Boolean).length };
}

// Each hang costs its 2-second limit, so these take a few seconds.
describe.skipIf(!hasTimeout)('a cloud check that hangs runs once more, then stops naming the part (CIV-6344)', { timeout: 20_000 }, () => {
  it('passes a normal failure straight through, without a second try', () => {
    const r = retry('exit 3');
    expect([r.code, r.tries, r.result]).toEqual([3, 1, '']);
  });

  it('runs a check that hung once again, and keeps its result', () => {
    const r = retry('[ "$(grep -c x .git/hang-count)" -ge 2 ] && exit 0; sleep 10');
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
    const r = retry('GITHUB_ACTIONS=1 STEP_LIMIT_SECONDS=1 scripts/ops/step-limit.sh --quiet sleep 5; exit 1');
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
    mkdirSync(join(dir, 'bin'));
    for (const tool of ['git', 'bash', 'head', 'mktemp', 'rm', 'cat']) {
      const at = spawnSync('bash', ['-c', 'command -v "$1"', 'which', tool], { encoding: 'utf8' }).stdout.trim();
      if (at) symlinkSync(at, join(dir, 'bin', tool));
    }
    // PATH holds only bin/ (relative to the repo), which has no timeout.
    const r = spawnSync('bin/bash', ['scripts/ops/hang-retry.sh', 'types', '1', '.git/r.txt', '--', 'bin/bash', '-c', 'exit 5'], { cwd: dir, env: { PATH: 'bin' }, encoding: 'utf8' });
    expect(r.status).toBe(5);
  });
});
