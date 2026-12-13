/**
 * CIV-5399: an issue a team account opens on the public Atlas repo moves to Atlas-Internal; visitors' reports stay.
 * gh is faked on PATH, so nothing reaches GitHub.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

const ROOT = new URL('../..', import.meta.url).pathname;
const SCRIPT = join(ROOT, '.github/scripts/move-team-issue.sh');

function run(author: string, token = 'x') {
  const dir = mkdtempSync(join(tmpdir(), 'move-issue-'));
  try {
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "issue view") echo "${author}";;
  "issue transfer") echo "https://github.com/Transit-Atlas/Atlas-Internal/issues/9000";;
esac
`);
    chmodSync(join(dir, 'gh'), 0o755);
    const out = execFileSync('bash', [SCRIPT, '42'], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: token, GITHUB_STEP_SUMMARY: '' } });
    let calls = ''; try { calls = readFileSync(log, 'utf8'); } catch { /* no gh call */ }
    return { out, calls };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('move-team-issue.sh (CIV-5399)', () => {
  it('moves an issue a team account opened and comments on the moved issue', () => {
    const { out, calls } = run('ryanphanna');
    expect(calls).toContain('issue transfer 42 Transit-Atlas/Atlas-Internal -R Transit-Atlas/Atlas');
    expect(calls).toContain('issue comment https://github.com/Transit-Atlas/Atlas-Internal/issues/9000');
    expect(out).toContain('Moved #42 (opened by ryanphanna) to https://github.com/Transit-Atlas/Atlas-Internal/issues/9000');
  });
  it("leaves a visitor's report public", () => {
    const { out, calls } = run('some-visitor');
    expect(calls).not.toContain('transfer');
    expect(out).toContain('stays public');
  });
  it('does nothing without the token', () => {
    const { out, calls } = run('ryanphanna', '');
    expect(calls).toBe('');
    expect(out).toContain("ATLAS_ISSUE_TRANSFER_TOKEN isn't set");
  });
  it('the workflow runs it on every opened issue with the transfer token', () => {
    const wf = load(readFileSync(join(ROOT, '.github/workflows/move-team-issues.yml'), 'utf8')) as {
      on: { issues: { types: string[] } }; jobs: { move: { steps: { run?: string; env?: Record<string, string> }[] } };
    };
    expect(wf.on.issues.types).toEqual(['opened']);
    const step = wf.jobs.move.steps.find(s => s.run?.includes('move-team-issue.sh'))!;
    expect(step.env?.GH_TOKEN).toBe('${{ secrets.ATLAS_ISSUE_TRANSFER_TOKEN }}');
  });
});
