/**
 * CIV-6347, CIV-6370: the backstop for Atlas's timed jobs. GitHub's scheduler started nothing for 13+ hours on
 * 2026-12-17 and for 17+ hours from 23:06 UTC that night, so every timed workflow now starts from the Cloudflare cron
 * (workers/daily-deploy-cron/src/timedJobs.ts, TIMED_JOBS). This watch runs hourly from both schedulers (the Cloudflare
 * cron at :35 and GitHub's own `schedule:` at :41, .github/workflows/schedule-watch.yml), so either one alone keeps it going:
 * - each timed job with no run since its latest time, MISSED_GRACE_MINUTES after that time, is started once with the
 *   cron's own inputs (a job in AFTER waits until that job has finished a run since its own time, so Studio Live reads
 *   the day's Live report). A job more than CATCH_UP_HOURS late is left for its next time.
 * - one issue in the private issues repo (scripts/ops/oneIssue.ts), read by the manager's hourly check-in, says when the
 *   Cloudflare cron has started nothing for CRON_QUIET_HOURS (no uptime check run, which it starts every 15 minutes) or
 *   when this watch had to start a job. It closes on the next check with neither.
 * - CIV-7965: it covers the cron Worker's own jobs too (OWN_JOBS: the morning deploy, the deploy between mornings, the
 *   Monday refresh, the MCP question bank). A missed job that is switched off in GitHub, or whose start GitHub refuses, is
 *   named in the issue until it runs; it never stops the watch from checking the others.
 *
 *   npx tsx scripts/ops/schedule-watch.ts [--dry-run]   (--dry-run: print what it would start and post; do nothing)
 *
 * Tokens: GITHUB_TOKEN (the run's own: actions read and write on this repo) and ISSUES_TOKEN (the existing issues secret).
 * Neither is printed.
 */
import { CODE_REPO } from '../../shared/codeRepo.ts';
import { OWN_JOBS } from '../../workers/daily-deploy-cron/src/index.ts';
import { TIMED_JOBS, lastDue, type TimedJob } from '../../workers/daily-deploy-cron/src/timedJobs.ts';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';

/** The cron starts the uptime check every 15 minutes; this long with none means the cron has stopped. */
export const CRON_QUIET_HOURS = 2;
export const CRON_HEARTBEAT = 'uptime-check.yml';
/** A job is started only this long after its time, so a run the cron just started has its chance to show up. */
export const MISSED_GRACE_MINUTES = 30;
/** A run this long before a job's time counts for it (a GitHub-scheduled run from before the move started on :00). */
export const EARLY_MINUTES = 60;
/** Any other run counts only from the job's own time, give or take a clock (CIV-7965): the deploy between mornings is asked
 * hourly, and last hour's run must not hide this hour's missed one. */
const CLOCK_MINUTES = 2;
/** A job missed by more than this waits for its next time. */
export const CATCH_UP_HOURS = 72;
export const SCHEDULE_ISSUE_TITLE = 'Timed jobs did not start on time';
const CRON_NAME = 'Cloudflare cron';
/** CIV-6347's issue, from when this watched GitHub's scheduler: closed on the first check. */
const OLD_ISSUE_TITLE = 'GitHub scheduled runs have stopped';

/** Every job the watch covers. */
export const WATCHED_JOBS: readonly TimedJob[] = [...TIMED_JOBS, ...OWN_JOBS];

/** Studio Live reads the day's Live report. */
export const AFTER: Readonly<Record<string, string>> = { 'studio-live-refresh.yml': 'live-report-refresh.yml' };

export interface Run { created_at: string; status: string; event: string }
/** The runs that count as a job's timed run: started by a scheduler or by hand, not by another workflow finishing. */
const counts = (r: Run) => r.event === 'workflow_dispatch' || r.event === 'schedule';

/** Whether the Cloudflare cron has stopped: no heartbeat run in CRON_QUIET_HOURS. */
export function cronQuiet(lastHeartbeat: string | null, now: number): boolean {
  return lastHeartbeat === null || now - Date.parse(lastHeartbeat) >= CRON_QUIET_HOURS * 3_600_000;
}

/** The jobs to start now: past their latest time plus the grace, within the catch-up window, with no run since that time. */
export function jobsToStart(jobs: readonly TimedJob[], runs: ReadonlyMap<string, readonly Run[]>, now: number): TimedJob[] {
  const since = (workflow: string, at: number) => (runs.get(workflow) ?? []).filter(r => counts(r) && Date.parse(r.created_at) >= at - (r.event === 'schedule' ? EARLY_MINUTES : CLOCK_MINUTES) * 60_000);
  return jobs.filter(job => {
    const due = lastDue(job, now);
    if (now < due + MISSED_GRACE_MINUTES * 60_000 || now - due > (job.catchUpHours ?? CATCH_UP_HOURS) * 3_600_000) return false;
    if (since(job.workflow, due).length) return false;
    const after = AFTER[job.workflow] ? jobs.find(j => j.workflow === AFTER[job.workflow]) : undefined;
    return !after || since(after.workflow, lastDue(after, now)).some(r => r.status === 'completed');
  });
}

/** A missed job this check could not start, and why, in plain words. */
export interface NotStarted { workflow: string; why: string }

/** Starts each missed job. One that is switched off or refused is returned with the reason, and the rest still start. */
export async function startMissed(due: readonly TimedJob[], github: typeof actions): Promise<{ started: string[]; notStarted: NotStarted[] }> {
  const started: string[] = [], notStarted: NotStarted[] = [];
  for (const { workflow, inputs } of due) {
    try {
      const { state } = (await (await github(`/actions/workflows/${workflow}`)).json()) as { state: string };
      if (state !== 'active') { notStarted.push({ workflow, why: `switched off in GitHub (${state})` }); continue; }
      await github(`/actions/workflows/${workflow}/dispatches`, { method: 'POST', body: JSON.stringify(inputs ? { ref: 'main', inputs } : { ref: 'main' }) });
      started.push(workflow);
    } catch (error) { notStarted.push({ workflow, why: error instanceof Error ? error.message : String(error) }); }
  }
  return { started, notStarted };
}

