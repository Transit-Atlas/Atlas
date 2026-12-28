/**
 * CIV-3834: the uptime check (.github/workflows/uptime-check.yml, every 15 minutes). One read-only GET each to the site,
 * the public data bucket, the hosted MCP and atlas-live-read. When one fails twice running (30 s apart), it opens one
 * GitHub issue, or updates the open one when what's down changes, and closes it when everything answers again.
 *
 *   npx tsx scripts/ops/uptime-check.ts [--dry-run]   (--dry-run: print the checks and what it would post; post nothing)
 *
 * The site sits behind Vercel's bot checkpoint, which answers a script with a challenge (429, x-vercel-mitigated:
 * challenge) rather than the page. That answer still shows the domain and Vercel's edge are up, so it isn't down;
 * a broken deployment behind the checkpoint can't be seen from here.
 *
 * CIV-7252: Cloudflare's bot check answers before the site does, so on its own it shows nothing about the site. There an address is
 * up only when three things hold: its own challenge came over a valid certificate, the Worker's workers.dev address gives the
 * real page, and Cloudflare's own list, saved by the daily deploy, says the address leads to that Worker (workerRoutes.ts).
 * The answer's header picks the rule.
 *
 * CIV-7204: an answer that isn't a challenge is read, not only its status code, so a blank page, a pointer naming a release
 * without its files, or a /health that says it isn't ok counts as down.
 *
 * CIV-7228: a shared map link is read as a preview bot reads it: the title, the text, then the picture it names. Both had
 * answered an error on Vercel for weeks with every check green.
 *
 * CIV-7195: a page is up only when its main script loads too. The page's tag alone stays in a page that shows blank.
 *
 * CIV-7195: www's DNS record is checked too, since no bot check stands in front of it (siteDns.ts, which also lists what
 * it can't see).
 *
 * CIV-7421: the bare address (no www) must send visitors to the same page on www, which only an answer read without
 * following it shows. Where a bot check hides that answer, the address's DNS record and the saved list are what is left, and
 * the log says the redirect wasn't read.
 *
 * CIV-7680: Cloudflare's bot check answers GitHub's machines at the data's public address too, so there the release pointer is
 * read from the bucket through the site's Worker, and the three files it names are asked for there: four storage reads a run.
 */
import '../../shared/count-reads.mjs';
import { LIVE_CLOUD_ORIGIN } from '../../shared/liveCloud.ts';
import { MCP_PILOT_ORIGIN } from '../../shared/mcpTesters.ts';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse.ts';
import { APEX_SITE_URL, BETA_SITE_URL, DEFAULT_R2_PUBLIC_URL, MCP_WORKERS_DEV_ORIGIN, RELEASE_POINTER_KEY, SITE_BETA_WORKER_ORIGIN, SITE_LIVE_WORKER_ORIGIN, SITE_TEST_DATA_PATH, SITE_URL } from '../../shared/rules/paths.ts';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest.ts';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { PREVIEW_BOT } from './site-compare.ts';
import { silentIssueReason, silentReason } from './recorderSilent.ts';
import { SITE_DNS_CHECKS, siteDnsCheck, type SiteDnsResult } from './siteDns.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';
import { savedWorkerRoutes, type WorkerRoutes } from './workerRoutes.ts';

/** What a good answer holds: the app's page, the release pointer, a /health reply, a shared map link's preview, or a redirect to the same page on www. */
export type UptimeKind = 'page' | 'pointer' | 'health' | 'share' | 'redirect';
export interface UptimeTarget {
  name: string; url: string; kind: UptimeKind;
  /** The workers.dev address of the Worker this address leads to, read when Cloudflare's bot check hides the page. */
  workerOrigin?: string;
  /** The same file through the site's Worker, which reads the bucket itself, asked when Cloudflare's bot check hides the address. */
  bucketUrl?: string;
}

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
 * CIV-6012: each site is asked at its own address and at its Cloudflare Worker's workers.dev address, which the zone's bot
 * protection doesn't cover.
 */
