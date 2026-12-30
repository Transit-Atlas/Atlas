/**
 * CIV-3277: starts the site's daily deploy (.github/workflows/vercel-daily-deploy.yml) on time. GitHub ran that
 * workflow's own 10:05 UTC cron 7-11 hours late (and skipped it on its first day), so the schedule lives here instead:
 * a Cloudflare cron calls the workflow's workflow_dispatch, the same as "Run workflow" by hand.
 *
 * CIV-4015: the uptime check (.github/workflows/uptime-check.yml) starts here too, every 15 minutes. GitHub fired 2 of
 * its ~190 scheduled runs in two days. Both share the one cron (the free plan caps an account at five): it fires every
 * 15 minutes, starts the uptime check each time, and the daily deploy only at 10:05 UTC.
 *
 * CIV-3199: the weekly MCP question bank (.github/workflows/mcp-bank-weekly.yml) starts here too, Mondays at 12:05 UTC.
 *
 * CIV-6237: the Monday feed refresh's starter (.github/workflows/refresh-monday.yml) starts here too, every night at 06:05
 * UTC (1:05 AM Toronto in winter). That workflow starts a refresh only on Mondays and only once a week; the other nights
 * show the chain still works.
 *
 * CIV-5857: the deploy between mornings (.github/workflows/deploy-between-mornings.yml) is asked here every hour from 16:05
 * to 04:05 UTC. That workflow deploys at most every 6 hours, and only when something new passed its checks.
 *
 * CIV-6347: the scheduled-runs watch (.github/workflows/schedule-watch.yml) is asked here every hour at :35. GitHub started
 * no `schedule:` run for 13+ hours on 2026-12-17; the watch starts the missed report jobs once and opens an issue.
 *
 * CIV-6370: every other timed workflow starts here too, at its time (src/timedJobs.ts): GitHub's scheduler stalled again
 * for 17+ hours from 23:06 UTC on 2026-12-17.
 *
 * CIV-7965: a deploy between mornings (or a check) GitHub fails to answer is tried again within the minute; one it refuses (the workflow is switched off, the
 * token is bad) is not. The watch above starts, or reports, any job here that still has no run half an hour after its time.
 *
 * Secret (wrangler secret put GITHUB_DISPATCH_TOKEN): a fine-grained token for Transit-Atlas/Atlas with Actions: read and
 * write, nothing else. No HTTP route: only the cron starts a run.
 */

import { CODE_REPO } from '../../../shared/codeRepo';
import { timedJobsAt, type TimedJob } from './timedJobs';

interface Env {
  GITHUB_DISPATCH_TOKEN: string;
}

const DAILY_DEPLOY = 'vercel-daily-deploy.yml';
const UPTIME_CHECK = 'uptime-check.yml';
/** CIV-3199: the weekly AI question bank, Mondays after that morning's deploy. */
const MCP_BANK_WEEKLY = 'mcp-bank-weekly.yml';
export const MCP_BANK_UTC = { weekday: 1, hour: 12, minute: 5 };
/** CIV-6237: decides itself whether this week's refresh is due. Just after GitHub's own Monday 06:00 UTC backup timer. */
const REFRESH_MONDAY = 'refresh-monday.yml';
export const REFRESH_MONDAY_UTC = { hour: 6, minute: 5 };
/** CIV-5857: decides itself whether something new can go live; asked hourly when a deploy can fit 6 hours from the morning's. */
const DEPLOY_BETWEEN = 'deploy-between-mornings.yml';
const DEPLOY_GAP_HOURS = 6;
/** The daily deploy's start, inside the Vercel ignored-build step's daily window (scripts/vercel-ignore-build.sh). */
export const DAILY_DEPLOY_UTC = { hour: 10, minute: 5 };
/** CIV-6347: checks GitHub's own scheduled runs still start; hourly, off the :05 starts above. */
const SCHEDULE_WATCH = 'schedule-watch.yml';
export const SCHEDULE_WATCH_MINUTE = 35;

const workflowUrl = (workflow: string) => `https://api.github.com/repos/${CODE_REPO}/actions/workflows/${workflow}`;

function headers(env: Env): HeadersInit {
  return {
    Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'atlas-daily-deploy-cron',
  };
}

/** Waits before the second and third tries of a start GitHub failed to answer (CIV-7965). */
export const RETRY_WAITS_MS = [10_000, 30_000] as const;
/** The only jobs tried again here: a second run of one does no harm. The rest, the Monday refresh and the morning deploy
 * among them, get one try, because GitHub could have started the run and lost the answer; the watch starts a missed one. */
const TRY_AGAIN: ReadonlySet<string> = new Set([DEPLOY_BETWEEN, UPTIME_CHECK, SCHEDULE_WATCH]);
type Wait = (ms: number) => Promise<void>;
const sleep: Wait = ms => new Promise(done => { setTimeout(done, ms); });

/** Whether a run started by hand or from here since `since` exists; null when GitHub doesn't say. */
async function startedSince(env: Env, workflow: string, since: number, fetcher: typeof fetch): Promise<boolean | null> {
  try {
    const created = encodeURIComponent(`>=${new Date(since).toISOString()}`);
    const response = await fetcher(`${workflowUrl(workflow)}/runs?event=workflow_dispatch&per_page=1&created=${created}`, { headers: headers(env) });
    return response.ok ? ((await response.json()) as { total_count: number }).total_count > 0 : null;
  } catch { return null; }
}

