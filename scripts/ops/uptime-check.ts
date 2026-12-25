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
 *
 * CIV-7204: an answer that isn't a challenge is read, not only its status code, so a blank page, a pointer naming a release
 * without its files, or a /health that says it isn't ok counts as down.
 *
 * CIV-7228: a shared map link is read as a preview bot reads it: the title, the text, then the picture it names. Both had
 * answered an error on Vercel for weeks with every check green.
 */
import { pathToFileURL } from 'node:url';
import { LIVE_CLOUD_ORIGIN } from '../../shared/liveCloud.ts';
import { MCP_PILOT_ORIGIN } from '../../shared/mcpTesters.ts';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse.ts';
import { BETA_SITE_URL, DEFAULT_R2_PUBLIC_URL, RELEASE_POINTER_KEY, SITE_BETA_WORKER_ORIGIN, SITE_LIVE_WORKER_ORIGIN, SITE_URL } from '../../shared/rules/paths.ts';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest.ts';
import { PREVIEW_BOT } from './site-compare.ts';
import { silentIssueReason, silentReason } from './recorderSilent.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';

/** What a good answer holds: the app's page, the release pointer, a /health reply, or a shared map link's preview. */
export type UptimeKind = 'page' | 'pointer' | 'health' | 'share';
export interface UptimeTarget { name: string; url: string; kind: UptimeKind; }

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
const SHARED_SPOT = '/?lat=43.65&lon=-79.38';
export const UPTIME_TARGETS: readonly UptimeTarget[] = [
  { name: 'Site', url: `${SITE_URL}/`, kind: 'page' },
  { name: 'Site (Cloudflare Worker)', url: `${SITE_LIVE_WORKER_ORIGIN}/`, kind: 'page' },
  { name: 'Beta site', url: `${BETA_SITE_URL}/`, kind: 'page' },
  { name: 'Beta site (Cloudflare Worker)', url: `${SITE_BETA_WORKER_ORIGIN}/`, kind: 'page' },
  { name: 'Shared link preview', url: `${SITE_URL}${SHARED_SPOT}`, kind: 'share' },
  { name: 'Shared link preview (Cloudflare Worker)', url: `${SITE_LIVE_WORKER_ORIGIN}${SHARED_SPOT}`, kind: 'share' },
  { name: 'Data (release pointer)', url: `${DEFAULT_R2_PUBLIC_URL}/${RELEASE_POINTER_KEY}`, kind: 'pointer' },
  { name: 'Hosted MCP', url: `${MCP_PILOT_ORIGIN}/health`, kind: 'health' },
  { name: 'Live read server (atlas-live-read)', url: `${LIVE_CLOUD_ORIGIN}/health`, kind: 'health' },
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

/** Why a page that answered 2xx isn't Atlas's app: the shell is the root element and the built app's script. */
export function pageReason(html: string): string | null {
  if (!html.trim()) return 'blank page';
  return /<div id="root">/.test(html) && /<script type="module"[^>]*\ssrc="\/assets\/[^"]+\.js"/.test(html) ? null : "the page is not Atlas's app";
}

export function healthReason(body: string): string | null {
  try {
    return (JSON.parse(body) as { ok?: unknown } | null)?.ok === true ? null : '/health does not say ok';
  } catch {
    return '/health is not JSON';
  }
}

/** What a preview bot was given: the picture's path, or why the preview is no good. */
export function sharePicture(html: string): { path: string } | { reason: string } {
  const meta = (name: string) => new RegExp(`<meta property="${name}" content="([^"]+)"`).exec(html)?.[1].replaceAll('&amp;', '&');
  for (const [name, what] of [['og:title', 'title'], ['og:description', 'text'], ['og:image', 'picture']]) {
    if (!meta(name!)) return { reason: `the preview has no ${what}` };
  }
  const { pathname, search } = new URL(meta('og:image')!, SITE_URL);
  // Without the function the same address gives the app's page, whose picture is the ready-made one.
  return pathname === '/api/share-image' ? { path: pathname + search } : { reason: "the preview doesn't name the shared spot's own picture" };
}

/** One agency every release serves, to show the release's agency files are there beside its two tile files. */
const SAMPLE_AGENCY = 'ttc';

