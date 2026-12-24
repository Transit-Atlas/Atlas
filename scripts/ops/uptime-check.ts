/**
 * CIV-3834: the uptime check (.github/workflows/uptime-check.yml, every 15 minutes). One read-only GET each to the site,
 * the public data bucket, the hosted MCP and atlas-live-read. When one fails twice running (30 s apart), it opens one
 * GitHub issue, or updates the open one when what's down changes, and closes it when everything answers again.
 *
 *   npx tsx scripts/ops/uptime-check.ts [--dry-run]   (--dry-run: print the checks and what it would post; post nothing)
 *
 * The site sits behind Vercel's bot checkpoint, which answers a script with a challenge (429, x-vercel-mitigated:
 * challenge) rather than the page. That answer still shows the domain and Vercel's edge are up, so it counts as up;
 * a broken deployment behind the checkpoint can't be seen from here.
 */
import { pathToFileURL } from 'node:url';
import { LIVE_CLOUD_ORIGIN } from '../../shared/liveCloud.ts';
import { MCP_PILOT_ORIGIN } from '../../shared/mcpTesters.ts';
import { BETA_SITE_URL, DEFAULT_R2_PUBLIC_URL, RELEASE_POINTER_KEY, SITE_BETA_WORKER_ORIGIN, SITE_LIVE_WORKER_ORIGIN, SITE_URL } from '../../shared/rules/paths.ts';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest.ts';
import { silentIssueReason, silentReason } from './recorderSilent.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';

export interface UptimeTarget { name: string; url: string; }

/**
 * Every request carries Atlas's own-visit marker (?atlas_internal=1, the app's existing flag), so no analytics counts
 * the check (Ryan, 2026-12-02: "it needs to have the flag to not add that visits to analytics").
 */
export function withInternalFlag(url: string): string {
  const u = new URL(url);
  u.searchParams.set(INTERNAL_TEST_PARAM, '1');
  return u.toString();
}

/**
 * CIV-6012: each site is asked at its own address and at its Cloudflare Worker's workers.dev address. The public address
 * proves the name and the edge answer, but a bot challenge there counts as up without reaching the Worker; the zone's bot
 * protection doesn't cover workers.dev, so the second address shows the Worker itself runs and can read its files.
 */
export const UPTIME_TARGETS: readonly UptimeTarget[] = [
  { name: 'Site', url: `${SITE_URL}/` },
  { name: 'Site (Cloudflare Worker)', url: `${SITE_LIVE_WORKER_ORIGIN}/` },
  { name: 'Beta site', url: `${BETA_SITE_URL}/` },
  { name: 'Beta site (Cloudflare Worker)', url: `${SITE_BETA_WORKER_ORIGIN}/` },
  { name: 'Data (release pointer)', url: `${DEFAULT_R2_PUBLIC_URL}/${RELEASE_POINTER_KEY}` },
  { name: 'Hosted MCP', url: `${MCP_PILOT_ORIGIN}/health` },
  { name: 'Live read server (atlas-live-read)', url: `${LIVE_CLOUD_ORIGIN}/health` },
].map(t => ({ ...t, url: withInternalFlag(t.url) }));

/** CIV-5463: the recorder feeds' own check; its issue line carries a count only (#1811), so one stable name stands for all feeds. */
export const RECORDER_CHECK_NAME = 'Live recorder feeds';
export const RECORDER_LISTING_FAILED = 'could not list the recorder\'s snapshots to check the feeds';
export type UptimeFailure = { name: string; url?: string; reason: string };

export const UPTIME_ISSUE_TITLE = 'Uptime check: part of Atlas is not answering';
const FETCH_TIMEOUT_MS = 20_000;
const RETRY_AFTER_MS = 30_000;

/**
 * Why a response counts as down, or null when it is up. A bot challenge counts as up: the edge answered. That covers
 * Vercel's checkpoint on the site (429, x-vercel-mitigated: challenge) and Cloudflare's Bot Fight Mode on the data
 * bucket (403, cf-mitigated: challenge), which challenges every GitHub runner (#2170) and can't be skipped by a rule on
 * the free plan. A 403 without the challenge header is still down.
 */
