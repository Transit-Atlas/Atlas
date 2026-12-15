/**
 * CIV-4710 (agreed with Ryan 2026-12-09, in place of hourly chat checks): a daily, read-only health check.
 *  1. The site's server errors (Vercel function calls answering 5xx) in the last 24 hours against the 7 days before;
 *     a spike is flagged.
 *  2. The tokens and keys Atlas relies on (config/credential-expiries.json): the expiry read live where an API tells
 *     it, else the date recorded there; and, where it's cheap and read-only, whether the token still works.
 *  3. The published releases' change records (CIV-6026): each kept release with no record in Atlas-Internal is flagged,
 *     since releases are pruned to 3 and a pruned one's record can never be written.
 * Anything wrong opens or updates one issue in Transit-Atlas/Atlas-Internal; the issue closes itself when all is well.
 * Reads only: no token is created, changed or printed. `--dry-run` prints the report and what it would post.
 *
 * Env (each optional; a missing one is reported, not fatal): VERCEL_TOKEN (+ VERCEL_SCOPE), ISSUES_TOKEN,
 * CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, and the secrets named in the config.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { mdbTokenRequest } from '../../pipeline/mdbApi.ts';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths.ts';
import { ISSUES_REPO } from '../agents/lib/github.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';
import { reportTokenVia } from './mcp-token-via.ts';

export const HEALTH_ISSUE_TITLE = 'Daily health check: something needs attention';
/** A token this close to its expiry (or past it) is flagged. */
export const EXPIRY_WARN_DAYS = 30;
/** The last 24 hours count as a spike at this many times the 7-day daily average… */
export const SPIKE_FACTOR = 3;
/** …and at least this many errors, so 0 → 2 isn't a spike. */
export const SPIKE_MIN_ERRORS = 20;
export const VERCEL_PROJECT = 'atlas';
const VERCEL_CLI = 'vercel@68.9.0';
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

/** The Vercel CLI's JSON answer → hourly buckets (the count column is the one ending in _count). */
export function parseMetrics(json: string): ErrorBucket[] {
  const data = (JSON.parse(json) as { data?: Record<string, unknown>[] }).data ?? [];
  return data.map(row => {
    const key = Object.keys(row).find(k => k !== 'timestamp' && typeof row[k] === 'number');
    return { timestamp: String(row.timestamp), count: key ? Number(row[key]) : 0 };
  });
}

async function readErrors(now: number): Promise<ErrorReport | string> {
  // Outside Actions (CI unset) a local `vercel login` answers instead, for a hand dry run.
  if (!process.env.VERCEL_TOKEN && process.env.CI) return 'not checked: no VERCEL_TOKEN secret';
  const args = ['-y', VERCEL_CLI, 'metrics', 'vercel.function_invocation.count', '--query', 'httpStatus >= 500',
    '--since', '8d', '--granularity', '1h', '--limit', '1', '-p', VERCEL_PROJECT, '--format=json', '--non-interactive',
    ...(process.env.VERCEL_SCOPE ? ['--scope', process.env.VERCEL_SCOPE] : [])];
  try {
    const { stdout } = await promisify(execFile)('npx', args, { timeout: 120_000, maxBuffer: 8 << 20 });
    return errorSpike(parseMetrics(stdout), now);
  } catch (error) {
    // The CLI's message can name the project or a URL, never the token; keep only its first line.
    return `not checked: the Vercel metrics query failed (${String(error instanceof Error ? error.message : error).split('\n')[0].slice(0, 160)})`;
  }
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
async function readMissingRecords(now: number): Promise<string[] | string> {
  const token = process.env.ATLAS_INTERNAL_READ_TOKEN;
  if (!token) return 'not checked: no ATLAS_INTERNAL_READ_TOKEN';
  try {
    const res = await fetch(`${DEFAULT_R2_PUBLIC_URL}/atlas/release-history.json`, timed());
    if (!res.ok) return `not checked: the release list answered HTTP ${res.status}`;
    const history = await res.json() as PublishedRelease[];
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

export function recordLine(missing: readonly string[] | string): string {
  if (typeof missing === 'string') return `Release change records: ${missing}.`;
  return missing.length ? `Release change records: none for ${missing.join(', ')}.` : 'Release change records: every kept release has one.';
}

// ---------- Report and issue ----------

export function problemMarker(problems: readonly string[]): string {
  return `<!-- health-problems: ${[...problems].sort().join(' | ')} -->`;
}
export function markerProblems(body: string | null | undefined): string[] {
  const m = /<!-- health-problems: (.*?) -->/.exec(body ?? '');
  return m && m[1] ? m[1].split(' | ') : [];
}


export function errorLine(errors: ErrorReport | string): string {
  if (typeof errors === 'string') return `Site server errors: ${errors}.`;
  return `Site server errors (5xx) in the last 24 hours: ${errors.last24h}, against a daily average of ${errors.priorDailyAverage.toFixed(1)} over the 7 days before${errors.spike ? ' (spike)' : ''}.`;
}

export function reportBody(problems: readonly string[], errors: ErrorReport | string, results: readonly CredentialResult[], now: number, runUrl?: string, missingRecords: readonly string[] | string = 'not checked'): string {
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
  const [errors, results, missingRecords] = await Promise.all([readErrors(now), Promise.all(loadCredentials().map(checkOne)), readMissingRecords(now)]);
  const problems = [
    ...(typeof errors !== 'string' && errors.spike ? [`Site server errors spiked: ${errors.last24h} in the last 24 hours, against ${errors.priorDailyAverage.toFixed(1)} a day the week before`] : []),
    ...(typeof missingRecords === 'string' ? [] : missingRecords.map(id => `${id} has no change record, and can't get one once it is pruned`)),
    ...results.map(r => credentialProblem(r, now)).filter((p): p is string => p !== null),
  ];
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const body = reportBody(problems, errors, results, now, runUrl, missingRecords);
  console.log(body);
  if (process.env.GITHUB_STEP_SUMMARY) (await import('node:fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${body}\n`);

  // CIV-5856: from Dec 30, 2026, one issue with how hosted MCP tokens arrive. It never stops the health check's own issue.
  await reportTokenVia(now, dryRun).catch(e => { console.error(`MCP ?key= count not filed: ${e instanceof Error ? e.message : 'error'}`); process.exitCode = 1; });

  const open = dryRun ? null : await findOpenIssueByTitle(HEALTH_ISSUE_TITLE);
  const action = oneIssueAction(problems, open ? markerProblems(open.body) : null);
  if (dryRun) { console.log(`\nDry run: would ${action === 'none' ? 'do nothing' : `${action} the issue`} (open issues not read).`); return; }
  const run = runUrl ? ` Run: ${runUrl}` : '';
  await applyIssueAction(action, { title: HEALTH_ISSUE_TITLE, body, open, updateNote: `Now: ${problems.join('; ')}.${run}`, closeNote: `Nothing needs attention now.${run}` });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
