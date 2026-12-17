/**
 * CIV-5681: TTC's Studio Live files stayed at Dec 13. The 06:24 UTC publish succeeded without building every agency, and the
 * 08:46 scheduled run skipped as "already refreshed today". A publish now counts as the day's refresh only when its "Today's
 * refresh is done" step passed (CIV-6311: "Every agency built" until then, which passed with one unbuilt). These run refresh-last-success.sh against a fake gh.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { failedBuiltBefore } from '../studioLiveRun';

const ROOT = resolve(import.meta.dirname, '../..');
const SCRIPT = join(ROOT, 'scripts/ci/refresh-last-success.sh');
const DONE = "Today's refresh is done";
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** Runs the script with a fake gh: one publish run whose studio-live job passed, and whose "Today's refresh is done" step is `step`. */
function lastSuccess(step: 'success' | 'failure' | null, args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'skip5681-'));
  dirs.push(dir);
  const jobs = { jobs: [{ name: 'studio-live', conclusion: 'success', completed_at: '2026-12-14T06:24:51Z', steps: step ? [{ name: 'Every agency built', conclusion: 'failure' }, { name: DONE, conclusion: step }] : [] }] };
  const runs = { workflow_runs: [{ id: 1, head_branch: 'main', display_title: 'Studio Live (publish)' }] };
  writeFileSync(join(dir, 'jobs.json'), JSON.stringify(jobs));
  writeFileSync(join(dir, 'gh'), `#!/bin/bash
# gh api <path> --jq <filter>: answers from fixed JSON, filtered with jq.
path="$2"; filter="$4"
case "$path" in */jobs) jq -r "$filter" '${join(dir, 'jobs.json')}' ;; *) echo '${JSON.stringify(runs)}' | jq -r "$filter" ;; esac
`);
  chmodSync(join(dir, 'gh'), 0o755);
  const r = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'Transit-Atlas/Atlas' } });
  return r.stdout.trim();
}

describe('a publish that left an agency unbuilt never stops the next scheduled run (CIV-5681)', () => {
  const args = ['studio-live-refresh.yml', 'studio-live', '(publish)', DONE];
  it('counts a publish that left no agency to try again, even with one that never built', () => {
    expect(lastSuccess('success', args)).toBe('2026-12-14T06:24:51Z');
  });
  it('does not count one that did, or that has no such step', () => {
    expect(lastSuccess('failure', args)).toBe('');
    expect(lastSuccess(null, args)).toBe('');
  });
  it('without a step name, reads the job alone, as live-report-refresh does', () => {
    expect(lastSuccess('failure', args.slice(0, 3))).toBe('2026-12-14T06:24:51Z');
  });
  it('the workflow and the build wire it up', () => {
    const wf = readFileSync(join(ROOT, '.github/workflows/studio-live-refresh.yml'), 'utf8');
    expect(wf).toContain(`refresh-last-success.sh studio-live-refresh.yml studio-live '(publish)' "${DONE}"`);
    for (const [name, file] of [['Every agency built', 'not-built'], [DONE, 'retry-today']]) expect(wf).toMatch(new RegExp(`- name: ${name}\\n\\s+if: env\\.MODE == 'publish'\\n\\s+continue-on-error: true\\n\\s+run: \\|\\n\\s+n="\\$\\(cat "\\$RUNNER_TEMP/studio-live/${file}"`));
    const build = readFileSync(join(ROOT, 'scripts/studio/studio-live-cloud.ts'), 'utf8');
    // CIV-6311: the step named for every agency counts every failure; GRT failed for days behind a green one.
    expect(build).toContain("writeFileSync(join(work, 'not-built'), String(failedSlugs.length));");
    expect(build).toContain("writeFileSync(join(work, 'retry-today'), String(failedBuiltBefore(failedSlugs, previous)));");
  });
  it('counts only failed agencies that built before: a never-built GRT stays out, a failed TTC still counts', () => {
    const previous = { agencies: { ttc: {} as never, halifax: {} as never } };
    expect(failedBuiltBefore(['grt'], previous)).toBe(0);
    expect(failedBuiltBefore(['grt', 'ttc'], previous)).toBe(1);
    expect(failedBuiltBefore(['ttc'], null)).toBe(0);
  });
});
