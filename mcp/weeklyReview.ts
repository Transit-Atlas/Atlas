/**
 * CIV-1853 (Ryan OK'd, 2026-11-18): once a week, review the questions testers asked the hosted MCP pilot; ones answered
 * wrong join the standing test set in QUESTIONS.md ("From the pilot log"). This script only reads: it fetches the last
 * 7 days of calls through the pilot's admin API (the token from its credentials file on this Mac, as local-api/mcp-testers.ts
 * does) and writes a review sheet: the week's calls by release and client (failures, answer times, cold starts; CIV-5465),
 * then one section per question with each call's tool, arguments and answer. It pages back through every call in the period.
 *
 * The sheet holds testers' own questions, so it is written outside the repo (default /tmp/atlas-mcp-weekly-review.md)
 * and never committed. Questions copied into QUESTIONS.md are rewritten in the reviewer's words, with no tester's name.
 *
 *   npx tsx mcp/weeklyReview.ts [--days 7] [--out /tmp/atlas-mcp-weekly-review.md] [--include-internal]
 *
 * Internal links (kind Internal on the MCP page, CIV-4237) are left out unless --include-internal: their rounds are
 * already written up in Atlas-Internal (studies/mcp-rounds/, CIV-4855).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MCP_PILOT_ORIGIN, MCP_USAGE_LOG_LIMIT, type McpTester } from '../shared/mcpTesters';
import { MCP_LINK_KIND_KEPT } from '../shared/mcpLinks';
import { mcpAdminPath } from '../shared/rules/paths';
import { MCP_PRODUCT_NAME } from '../shared/pageNames';

export interface LoggedCall {
  id: number; at: string; tool: string; args: string; question: string | null; question_id?: string | null; ok: number; result: string; ms: number;
  /** CIV-5465: what the review also reads; empty on calls logged before each column existed. */
  bad_input?: number; release_id?: string | null; client_name?: string | null; client_version?: string | null; server_version?: string | null;
  result_chars?: number | null; cold?: number | null; colo?: string | null;
}
export interface ReviewQuestion { tester: string; question: string; firstAt: string; calls: LoggedCall[] }

const TOKEN_FILE = join(homedir(), 'Developer/Credentials/Atlas Studio MCP admin for Atlas.env');
/** The admin log endpoint's most calls per request; the review pages back with before=<id> until it passes its period. */
const LOG_LIMIT = MCP_USAGE_LOG_LIMIT;

/**
 * Groups one tester's calls into questions: calls sharing a question ID are one question (CIV-2145); calls from before
 * the ID existed, or sent without one, group by their question text; a call with neither stands alone.
 */
export function groupQuestions(tester: string, calls: LoggedCall[]): ReviewQuestion[] {
  const groups = new Map<string, ReviewQuestion>();
  for (const c of [...calls].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const key = c.question_id?.trim() ? `id:${c.question_id.trim()}\u001f${c.at.slice(0, 10)}` : c.question ? `q:${c.question.trim()}` : `call:${c.id}`;
    const g = groups.get(key);
    if (g) { g.calls.push(c); if (!g.question && c.question) g.question = c.question; }
    else groups.set(key, { tester, question: c.question ?? '', firstAt: c.at, calls: [c] });
  }
  return [...groups.values()];
}

/** The value at a fraction of the way through sorted numbers (0.5 the median), or null with none. */
const quantile = (sorted: number[], q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null);
const clientOf = (c: LoggedCall) => (c.client_name ? `${c.client_name}${c.client_version ? ` ${c.client_version}` : ''}` : '(unknown client)');

/**
 * CIV-5465: the week's calls by release and by client: how many, how many failed (and of those, on the input), and
 * the median and slowest-tenth answer time, so a regression in one release or one app shows.
 */
