/**
 * CIV-5856: whether any hosted MCP link still sends its token as ?key= in the address. Each call logs only how its token
 * arrived (calls.token_via: path, header or query). From TOKEN_VIA_DUE the daily health check files one issue with the
 * counts, so nobody has to remember it: zero means ?key= can be removed. Read only; one issue, ever (open or closed).
 * The code repo's run logs are public, so link names go only in the private issue.
 */
import { readFileSync } from 'node:fs';
import { githubRepoFetch } from '../agents/lib/github.ts';

export const TOKEN_VIA_DUE = '2026-12-30';
export const TOKEN_VIA_TITLE = 'Hosted MCP: does any link still use ?key= in its address?';
/** Every call, our own checks included: a check that uses ?key= would break too. */
export const TOKEN_VIA_SQL = 'SELECT token_via AS via, tester, COUNT(*) AS calls, MIN(at) AS first FROM calls WHERE token_via IS NOT NULL GROUP BY token_via, tester';

export interface TokenViaRow { via: string; tester: string; calls: number; first: string }

export const tokenViaDue = (now: number): boolean => new Date(now).toISOString().slice(0, 10) >= TOKEN_VIA_DUE;

const total = (rows: readonly TokenViaRow[], via: string) => rows.filter(r => r.via === via).reduce((n, r) => n + r.calls, 0);

/** The issue's text. No logged call at all is never read as zero use. */
export function tokenViaBody(rows: readonly TokenViaRow[]): string {
  const query = rows.filter(r => r.via === 'query');
  const since = rows.map(r => r.first).sort()[0]?.slice(0, 10);
  const verdict = !rows.length
    ? 'No call has logged how its token arrived, so this says nothing about ?key=. Check that the logging is deployed (migration 0012_token_via.sql) before removing anything.'
    : query.length
      ? `**${total(rows, 'query')} calls used ?key=**, from: ${query.map(r => `${r.tester} (${r.calls})`).join(', ')}. Move these to a header or the normal link before removing it.`
      : '**No call used ?key=.** It can be removed from `workers/atlas-mcp/src/linkToken.ts` (CIV-5856).';
  return [
    verdict,
    ...(rows.length ? ['', `Calls since ${since}: ${total(rows, 'path')} by the link's path, ${total(rows, 'header')} by a header, ${total(rows, 'query')} by ?key=.`,
      '', 'A link nobody called in that time is not counted.'] : []),
    '', 'Filed once by the daily health check (CIV-5856).',
  ].join('\n');
}

async function readTokenVia(): Promise<TokenViaRow[]> {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim(), account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!token || !account) throw new Error('no Cloudflare token or account');
  const id = /"database_id":\s*"([0-9a-f-]{36})"/.exec(readFileSync('workers/atlas-mcp/wrangler.jsonc', 'utf8'))?.[1];
  if (!id) throw new Error('no database_id in wrangler.jsonc');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: TOKEN_VIA_SQL }), signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`the call log answered HTTP ${res.status}`);
  const rows = ((await res.json()) as { success?: boolean; result?: Array<{ results?: TokenViaRow[] }> }).result?.[0]?.results;
  if (!Array.isArray(rows)) throw new Error('the call log gave no rows');
  return rows;
}

/** Whether the issue was ever filed, open or closed: newest first from the due date, so a closed one is never filed again. */
async function alreadyFiled(): Promise<boolean> {
  for (let page = 1; ; page++) {
    const issues = (await (await githubRepoFetch(`/issues?state=all&since=${TOKEN_VIA_DUE}T00:00:00Z&per_page=100&page=${page}`)).json()) as { title: string; pull_request?: unknown }[];
    if (issues.some(i => !i.pull_request && i.title === TOKEN_VIA_TITLE)) return true;
    if (issues.length < 100) return false;
  }
}

export async function reportTokenVia(now: number, dryRun: boolean): Promise<void> {
  if (!tokenViaDue(now) && !dryRun) return;
  if (!dryRun && await alreadyFiled()) return;
  const rows = await readTokenVia();
  console.log(`MCP tokens: ${total(rows, 'path')} calls by path, ${total(rows, 'header')} by header, ${total(rows, 'query')} by ?key=.`);
  if (dryRun) { console.log(`Dry run: the ?key= issue is ${tokenViaDue(now) ? 'due' : `due on ${TOKEN_VIA_DUE}`}.`); return; }
  const { number } = (await (await githubRepoFetch('/issues', { method: 'POST', body: JSON.stringify({ title: TOKEN_VIA_TITLE, body: tokenViaBody(rows) }) })).json()) as { number: number };
  console.log(`Opened #${number}.`);
}
