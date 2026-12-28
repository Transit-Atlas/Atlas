import { readFileSync } from 'node:fs';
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
    for (const job of ['cloudflare-site', 'cloudflare-beta', 'cloudflare-live']) for (const slow of ['live-recorder', 'vercel-wait']) expect(waitsFor(job)).not.toContain(slow);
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
});
