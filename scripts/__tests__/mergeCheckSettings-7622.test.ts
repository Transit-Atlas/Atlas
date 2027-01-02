import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// CIV-7622: when a batch fails, each branch is checked alone with MERGE_ONLY set to its place in the batch. The tests that
// check ran saw it too, and the ones that run merge-ready.sh on a made-up batch failed, so good branches were refused.
const CLOUD = resolve('scripts/ops/merge-check-cloud.sh');
const SETTINGS = ['CHECK_ONLY', 'CHECK_GROUPS', 'MERGE_ONLY', 'MERGE_CHECK_INSTALLED', 'CHECK_INTERNAL_FAULTS'];
const ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !SETTINGS.includes(k) && k !== 'GITHUB_STEP_SUMMARY')),
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
};

let dir: string;
let repo: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
const commit = (file: string) => { writeFileSync(join(repo, file), `${file}\n`); git('add', file); git('commit', '-q', '-m', file); return git('rev-parse', 'HEAD'); };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'merge-settings-'));
  repo = join(dir, 'repo');
  execFileSync('git', ['init', '-q', '-b', 'main', repo], { env: ENV });
  const base = commit('base.ts');
  const tips = ['a', 'b'].map(name => { git('switch', '-q', '-c', name, base); return `merge=${commit(`${name}.ts`)} ${name} CIV-1`; });
  writeFileSync(join(dir, 'message.txt'), [`base=${base}`, ...tips, ''].join('\n'));
  // Stands in for every check: notes the settings it was handed and the files it was run on.
  const runner = join(dir, 'runner.sh');
  writeFileSync(runner, `#!/bin/bash\nenv | grep -E '^(${SETTINGS.join('|')})=' >> "${join(dir, 'seen.txt')}"\necho "$(ls | tr '\\n' ' ')" >> "${join(dir, 'ran.txt')}"\n`);
  chmodSync(runner, 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function check(settings: Record<string, string>) {
  const runner = join(dir, 'runner.sh'), result = join(dir, 'result.txt');
  const r = spawnSync('bash', [CLOUD, join(dir, 'message.txt'), result], {
    cwd: repo, encoding: 'utf8',
    env: { ...ENV, MERGE_CHECK_HEAVY: runner, MERGE_CHECK_RUNNER: runner, MERGE_CHECK_INSTALL: 'true', MERGE_CHECK_AGENCY_DATA: 'true', ...settings },
  });
  expect(r.status, r.stdout + r.stderr).toBe(0);
  const read = (name: string) => existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim() : '';
  return { seen: read('seen.txt'), ran: new Set(read('ran.txt').split('\n').map(line => line.trim())), result: read('result.txt') };
}

describe('the checks never see the merge check\'s own settings (CIV-7622)', { timeout: 60_000 }, () => {
  it('the second branch alone, on one group: only that branch is checked, and the tests see none of the settings', () => {
    const { seen, ran, result } = check({ CHECK_ONLY: '1', CHECK_GROUPS: 'tests', MERGE_ONLY: '1', MERGE_CHECK_INSTALLED: '1', CHECK_INTERNAL_FAULTS: '1' });
    expect(result).toMatch(/^ok\ntree [0-9a-f]{40}$/);
    expect([...ran]).toEqual(['b.ts base.ts']);
    expect(seen).toBe('');
  });

  it('the branches left after one is dropped, on every group: the same', () => {
    const { seen, ran, result } = check({ CHECK_GROUPS: '', MERGE_ONLY: '1', MERGE_CHECK_INSTALLED: '1', CHECK_INTERNAL_FAULTS: '1' });
    expect(result).toMatch(/^pass 1\ntree /);
    expect([...ran]).toEqual(['b.ts base.ts']);
    expect(seen).toBe('');
  });
});
