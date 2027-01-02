/**
 * CIV-4710 (agreed with Ryan 2026-12-09, in place of hourly chat checks): a daily, read-only health check.
 *  1. The server errors (answers of 500 and over) www and beta gave in the last 24 hours against the 7 days before, from
 *     Cloudflare's own count (siteRequests.ts, CIV-8274); a spike is flagged, and a count that can't be read fails the check.
 *  2. The tokens and keys Atlas relies on (config/credential-expiries.json): the expiry read live where an API tells
 *     it, else the date recorded there; and, where it's cheap and read-only, whether the token still works.
 *  3. The published releases' change records (CIV-6026): each kept release with no record in Atlas-Internal is flagged,
 *     since releases are pruned to 3 and a pruned one's record can never be written.
 *  4. Scheduled starts that never happened: the daily deploy's slot (started by the Cloudflare cron in
 *     workers/daily-deploy-cron, CIV-3277) and the Monday feed refresh's slot. This check runs on GitHub's own
 *     schedule, never through that Worker, and it only alarms: it starts nothing.
 *  5. The site's saved data files against storage (CIV-7839): the agency pages' numbers and the list of agencies with History. CI and the
 *     site builds can't check them, since neither gets storage keys. health-data.ts reads storage first, in a step of its own.
 * Anything wrong opens or updates one issue in Transit-Atlas/Atlas-Internal; the issue closes itself when all is well.
 * Reads only: no token is created, changed or printed. `--dry-run` prints the report and what it would post.
 *
 * Env (each optional but Cloudflare's two; a missing one is reported, not fatal): ISSUES_TOKEN,
 * GITHUB_TOKEN (reads the run lists for section 4), CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, and the secrets
 * named in the config.
 */
import '../../shared/count-reads.mjs';
import { readFileSync } from 'node:fs';
import { mdbTokenRequest } from '../../pipeline/mdbApi.ts';
import { WEEK_LEAD_MS, isFullRefresh } from '../../.github/scripts/start-weekly-refresh.mjs';
import { nextFeedRefreshRun } from '../../shared/feedRefresh.ts';
import { parseReleaseHistory } from '../../shared/releaseHistory.ts';
import { DAILY_DEPLOY_UTC } from '../../workers/daily-deploy-cron/src/index.ts';
import { CODE_REPO, ISSUES_REPO } from '../agents/lib/github.ts';
import { agencyPagesFreshness } from '../audit/agencyPagesFreshness.ts';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { graphql } from './cloudflareAnalytics.ts';
import type { HealthData, StoredFile } from './health-data.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';
import { SITES, requestsByDay, siteRows, siteRequests, type SiteRequests } from './siteRequests.ts';

export const HEALTH_ISSUE_TITLE = 'Daily health check: something needs attention';
/** A token this close to its expiry (or past it) is flagged. */
export const EXPIRY_WARN_DAYS = 30;
/** The last 24 hours count as a spike at this many times the 7-day daily average… */
export const SPIKE_FACTOR = 3;
/** …and at least this many errors, so 0 → 2 isn't a spike. */
export const SPIKE_MIN_ERRORS = 20;
const CONFIG_PATH = 'config/credential-expiries.json';
const TIMEOUT_MS = 20_000;
const DAY_MS = 86_400_000;

export type CredentialCheck = 'github-pat' | 'cloudflare-token' | 'r2-key' | 'linear-key' | 'mdb-refresh' | 'anthropic-key' | 'none';
export interface Credential { name: string; where: string; use: string; check: CredentialCheck; expires: string | null; /** CIV-6026: flagged when the secret isn't set, for one whose job only warns and skips without it. */ required?: boolean }

export function loadCredentials(path = CONFIG_PATH): Credential[] {
  return (JSON.parse(readFileSync(path, 'utf8')) as { credentials: Credential[] }).credentials;
}

// ---------- 1. Errors ----------

