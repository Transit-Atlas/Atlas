// CIV-6347, CIV-6370: GitHub's scheduler started nothing for 13+ hours on 2026-12-17 and 17+ hours that night. Timed
// jobs now start from the Cloudflare cron (workers/daily-deploy-cron/src/timedJobs.ts); this watch, started hourly by both
// schedulers, starts any job still without a run 30 minutes after its time and keeps one issue for the hourly check-in.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRON_QUIET_HOURS, MISSED_GRACE_MINUTES, SCHEDULE_ISSUE_TITLE, WATCHED_JOBS, cronQuiet, failedIssueBody, failedJobs, failedMarks, jobsToStart, scheduleIssueBody, startMissed, watchMarks, type Run } from '../ops/schedule-watch';
import worker, { SCHEDULE_WATCH_MINUTE, dispatchDeployBetween, dispatchScheduleWatch, workflowsFor } from '../../workers/daily-deploy-cron/src/index';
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

describe('a missed start reports itself (CIV-7965)', () => {
  const morning = 'vercel-daily-deploy.yml', between = 'deploy-between-mornings.yml', refresh = 'refresh-monday.yml';
  const missed = (now: number, seen: Record<string, Run[]> = {}) => jobsToStart(WATCHED_JOBS.filter(j => [morning, between, refresh].includes(j.workflow)), runs(seen), now).map(j => j.workflow);
  const answer = (status: number, body: unknown = '') => status === 204 ? new Response(null, { status }) : new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

  it('covers every job the cron starts, except the uptime check (its heartbeat) and the watch itself', () => {
    const covered = new Set(WATCHED_JOBS.map(j => j.workflow));
    const all = new Set(Array.from({ length: 31 * 96 }, (_, i) => workflowsFor(Date.UTC(2026, 11, 1, 0, 5 + i * 15))).flat());
    expect([...all].filter(w => !covered.has(w)).sort()).toEqual(['schedule-watch.yml', 'uptime-check.yml']);
  });

  it('starts the morning deploy missed at 10:05, but not once the deploys between mornings take over', () => {
    const others = { [between]: [run(at(4, 5))], [refresh]: [run(at(6, 5))] };
    expect(missed(at(10, 34), others)).toEqual([]);
    expect(missed(at(10, 35), others)).toEqual([morning]);
    expect(missed(at(10, 35), { ...others, [morning]: [run(at(10, 6), 'in_progress')] })).toEqual([]);
    expect(missed(at(15, 35), others)).toEqual([]);
  });

  it("sees December 28's missed hour within the half hour, and the Monday refresh's start", () => {
    const seen = { [between]: [run(Date.UTC(2026, 11, 28, 23, 5))], [morning]: [run(Date.UTC(2026, 11, 28, 10, 5))], [refresh]: [run(Date.UTC(2026, 11, 28, 6, 5))] };
    expect(missed(Date.UTC(2026, 11, 28, 23, 35), seen)).toEqual([]);
    expect(missed(Date.UTC(2026, 11, 29, 0, 35), seen)).toEqual([between]);
    expect(missed(Date.UTC(2027, 0, 4, 6, 35), { [between]: [run(Date.UTC(2027, 0, 4, 4, 5))], [morning]: [run(Date.UTC(2027, 0, 3, 10, 5))] })).toEqual([refresh]);
  });

  it('names a job that is switched off or refused, and still starts the others', async () => {
    const job = (workflow: string) => WATCHED_JOBS.find(j => j.workflow === workflow)!;
    const posted: string[] = [];
    const github = async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        if (path.includes(refresh)) throw new Error('GitHub answered 500 for POST');
        posted.push(path);
        return answer(204);
      }
      return answer(200, { state: path.includes(between) ? 'disabled_manually' : 'active' });
    };
    const result = await startMissed([job(between), job(refresh), job(morning)], github);
    expect(posted).toEqual([`/actions/workflows/${morning}/dispatches`]);
    expect(result.started).toEqual([morning]);
    expect(result.notStarted.map(n => n.workflow)).toEqual([between, refresh]);
    const body = scheduleIssueBody(null, result.started, undefined, result.notStarted);
    expect(body).toContain(`${between}: switched off in GitHub`);
    expect(body).toContain(`${refresh}: GitHub answered 500`);
    expect(watchMarks(false, [], result.notStarted)).toHaveLength(2);
  });

  describe('the cron tries a failed start again', () => {
    const start = async (...answers: (Response | Error)[]) => {
      const calls: string[] = [], waits: number[] = [];
      const fetcher = (async (url: string, init?: RequestInit) => {
        calls.push(init?.method ?? 'GET');
        const next = answers.shift();
        if (!next) throw new Error(`no answer planned for ${url}`);
        if (next instanceof Error) throw next;
        return next;
      }) as unknown as typeof fetch;
      const error = await dispatchDeployBetween({ GITHUB_DISPATCH_TOKEN: 't' }, fetcher, async ms => { waits.push(ms); }).then(() => null, (e: Error) => e.message);
      return { calls, waits, error };
    };
    const none = () => answer(200, { total_count: 0 });

    it('after a 5xx, no answer or a rate limit, once GitHub says nothing started', async () => {
      expect(await start(answer(502), none(), answer(204))).toEqual({ calls: ['POST', 'GET', 'POST'], waits: [10_000], error: null });
      expect(await start(new Error('network'), none(), answer(403, 'secondary rate limit'), none(), answer(204))).toMatchObject({ waits: [10_000, 30_000], error: null });
    });

    it('never a second time when the failed try started a run, or when GitHub cannot say', async () => {
      expect(await start(answer(502), answer(200, { total_count: 1 }))).toMatchObject({ calls: ['POST', 'GET'], error: null });
      expect(await start(answer(502), answer(503), new Error('network'))).toMatchObject({ calls: ['POST', 'GET', 'GET'], error: expect.stringContaining('502') });
    });

    it('not when GitHub refuses (switched off, bad token), and fails the cron run after the last try', async () => {
      expect(await start(answer(422, "Cannot trigger a 'workflow_dispatch' on a disabled workflow"))).toMatchObject({ calls: ['POST'], error: expect.stringContaining('disabled') });
      expect(await start(answer(401, 'Bad credentials'))).toMatchObject({ calls: ['POST'], error: expect.stringContaining('401') });
      expect(await start(answer(500), none(), answer(500), none(), answer(500))).toMatchObject({ calls: ['POST', 'GET', 'POST', 'GET', 'POST'], error: expect.stringContaining('500') });
    });
  });

  // The one way a retry could do harm: the failed answer hid a start that worked. A pretend GitHub starts the run, then
  // answers 502, drops the call, or leaves the run out of its list; the real cron handler, then the watch half an hour later, must leave it at one run.
  describe('a start whose answer was lost is never repeated', () => {
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
    const monday = (h: number) => Date.UTC(2027, 0, 4, h, 5);
    const cases = [[refresh, monday(6)], [morning, monday(10)], [between, monday(17)]] as const;
    const fire = async (workflow: string, due: number, lose: 'answer' | 'call' | 'both the answer and the list' | 'answer, and the list is late') => {
      vi.useFakeTimers({ now: due });
      const begun: Run[] = [];
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (!url.includes(`/${workflow}/`)) return answer(204);
        if (init?.method === 'POST') {
          begun.push(run(Date.now(), 'in_progress'));
          if (lose === 'call') throw new Error('network');
          return answer(502);
        }
        const since = Date.parse(new URL(url).searchParams.get('created')!.slice(2));
        return lose === 'both the answer and the list' ? answer(503) : answer(200, { total_count: lose === 'answer, and the list is late' ? 0 : begun.filter(r => Date.parse(r.created_at) >= since).length });
      });
      const done = Promise.resolve(worker.scheduled({ scheduledTime: due } as ScheduledController, { GITHUB_DISPATCH_TOKEN: 't' })).then(() => 'ok', () => 'failed');
      await vi.advanceTimersByTimeAsync(60_000);
      return { begun, cron: await done };
    };

    const watched = (workflow: string, seen: Run[], due: number) => jobsToStart(WATCHED_JOBS.filter(j => j.workflow === workflow), runs({ [workflow]: seen }), due + 30 * 60_000);

    it.each(cases)('%s: one run whichever way the answer is lost, and the watch leaves it at one', async (workflow, due) => {
      for (const lose of ['answer', 'call', 'both the answer and the list'] as const) {
        const { begun, cron } = await fire(workflow, due, lose);
        const seenItRun = workflow === between && lose !== 'both the answer and the list';
        expect([lose, begun.length, cron]).toEqual([lose, 1, seenItRun ? 'ok' : 'failed']);
        expect(watched(workflow, begun, due)).toEqual([]);
      }
      expect(watched(workflow, [], due)).toHaveLength(1);
    });

    // Only a job tried once is safe from a list that lags: the Worker must not ask GitHub's list and try again.
    it('one run of every other job when the list is late too; only the deploy between mornings may repeat', async () => {
      for (const { workflow, hours, minute, weekday } of WATCHED_JOBS.filter(j => j.workflow !== between && j.monthDay === undefined)) {
        const { begun } = await fire(workflow, Date.UTC(2027, 0, 4 + ((weekday ?? 1) + 6) % 7, hours[0], minute), 'answer, and the list is late');
        expect([workflow, begun.length]).toEqual([workflow, 1]);
      }
    });
  });
});