const SHARED_SPOT = '/?lat=43.65&lon=-79.38';
export const UPTIME_TARGETS: readonly UptimeTarget[] = [
  { name: 'Site', url: `${SITE_URL}/`, kind: 'page', workerOrigin: SITE_LIVE_WORKER_ORIGIN },
  { name: 'Site (Cloudflare Worker)', url: `${SITE_LIVE_WORKER_ORIGIN}/`, kind: 'page' },
  { name: 'Beta site', url: `${BETA_SITE_URL}/`, kind: 'page', workerOrigin: SITE_BETA_WORKER_ORIGIN },
  { name: 'Beta site (Cloudflare Worker)', url: `${SITE_BETA_WORKER_ORIGIN}/`, kind: 'page' },
  { name: 'Bare address', url: `${APEX_SITE_URL}/about`, kind: 'redirect', workerOrigin: SITE_LIVE_WORKER_ORIGIN },
  { name: 'Shared link preview', url: `${SITE_URL}${SHARED_SPOT}`, kind: 'share', workerOrigin: SITE_LIVE_WORKER_ORIGIN },
  { name: 'Shared link preview (Cloudflare Worker)', url: `${SITE_LIVE_WORKER_ORIGIN}${SHARED_SPOT}`, kind: 'share' },
  { name: 'Data (release pointer)', url: `${DEFAULT_R2_PUBLIC_URL}/${RELEASE_POINTER_KEY}`, kind: 'pointer', bucketUrl: withInternalFlag(`${SITE_LIVE_WORKER_ORIGIN}${SITE_TEST_DATA_PATH}/${RELEASE_POINTER_KEY}`) },
  { name: 'Hosted MCP', url: `${MCP_PILOT_ORIGIN}/health`, kind: 'health', workerOrigin: MCP_WORKERS_DEV_ORIGIN },
  { name: 'Live read server (atlas-live-read)', url: `${LIVE_CLOUD_ORIGIN}/health`, kind: 'health' },
].map(t => ({ ...t, url: withInternalFlag(t.url) }));

/** CIV-5463: the recorder feeds' own check; its issue line carries a count only (#1811), so in the log one name stands for all feeds. */
export const RECORDER_CHECK_NAME = 'Live recorder feeds';
export const RECORDER_LISTING_FAILED = 'could not list the recorder\'s snapshots to check the feeds';
/** `parts`: what is down inside one check, for the issue's marker, so a second one going down is news too (CIV-7397). */
export type UptimeFailure = { name: string; url?: string; reason: string; parts?: readonly string[] };
/** The names the issue's marker keeps: each part of a check that has them, else the check. */
export const downNames = (failures: readonly UptimeFailure[]): string[] => failures.flatMap(f => (f.parts?.length ? f.parts.map(part => `${f.name}: ${part}`) : [f.name]));

export const UPTIME_ISSUE_TITLE = 'Uptime check: part of Atlas is not answering';
const FETCH_TIMEOUT_MS = 20_000;
const RETRY_AFTER_MS = 30_000;

export type BotCheck = 'vercel' | 'cloudflare';

/**
 * What an answer is before its body is read: `reason` when it is down, `botCheck` when a bot check answered in the site's
 * place, neither when it can be read. Vercel's is a 429 or 403 with its own header, Cloudflare's a 403 with Cloudflare's.
 */
export function readAnswer(status: number, headers: Headers): { reason: string | null; botCheck?: BotCheck } {
  if (status >= 200 && status < 300) return { reason: null };
  if ((status === 429 || status === 403) && headers.get('x-vercel-mitigated') === 'challenge') return { reason: null, botCheck: 'vercel' };
  if (status === 403 && headers.get('cf-mitigated') === 'challenge' && headers.get('server') === 'cloudflare') return { reason: null, botCheck: 'cloudflare' };
  return { reason: `HTTP ${status}` };
}

const MAIN_SCRIPT = /<script type="module"[^>]*\ssrc="(\/assets\/[^"]+\.js)"/;

/** Why a page that answered 2xx isn't Atlas's app: the shell is the root element and the built app's script. */
export function pageReason(html: string): string | null {
  if (!html.trim()) return 'blank page';
  return /<div id="root">/.test(html) && MAIN_SCRIPT.test(html) ? null : "the page is not Atlas's app";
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
    downMarker(downNames(failures)),
  ].join('\n');
}

type Answer = { status: number; reason: string | null; botCheck?: BotCheck; body: string | null; length: string | null; type: string | null };