/** The files the release pointer names, or why the pointer can't be used. */
export function uptimePointerFiles(body: string): { keys: string[] } | { reason: string } {
  let p: Partial<AgencyFilePointer> & { pmtilesKey?: unknown; overviewPmtilesKey?: unknown };
  try {
    p = JSON.parse(body) ?? {};
  } catch {
    return { reason: 'the release pointer is not valid JSON' };
  }
  const { releaseId, agencyPrefix, pmtilesKey, overviewPmtilesKey } = p;
  if (typeof releaseId !== 'string' || typeof agencyPrefix !== 'string' || typeof pmtilesKey !== 'string' || typeof overviewPmtilesKey !== 'string') {
    return { reason: 'the release pointer does not name a release and its files' };
  }
  return { keys: [pmtilesKey, overviewPmtilesKey, agencyFileKey(p as AgencyFilePointer, SAMPLE_AGENCY)] };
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
    'The uptime check (CIV-3834) failed on these, twice, 30 seconds apart:',
    '',
    ...failures.map(f => `- **${f.name}**: ${f.reason}${f.url ? ` (${f.url})` : ''}`),
    '',
    ...(runUrl ? [`Run: ${runUrl}`, ''] : []),
    'This issue closes itself when everything answers again.',
    downMarker(failures.map(f => f.name)),
  ].join('\n');
}

/** One request. `body` is null when the answer is down or is a bot challenge, which there is nothing to read in. */
async function ask(url: string, method: 'GET' | 'HEAD', userAgent = 'Atlas uptime check'): Promise<{ reason: string | null; body: string | null; length: string | null; type: string | null }> {
  const res = await fetch(url, { method, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': userAgent } });
  const reason = downReason(res.status, res.headers.get('x-vercel-mitigated') ?? res.headers.get('cf-mitigated'));
  if (reason || !res.ok) {
    await res.body?.cancel();
    return { reason, body: null, length: null, type: null };
  }
  return { reason: null, body: await res.text(), length: res.headers.get('content-length'), type: res.headers.get('content-type') };
}

/** `reason` is why it is down, or null. `challenged`: up only because a bot challenge answered, so nothing was read. */
export interface UptimeResult { reason: string | null; challenged: boolean; }
const down = (reason: string | null): UptimeResult => ({ reason, challenged: false });

/** The picture is asked at the address under check, not the public one the preview names. */
async function checkShare(url: string): Promise<UptimeResult> {
  const page = await ask(url, 'GET', PREVIEW_BOT);
  if (page.body === null) return { reason: page.reason && `the preview: ${page.reason}`, challenged: page.reason === null };
  const picture = sharePicture(page.body);
  if ('reason' in picture) return down(picture.reason);
  const image = await ask(withInternalFlag(new URL(picture.path, url).toString()), 'GET', PREVIEW_BOT);
  if (image.body === null) return { reason: image.reason && `the picture: ${image.reason}`, challenged: image.reason === null };
  // When it can't draw the spot, the function sends the city's ready-made JPEG instead.
  if (!image.type?.startsWith('image/png')) return down(`the picture isn't the drawn map (${image.type ?? 'no type'})`);
  return down(image.body ? null : 'the picture is empty');
}

export async function check(target: UptimeTarget): Promise<UptimeResult> {
  try {
    if (target.kind === 'share') return await checkShare(target.url);
    const { reason, body } = await ask(target.url, 'GET');
    if (body === null) return { reason, challenged: reason === null };
    if (target.kind === 'page') return down(pageReason(body));
    if (target.kind === 'health') return down(healthReason(body));
    const files = uptimePointerFiles(body);
    if ('reason' in files) return down(files.reason);
    let challenged = false;
    for (const key of files.keys) {
      const file = await ask(withInternalFlag(new URL(`/${key}`, target.url).toString()), 'HEAD');
      const missing = file.reason ?? (file.length === '0' ? 'empty' : null);
      if (missing) return down(`the release's file ${key}: ${missing}`);
      challenged ||= file.body === null;
    }
    return { reason: null, challenged };
  } catch (error) {
    return down(error instanceof Error ? error.message : String(error));
  }
}

/** The log line of one address: every run says which answers were read, so a challenge isn't mistaken for a good page: it never says up. */
export function uptimeLine(name: string, { reason, challenged }: UptimeResult): string {
  if (reason) return `DOWN ${name}: ${reason}`;
  return challenged ? `not read: ${name} (a bot check answered)` : `up   ${name}`;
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
  if (first.some(r => r.reason) || firstRecorder) await new Promise(r => setTimeout(r, RETRY_AFTER_MS));
  for (const [i, target] of UPTIME_TARGETS.entries()) {
    const result = first[i]!.reason ? await check(target) : first[i]!; // Only a check that failed is tried again.
    console.log(uptimeLine(target.name, result));
    if (result.reason) failures.push({ ...target, reason: result.reason });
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
