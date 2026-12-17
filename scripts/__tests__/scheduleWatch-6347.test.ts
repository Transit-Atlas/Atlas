// CIV-6347: on 2026-12-17 GitHub started no scheduled run from 01:07 UTC to past 14:00, and nothing noticed. The
// Cloudflare cron now asks schedule-watch.yml hourly; when the scheduler is quiet for 3 hours it starts the missed
// report jobs once and keeps one issue open for the hourly check-in.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { MISSED_GRACE_MINUTES, MISSED_JOBS, SCHEDULE_ISSUE_TITLE, firstDailyCron, scheduleIssueBody, jobsToStart, schedulerQuiet, todayAt, type Run } from '../ops/schedule-watch';
import { SCHEDULE_WATCH_MINUTE, dispatchScheduleWatch, workflowsFor } from '../../workers/daily-deploy-cron/src/index';

const at = (h: number, m = 0) => Date.UTC(2026, 11, 17, h, m);
const iso = (ms: number) => new Date(ms).toISOString();
const firstAt = new Map(MISSED_JOBS.map(j => [j.workflow, todayAt(at(0), firstDailyCron(readFileSync(`.github/workflows/${j.workflow}`, 'utf8')))]));
const runs = (entries: Record<string, Run[]>) => new Map(Object.entries(entries));
const live = 'live-report-refresh.yml';
const studio = 'studio-live-refresh.yml';

describe('the scheduled-runs watch (CIV-6347)', () => {
  it('calls the scheduler quiet after 3 hours with no scheduled run, as on 2026-12-17', () => {
    expect(schedulerQuiet('2026-12-17T01:07:11Z', at(3, 0))).toBe(false);
    expect(schedulerQuiet('2026-12-17T01:07:11Z', at(4, 8))).toBe(true);
    expect(schedulerQuiet(null, at(4))).toBe(true);
  });

  it("reads each job's first daily schedule from its own workflow file", () => {
    expect(firstDailyCron("on:\n  schedule:\n    - cron: '17 11 * * *'\n    - cron: '17 14 * * *'\n")).toEqual({ hour: 11, minute: 17 });
    expect(new Date(firstAt.get(live)!).getUTCHours()).toBeGreaterThan(0);
    expect(firstAt.get(studio)!).toBeGreaterThan(firstAt.get(live)!);
  });

  it('starts nothing before a job is due, and the Live report first once it is', () => {
    expect(jobsToStart(MISSED_JOBS, firstAt, runs({}), firstAt.get(live)! + (MISSED_GRACE_MINUTES - 1) * 60_000)).toEqual([]);
    expect(jobsToStart(MISSED_JOBS, firstAt, runs({}), firstAt.get(studio)! + 60 * 60_000).map(j => j.workflow)).toEqual([live]);
  });

  it('starts each missed job once: a run since its schedule (ours, or one started by hand) stops a second start', () => {
    const now = firstAt.get(studio)! + 2 * 60 * 60_000;
    const liveRun = { created_at: iso(firstAt.get(live)! + 60 * 60_000), status: 'in_progress' };
    expect(jobsToStart(MISSED_JOBS, firstAt, runs({ [live]: [liveRun] }), now)).toEqual([]);
    expect(jobsToStart(MISSED_JOBS, firstAt, runs({ [live]: [{ ...liveRun, status: 'completed' }] }), now).map(j => j.workflow)).toEqual([studio]);
    expect(jobsToStart(MISSED_JOBS, firstAt, runs({ [live]: [{ ...liveRun, status: 'completed' }], [studio]: [{ created_at: iso(now - 60_000), status: 'queued' }] }), now)).toEqual([]);
  });

  it("does not count yesterday's late run as today's", () => {
    const now = firstAt.get(live)! + 60 * 60_000;
    expect(jobsToStart(MISSED_JOBS, firstAt, runs({ [live]: [{ created_at: '2026-12-17T00:57:44Z', status: 'completed' }] }), now).map(j => j.workflow)).toEqual([live]);
  });

  it('publishes the jobs it starts', () => {
    for (const job of MISSED_JOBS) expect(job.inputs, job.workflow).toEqual({ mode: 'publish' });
  });

  it('says what stopped and what it started in the one issue', () => {
    const body = scheduleIssueBody('2026-12-17T01:07:11Z', [live], 'https://example.test/run');
    expect(body).toMatch(/since 2026-12-17T01:07:11Z/);
    expect(body).toMatch(/Started once as publishes: live-report-refresh\.yml/);
    expect(SCHEDULE_ISSUE_TITLE).toMatch(/scheduled runs/);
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

  it('has no GitHub schedule of its own, defaults a hand run to a dry run, and uses no new secret', () => {
    expect(wf).not.toMatch(/^\s+schedule:/m);
    expect(wf).toMatch(/dry_run:[\s\S]*?default: true/);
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
