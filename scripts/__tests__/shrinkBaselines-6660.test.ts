import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// CIV-6660: shrink-baselines.sh takes a line-counts run that finished but is still over, never one that crashed or was killed.
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** Runs a copy of the script in a throwaway repo, each shrinker a stand-in; `lineCounts` is the line-counts one's shell. */
function shrink(lineCounts: string) {
  const dir = mkdtempSync(join(tmpdir(), 'shrink-'));
  dirs.push(dir);
  const put = (f: string, text: string) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); chmodSync(join(dir, f), 0o755); };
  for (const f of ['scripts/ops/shrink-baselines.sh', 'scripts/ops/step-limit.sh']) put(f, readFileSync(f, 'utf8'));
  put('bin/node', `#!/bin/sh\ncase "$1" in *check-line-counts*) ${lineCounts};; esac\n`);
  put('bin/npx', '#!/bin/sh\nexit 0\n');
  execFileSync('git', ['init', '-q'], { cwd: dir });
  // The cloud job's own hang marker is dropped: step-limit.sh would write the stand-in hang there and the whole check would read as hung.
  const { HANG_MARK: _mark, GITHUB_ACTIONS: _cloud, ...outer } = process.env;
  return spawnSync('bash', ['scripts/ops/shrink-baselines.sh'], { cwd: dir, env: { ...outer, PATH: `${join(dir, 'bin')}:${outer.PATH}` }, encoding: 'utf8' });
}

describe('shrink-baselines exit codes (CIV-6660)', () => {
  it.each([['every count is lowered', 'exit 0'], ['a file is still over', 'exit 3']])('passes when %s', (_, sh) => {
    expect(shrink(sh).status).toBe(0);
  });
  it.each([['a node crash', 'exit 1'], ['bad usage', 'exit 2'], ['a hang', 'exit 124'], ['a missing command', 'exit 127'], ['a kill', 'kill -9 $$']])('fails on %s', (_, sh) => {
    const r = shrink(sh);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('check-line-counts.mjs --update');
  });
});

describe('check-line-counts --update', () => {
  it('exits with its own code when a file is still over, so a crash never reads as that', () => {
    const src = readFileSync('scripts/audit/check-line-counts.mjs', 'utf8');
    expect(src).toContain('const STILL_OVER = 3;');
    expect(src).toMatch(/--update never raises the baseline.*process\.exit\(STILL_OVER\)/);
  });
});
