/**
 * CIV-3277: starts the site's daily deploy (.github/workflows/vercel-daily-deploy.yml) on time. GitHub ran that
 * workflow's own 10:05 UTC cron 7-11 hours late (and skipped it on its first day), so the schedule lives here instead:
 * a Cloudflare cron calls the workflow's workflow_dispatch, the same as "Run workflow" by hand.
 *
 * CIV-4015: the uptime check (.github/workflows/uptime-check.yml) starts here too, every 15 minutes. GitHub fired 2 of
 * its ~190 scheduled runs in two days. Both share the one cron (the free plan caps an account at five): it fires every
 * 15 minutes, starts the uptime check each time, and the daily deploy only at 10:05 UTC.
 *
 * Secret (wrangler secret put GITHUB_DISPATCH_TOKEN): a fine-grained token for Transit-Atlas/Atlas with Actions: read and
 * write, nothing else. No HTTP route: only the cron starts a run.
 */

interface Env {
  GITHUB_DISPATCH_TOKEN: string;
}

const REPO = 'Transit-Atlas/Atlas';
const DAILY_DEPLOY = 'vercel-daily-deploy.yml';
const UPTIME_CHECK = 'uptime-check.yml';
/** The daily deploy's start, inside the Vercel ignored-build step's daily window (scripts/vercel-ignore-build.sh). */
export const DAILY_DEPLOY_UTC = { hour: 10, minute: 5 };

const workflowUrl = (workflow: string) => `https://api.github.com/repos/${REPO}/actions/workflows/${workflow}/dispatches`;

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

/** Which workflows a cron firing at this time starts. */
export function workflowsFor(scheduledTime: number): string[] {
  const at = new Date(scheduledTime);
  const daily = at.getUTCHours() === DAILY_DEPLOY_UTC.hour && at.getUTCMinutes() === DAILY_DEPLOY_UTC.minute;
  return daily ? [UPTIME_CHECK, DAILY_DEPLOY] : [UPTIME_CHECK];
}

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const results = await Promise.allSettled(workflowsFor(controller.scheduledTime).map(async workflow => {
      await (workflow === DAILY_DEPLOY ? dispatchDailyDeploy(env) : dispatchUptimeCheck(env));
      console.log(`started ${workflow} on main`);
    }));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed.length) throw new Error(failed.map(f => String(f.reason)).join('; '));
  },
} satisfies ExportedHandler<Env>;