export function downReason(status: number, mitigated: string | null): string | null {
  if (status >= 200 && status < 300) return null;
  if ((status === 429 || status === 403) && mitigated === 'challenge') return null;
  return `HTTP ${status}`;
}

/** The marker kept in the issue body: which checks were down when it was last updated. */
export function downMarker(names: readonly string[]): string {
  return `<!-- uptime-down: ${[...names].sort().join(' | ')} -->`;
}

export function markerNames(body: string | null | undefined): string[] {
  const m = /<!-- uptime-down: (.*?) -->/.exec(body ?? '');
  return m ? m[1].split(' | ').filter(Boolean) : [];
}

export function issueBody(failures: readonly UptimeFailure[], runUrl?: string): string {
  return [
    'The uptime check (CIV-3834) could not reach these, twice, 30 seconds apart:',
    '',
    ...failures.map(f => `- **${f.name}**: ${f.reason}${f.url ? ` (${f.url})` : ''}`),
    '',
    ...(runUrl ? [`Run: ${runUrl}`, ''] : []),
    'This issue closes itself when everything answers again.',
    downMarker(failures.map(f => f.name)),
  ].join('\n');
}

async function check(target: UptimeTarget): Promise<string | null> {
  try {
    const res = await fetch(target.url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': 'Atlas uptime check' } });
    await res.body?.cancel();
    return downReason(res.status, res.headers.get('x-vercel-mitigated') ?? res.headers.get('cf-mitigated'));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * The recorder check: null when no feed is silent, else the log line (a count only, #1811) and the issue reason (each feed
 * and when it last recorded, CIV-6238; the issue is in the private repo), or that the listing failed.
 */
async function checkRecorder(): Promise<{ log: string; issue: string } | null> {
  try {
    const { silentRecorderFeeds } = await import('./recorderSilentR2.ts');
    const silent = await silentRecorderFeeds();
    return silent.length > 0 ? { log: silentReason(silent.length), issue: silentIssueReason(silent) } : null;
  } catch {
    return { log: RECORDER_LISTING_FAILED, issue: RECORDER_LISTING_FAILED };
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const [first, firstRecorder] = await Promise.all([Promise.all(UPTIME_TARGETS.map(check)), checkRecorder()]);
  const failures: UptimeFailure[] = [];
  if (first.some(Boolean) || firstRecorder) await new Promise(r => setTimeout(r, RETRY_AFTER_MS));
  for (const [i, target] of UPTIME_TARGETS.entries()) {
    const reason = first[i] ? await check(target) : null; // Only a check that failed is tried again.
    console.log(`${reason ? 'DOWN' : 'up  '} ${target.name}${reason ? `: ${reason}` : ''}`);
    if (reason) failures.push({ ...target, reason });
  }

  const recorder = firstRecorder ? await checkRecorder() : null; // The same two-in-a-row rule: only a failed check is tried again.
  console.log(`${recorder ? 'DOWN' : 'up  '} ${RECORDER_CHECK_NAME}${recorder ? `: ${recorder.log}` : ''}`);
  if (recorder) failures.push({ name: RECORDER_CHECK_NAME, reason: recorder.issue });

  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const open = dryRun ? null : await findOpenIssueByTitle(UPTIME_ISSUE_TITLE);
  const action = oneIssueAction(failures.map(f => f.name), open ? markerNames(open.body) : null);
  const body = issueBody(failures, runUrl);
  // The dry run prints the body with the recorder's count-only line: the log is public (#1811), the issue is not.
  const logBody = issueBody(failures.map(f => (f.name === RECORDER_CHECK_NAME && recorder ? { ...f, reason: recorder.log } : f)), runUrl);
  if (dryRun) { console.log(`Would ${action === 'none' ? 'do nothing' : `${action} the issue`}.${failures.length ? `\n\n${logBody}` : ''}`); return; }

  const run = runUrl ? ` Run: ${runUrl}` : '';
  await applyIssueAction(action, { title: UPTIME_ISSUE_TITLE, body, open, updateNote: `Now down: ${failures.map(f => f.name).sort().join(', ')}.${run}`, closeNote: `Everything answers again.${run}` });
  // The run itself stays green: the issue is the alarm, so a red run every 15 minutes doesn't bury it.
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
