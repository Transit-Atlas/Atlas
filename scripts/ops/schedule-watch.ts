/**
 * CIV-6347: an outside check on GitHub's scheduled runs. On 2026-12-17 no `schedule:` run started in the repo from
 * 01:07 UTC to past 14:00, though every workflow was active and GitHub posted no incident, and nothing noticed. The
 * Cloudflare Worker workers/daily-deploy-cron (whose own runs still started) dispatches this hourly through
 * .github/workflows/schedule-watch.yml.
 *
 * When no scheduled run has started for SCHEDULE_QUIET_HOURS:
 * - each report job in MISSED_JOBS whose first daily schedule (read from its own workflow file) has passed, with no run of
 *   it since then, is started once as a publish (a job with `after` waits until that job has finished a run since its
 *   own first schedule, so Studio Live reads the day's Live report);
 * - one issue in the private issues repo says so (scripts/ops/oneIssue.ts), which the manager's hourly check-in reads
 *   with the open issues. It closes when scheduled runs start again.
 *
 *   npx tsx scripts/ops/schedule-watch.ts [--dry-run]   (--dry-run: print what it would start and post; do nothing)
 *
 * Tokens: GITHUB_TOKEN (the run's own: actions read and write on this repo) and ISSUES_TOKEN (the existing issues secret).
 * Neither is printed.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CODE_REPO } from '../../shared/codeRepo.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';

export const SCHEDULE_QUIET_HOURS = 3;
/** A missed job is started only this long after its first daily schedule, so a late-but-coming run gets its chance. */
export const MISSED_GRACE_MINUTES = 30;
export const SCHEDULE_ISSUE_TITLE = 'GitHub scheduled runs have stopped';
const QUIET_NAME = 'GitHub scheduled runs';

export interface MissedJob { workflow: string; inputs: Record<string, string>; after?: string }
/** The daily report jobs a quiet scheduler leaves stale (the check-in's Live refreshes, #1743). */
export const MISSED_JOBS: readonly MissedJob[] = [
  { workflow: 'live-report-refresh.yml', inputs: { mode: 'publish' } },
  { workflow: 'studio-live-refresh.yml', inputs: { mode: 'publish' }, after: 'live-report-refresh.yml' },
];

export interface Run { created_at: string; status: string }

/** The first `cron:` line of a workflow file, as UTC hour and minute; it must be a daily `M H * * *` line. */
export function firstDailyCron(yaml: string): { hour: number; minute: number } {
  const m = yaml.match(/^\s*-\s*cron:\s*['"](\d{1,2}) (\d{1,2}) \* \* \*['"]/m);
  if (!m) throw new Error('no daily cron line');
  return { minute: Number(m[1]), hour: Number(m[2]) };
}

/** Today's (UTC) time of a daily schedule, in ms. */
export function todayAt(now: number, at: { hour: number; minute: number }): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), at.hour, at.minute);
}

/** Whether the scheduler has been quiet too long: no scheduled run started in SCHEDULE_QUIET_HOURS (or none on record). */
export function schedulerQuiet(lastScheduled: string | null, now: number): boolean {
  return lastScheduled === null || now - Date.parse(lastScheduled) >= SCHEDULE_QUIET_HOURS * 3_600_000;
}

/**
 * The jobs to start now: past their first daily schedule plus the grace, with no run of their own since that schedule,
 * and (with `after`) only once that job has finished a run since its own first schedule.
 */
export function jobsToStart(jobs: readonly MissedJob[], firstAt: ReadonlyMap<string, number>, runs: ReadonlyMap<string, readonly Run[]>, now: number): MissedJob[] {
  const since = (workflow: string) => (runs.get(workflow) ?? []).filter(r => Date.parse(r.created_at) >= firstAt.get(workflow)!);
  return jobs.filter(job => {
    if (now < firstAt.get(job.workflow)! + MISSED_GRACE_MINUTES * 60_000) return false;
    if (since(job.workflow).length) return false;
    return !job.after || since(job.after).some(r => r.status === 'completed');
  });
}

export function scheduleIssueBody(lastScheduled: string | null, started: readonly string[], runUrl?: string): string {
  return [
    `No scheduled (\`schedule:\`) run has started in ${CODE_REPO} since ${lastScheduled ?? 'any run on record'} (UTC), over ${SCHEDULE_QUIET_HOURS} hours. GitHub's own crons are not firing; the Cloudflare cron's dispatched runs still do.`,
    '',
    started.length ? `Started once as publishes: ${started.join(', ')}.` : 'No missed report job needed starting on this check.',
    'Other scheduled jobs (daily checks, backups) wait for GitHub; this issue closes when its scheduled runs start again.',
    runUrl ? `\nCheck run: ${runUrl}` : '',
    `\n<!-- schedule-watch: ${QUIET_NAME} -->`,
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

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const now = Date.now();
  const latest = (await (await actions('/actions/runs?event=schedule&per_page=1')).json()) as { workflow_runs: Run[] };
  const lastScheduled = latest.workflow_runs[0]?.created_at ?? null;
  const quiet = schedulerQuiet(lastScheduled, now);
  console.log(`Last scheduled run started ${lastScheduled ?? 'never'}; ${quiet ? `quiet for ${SCHEDULE_QUIET_HOURS}+ hours` : 'the scheduler is firing'}.`);

  let started: string[] = [];
  if (quiet) {
    const firstAt = new Map(MISSED_JOBS.map(j => [j.workflow, todayAt(now, firstDailyCron(readFileSync(`.github/workflows/${j.workflow}`, 'utf8')))]));
    const runs = new Map<string, Run[]>();
    for (const workflow of new Set(MISSED_JOBS.flatMap(j => [j.workflow, ...(j.after ? [j.after] : [])]))) {
      const created = new Date(firstAt.get(workflow) ?? now).toISOString();
      runs.set(workflow, ((await (await actions(`/actions/workflows/${workflow}/runs?branch=main&created=>=${created}&per_page=20`)).json()) as { workflow_runs: Run[] }).workflow_runs);
    }
    const due = jobsToStart(MISSED_JOBS, firstAt, runs, now);
    for (const job of due) {
      if (!dryRun) await actions(`/actions/workflows/${job.workflow}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main', inputs: job.inputs }) });
      console.log(`${dryRun ? 'Would start' : 'Started'} ${job.workflow} (${Object.entries(job.inputs).map(([k, v]) => `${k}=${v}`).join(', ')}).`);
    }
    started = due.map(j => j.workflow);
  }

  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const open = dryRun ? null : await findOpenIssueByTitle(SCHEDULE_ISSUE_TITLE);
  const action = oneIssueAction(quiet ? [QUIET_NAME] : [], open ? [QUIET_NAME] : null);
  const body = scheduleIssueBody(lastScheduled, started, runUrl);
  if (dryRun) { console.log(`Would ${action === 'none' ? 'do nothing to' : action} the issue.${quiet ? `\n\n${body}` : ''}`); return; }
  // An open issue gets a comment each time a missed job is started, so the check-in sees it.
  if (action === 'none' && open && started.length) {
    await applyIssueAction('update', { title: SCHEDULE_ISSUE_TITLE, body, open, updateNote: `Started once: ${started.join(', ')}.${runUrl ? ` Run: ${runUrl}` : ''}`, closeNote: '' });
    return;
  }
  await applyIssueAction(action, { title: SCHEDULE_ISSUE_TITLE, body, open, updateNote: '', closeNote: `Scheduled runs start again (latest ${lastScheduled}).${runUrl ? ` Run: ${runUrl}` : ''}` });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