/**
 * Starts a workflow on main. For the TRY_AGAIN jobs, a failure on GitHub's side (no answer, 5xx, a rate limit) is tried
 * again, after checking the failed try started nothing. Throws on any other answer but 204, and when the last try fails, so the cron run shows as
 * failed in Cloudflare; the watch (scripts/ops/schedule-watch.ts) then starts the job or reports it.
 */
async function dispatch(env: Env, workflow: string, inputs: Record<string, string> | undefined, fetcher: typeof fetch, wait: Wait = sleep): Promise<void> {
  if (!env.GITHUB_DISPATCH_TOKEN) throw new Error('GITHUB_DISPATCH_TOKEN is not set');
  const began = Date.now() - 5_000; // GitHub's clock may be a little behind
  let problem = '';
  for (let tries = 0; tries <= (TRY_AGAIN.has(workflow) ? RETRY_WAITS_MS.length : 0); tries++) {
    if (tries > 0) {
      await wait(RETRY_WAITS_MS[tries - 1]);
      const started = await startedSince(env, workflow, began, fetcher);
      if (started) return;
      if (started === null) continue; // GitHub is still not answering: a blind second start could run the job twice
    }
    let response: Response;
    try {
      response = await fetcher(`${workflowUrl(workflow)}/dispatches`, {
        method: 'POST',
        headers: { ...headers(env), 'Content-Type': 'application/json' },
        body: JSON.stringify(inputs ? { ref: 'main', inputs } : { ref: 'main' }),
      });
    } catch (error) {
      problem = `GitHub did not answer for ${workflow}: ${String(error)}`;
      continue;
    }
    if (response.status === 204) return;
    const text = (await response.text()).slice(0, 300);
    problem = `GitHub answered ${response.status} for ${workflow}: ${text}`;
    if (response.status < 500 && response.status !== 429 && !/rate limit/i.test(text)) break;
  }
  throw new Error(problem);
}

export const dispatchDailyDeploy = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, DAILY_DEPLOY, undefined, fetcher);

/** A real check (dry_run false): a dispatched run defaults to a dry run, which posts nothing. */
export const dispatchUptimeCheck = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, UPTIME_CHECK, { dry_run: 'false' }, fetcher);

/** For real (dry_run false): a dispatched run defaults to a dry run, which starts nothing. */
export const dispatchRefreshMonday = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, REFRESH_MONDAY, { dry_run: 'false' }, fetcher);

/** For real (dry_run false): a dispatched run defaults to a dry run, which deploys nothing. */
export const dispatchDeployBetween = (env: Env, fetcher: typeof fetch = fetch, wait?: Wait) => dispatch(env, DEPLOY_BETWEEN, { dry_run: 'false' }, fetcher, wait);

/** For real (dry_run false): a dispatched run defaults to a dry run, which starts and posts nothing. */
export const dispatchScheduleWatch = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, SCHEDULE_WATCH, { dry_run: 'false' }, fetcher);

const REAL = { dry_run: 'false' };
const everyHour = Array.from({ length: 24 }, (_, h) => h);

/**
 * The jobs with their times in this file, beside TIMED_JOBS. The watch covers these too (CIV-7965): the deploy between
 * mornings missed five starts in a row on 2026-12-28 and nothing said so, and a missed morning deploy or Monday refresh
 * would have gone the same way.
 */
export const OWN_JOBS: readonly TimedJob[] = [
  {
    workflow: DEPLOY_BETWEEN, inputs: REAL, minute: DAILY_DEPLOY_UTC.minute,
    hours: everyHour.filter(h => { const since = (h - DAILY_DEPLOY_UTC.hour + 24) % 24; return since >= DEPLOY_GAP_HOURS && since <= 24 - DEPLOY_GAP_HOURS; }),
  },
  { workflow: REFRESH_MONDAY, inputs: REAL, minute: REFRESH_MONDAY_UTC.minute, hours: [REFRESH_MONDAY_UTC.hour] },
  // Not started late in the day: from 16:05 UTC the deploy between mornings takes over.
  { workflow: DAILY_DEPLOY, minute: DAILY_DEPLOY_UTC.minute, hours: [DAILY_DEPLOY_UTC.hour], catchUpHours: 5 },
  { workflow: MCP_BANK_WEEKLY, minute: MCP_BANK_UTC.minute, hours: [MCP_BANK_UTC.hour], weekday: MCP_BANK_UTC.weekday },
];

/** What a cron firing at this time starts: the uptime check every time, the watch hourly, and the jobs due. */
function startsAt(scheduledTime: number): Pick<TimedJob, 'workflow' | 'inputs'>[] {
  const watch = new Date(scheduledTime).getUTCMinutes() === SCHEDULE_WATCH_MINUTE;
  return [{ workflow: UPTIME_CHECK, inputs: REAL }, ...(watch ? [{ workflow: SCHEDULE_WATCH, inputs: REAL }] : []), ...timedJobsAt(scheduledTime, OWN_JOBS), ...timedJobsAt(scheduledTime)];
}

/** Which workflows a cron firing at this time starts. */
export const workflowsFor = (scheduledTime: number): string[] => startsAt(scheduledTime).map(j => j.workflow);

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const results = await Promise.allSettled(startsAt(controller.scheduledTime).map(async ({ workflow, inputs }) => {
      await dispatch(env, workflow, inputs, fetch);
      console.log(`started ${workflow} on main`);
    }));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed.length) throw new Error(failed.map(f => String(f.reason)).join('; '));
  },
} satisfies ExportedHandler<Env>;
