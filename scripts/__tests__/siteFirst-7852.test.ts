import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// CIV-7852: the site's builds waited 10 minutes for Vercel, and up to 15 more while the Live recorder deployed.
type Step = { name?: string; if?: string; run?: string; env?: Record<string, string> };
type Job = { needs?: string | string[]; if?: string; steps: Step[] };
const jobs = (load(readFileSync(new URL('../../.github/workflows/vercel-daily-deploy.yml', import.meta.url), 'utf8')) as { jobs: Record<string, Job> }).jobs;
const RECORDER = 'Deploy the Live recorder when its files changed';
const named = (job: string, name: string) => jobs[job].steps.find(s => s.name === name);
/** Every job a job waits for, however far back. */
const waitsFor = (job: string): string[] => [jobs[job].needs ?? []].flat().flatMap(n => [n, ...waitsFor(n)]);

describe('the site publishes before the recorder and the wait for Vercel (CIV-7852)', () => {
  it('no site build waits for them, and neither is in the job the builds do wait for', () => {
    for (const job of ['cloudflare-site', 'cloudflare-beta', 'cloudflare-live']) for (const slow of ['live-recorder', 'vercel-wait', 'vercel-answers']) expect(waitsFor(job)).not.toContain(slow);
    expect(named('deploy', RECORDER)).toBeUndefined();
    expect(jobs.deploy.steps.some(s => /\bsleep [1-9]\d\d/.test(s.run ?? ''))).toBe(false);
  });
  it('the recorder still deploys when another part of the deploy failed, from the site\'s commit, and its failure is reported', () => {
    expect(jobs['live-recorder'].if).toBe('${{ !cancelled() }}');
    expect(named('live-recorder', RECORDER)!.run).toBe('npx tsx scripts/live/recorder-daily-deploy.ts $CHECK_ARG');
    // The call to Vercel failed: no site's commit, so the job's checkout is another one.
    expect(named('live-recorder', RECORDER)!.if).toContain("(inputs.check_only || needs.deploy.outputs.sha != '')");
    expect(jobs['deploy-report'].needs).toEqual(['deploy', 'live-recorder', 'vercel-wait']);
    const report = named('deploy-report', 'Report a failed daily deploy')!;
    expect(report.env!.JOB_STATUS).toBe("${{ needs.deploy.result == 'success' && needs.live-recorder.result == 'success' && needs.vercel-wait.result == 'success' && 'success' || 'failure' }}");
    expect(report.run).toContain('select(.name == "deploy" or .name == "live-recorder" or .name == "vercel-wait")');
    expect(named('deploy', 'Report a failed daily deploy')).toBeUndefined();
  });
  it('the run lasts 10 minutes from its start, with no gap between two jobs, whatever else fails', () => {
    expect(jobs['vercel-wait']).toMatchObject({ if: '${{ !inputs.check_only }}', steps: [{ run: 'sleep 600' }] });
    expect(jobs['vercel-wait'].needs).toBeUndefined();
  });

  describe('the run stays open until Vercel has answered for both sites', () => {
    const job = jobs['vercel-answers'];
    type Mark = { context: string; state: string; description: string; created_at: string };
    const mark = (site: string, at: string, description?: string): Mark => ({ context: `Vercel – ${site}`, state: description ? 'success' : 'pending', description: description ?? 'Vercel is deploying your app', created_at: `2026-12-28T${at}Z` });
    /** The step as the workflow has it, with a stand-in `gh` that gives the next list of marks at each look (the last one again after that; null: the read fails). */
    const run = (...looks: (Mark[] | null)[]) => {
      const dir = mkdtempSync(join(tmpdir(), 'vercel-'));
      try {
        looks.forEach((marks, i) => marks && writeFileSync(join(dir, `${i + 1}.json`), JSON.stringify(marks)));
        writeFileSync(join(dir, 'gh'), `#!/bin/bash\ncd "${dir}"; echo x >> looks; n=$(grep -c x looks); [ "$n" -le ${looks.length} ] || n=${looks.length}\n[ -f "$n.json" ] || exit 1\njq -r "$4" "$n.json"\n`, { mode: 0o755 });
        const r = spawnSync('bash', ['-ec', job.steps[0].run!], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', SHA: 'e14c91f2', CALLED: '2026-12-28T16:43:30Z', WAIT_SECONDS: '0' } });
        return { status: r.status, out: r.stdout, looks: readFileSync(join(dir, 'looks'), 'utf8').trim().split('\n').length };
      } finally { rmSync(dir, { recursive: true, force: true }); }
    };
    // December 28, run 52339268534: the push's own two builds were skipped before the call, and beta's answer came 15 minutes after www's.
    const pushed = [mark('atlas', '16:41:20', 'Canceled by Ignored Build Step'), mark('atlas-beta', '16:41:19', 'Canceled by Ignored Build Step')];
    const started = [...pushed, mark('atlas', '16:43:36'), mark('atlas-beta', '16:43:45')];
    const www = [...started, mark('atlas', '16:44:20', 'Deployment has completed')];
    const both = [...www, mark('atlas-beta', '16:58:21', 'Deployment has completed')];

    it('waits for the later one, and never takes a push\'s answer for this run\'s', () => {
      expect(run(pushed, started, www, both)).toEqual({ status: 0, out: 'Vercel – atlas: Deployment has completed\nVercel – atlas-beta: Deployment has completed\n', looks: 4 });
    });
    it('looks again when the marks can\'t be read, and gives up after 20 minutes with a warning, not a failure', () => {
      expect(run(null, both)).toMatchObject({ status: 0, looks: 2 });
      expect(run(www)).toMatchObject({ status: 0, looks: 40, out: expect.stringMatching(/^::warning::.*It answered: Vercel – atlas: Deployment has completed/) });
      expect(run(null)).toMatchObject({ status: 0, looks: 40, out: expect.stringContaining('It answered: nothing') });
    });
    it('starts after the call to Vercel, whatever else in the deploy failed', () => {
      expect(job).toMatchObject({ needs: 'deploy', if: "${{ !cancelled() && !inputs.check_only && needs.deploy.outputs.sha != '' }}" });
      const call = named('deploy', 'Call the atlas Deploy Hook (production, main)')!.run!;
      expect(call.indexOf('called=')).toBeGreaterThan(-1);
      expect(call.indexOf('called=')).toBeLessThan(call.indexOf('curl'));
      expect((jobs.deploy as { outputs?: Record<string, string> }).outputs!.vercel_called).toBe('${{ steps.hook.outputs.called }}');
    });
  });
});
