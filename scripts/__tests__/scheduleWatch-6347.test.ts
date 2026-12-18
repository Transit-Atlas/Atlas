// CIV-6347, CIV-6370: GitHub's scheduler started nothing for 13+ hours on 2026-12-17 and 17+ hours that night. Timed
// jobs now start from the Cloudflare cron (workers/daily-deploy-cron/src/timedJobs.ts); this watch, started hourly by both
// schedulers, starts any job still without a run 30 minutes after its time and keeps one issue for the hourly check-in.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CRON_QUIET_HOURS, MISSED_GRACE_MINUTES, SCHEDULE_ISSUE_TITLE, cronQuiet, jobsToStart, scheduleIssueBody, watchMarks, type Run } from '../ops/schedule-watch';
import { SCHEDULE_WATCH_MINUTE, dispatchScheduleWatch, workflowsFor } from '../../workers/daily-deploy-cron/src/index';
import { TIMED_JOBS, lastDue } from '../../workers/daily-deploy-cron/src/timedJobs';

const at = (h: number, m = 0, day = 17) => Date.UTC(2026, 11, day, h, m);
const iso = (ms: number) => new Date(ms).toISOString();
const runs = (entries: Record<string, Run[]>) => new Map(Object.entries(entries));
const live = 'live-report-refresh.yml';
const studio = 'studio-live-refresh.yml';
const daily = TIMED_JOBS.filter(j => j.workflow === live || j.workflow === studio);
const run = (ms: number, status = 'completed', event = 'workflow_dispatch'): Run => ({ created_at: iso(ms), status, event });

describe('the timed-jobs watch (CIV-6347, CIV-6370)', () => {
  it('calls the Cloudflare cron quiet after 2 hours with no uptime check run', () => {
    expect(CRON_QUIET_HOURS).toBe(2);
    expect(cronQuiet(iso(at(12)), at(13, 30))).toBe(false);
    expect(cronQuiet(iso(at(12)), at(14, 1))).toBe(true);
    expect(cronQuiet(null, at(4))).toBe(true);
  });

  it("starts nothing before a job's time plus the grace, and the Live report first once it is", () => {
    expect(jobsToStart(daily, runs({}), at(11, 20 + MISSED_GRACE_MINUTES - 1))).toEqual([]);
    expect(jobsToStart(daily, runs({}), at(12, 35)).map(j => j.workflow)).toEqual([live]);
  });

  it('starts each missed job once: a run since its time (the cron\'s, ours, or one by hand) stops a second start', () => {
    const now = at(13, 35);
    expect(jobsToStart(daily, runs({ [live]: [run(at(12, 35), 'in_progress')] }), now)).toEqual([]);
    expect(jobsToStart(daily, runs({ [live]: [run(at(12, 35))] }), now).map(j => j.workflow)).toEqual([studio]);
    expect(jobsToStart(daily, runs({ [live]: [run(at(12, 35))], [studio]: [run(at(13, 30), 'queued')] }), now)).toEqual([]);
    // A GitHub-scheduled run from before the move, started on :17, counts for the cron's :20.
    expect(jobsToStart(daily, runs({ [live]: [run(at(11, 17), 'completed', 'schedule')], [studio]: [run(at(11, 47), 'completed', 'schedule')] }), at(12, 35))).toEqual([]);
  });

  it("counts only a run since the job's latest time, never yesterday's or one another workflow started", () => {
    expect(jobsToStart(daily, runs({ [live]: [run(at(19, 20, 16))] }), at(12, 35)).map(j => j.workflow)).toEqual([live]);
    expect(jobsToStart(daily, runs({ [live]: [run(at(11, 25), 'completed', 'workflow_run')] }), at(12, 35)).map(j => j.workflow)).toEqual([live]);
  });

  it('a weekly job missed on Monday is started once later in the week, and one missed by more than 3 days waits', () => {
    const weekly = TIMED_JOBS.filter(j => j.workflow === 'change-record-weekly.yml');
    expect(lastDue(weekly[0], at(9, 0, 16))).toBe(Date.UTC(2026, 11, 14, 12, 5));
    expect(jobsToStart(weekly, runs({}), at(9, 0, 16)).map(j => j.workflow)).toEqual(['change-record-weekly.yml']);
    expect(jobsToStart(weekly, runs({}), at(13, 0, 17))).toEqual([]);
  });

  it('says what it saw and what it started in the one issue', () => {
    const body = scheduleIssueBody({ lastHeartbeat: '2026-12-17T01:07:11Z' }, [live], 'https://example.test/run');
    expect(body).toMatch(/since 2026-12-17T01:07:11Z/);
    expect(body).toMatch(/missed at their time: live-report-refresh\.yml/);
    expect(body).toContain(`<!-- schedule-watch: ${watchMarks(true, [live]).join(',')} -->`);
    expect(watchMarks(false, [])).toEqual([]);
    expect(SCHEDULE_ISSUE_TITLE).toMatch(/Timed jobs/);
  });
});

