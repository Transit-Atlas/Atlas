/**
 * CIV-5399: an issue a team account opens on the public Atlas repo is copied to Atlas-Internal and closed (as a duplicate of the copy, CIV-5820); visitors' reports stay.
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

function run(author: string, token = 'internal', refuseDuplicate = false) {
  const dir = mkdtempSync(join(tmpdir(), 'move-issue-'));
  try {
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "issue view") case "$*" in *author*) echo "${author}";; *title*) echo "Some team issue";; *) echo "Body text";; esac;;
  "issue create") echo "token=$GH_TOKEN" >> "${log}"; echo "https://github.com/Transit-Atlas/Atlas-Internal/issues/9000";;
  "issue close") case "$*" in *duplicate-of*) ${refuseDuplicate ? 'exit 1' : 'true'};; esac;;
esac
`);
    chmodSync(join(dir, 'gh'), 0o755);
    const out = execFileSync('bash', [SCRIPT, '42'], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: 'public', INTERNAL_TOKEN: token, GITHUB_STEP_SUMMARY: '' } });
    let calls = ''; try { calls = readFileSync(log, 'utf8'); } catch { /* no gh call */ }
    return { out, calls };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Each test starts about ten small programs: 0.1 s in all, but one took 6 s on a busy runner (run 51540977595, Dec 24, 2026).
describe('move-team-issue.sh (CIV-5399)', { timeout: 30_000 }, () => {
  it('files a team account\'s issue in Atlas-Internal with the internal token, then links and closes the public one', () => {
    const { out, calls } = run('ryanphanna');
    expect(calls).toContain('issue create -R Transit-Atlas/Atlas-Internal --title Some team issue --body-file');
    expect(calls).toContain('token=internal');
    expect(calls).toContain('issue comment 42 -R Transit-Atlas/Atlas --body Moved to Atlas-Internal: https://github.com/Transit-Atlas/Atlas-Internal/issues/9000');
    // CIV-5820: closed as a duplicate of the copy, never "completed".
    expect(calls).toContain('issue close 42 -R Transit-Atlas/Atlas --duplicate-of https://github.com/Transit-Atlas/Atlas-Internal/issues/9000');
    expect(calls).not.toContain('--reason');
    expect(out).toContain('Moved #42 (opened by ryanphanna) to https://github.com/Transit-Atlas/Atlas-Internal/issues/9000');
  });
  it('falls back to "not planned" when the cross-repo duplicate is refused (CIV-5820)', () => {
    const { out, calls } = run('ryanphanna', 'internal', true);
    expect(calls).toContain('issue close 42 -R Transit-Atlas/Atlas --reason not planned');
    expect(calls).not.toMatch(/issue close 42 -R Transit-Atlas\/Atlas\n/);
    expect(out).toContain('Moved #42');
  });
  it("leaves a visitor's report public", () => {
    const { out, calls } = run('some-visitor');
    expect(calls).not.toContain('issue create');
    expect(calls).not.toContain('issue close');
    expect(out).toContain('stays public');
  });
  it('does nothing without the token', () => {
    const { out, calls } = run('ryanphanna', '');
    expect(calls).toBe('');
    expect(out).toContain("ATLAS_INTERNAL_ISSUES_TOKEN isn't set");
  });
  it('the workflow runs it on every opened issue with the internal issues token and this repo\'s token', () => {
    const wf = load(readFileSync(join(ROOT, '.github/workflows/move-team-issues.yml'), 'utf8')) as {
      on: { issues: { types: string[] } }; jobs: { move: { steps: { run?: string; env?: Record<string, string> }[] } };
    };
    expect(wf.on.issues.types).toEqual(['opened']);
    const step = wf.jobs.move.steps.find(s => s.run?.includes('move-team-issue.sh'))!;
    expect(step.env?.GH_TOKEN).toBe('${{ github.token }}');
    expect(step.env?.INTERNAL_TOKEN).toBe('${{ secrets.ATLAS_INTERNAL_ISSUES_TOKEN }}');
  });
});