export interface ErrorBucket { timestamp: string; count: number }
export interface ErrorReport { last24h: number; priorDailyAverage: number; spike: boolean }
export interface SiteErrors extends ErrorReport { site: string }

/** Hourly 5xx counts → the last 24 hours against the daily average of the 7 days before them. */
export function errorSpike(buckets: readonly ErrorBucket[], now: number): ErrorReport {
  const dayStart = now - DAY_MS, weekStart = dayStart - 7 * DAY_MS;
  let last24h = 0, prior = 0;
  for (const b of buckets) {
    const t = Date.parse(b.timestamp);
    if (t >= dayStart && t < now) last24h += b.count;
    else if (t >= weekStart && t < dayStart) prior += b.count;
  }
  const priorDailyAverage = prior / 7;
  return { last24h, priorDailyAverage, spike: last24h >= SPIKE_MIN_ERRORS && last24h >= SPIKE_FACTOR * priorDailyAverage };
}

/** Each site's server errors, by Cloudflare's count. Throws when a site has no count at all for the last 24 hours. */
export function siteErrors(rows: readonly SiteRequests[], now: number): SiteErrors[] {
  return SITES.map(s => ({ site: s.site, ...errorSpike(siteRows(s, rows, now).filter(r => r.status >= 500).map(r => ({ timestamp: r.hour, count: r.requests })), now) }));
}

/** The errors, or why they couldn't be read, which is a problem of its own (unreadErrors). */
async function readErrors(now: number): Promise<SiteErrors[] | string> {
  try {
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    if (!account) throw new Error('CLOUDFLARE_ACCOUNT_ID is not set');
    const rows = await siteRequests(graphql, account, now, 8);
    for (const { site, days } of requestsByDay(rows, now, 8)) console.log(`Requests to ${site.site} in each of the last 8 days, newest first: ${days.join(', ')}`);
    return siteErrors(rows, now);
  } catch (error) { return error instanceof Error ? error.message : String(error); }
}

/** What the errors add to the list of problems. An unread count is one, so the check never passes on figures it didn't see. */
export function errorProblems(errors: readonly SiteErrors[] | string): string[] {
  if (typeof errors === 'string') return [`Not checked: the site's server errors couldn't be read (${errors})`];
  return errors.filter(e => e.spike).map(e => `Server errors on ${e.site} spiked: ${e.last24h} in the last 24 hours, against ${e.priorDailyAverage.toFixed(1)} a day the week before`);
}

// ---------- 2. Tokens ----------

export interface CredentialResult { name: string; where: string; use: string; expires: string | null; expirySource: 'live' | 'config' | null; works: boolean | null; note?: string }

const NOT_SET = 'not set';

/** Whole days from today (UTC) to the expiry date; negative once it has passed. */
export function daysLeft(expires: string, now: number): number {
  return Math.floor((Date.parse(expires.slice(0, 10)) - Date.parse(new Date(now).toISOString().slice(0, 10))) / DAY_MS);
}

/** Why a credential needs attention, or null. A credential with no known expiry that still works is fine. */
export function credentialProblem(r: CredentialResult, now: number): string | null {
  if (r.note === NOT_SET) return `${r.name} is not set, so its job only warns and skips`;
  if (r.works === false) return `${r.name} was refused${r.note ? ` (${r.note})` : ''}`;
  if (!r.expires) return null;
  const left = daysLeft(r.expires, now);
  if (left < 0) return `${r.name} expired on ${r.expires}`;
  if (left <= EXPIRY_WARN_DAYS) return `${r.name} expires on ${r.expires} (${left} day${left === 1 ? '' : 's'} left)`;
  return null;
}

