import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/**
 * CIV-6173: GitHub keeps one waiting run per queue, so a hand-started History write that joins atlas-data-release while a
 * release waits there cancels it. Every such write first runs data-release-queue-free in a job outside the queue.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
const ACTION = './.github/actions/data-release-queue-free';
type Job = { needs?: string | string[]; if?: string; concurrency?: { group?: string }; steps?: { uses?: string }[] };
type Workflow = { concurrency?: unknown; jobs: Record<string, Job> };
const read = <T>(path: string) => load(readFileSync(join(ROOT, path), 'utf8')) as T;
// CIV-7193: and the search files' clean-up, which joins the same queue by hand.
const history = readdirSync(join(ROOT, '.github/workflows')).filter(f => /history|search-files/.test(f)).map(f => ({ f, yml: read<Workflow>(`.github/workflows/${f}`) }));
const writers = history.flatMap(({ f, yml }) => Object.entries(yml.jobs).filter(([, j]) => j.concurrency?.group?.includes('atlas-data-release')).map(([name, job]) => ({ f, yml, name, job })));

describe('a History write checks the data release queue before it joins', () => {
  it('covers every History job that can join the queue', () => {
    expect(writers.map(w => `${w.f}: ${w.name}`).sort()).toEqual([
      'history-notrip-sidecars.yml: write', 'history-rebuild.yml: write', 'history-restore.yml: restore',
      'history-supersede.yml: supersede', 'history-v1-grade-reread.yml: write', 'search-files-cleanup.yml: clean', 'verify-history.yml: verify',
    ]);
    for (const { f, yml } of history) expect(yml.concurrency, `${f}: a workflow-level group would join the queue before the check`).toBeUndefined();
  });

  it.each(writers)('$f: $name needs the check, which is outside the queue and runs for exactly the writes', ({ yml, job }) => {
    expect([job.needs].flat()).toContain('queue');
    const check = yml.jobs.queue;
    expect(check.concurrency).toBeUndefined();
    expect(check.steps!.map(s => s.uses)).toContain(ACTION);
    const group = job.concurrency!.group!;
    const when = /^\$\{\{ \(?(.+?)\)? && 'atlas-data-release'/.exec(group)?.[1];
    expect(check.if).toBe(when ?? job.if);
    // A job that also does dry runs still runs when the check was skipped, and never when it failed.
    if (when) expect(job.if).toBe("${{ !cancelled() && (needs.queue.result == 'success' || needs.queue.result == 'skipped') }}");
  });
});

describe('data-release-queue-free', () => {
  const script = read<{ runs: { steps: { run: string }[] } }>('.github/actions/data-release-queue-free/action.yml').runs.steps[0].run;
  /** Runs the step with a stand-in gh that answers `reply` through the real jq filter, or fails with `error`. */
  const run = (reply: object | null, error = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'queue-'));
    try {
      writeFileSync(join(dir, 'reply.json'), JSON.stringify(reply));
      writeFileSync(join(dir, 'gh'), `#!/bin/bash\nif [ -n "$FAKE_ERROR" ]; then echo "$FAKE_ERROR" >&2; exit 1; fi\n[ "$2" = "repos/me/repo/actions/concurrency_groups/atlas-data-release" ] || exit 9\njq -r "$4" "${dir}/reply.json"\n`);
      chmodSync(join(dir, 'gh'), 0o755);
      const r = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', script], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_REPOSITORY: 'me/repo', FAKE_ERROR: error } });
      return { code: r.status, out: r.stdout };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  // The shape GitHub returned for this queue on 2026-12-16, while a refresh ran.
  const member = (status: string, id = 1) => ({ run_id: id, run_name: 'Feeds: download new feeds', run_html_url: `https://x/runs/${id}`, status });
  const queue = (...members: object[]) => ({ group_name: 'atlas-data-release', total_count: members.length, group_members: members });

  it('lets the write start when the queue is empty or only has a run in progress', () => {
    expect(run(null, 'gh: Not Found (HTTP 404)').code).toBe(0);
    expect(run(queue(member('in_progress'))).code).toBe(0);
  });

  it('stops, names the waiting run and says nothing changed', () => {
    const r = run(queue(member('in_progress', 1), member('pending', 2)));
    expect(r.code).toBe(1);
    expect(r.out).toContain('did not start');
    expect(r.out).toContain('Feeds: download new feeds (https://x/runs/2)');
    expect(r.out).not.toContain('runs/1)');
  });

  it('stops when the queue cannot be read', () => {
    expect(run(null, 'gh: boom (HTTP 500)')).toMatchObject({ code: 1, out: expect.stringContaining('Could not read') });
  });
});