/** What the issue's marker records: the cron when it is quiet, the jobs this check started, and those it could not. */
export const watchMarks = (quiet: boolean, started: readonly string[], notStarted: readonly NotStarted[] = []): string[] =>
  [...(quiet ? [CRON_NAME] : []), ...started, ...notStarted.map(n => `${n.workflow} not started`)].sort();

export function scheduleIssueBody(quiet: { lastHeartbeat: string | null } | null, started: readonly string[], runUrl?: string, notStarted: readonly NotStarted[] = []): string {
  return [
    quiet
      ? `The Cloudflare cron (workers/daily-deploy-cron) has started no ${CRON_HEARTBEAT} run since ${quiet.lastHeartbeat ?? 'any run on record'} (UTC), over ${CRON_QUIET_HOURS} hours: it starts every timed job, the daily deploy and this watch. GitHub's own schedule for this watch still runs it.`
      : 'The Cloudflare cron is starting runs.',
    '',
    started.length ? `Started once by this watch, missed at their time: ${started.join(', ')}.` : 'No missed job needed starting on this check.',
    ...(notStarted.length ? ['', 'Missed, and this watch could not start them:', ...notStarted.map(n => `- ${n.workflow}: ${n.why}`)] : []),
    runUrl ? `\nCheck run: ${runUrl}` : '',
    `\n<!-- schedule-watch: ${watchMarks(quiet !== null, started, notStarted).join(',')} -->`,
  ].join('\n');
}

async function actions(path: string, init?: RequestInit): Promise<Response> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  const repo = process.env.GITHUB_REPOSITORY || CODE_REPO;
  const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${init?.method ?? 'GET'} ${path.split('?')[0]}`);
  return response;
}

const runsOf = async (workflow: string, created: string) =>
  ((await (await actions(`/actions/workflows/${workflow}/runs?branch=main&created=>=${created}&per_page=50`)).json()) as { workflow_runs: Run[] }).workflow_runs;

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const now = Date.now();
  const heartbeat = (await (await actions(`/actions/workflows/${CRON_HEARTBEAT}/runs?per_page=1`)).json()) as { workflow_runs: Run[] };
  const lastHeartbeat = heartbeat.workflow_runs[0]?.created_at ?? null;
  const quiet = cronQuiet(lastHeartbeat, now);
  console.log(`Last ${CRON_HEARTBEAT} run started ${lastHeartbeat ?? 'never'}; ${quiet ? `the Cloudflare cron is quiet for ${CRON_QUIET_HOURS}+ hours` : 'the Cloudflare cron is firing'}.`);

  const runs = new Map<string, Run[]>();
  const readable: TimedJob[] = [];
  for (const job of WATCHED_JOBS) {
    // A job whose runs can't be read (a workflow not on main yet) is never started blind.
    try {
      runs.set(job.workflow, await runsOf(job.workflow, new Date(lastDue(job, now) - EARLY_MINUTES * 60_000).toISOString()));
      readable.push(job);
    } catch (error) { console.log(`::warning::${job.workflow}: ${error instanceof Error ? error.message : error}; not checked.`); }
  }
  const due = jobsToStart(readable, runs, now);
  if (dryRun) for (const job of due) console.log(`Would start ${job.workflow}.`);
  const { started, notStarted } = dryRun ? { started: due.map(j => j.workflow), notStarted: [] } : await startMissed(due, actions);
  for (const workflow of dryRun ? [] : started) console.log(`Started ${workflow}.`);
  for (const n of notStarted) console.log(`::warning::${n.workflow} was missed and not started: ${n.why}.`);

  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const marks = watchMarks(quiet, started, notStarted);
  const open = dryRun ? null : await findOpenIssueByTitle(SCHEDULE_ISSUE_TITLE);
  const before = open ? (/<!-- schedule-watch: ([^>]*) -->/.exec(open.body ?? '')?.[1].split(',').filter(Boolean) ?? []) : null;
  const action = oneIssueAction(marks, before);
  const body = scheduleIssueBody(quiet ? { lastHeartbeat } : null, started, runUrl, notStarted);
  const old = dryRun ? null : await findOpenIssueByTitle(OLD_ISSUE_TITLE);
  if (old) await applyIssueAction('close', { title: OLD_ISSUE_TITLE, body: '', open: old, updateNote: '', closeNote: `Timed jobs now start from the Cloudflare cron, with this watch as the backstop (CIV-6370); "${SCHEDULE_ISSUE_TITLE}" takes over.` });
  if (dryRun) { console.log(`Would ${action === 'none' ? 'do nothing to' : action} the issue.${marks.length ? `\n\n${body}` : ''}`); return; }
  await applyIssueAction(action, {
    title: SCHEDULE_ISSUE_TITLE, body, open,
    updateNote: started.length || notStarted.length ? `${[started.length ? `Started once: ${started.join(', ')}.` : '', ...notStarted.map(n => `Not started: ${n.workflow}, ${n.why}.`)].filter(Boolean).join(' ')}${runUrl ? ` Run: ${runUrl}` : ''}` : `Updated.${runUrl ? ` Run: ${runUrl}` : ''}`,
    closeNote: `Every timed job started on time.${runUrl ? ` Run: ${runUrl}` : ''}`,
  });
}

if (ranDirectly(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