const timed = (init: RequestInit = {}): RequestInit => ({ ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
/** GitHub's "2027-03-01 00:00:00 -0500" (or an ISO date) → 2027-03-01. */
export const isoDay = (value: string): string => value.trim().slice(0, 10);

async function cloudflareToken(id: string | null): Promise<{ status: number; expires: string | null; active?: boolean }> {
  const token = process.env.CLOUDFLARE_API_TOKEN, account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const paths = id
    ? [...(account ? [`/accounts/${account}/tokens/${id}`] : []), `/user/tokens/${id}`]
    : [...(account ? [`/accounts/${account}/tokens/verify`] : []), '/user/tokens/verify'];
  let status = 0;
  for (const path of paths) {
    const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, timed({ headers: { Authorization: `Bearer ${token}` } }));
    status = res.status;
    if (!res.ok) { await res.body?.cancel(); continue; }
    const result = ((await res.json()) as { result?: { expires_on?: string | null; status?: string } }).result ?? {};
    return { status, expires: result.expires_on ? isoDay(result.expires_on) : null, active: result.status ? result.status === 'active' : undefined };
  }
  return { status, expires: null };
}

async function checkOne(c: Credential): Promise<CredentialResult> {
  const base: CredentialResult = { name: c.name, where: c.where, use: c.use, expires: c.expires, expirySource: c.expires ? 'config' : null, works: null };
  const value = process.env[c.name];
  if (c.check === 'none') return base;
  if (c.check !== 'r2-key' && !value) return c.required ? { ...base, works: false, note: NOT_SET } : { ...base, note: 'not passed to this check' };
  try {
    switch (c.check) {
      case 'github-pat': {
        const res = await fetch(`https://api.github.com/repos/${ISSUES_REPO}`, timed({ headers: { Authorization: `Bearer ${value}`, Accept: 'application/vnd.github+json' } }));
        await res.body?.cancel();
        const header = res.headers.get('github-authentication-token-expiration');
        return { ...base, works: res.ok, ...(res.ok ? {} : { note: `HTTP ${res.status}` }), ...(header ? { expires: isoDay(header), expirySource: 'live' as const } : {}) };
      }
      case 'cloudflare-token': {
        const r = await cloudflareToken(null);
        const works = r.status === 200 && r.active !== false;
        return { ...base, works, ...(works ? {} : { note: r.status === 200 ? 'not active' : `HTTP ${r.status}` }), ...(r.expires ? { expires: r.expires, expirySource: 'live' as const } : {}) };
      }
      case 'r2-key': {
        // An R2 key id is its Cloudflare API token's id, so the token record gives its expiry, if CLOUDFLARE_API_TOKEN may read it.
        if (!value || !process.env.CLOUDFLARE_API_TOKEN) return { ...base, note: 'expiry not readable here' };
        const r = await cloudflareToken(value.trim());
        if (r.status !== 200) return { ...base, note: 'expiry not readable with the Cloudflare token' };
        return { ...base, ...(r.active === false ? { works: false, note: 'not active' } : {}), ...(r.expires ? { expires: r.expires, expirySource: 'live' as const } : {}) };
      }
      case 'linear-key': {
        const res = await fetch('https://api.linear.app/graphql', timed({ method: 'POST', headers: { Authorization: String(value), 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '{ viewer { id } }' }) }));
        const ok = res.ok && !((await res.json()) as { errors?: unknown[] }).errors?.length;
        return { ...base, works: ok, ...(ok ? {} : { note: `HTTP ${res.status}` }) };
      }
      case 'mdb-refresh': {
        const { url, init } = mdbTokenRequest(String(value));
        const res = await fetch(url, timed(init));
        await res.body?.cancel();
        return { ...base, works: res.ok, ...(res.ok ? {} : { note: `HTTP ${res.status}` }) };
      }
      case 'anthropic-key': {
        const res = await fetch('https://api.anthropic.com/v1/models?limit=1', timed({ headers: { 'x-api-key': String(value), 'anthropic-version': '2023-06-01' } }));
        await res.body?.cancel();
        // 429 means the key was recognised; only an auth refusal counts as not working.
        const works = res.status !== 401 && res.status !== 403;
        return { ...base, works, ...(works ? {} : { note: `HTTP ${res.status}` }) };
      }
    }
  } catch (error) {
    return { ...base, note: `check failed: ${error instanceof Error ? error.name : 'error'}` };
  }
  return base;
}

