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
 * Secret (wrangler secret put GITHUB_DISPATCH_TOKEN): a fine-grained token for Transit-Atlas/Atlas with Actions: read and
 * write, nothing else. No HTTP route: only the cron starts a run.
 */

import { CODE_REPO } from '../../../shared/codeRepo';
import { timedJobsAt } from './timedJobs';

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

const workflowUrl = (workflow: string) => `https://api.github.com/repos/${CODE_REPO}/actions/workflows/${workflow}/dispatches`;

function headers(env: Env): HeadersInit {
  return {
    Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'atlas-daily-deploy-cron',
  };
}

/** Starts a workflow on main. Throws on any answer but GitHub's 204, so the cron run shows as failed in Cloudflare. */
async function dispatch(env: Env, workflow: string, inputs: Record<string, string> | undefined, fetcher: typeof fetch): Promise<void> {
  if (!env.GITHUB_DISPATCH_TOKEN) throw new Error('GITHUB_DISPATCH_TOKEN is not set');
  const response = await fetcher(workflowUrl(workflow), {
    method: 'POST',
    headers: { ...headers(env), 'Content-Type': 'application/json' },
    body: JSON.stringify(inputs ? { ref: 'main', inputs } : { ref: 'main' }),
  });
  if (response.status !== 204) throw new Error(`GitHub answered ${response.status} for ${workflow}: ${(await response.text()).slice(0, 300)}`);
}

export const dispatchDailyDeploy = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, DAILY_DEPLOY, undefined, fetcher);

/** A real check (dry_run false): a dispatched run defaults to a dry run, which posts nothing. */
export const dispatchUptimeCheck = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, UPTIME_CHECK, { dry_run: 'false' }, fetcher);

/** For real (dry_run false): a dispatched run defaults to a dry run, which starts nothing. */
export const dispatchRefreshMonday = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, REFRESH_MONDAY, { dry_run: 'false' }, fetcher);

/** For real (dry_run false): a dispatched run defaults to a dry run, which deploys nothing. */
export const dispatchDeployBetween = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, DEPLOY_BETWEEN, { dry_run: 'false' }, fetcher);

/** For real (dry_run false): a dispatched run defaults to a dry run, which starts and posts nothing. */
export const dispatchScheduleWatch = (env: Env, fetcher: typeof fetch = fetch) => dispatch(env, SCHEDULE_WATCH, { dry_run: 'false' }, fetcher);

/** Which workflows a cron firing at this time starts. */
export function workflowsFor(scheduledTime: number): string[] {
  const at = new Date(scheduledTime);
  const daily = at.getUTCHours() === DAILY_DEPLOY_UTC.hour && at.getUTCMinutes() === DAILY_DEPLOY_UTC.minute;
  const bank = at.getUTCDay() === MCP_BANK_UTC.weekday && at.getUTCHours() === MCP_BANK_UTC.hour && at.getUTCMinutes() === MCP_BANK_UTC.minute;
  const refresh = at.getUTCHours() === REFRESH_MONDAY_UTC.hour && at.getUTCMinutes() === REFRESH_MONDAY_UTC.minute;
  const sinceMorning = (at.getUTCHours() - DAILY_DEPLOY_UTC.hour + 24) % 24;
  const between = at.getUTCMinutes() === DAILY_DEPLOY_UTC.minute && sinceMorning >= DEPLOY_GAP_HOURS && sinceMorning <= 24 - DEPLOY_GAP_HOURS;
  const watch = at.getUTCMinutes() === SCHEDULE_WATCH_MINUTE;
  return [UPTIME_CHECK, ...(watch ? [SCHEDULE_WATCH] : []), ...(between ? [DEPLOY_BETWEEN] : []), ...(refresh ? [REFRESH_MONDAY] : []), ...(daily ? [DAILY_DEPLOY] : []), ...(bank ? [MCP_BANK_WEEKLY] : []), ...timedJobsAt(scheduledTime).map(j => j.workflow)];
}

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const timed = new Map(timedJobsAt(controller.scheduledTime).map(j => [j.workflow, j]));
    const results = await Promise.allSettled(workflowsFor(controller.scheduledTime).map(async workflow => {
      const job = timed.get(workflow);
      await (job ? dispatch(env, workflow, job.inputs, fetch) : workflow === DAILY_DEPLOY ? dispatchDailyDeploy(env) : workflow === DEPLOY_BETWEEN ? dispatchDeployBetween(env) : workflow === REFRESH_MONDAY ? dispatchRefreshMonday(env) : workflow === MCP_BANK_WEEKLY ? dispatch(env, MCP_BANK_WEEKLY, undefined, fetch) : workflow === SCHEDULE_WATCH ? dispatchScheduleWatch(env) : dispatchUptimeCheck(env));
      console.log(`started ${workflow} on main`);
    }));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed.length) throw new Error(failed.map(f => String(f.reason)).join('; '));
  },
} satisfies ExportedHandler<Env>;
