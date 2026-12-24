/** CIV-6044: the empty CI run GitHub makes for a bot pull request is cleared before the merge turns it red. */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Runs the script against a fake `gh` that lists `runs` and records what it is asked to change. */
function clear(runs: string[], jobs = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'stub-6044-'));
  const calls = join(dir, 'calls');
  writeFileSync(calls, '');
  writeFileSync(join(dir, 'list'), runs.join('\n'));
  writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
case "$*" in
  *"-X DELETE"*|"run cancel"*) echo "$*" >> "${calls}" ;;
  *"/jobs"*) echo ${jobs} ;;
  *) cat "${join(dir, 'list')}" ;;
esac
`);
  chmodSync(join(dir, 'gh'), 0o755);
  const run = spawnSync('bash', [resolve('.github/scripts/cancel-bot-pr-ci.sh'), 'automation/agency-pages'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', STUB_LOOK_SECONDS: '0' },
  });
  return { out: run.stdout, changed: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) };
}

describe('the empty run on a bot pull request (CIV-6044)', () => {
  it('deletes the run waiting for approval and leaves earlier runs alone', () => {
    const r = clear(['22 completed action_required github-actions[bot]', '11 completed failure github-actions[bot]']);
    expect(r.changed).toEqual(['api -X DELETE repos/o/r/actions/runs/22']);
  });
  it('cancels one that GitHub lists as unfinished', () => {
    expect(clear(['22 queued none github-actions[bot]']).changed).toEqual(['run cancel 22']);
  });
  it("never deletes a run with jobs, a finished run or someone else's", () => {
    expect(clear(['22 completed action_required github-actions[bot]'], 3).changed).toEqual([]);
    const r = clear(['11 completed failure github-actions[bot]', '12 completed success github-actions[bot]', '13 completed action_required someone']);
    expect(r.changed).toEqual([]);
    expect(r.out).toContain('no waiting pull_request CI run found');
  });
});