// ---------- 3. Change records ----------

export interface PublishedRelease { releaseId: string; generatedAt?: string | null }
/** Releases kept in the bucket (older ones are pruned). */
export const KEPT_RELEASES = 3;
/** A release this new may still be having its record written. */
export const RECORD_GRACE_MS = 2 * 3_600_000;

/**
 * The kept releases with no change record, oldest first. `history` is release-history.json (oldest first), `records` the
 * file names under records/changes/<year>/. The oldest kept release is left out: the one it replaced is already pruned.
 */
export function releasesWithoutRecord(history: readonly PublishedRelease[], records: readonly string[], now: number): string[] {
  const have = new Set(records);
  return history.slice(-KEPT_RELEASES).slice(1)
    .filter(r => !have.has(`${r.releaseId}.json`) && !(r.generatedAt && now - Date.parse(r.generatedAt) < RECORD_GRACE_MS))
    .map(r => r.releaseId);
}

/** The releases with no record, or why that couldn't be read. */
async function readMissingRecords(now: number, historyFile: StoredFile): Promise<string[] | string> {
  const token = process.env.ATLAS_INTERNAL_READ_TOKEN;
  if (!token) return 'not checked: no ATLAS_INTERNAL_READ_TOKEN';
  if (historyFile.text === undefined) return `not checked: the release list couldn't be read (${historyFile.problem})`;
  try {
    const history = JSON.parse(historyFile.text) as PublishedRelease[];
    const year = new Date(now).getUTCFullYear();
    const records: string[] = [];
    for (const y of [year - 1, year]) {
      const tree = await fetch(`https://api.github.com/repos/${ISSUES_REPO}/git/trees/main:records/changes/${y}`, timed({ headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } }));
      if (tree.status === 404) { await tree.body?.cancel(); continue; } // no record that year yet
      if (!tree.ok) return `not checked: Atlas-Internal answered HTTP ${tree.status}`;
      records.push(...((await tree.json()) as { tree: Array<{ path: string }> }).tree.map(f => f.path));
    }
    return releasesWithoutRecord(history, records, now);
  } catch (error) {
    return `not checked: ${error instanceof Error ? error.name : 'error'}`;
  }
}

/** CIV-7815: the live release when the public list of releases doesn't name it. The clean-up deletes by that list, so it stops until it does. */
export function liveNotListed(liveId: string | undefined, history: unknown): string | null {
  return liveId && !parseReleaseHistory(history).some(r => r.releaseId === liveId) ? `The list of past releases (atlas/release-history.json) doesn't name the live release ${liveId}, so old releases aren't being cleaned up. The next publish adds it, unless the file is damaged` : null;
}

/** The same, from the files the workflow read; null when either couldn't be read, which dataFileProblems says. */
function readLiveNotListed(data: HealthData): string | null {
  if (data.release.text === undefined || data.history.text === undefined) return null;
  let list: unknown;
  try { list = JSON.parse(data.history.text); } catch { /* a damaged list names nothing */ }
  try { return liveNotListed((JSON.parse(data.release.text) as { releaseId?: string }).releaseId, list); } catch { return null; }
}

export function recordLine(missing: readonly string[] | string): string {
  if (typeof missing === 'string') return `Release change records: ${missing}.`;
  return missing.length ? `Release change records: none for ${missing.join(', ')}.` : 'Release change records: every kept release has one.';
}

// ---------- The site's saved data files (CIV-7839) ----------

/** A release published this recently may still be waiting for its agency pages' pull request to reach main. */
export const PAGES_GRACE_MS = 6 * 3_600_000;
/** The file the daily deploy hands to the site builds (vercel-daily-deploy.yml, the history-list job). */
export const HISTORY_LIST_ARTIFACT = 'history-agencies';