/** One request. `body` is null when the answer is down or is a bot check, which there is nothing to read in. */
async function ask(url: string, method: 'GET' | 'HEAD', userAgent = 'Atlas uptime check'): Promise<Answer> {
  const res = await fetch(url, { method, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': userAgent } });
  const { reason, botCheck } = readAnswer(res.status, res.headers);
  if (reason || botCheck) {
    await res.body?.cancel();
    return { status: res.status, reason, botCheck, body: null, length: null, type: null };
  }
  return { status: res.status, reason: null, body: await res.text(), length: res.headers.get('content-length'), type: res.headers.get('content-type') };
}

/**
 * `reason` is why it is down, or null. `botCheck`: one answered, so the address itself wasn't read. `shown`: Cloudflare's
 * answered, and the Worker's own address and the saved list show the site is up. `ofScript`: the page was read, and the bot
 * check answered for its script. `ofRedirect`: `shown`, but where the address sends visitors wasn't read.
 * `ofBucket`: the pointer and its files were read from the bucket, not at their public address.
 */
export interface UptimeResult { reason: string | null; botCheck?: BotCheck; shown?: true; ofScript?: true; ofRedirect?: true; ofBucket?: true; }

/** The picture is asked at the address under check, not the public one the preview names. */
async function checkShare(url: string): Promise<UptimeResult> {
  const page = await ask(url, 'GET', PREVIEW_BOT);
  if (page.body === null) return page.reason ? { reason: `the preview: ${page.reason}` } : { reason: null, botCheck: page.botCheck };
  const picture = sharePicture(page.body);
  if ('reason' in picture) return picture;
  const image = await ask(withInternalFlag(new URL(picture.path, url).toString()), 'GET', PREVIEW_BOT);
  if (image.body === null) return image.reason ? { reason: `the picture: ${image.reason}` } : { reason: null, botCheck: image.botCheck };
  // When it can't draw the spot, the function sends the city's ready-made JPEG instead.
  if (!image.type?.startsWith('image/png')) return { reason: `the picture isn't the drawn map (${image.type ?? 'no type'})` };
  return { reason: image.body ? null : 'the picture is empty' };
}

/** The page's main script, asked at the address under check: a missing file can answer with an HTML page. */
async function checkScript(url: string, html: string): Promise<UptimeResult> {
  const script = await ask(withInternalFlag(new URL(MAIN_SCRIPT.exec(html)![1]!, url).toString()), 'GET');
  if (script.botCheck) return { reason: null, botCheck: script.botCheck, ofScript: true };
  const reason = script.reason ?? (script.status !== 200 ? `HTTP ${script.status}`
    : !script.type?.includes('javascript') ? `not JavaScript (${script.type ?? 'no type'})`
    : script.body ? null : 'empty');
  return { reason: reason && `the page's main script: ${reason}` };
}

/** Up only on a permanent redirect to the same path and query on www; following it would show www's page and hide a wrong one. */
async function checkRedirect(url: string): Promise<UptimeResult> {
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': 'Atlas uptime check' } });
  await res.body?.cancel();
  const { pathname, search } = new URL(url);
  const wanted = `${SITE_URL}${pathname}${search}`;
  if (res.status >= 300 && res.status < 400) {
    const to = res.headers.get('location');
    const found = to && URL.canParse(to, url) ? new URL(to, url).toString() : 'no address';
    if (found !== wanted) return { reason: `it sends visitors to ${found}, not ${wanted}` };
    return { reason: res.status === 301 || res.status === 308 ? null : `it sends visitors to www with HTTP ${res.status}, not a permanent redirect` };
  }
  const { reason, botCheck } = readAnswer(res.status, res.headers);
  return botCheck ? { reason: null, botCheck } : { reason: reason ?? "it answers with a page of its own instead of sending visitors to www" };
}

/** The pointer names a release and its files, and each file is there, asked where the pointer was read. */
async function checkPointer(url: string, body: string): Promise<UptimeResult> {
  const files = uptimePointerFiles(body);
  if ('reason' in files) return files;
  let hidden: BotCheck | undefined;
  for (const key of files.keys) {
    const file = await ask(url.replace(RELEASE_POINTER_KEY, key), 'HEAD');
    const missing = file.reason ?? (file.length === '0' ? 'empty' : null);
    if (missing) return { reason: `the release's file ${key}: ${missing}` };
    hidden ??= file.botCheck;
  }
  return { reason: null, botCheck: hidden };
}

async function checkAddress(target: UptimeTarget): Promise<UptimeResult> {
  if (target.kind === 'redirect') return checkRedirect(target.url);
  if (target.kind === 'share') return checkShare(target.url);
  const { reason, botCheck, body } = await ask(target.url, 'GET');
  if (body === null) return { reason, botCheck };
  if (target.kind === 'page') {
    const wrong = pageReason(body);
    return wrong ? { reason: wrong } : checkScript(target.url, body);
  }
  if (target.kind === 'health') return { reason: healthReason(body) };
  return checkPointer(target.url, body);
}

type SavedRoutes = WorkerRoutes | { reason: string };

/** CIV-7252: Cloudflare's bot check answered. Whether the site behind it is up, from the Worker's own address and the saved list. */
async function behindBotCheck(target: UptimeTarget, workerOrigin: string, routes: SavedRoutes): Promise<UptimeResult> {
  const { host, pathname, search } = new URL(target.url);
  // The Worker sends only the bare address on to www; at its own address it gives the page.
  const own = await checkAddress({ ...target, kind: target.kind === 'redirect' ? 'page' : target.kind, url: workerOrigin + pathname + search });
  // Its own page was read when only the script was hidden, so the route still decides.
  if (own.reason || (own.botCheck && !own.ofScript)) return { reason: `a bot check answered, and its Worker's own address says: ${own.reason ?? 'a bot check too'}` };
  if ('reason' in routes) return { reason: `a bot check answered, and ${routes.reason}` };
  const wanted = new URL(workerOrigin).host.split('.')[0]!;
  const found = routes.byHost[host];
  if (found === wanted) return { reason: null, botCheck: 'cloudflare', shown: true, ofScript: own.ofScript, ...(target.kind === 'redirect' && { ofRedirect: true }) };
  if (!found && !routes.routesSeen) return { reason: `a bot check answered, and Cloudflare's list showed no routes, so where ${host} leads couldn't be read (${routes.readAt})` };
  return { reason: `a bot check answered, and ${host} leads to ${found ? `the Worker ${found}` : 'no Worker'}, not ${wanted} (read ${routes.readAt})` };
}

/** CIV-7680: the release pointer and the files it names as the bucket has them, where the bot check hides their public address. */
async function pointerInBucket(url: string): Promise<UptimeResult> {
  const { reason, botCheck, body } = await ask(url, 'GET');
  const found = body === null ? { reason, botCheck } : await checkPointer(url, body);
  const wrong = found.reason ?? (found.botCheck ? 'a bot check too' : null);
  return wrong ? { reason: `a bot check answered, and the bucket, read through the site's Worker, says: ${wrong}` } : { reason: null, botCheck: 'cloudflare', ofBucket: true };
}

export async function check(target: UptimeTarget, routes: SavedRoutes = savedWorkerRoutes(process.env.WORKER_ROUTES_FILE, Date.now())): Promise<UptimeResult> {
  try {
    const result = await checkAddress(target);
    // The rules below are for a hidden page; one that was read, its script alone hidden, needs none of them.
    if (result.reason || result.botCheck !== 'cloudflare' || result.ofScript) return result;
    if (target.workerOrigin) return await behindBotCheck(target, target.workerOrigin, routes);
    // #2170: the challenge itself is never an alarm there; what the bucket holds can be.
    return target.bucketUrl ? await pointerInBucket(target.bucketUrl) : { reason: 'a bot check answered where there should be none' };
  } catch (error) {
    return { reason: error instanceof Error ? error.message : String(error) };
  }
}

/** The log line of one address: every run says which answers were read, so a bot check isn't mistaken for a good page. */
export function uptimeLine(name: string, { reason, botCheck, shown, ofScript, ofRedirect, ofBucket }: UptimeResult, unread?: string): string {
  if (reason) return `DOWN ${name}: ${reason}`;
  if (unread) return `not read: ${name} (${unread})`;
  if (ofRedirect) return `not read: ${name}'s redirect (a bot check answered; the address leads to its Worker, which gives the real page at its own address)`;
  if (ofBucket) return `up   ${name} (a bot check answered; the bucket itself has the pointer and the files it names)`;
  if (shown) return `up   ${name} (a bot check answered; its Worker gives the real ${ofScript ? "page, its script not read," : 'answer,'} and the address leads to it)`;
  if (ofScript) return `not read: ${name}'s main script (a bot check answered; the page was read)`;
  return botCheck ? `not read: ${name} (a bot check answered)` : `up   ${name}`;
}

/**
 * The recorder check: null when no feed is silent, else the log line (a count only, #1811) and the issue reason (each feed
 * and when it last recorded, CIV-6238; the issue is in the private repo), or that the listing failed.
 */
async function checkRecorder(): Promise<{ log: string; issue: string; feeds?: string[] } | null> {
  try {
    const { silentRecorderFeeds } = await import('./recorderSilentR2.ts');
    const silent = await silentRecorderFeeds();
    return silent.length > 0 ? { log: silentReason(silent.length), issue: silentIssueReason(silent), feeds: silent.map(f => f.slug) } : null;
  } catch {
    return { log: RECORDER_LISTING_FAILED, issue: RECORDER_LISTING_FAILED };
  }
}

/**
 * What the DNS checks add to the failures. A record that couldn't be read this time keeps an open fault open (`wasDown`: the
 * names on the open issue), since nothing shows it was put right; it never opens one.
 */
export function dnsFailures(results: readonly { name: string; result: SiteDnsResult }[], wasDown: readonly string[]): UptimeFailure[] {
  return results.flatMap(({ name, result }) => {
    if (result.reason) return [{ name, reason: result.reason }];
    return result.unread && wasDown.includes(name) ? [{ name, reason: `it was wrong when last read, and couldn't be read this time (${result.unread})` }] : [];
  });
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const [first, firstRecorder, firstDns] = await Promise.all([Promise.all(UPTIME_TARGETS.map(t => check(t))), checkRecorder(), Promise.all(SITE_DNS_CHECKS.map(c => siteDnsCheck(c.host)))]);
  const failures: UptimeFailure[] = [];
  if (first.some(r => r.reason) || firstRecorder || firstDns.some(r => r.reason)) await new Promise(r => setTimeout(r, RETRY_AFTER_MS));
  for (const [i, target] of UPTIME_TARGETS.entries()) {
    const result = first[i]!.reason ? await check(target) : first[i]!; // Only a check that failed is tried again.
    console.log(uptimeLine(target.name, result));
    if (result.reason) failures.push({ ...target, reason: result.reason });
  }

  const recorder = firstRecorder ? await checkRecorder() : null; // The same two-in-a-row rule: only a failed check is tried again.
  console.log(`${recorder ? 'DOWN' : 'up  '} ${RECORDER_CHECK_NAME}${recorder ? `: ${recorder.log}` : ''}`);
  if (recorder) failures.push({ name: RECORDER_CHECK_NAME, reason: recorder.issue, parts: recorder.feeds });

  const dns = await Promise.all(SITE_DNS_CHECKS.map(async ({ name, host }, i) => ({ name, result: firstDns[i]!.reason ? await siteDnsCheck(host) : firstDns[i]! })));
  for (const { name, result } of dns) console.log(uptimeLine(name, result, result.unread));

  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const open = dryRun ? null : await findOpenIssueByTitle(UPTIME_ISSUE_TITLE);
  const wasDown = open ? markerNames(open.body) : null;
  failures.push(...dnsFailures(dns, wasDown ?? []));
  const action = oneIssueAction(downNames(failures), wasDown);
  const body = issueBody(failures, runUrl);
  // The dry run prints the body with the recorder's count-only line and no feed names in the marker: the log is public (#1811), the issue is not.
  const logBody = issueBody(failures.map(f => (f.name === RECORDER_CHECK_NAME && recorder ? { name: f.name, reason: recorder.log } : f)), runUrl);
  if (dryRun) { console.log(`Would ${action === 'none' ? 'do nothing' : `${action} the issue`}.${failures.length ? `\n\n${logBody}` : ''}`); return; }

  const run = runUrl ? ` Run: ${runUrl}` : '';
  await applyIssueAction(action, { title: UPTIME_ISSUE_TITLE, body, open, updateNote: `Now down: ${downNames(failures).sort().join(', ')}.${run}`, closeNote: `Everything answers again.${run}` });
  // The run itself stays green: the issue is the alarm, so a red run every 15 minutes doesn't bury it.
}

if (ranDirectly(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