describe('a timed job that ends in failure (CIV-8280)', () => {
  const bank = 'mcp-bank-weekly.yml';
  const done = (day: number, conclusion: string, event = 'workflow_dispatch'): Run => ({ ...run(at(12, 6, day), 'completed', event), conclusion, html_url: `https://github.com/x/Atlas/actions/runs/${day}` });
  const failing = (...list: Run[]) => failedJobs(runs({ [bank]: list })).map(f => f.url.split('/').pop());

  it('names the December 21 bank run, and nothing once a later run passes', () => {
    expect(failing(done(21, 'failure'), done(14, 'success'))).toEqual(['21']);
    expect(failing(done(28, 'success'), done(21, 'failure'))).toEqual([]);
    expect(failing(done(14, 'success'), done(21, 'timed_out'))).toEqual(['21']);
    expect(failing()).toEqual([]);
  });

  it('looks past a cancelled or skipped run, and one another workflow started', () => {
    expect(failing(done(28, 'cancelled'), done(27, 'skipped'), done(21, 'failure'))).toEqual(['21']);
    expect(failing(done(28, 'success', 'workflow_run'), done(21, 'failure'))).toEqual(['21']);
  });

  it("a second failure is news, and a job that can't be read keeps its mark, so the issue never closes on a guess", () => {
    const first = failedJobs(runs({ [bank]: [done(21, 'failure')] })), second = failedJobs(runs({ [bank]: [done(28, 'failure')] }));
    const before = failedMarks(first, [], null);
    expect(before).toHaveLength(1);
    expect(failedMarks(second, [], before)).not.toEqual(before);
    expect(failedMarks([], [bank], before)).toEqual(before);
    expect(failedMarks([], [], before)).toEqual([]);
    expect(failedIssueBody([], before)).toContain(`${bank}: failed when last read`);
  });

  it("links the run, which is how the hourly check-in knows the issue, and the marker reads back", () => {
    const failed = failedJobs(runs({ [bank]: [done(21, 'failure')] })), marks = failedMarks(failed, [], null);
    const body = failedIssueBody(failed, marks);
    expect(body).toContain('/Atlas/actions/runs/21');
    expect(/<!-- timed-jobs-failed: ([^>]*) -->/.exec(body)?.[1].split(',')).toEqual(marks);
  });
});