/** What health-data.ts read from storage, or why it couldn't. */
export function loadHealthData(path = process.env.HEALTH_DATA): HealthData {
  try {
    if (!path) throw new Error('no HEALTH_DATA');
    return JSON.parse(readFileSync(path, 'utf8')) as HealthData;
  } catch (error) {
    const none = { problem: error instanceof Error ? error.message : String(error) };
    return { release: none, history: none, historyAgencies: none };
  }
}

/** A file that couldn't be read is a problem of its own, so a check that saw nothing is never taken for one that found nothing. */
export function unreadProblems(data: HealthData): string[] {
  const names = { release: "the live release's record", history: 'the list of past releases', historyAgencies: 'the list of agencies with History' };
  return (Object.keys(names) as Array<keyof HealthData>).filter(k => data[k].text === undefined)
    .map(k => `Not checked: ${names[k]} couldn't be read from storage (${data[k].problem})`);
}

/** The agency pages' saved numbers against the live release, as CI's check did until CI lost its reading of storage. */
export function pagesBehind(savedReleaseId: string | undefined, releaseText: string, now: number, publishedAt?: string): string | null {
  const live = JSON.parse(releaseText) as PublishedRelease;
  const result = agencyPagesFreshness(savedReleaseId, live.releaseId);
  if (result.status === 'current') return null;
  // When it went live, not when it was built: a release can wait days for its publish.
  const since = publishedAt ?? live.generatedAt;
  if (since && now - Date.parse(since) < PAGES_GRACE_MS) return null;
  return result.message.replace(/\.$/, '');
}

/**
 * The saved list of agencies with History against the published one. It matters only when the site was built with the saved list:
 * `fetched` is whether the last deploy fetched the published one (null when that couldn't be read).
 */
export function historyListBehind(saved: readonly string[], published: readonly string[], fetched: boolean | null): string | null {
  if (fetched) return null;
  const missing = published.filter(s => !saved.includes(s)), extra = saved.filter(s => !published.includes(s));
  if (!missing.length && !extra.length) return null;
  const parts = [missing.length ? `missing ${missing.join(', ')}` : '', extra.length ? `still naming ${extra.join(', ')}` : ''].filter(Boolean).join('; ');
  return fetched === null
    ? `The saved list of agencies with History is out of date (${parts}), and whether the last deploy fetched the published one couldn't be read`
    : `The site's list of agencies with History is out of date (${parts}): the last deploy couldn't fetch the published one (the history-list job). The next deploy tries again`;
}

/** The latest deploy that fetches the list: not a check-only run, which fetches nothing, nor one that has only just started. */
export function lastListRun(runs: ReadonlyArray<{ id: number; display_title?: string; created_at: string }>, now: number): number | null {
  return runs.find(r => !r.display_title?.includes('check only') && now - Date.parse(r.created_at) > 15 * 60_000)?.id ?? null;
}

/** Whether the latest deploy fetched the History list, by the file it handed to the builds; null when that can't be read. */
async function readHistoryListFetched(now: number): Promise<boolean | null> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  const get = async <T>(path: string): Promise<T> => {
    const res = await fetch(`https://api.github.com/repos/${CODE_REPO}/actions/${path}`, timed({ headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } }));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json() as T;
  };
  try {
    const { workflow_runs: runs } = await get<{ workflow_runs: Parameters<typeof lastListRun>[0] }>(`workflows/${DAILY_DEPLOY_FILE}/runs?branch=main&per_page=10`);
    const id = lastListRun(runs, now);
    if (id === null) return null;
    return (await get<{ total_count: number }>(`runs/${id}/artifacts?name=${HISTORY_LIST_ARTIFACT}`)).total_count > 0;
  } catch { return null; }
}

/** A saved or stored file that can't be read as it should be is a problem of its own, and never ends the health check. */
export async function orProblem(what: string, check: () => string | null | Promise<string | null>): Promise<string[]> {
  try {
    const problem = await check();
    return problem ? [problem] : [];
  } catch (error) {
    return [`Not checked: ${what} (${error instanceof Error ? error.message : error})`];
  }
}