describe('the Cloudflare cron asks the watch hourly (CIV-6347)', () => {
  const wf = readFileSync('.github/workflows/schedule-watch.yml', 'utf8');
  const wrangler = readFileSync('workers/daily-deploy-cron/wrangler.jsonc', 'utf8');

  it('starts schedule-watch.yml at :35 every hour, on a minute the cron fires', () => {
    const minutes = wrangler.match(/"crons":\s*\["([^ "]+)/)![1].split(',').map(Number);
    expect(minutes).toContain(SCHEDULE_WATCH_MINUTE);
    for (const h of [0, 7, 14, 23]) expect(workflowsFor(at(h, SCHEDULE_WATCH_MINUTE))).toContain('schedule-watch.yml');
    expect(workflowsFor(at(14, 20))).not.toContain('schedule-watch.yml');
  });

  it('dispatches it for real, on main, with no secret in the request body', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
    await dispatchScheduleWatch({ GITHUB_DISPATCH_TOKEN: 'tok-secret' }, fetcher as unknown as typeof fetch);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/actions\/workflows\/schedule-watch\.yml\/dispatches$/);
    expect(JSON.parse(init.body as string)).toEqual({ ref: 'main', inputs: { dry_run: 'false' } });
    expect(init.body).not.toMatch(/tok-secret/);
  });

  it("also runs on GitHub's own hourly schedule (either scheduler alone keeps it going), defaults a hand run to a dry run, and uses no new secret", () => {
    expect([...wf.matchAll(/^\s+- cron: '([^']+)'/gm)].map(m => m[1])).toEqual(['41 * * * *']);
    expect(wf).toMatch(/dry_run:[\s\S]*?default: true/);
    expect(wf).toContain("DRY_RUN: ${{ github.event_name == 'workflow_dispatch' && inputs.dry_run }}");
    expect([...wf.matchAll(/secrets\.(\w+)/g)].map(m => m[1]).sort()).toEqual(['ATLAS_INTERNAL_ISSUES_TOKEN', 'GITHUB_TOKEN']);
  });
});

describe('the cron Worker deploys itself when main changes it (CIV-6347, one-week bar)', () => {
  const deploy = readFileSync('.github/workflows/cron-worker-deploy.yml', 'utf8');
  const daily = readFileSync('.github/workflows/vercel-daily-deploy.yml', 'utf8');

  it('deploys on a push to main that touches the Worker or the repo name it imports, with its own wrangler config', () => {
    expect(deploy).toMatch(/push:\s*\n\s*branches: \[main\]\s*\n\s*paths:\s*\n\s*- 'workers\/daily-deploy-cron\/\*\*'\s*\n\s*- 'shared\/codeRepo\.ts'/);
    expect(deploy).toMatch(/wrangler@[\d.]+ deploy -c workers\/daily-deploy-cron\/wrangler\.jsonc/);
    expect(readFileSync('workers/daily-deploy-cron/src/index.ts', 'utf8').match(/from '(\.\.\/)+shared\/(\w+)'/g)).toEqual(["from '../../../shared/codeRepo'"]);
  });

  it('uses only the existing Cloudflare secrets, through the same token check as the daily deploy', () => {
    expect([...deploy.matchAll(/secrets\.(\w+)/g)].map(m => m[1]).sort()).toEqual(['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']);
    for (const wf of [deploy, daily]) expect(wf).toMatch(/uses: \.\/\.github\/actions\/cloudflare-token/);
    expect(deploy.match(/wrangler@([\d.]+)/)![1]).toBe(daily.match(/wrangler@([\d.]+)/)![1]);
  });
});