export function callSummary(calls: LoggedCall[]): string[] {
  if (!calls.length) return [];
  const table = (title: string, keyOf: (c: LoggedCall) => string) => {
    const groups = new Map<string, LoggedCall[]>();
    for (const c of calls) (groups.get(keyOf(c)) ?? groups.set(keyOf(c), []).get(keyOf(c))!).push(c);
    const rows = [...groups].sort((a, b) => b[1].length - a[1].length).map(([k, cs]) => {
      const ms = cs.map(c => Number(c.ms)).sort((a, b) => a - b);
      const failed = cs.filter(c => !Number(c.ok));
      return `| ${k} | ${cs.length} | ${failed.length} | ${failed.filter(c => Number(c.bad_input)).length} | ${quantile(ms, 0.5)} | ${quantile(ms, 0.9)} | ${cs.filter(c => Number(c.cold)).length} |`;
    });
    return [`### By ${title}`, '', `| ${title} | Calls | Failed | Of those, bad input | Median ms | 90th pct ms | Cold starts |`, '|---|---|---|---|---|---|---|', ...rows, ''];
  };
  return ['## Calls this week', '', ...table('release', c => c.release_id ?? '(none)'), ...table('client', clientOf)];
}

/** The review sheet: the week's calls by release and client, then one section per question, oldest first, each call's tool, arguments and answer. */
export function reviewSheet(questions: ReviewQuestion[], since: string): string {
  const out = [`# ${MCP_PRODUCT_NAME}: pilot questions since ${since.slice(0, 10)}`, '',
    'For each question, decide whether the answer was right by the rules at the top of QUESTIONS.md. Wrong ones go to its "From the pilot log" group, in your own words, with no tester name.', ''];
  out.push(...callSummary(questions.flatMap(q => q.calls)));
  if (!questions.length) out.push('No questions this week.');
  questions.sort((a, b) => a.firstAt.localeCompare(b.firstAt)).forEach((q, i) => {
    out.push(`## ${i + 1}. ${q.question || '(no question given)'}`, '', `${q.tester}, ${q.firstAt.slice(0, 16).replace('T', ' ')} UTC, ${q.calls.length} call${q.calls.length === 1 ? '' : 's'}`, '');
    for (const c of q.calls) {
      const about = [c.release_id, clientOf(c), `${c.ms} ms${Number(c.cold) ? ', cold start' : ''}`, c.result_chars != null ? `${c.result_chars} characters` : null].filter(Boolean).join(', ');
      out.push(`- \`${c.tool}\` ${c.args}${Number(c.ok) ? '' : Number(c.bad_input) ? ' (failed: bad input)' : ' (failed)'} (${about})`, '', '```', c.result, '```', '');
    }
  });
  return out.join('\n');
}

function adminToken(): string {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN;
  const m = existsSync(TOKEN_FILE) && readFileSync(TOKEN_FILE, 'utf8').match(/^\s*(?:export\s+)?ADMIN_TOKEN\s*=\s*['"]?([^'"\s]+)/m);
  if (!m) throw new Error(`No ADMIN_TOKEN in ${TOKEN_FILE}.`);
  return m[1];
}

async function admin<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${MCP_PILOT_ORIGIN}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/** CIV-5465: every call a link made since the date, newest first, a page at a time (no 500-call cap). */
async function callsSince(name: string, since: string, token: string): Promise<LoggedCall[]> {
  const out: LoggedCall[] = [];
  for (let before: number | null = null; ;) {
    const { calls } = await admin<{ calls: LoggedCall[] }>(`${mcpAdminPath('testers')}/${encodeURIComponent(name)}/log?limit=${LOG_LIMIT}${before ? `&before=${before}` : ''}`, token);
    out.push(...calls.filter(c => c.at >= since));
    const oldest = Math.min(...calls.map(c => c.id));
    // A server without before= would send the same page again; stop rather than loop.
    if (calls.length < LOG_LIMIT || calls.some(c => c.at < since) || (before != null && oldest >= before)) return out;
    before = oldest;
  }
}

async function main() {
  const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const days = Number(arg('--days') ?? 7);
  const outPath = arg('--out') ?? '/tmp/atlas-mcp-weekly-review.md';
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const token = adminToken();
  const { testers } = await admin<{ testers: McpTester[] }>(mcpAdminPath('testers'), token);
  const questions: ReviewQuestion[] = [];
  for (const t of testers) {
    if (t.kind === MCP_LINK_KIND_KEPT && !process.argv.includes('--include-internal')) continue;
    questions.push(...groupQuestions(t.name, await callsSince(t.name, since, token)));
  }
  writeFileSync(outPath, reviewSheet(questions, since));
  console.log(`${questions.length} question(s) since ${since.slice(0, 10)}: ${outPath}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); });