async function readDataFileProblems(data: HealthData, now: number): Promise<string[]> {
  const saved = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;
  const { release, releasePublishedAt, historyAgencies } = data;
  return [
    ...unreadProblems(data),
    ...(release.text === undefined ? [] : await orProblem('the agency pages against the live release',
      () => pagesBehind(saved<{ releaseId?: string }>('shared/data/agency-pages.json').releaseId, release.text!, now, releasePublishedAt))),
    ...(historyAgencies.text === undefined ? [] : await orProblem('the saved list of agencies with History',
      async () => historyListBehind(saved<{ slugs: string[] }>('shared/data/history-agencies.json').slugs, (JSON.parse(historyAgencies.text!) as { slugs: string[] }).slugs, await readHistoryListFetched(now)))),
  ];
}

// ---------- 4. Scheduled starts that never happened ----------

/** The workflows whose start is watched. Cloudflare starts the deploy through workflow_dispatch; the refresh counts by what it was, whoever started it. */
const byDispatch = (run: StartedRun) => run.event === 'workflow_dispatch';
const DAILY_DEPLOY_FILE = 'vercel-daily-deploy.yml';
const WEEKLY_REFRESH_FILE = 'refresh-feeds.yml';
/** How long after its slot the daily deploy may start before it counts as missed (the Cloudflare cron starts it within a minute). */
export const START_GRACE_MS = 3_600_000;
/** Cloudflare starts the Monday refresh on time (CIV-6237), but GitHub's backup can come as late as Tuesday, so it gets a day. */
export const REFRESH_START_GRACE_MS = 24 * 3_600_000;

export interface StartedRun { createdAt: string; event: string; title?: string }
export interface MissedStarts { problems: string[]; unchecked: string[] }

/** The latest daily slot (hour:minute UTC) at or before `now`. */
export function dailyDueAt(hour: number, minute: number, now: number): number {
  const at = new Date(now);
  at.setUTCHours(hour, minute, 0, 0);
  return at.getTime() <= now ? at.getTime() : at.getTime() - DAY_MS;
}

/** The latest weekly slot for a `minute hour * * weekday` cron at or before `now`, or null for a cron it can't read. */
export function weeklyDueAt(cron: string, now: number): number | null {
  const next = nextFeedRefreshRun(cron, new Date(now - 7 * DAY_MS))?.getTime();
  if (next === undefined) return null;
  return next <= now ? next : next - 7 * DAY_MS;
}

/**
 * Why a scheduled start never happened, or null. Only a run that `counts`, at or after the slot, is the start:
 * a scoped dispatched refresh (the daily feed check's) is not the Monday full refresh, and last week's run is
 * not this week's. `onlyWithinGrace`: a hand run looks the same as the cron's (both are dispatched), so a deploy started
 * hours after its slot doesn't hide a dead cron. A run that started and then failed is its own alarm's job, not this one's.
 * `leadMs`: how long before the slot a run already counts as that week's (the same as in start-weekly-refresh.mjs).
 */
export function missedStartProblem(what: string, due: number, graceMs: number, runs: readonly StartedRun[], counts: (run: StartedRun) => boolean, now: number, onlyWithinGrace = false, leadMs = 0): string | null {
  if (now < due + graceMs) return null;
  if (runs.some(r => counts(r) && /^\d{4}-\d{2}-\d{2}T/.test(r.createdAt) && Date.parse(r.createdAt) >= due - leadMs
    && (!onlyWithinGrace || Date.parse(r.createdAt) <= due + graceMs))) return null;
  return `${what} never started for its ${new Date(due).toISOString().slice(0, 16).replace('T', ' ')} UTC slot.`;
}

export function missedLine(missed: MissedStarts): string {
  const parts = [...missed.problems, ...missed.unchecked];
  return parts.length ? `Scheduled starts: ${parts.join(' ')}` : 'Scheduled starts: the daily deploy and the Monday refresh both started.';
}

