// CIV-6370: every timed workflow starts from the Cloudflare cron (workers/daily-deploy-cron/src/timedJobs.ts), never from
// a GitHub `schedule:` line, after GitHub's scheduler stalled for 13+ and 17+ hours on 2026-12-17 and 18.
import { readFileSync, readdirSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import worker, { workflowsFor } from '../../workers/daily-deploy-cron/src/index';
import { CRON_MINUTES, TIMED_JOBS, lastDue, timedJobsAt } from '../../workers/daily-deploy-cron/src/timedJobs';

type Workflow = { on: { schedule?: unknown; workflow_dispatch?: { inputs?: Record<string, { type?: string; options?: string[] }> } | null } };
const workflows = readdirSync('.github/workflows').filter(f => f.endsWith('.yml'));
const wf = (f: string) => load(readFileSync(`.github/workflows/${f}`, 'utf8')) as Workflow;

describe('timed jobs start from the Cloudflare cron (CIV-6370)', () => {
  it('no workflow keeps a GitHub schedule but the self-deciding Monday refresh starter and the backstop watch', () => {
    expect(workflows.filter(f => wf(f).on.schedule).sort()).toEqual(['refresh-monday.yml', 'schedule-watch.yml']);
  });

  it('each timed job is a workflow that can be dispatched with exactly the inputs the cron sends, on a minute the cron fires', () => {
    const crons = readFileSync('workers/daily-deploy-cron/wrangler.jsonc', 'utf8').match(/"crons":\s*\["([^ "]+)/)![1].split(',').map(Number);
    expect([...CRON_MINUTES]).toEqual(crons);
    expect(new Set(TIMED_JOBS.map(j => j.workflow)).size).toBe(TIMED_JOBS.length);
    for (const job of TIMED_JOBS) {
      expect(workflows, job.workflow).toContain(job.workflow);
      expect(CRON_MINUTES, job.workflow).toContain(job.minute);
      const declared = wf(job.workflow).on.workflow_dispatch?.inputs ?? {};
      expect(wf(job.workflow).on, job.workflow).toHaveProperty('workflow_dispatch');
      for (const [name, value] of Object.entries(job.inputs ?? {})) {
        expect(declared, `${job.workflow} ${name}`).toHaveProperty(name);
        if (declared[name].options) expect(declared[name].options, `${job.workflow} ${name}`).toContain(value);
      }
    }
  });

  it('starts each job at its time once a day, week or month, and the cron passes its inputs', async () => {
    const mon = (h: number, m: number) => Date.UTC(2026, 11, 14, h, m);
    expect(timedJobsAt(mon(11, 20)).map(j => j.workflow)).toEqual(['live-report-refresh.yml', 'health-check.yml']);
    expect(timedJobsAt(mon(11, 5)).map(j => j.workflow)).toEqual(['agency-gaps-weekly.yml', 'r2-inventory-weekly.yml']);
    expect(timedJobsAt(Date.UTC(2026, 11, 15, 11, 5))).toEqual([]);
    expect(timedJobsAt(Date.UTC(2026, 11, 15, 3, 35)).map(j => j.workflow)).toEqual(['site-traffic-check.yml']);
    expect(timedJobsAt(Date.UTC(2026, 11, 1, 14, 5)).map(j => j.workflow)).toContain('agency-link-check.yml');
    expect(timedJobsAt(Date.UTC(2026, 11, 2, 14, 5)).map(j => j.workflow)).not.toContain('agency-link-check.yml');
    // Every job falls on exactly its own times across a month of the cron's minutes.
    const seen = new Map<string, number>();
    for (let t = Date.UTC(2026, 11, 1); t < Date.UTC(2027, 0, 1); t += 15 * 60_000) {
      for (const j of timedJobsAt(t + 5 * 60_000)) seen.set(j.workflow, (seen.get(j.workflow) ?? 0) + 1);
    }
    expect(seen.get('health-check.yml')).toBe(31);
    expect(seen.get('live-report-refresh.yml')).toBe(93);
    expect(seen.get('change-record-weekly.yml')).toBe(4);
    expect(seen.get('weekly-rebuild-test.yml')).toBe(5);
    expect(seen.get('agency-link-check.yml')).toBe(1);
    expect(lastDue(TIMED_JOBS.find(j => j.workflow === 'agency-link-check.yml')!, Date.UTC(2026, 11, 18))).toBe(Date.UTC(2026, 11, 1, 14, 5));

    expect(workflowsFor(mon(11, 50))).toContain('studio-live-refresh.yml');
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);
    try {
      await worker.scheduled({ scheduledTime: mon(11, 50) } as ScheduledController, { GITHUB_DISPATCH_TOKEN: 'tok-secret' });
    } finally { vi.unstubAllGlobals(); }
    const calls = fetcher.mock.calls as unknown as [string, RequestInit][];
    const studio = calls.find(([url]) => url.includes('/studio-live-refresh.yml/'))!;
    expect(JSON.parse(studio[1].body as string)).toEqual({ ref: 'main', inputs: { mode: 'publish', scheduled: 'true' } });
    expect(calls.map(([, init]) => init.body as string).join('')).not.toContain('tok-secret');
  });
});