/**
 * Runs of one workflow on main since `due`, or why they couldn't be read. Read-only; starts nothing. Every page: by midweek
 * the refresh's other runs could fill the first one, and Monday's would read as missing.
 */
async function readStartedRuns(file: string, due: number): Promise<StartedRun[] | string> {
  try {
    const token = process.env.GITHUB_TOKEN;
    const since = encodeURIComponent(new Date(due).toISOString());
    const found: StartedRun[] = [];
    for (let page = 1; page <= 10; page++) {
      const res = await fetch(`https://api.github.com/repos/${CODE_REPO}/actions/workflows/${file}/runs?branch=main&created=>=${since}&per_page=100&page=${page}`, timed({
        headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      }));
      if (!res.ok) { await res.body?.cancel(); return `GitHub answered HTTP ${res.status}`; }
      const runs = ((await res.json()) as { workflow_runs?: Array<{ created_at?: string; event?: string; display_title?: string }> }).workflow_runs ?? [];
      found.push(...runs.map(r => ({ createdAt: r.created_at ?? '', event: r.event ?? '', title: r.display_title ?? '' })));
      if (runs.length < 100) break;
    }
    return found;
  } catch (error) {
    return `the check failed (${error instanceof Error ? error.name : 'error'})`;
  }
}

/** The Monday refresh's cron, from the one synced copy of it (scripts/feeds/sync-feed-refresh-meta.ts). */
function refreshCron(): string | null {
  try {
    return (JSON.parse(readFileSync('public/data/feed-refresh.json', 'utf8')) as { scheduleCron?: string }).scheduleCron ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether the daily deploy and the Monday refresh started for their latest slots whose grace has passed (so a check
 * inside a new slot's grace still reports the last miss). Alarm only: nothing is dispatched here.
 */
async function readMissedStarts(now: number): Promise<MissedStarts> {
  const problems: string[] = [], unchecked: string[] = [];
  const deployDue = dailyDueAt(DAILY_DEPLOY_UTC.hour, DAILY_DEPLOY_UTC.minute, now - START_GRACE_MS);
  const deployRuns = await readStartedRuns(DAILY_DEPLOY_FILE, deployDue);
  if (typeof deployRuns === 'string') unchecked.push(`The daily deploy could not be checked (${deployRuns}).`);
  else {
    const p = missedStartProblem('The daily deploy (vercel-daily-deploy.yml)', deployDue, START_GRACE_MS, deployRuns, byDispatch, now, true);
    if (p) problems.push(`${p} The Cloudflare cron that starts it (workers/daily-deploy-cron) or its GITHUB_DISPATCH_TOKEN may have failed. Nothing here starts it: if nothing has deployed since, run the workflow by hand.`);
  }
  const cron = refreshCron();
  const refreshDue = cron ? weeklyDueAt(cron, now - REFRESH_START_GRACE_MS) : null;
  if (!refreshDue) unchecked.push('The Monday refresh could not be checked (no scheduleCron in public/data/feed-refresh.json).');
  else {
    const refreshRuns = await readStartedRuns(WEEKLY_REFRESH_FILE, refreshDue - WEEK_LEAD_MS);
    if (typeof refreshRuns === 'string') unchecked.push(`The Monday refresh could not be checked (${refreshRuns}).`);
    else {
      const p = missedStartProblem('The Monday feed refresh (refresh-feeds.yml)', refreshDue, REFRESH_START_GRACE_MS, refreshRuns, isFullRefresh, now, false, WEEK_LEAD_MS);
      if (p) problems.push(`${p} Neither Cloudflare's timer nor GitHub's backup started one (refresh-monday.yml's runs say why). Nothing here starts it: start refresh-feeds.yml by hand in write mode, with no agencies named.`);
    }
  }
  return { problems, unchecked };
}

// ---------- Report and issue ----------

export function problemMarker(problems: readonly string[]): string {
  return `<!-- health-problems: ${[...problems].sort().join(' | ')} -->`;
}
export function markerProblems(body: string | null | undefined): string[] {
  const m = /<!-- health-problems: (.*?) -->/.exec(body ?? '');
  return m && m[1] ? m[1].split(' | ') : [];
}


export function errorLine(errors: readonly SiteErrors[] | string): string {
  if (typeof errors === 'string') return `Site server errors: not checked (${errors}).`;
  return `Site server errors (5xx) in the last 24 hours, against a daily average over the 7 days before: ${errors.map(e => `${e.site} ${e.last24h} against ${e.priorDailyAverage.toFixed(1)}${e.spike ? ' (spike)' : ''}`).join('; ')}.`;
}

export function reportBody(problems: readonly string[], errors: readonly SiteErrors[] | string, results: readonly CredentialResult[], now: number, runUrl?: string, missingRecords: readonly string[] | string = 'not checked', missed: MissedStarts = { problems: [], unchecked: [] }): string {
  const expiry = (r: CredentialResult) => r.expires ? `${r.expires} (${daysLeft(r.expires, now)} days, ${r.expirySource === 'live' ? 'read live' : 'recorded'})` : 'none known';
  const works = (r: CredentialResult) => r.works === null ? (r.note ?? 'not checked') : r.works ? 'yes' : `no${r.note ? ` (${r.note})` : ''}`;
  return [
    problems.length ? 'The daily health check (CIV-4710) found:' : 'The daily health check (CIV-4710) found nothing wrong.',
    '',
    ...problems.map(p => `- ${p}`),
    ...(problems.length ? [''] : []),
    errorLine(errors),
    '',
    recordLine(missingRecords),
    '',
    missedLine(missed),
    '',
    '| Token or key | Where | Used for | Expires | Works |',
    '|---|---|---|---|---|',
    ...results.map(r => `| ${r.name} | ${r.where} | ${r.use} | ${expiry(r)} | ${works(r)} |`),
    '',
    `Known expiries live in \`${CONFIG_PATH}\`; add a date there when a token is made or renewed.`,
    ...(runUrl ? ['', `Run: ${runUrl}`] : []),
    '',
    'This issue closes itself when nothing needs attention.',
    problemMarker(problems),
  ].join('\n');
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const now = Date.now();
  const data = loadHealthData();
  const unlisted = readLiveNotListed(data);
  const [errors, results, missingRecords, missed, dataFiles] = await Promise.all([readErrors(now), Promise.all(loadCredentials().map(checkOne)), readMissingRecords(now, data.history), readMissedStarts(now), readDataFileProblems(data, now)]);
  const problems = [
    ...errorProblems(errors),
    ...(typeof missingRecords === 'string' ? [] : missingRecords.map(id => `${id} has no change record, and can't get one once it is pruned`)),
    ...(unlisted ? [unlisted] : []),
    ...dataFiles,
    ...missed.problems,
    ...results.map(r => credentialProblem(r, now)).filter((p): p is string => p !== null),
  ];
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const body = reportBody(problems, errors, results, now, runUrl, missingRecords, missed);
  console.log(body);
  // The issue still says everything else, but the run is red.
  if (typeof errors === 'string') process.exitCode = 1;
  if (process.env.GITHUB_STEP_SUMMARY) (await import('node:fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${body}\n`);

  const open = dryRun ? null : await findOpenIssueByTitle(HEALTH_ISSUE_TITLE);
  const action = oneIssueAction(problems, open ? markerProblems(open.body) : null);
  if (dryRun) { console.log(`\nDry run: would ${action === 'none' ? 'do nothing' : `${action} the issue`} (open issues not read).`); return; }
  const run = runUrl ? ` Run: ${runUrl}` : '';
  await applyIssueAction(action, { title: HEALTH_ISSUE_TITLE, body, open, updateNote: `Now: ${problems.join('; ')}.${run}`, closeNote: `Nothing needs attention now.${run}` });
}

if (ranDirectly(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
