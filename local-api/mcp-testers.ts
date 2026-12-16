/**
 * Local only: the hosted MCP pilot's testers and their calls, for the MCP page's Testers section. Asks the pilot Worker's
 * admin API with the admin token from its credentials file on this Mac (~/Developer/Credentials/Atlas Studio MCP admin for
 * Atlas.env, ADMIN_TOKEN only). Reads the list (GET /admin/testers) and one tester's log (GET .../log). CIV-2202 (Ryan,
 * 2026-11-24): also makes a tester's link (POST ?make=<name> → POST /admin/testers) and stops one (POST ?stop=<name> →
 * POST /admin/testers/<name>/revoke). The new link goes back to the page once and is never logged or kept here. Without
 * the token it answers `available: false`. The token never leaves this process.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fillDays, MCP_LINK_USAGE_DAYS, MCP_PILOT_ORIGIN, MCP_TESTERS_CHANGE_HEADER, MCP_TESTER_CALLS_SHOWN, MCP_USAGE_DAYS, MCP_USAGE_LOG_LIMIT, shiftDay, usageDay, usageFromCalls, type McpTester, type McpTesterCall, type McpUsageDay, type McpUsageResponse } from '../shared/mcpTesters.js';

import { MCP_AGENCY_CALLS_SHOWN, MCP_EXTERNAL_QUESTIONS_SHOWN, offsetOf, type McpLinkChange } from '../shared/mcpLinks.js';
import { localCallGroups } from '../mcp/localCallLog.js';
import { tagsOfLink, type McpTagsKey } from '../shared/mcpInclude.js';
import { callsSinceOf, versionCommit, type McpCallGroup, type McpCallsResponse } from '../shared/mcpCallLog.js';
import { MCP_OVERVIEW_READ_DAYS, type McpOverviewResponse, type McpOverviewRow } from '../shared/mcpOverview.js';
import { isLocalOrigin, isLocalRequest } from './localOnly.js';
import { execFileSync } from 'node:child_process';

const TOKEN_FILE = join(homedir(), 'Developer/Credentials/Atlas Studio MCP admin for Atlas.env');

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

function adminToken(): string | null {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN;
  if (!existsSync(TOKEN_FILE)) return null;
  const m = readFileSync(TOKEN_FILE, 'utf8').match(/^\s*(?:export\s+)?ADMIN_TOKEN\s*=\s*['"]?([^'"\s]+)/m);
  return m?.[1] ?? null;
}

/**
 * Calls and questions per day for the MCP page's usage chart. Asks the server's daily count (GET /admin/usage); a server
 * deployed before it answers 404, and then the days are added up from every tester's call log (up to
 * MCP_USAGE_LOG_LIMIT calls each, so a busier log is missing its oldest calls and the answer says it isn't complete).
 */
export async function usage(get: (path: string) => Promise<Response>, today: Date = new Date()): Promise<McpUsageResponse> {
  // Every day of the chart, from MCP_USAGE_DAYS - 1 days ago to today (Toronto time), a day with no calls as 0.
  const until = usageDay(today);
  const since = shiftDay(until, -(MCP_USAGE_DAYS - 1));
  const daily = await get('/admin/usage');
  if (daily.ok) {
    const body = await daily.json() as { days: McpUsageDay[]; byTags?: Record<McpTagsKey, McpUsageDay[]> };
    const byTags = body.byTags && Object.fromEntries(Object.entries(body.byTags).map(([key, days]) => [key, fillDays(days, since, until)]));
    return { available: true, days: fillDays(body.days, since, until), ...(byTags ? { byTags } : {}), complete: true };
  }
  if (daily.status !== 404) return { available: false };
  const list = await get('/admin/testers');
  if (!list.ok) return { available: false };
  const { testers } = await list.json() as { testers: McpTester[] };
  const logs = await Promise.all(testers.map(async t => {
    const res = await get(`/admin/testers/${encodeURIComponent(t.name)}/log?limit=${MCP_USAGE_LOG_LIMIT}`);
    return res.ok ? ((await res.json()) as { calls: McpTesterCall[] }).calls : null;
  }));
  if (logs.some(l => l == null)) return { available: false };
  const days = fillDays(usageFromCalls(logs.flatMap(l => l!)), since, until);
  // CIV-5502: each link's calls go under its Include tags.
  const keys = [...new Set(testers.map(t => tagsOfLink(t.kind, t.automated)))];
  const byTags = Object.fromEntries(keys.map(key => [key, fillDays(usageFromCalls(testers.flatMap((t, i) => (tagsOfLink(t.kind, t.automated) === key ? logs[i]! : []))), since, until)]));
  return { available: true, days, byTags, complete: logs.every(l => l!.length < MCP_USAGE_LOG_LIMIT) };
}

/**
 * CIV-5591: the MCP Analytics page's key figures (GET /admin/overview). A server deployed before it answers 404, and then the
 * rows are built from every tester's call log, but only when no log reached MCP_USAGE_LOG_LIMIT: a cut-off log would make
 * a figure wrong, so the answer is then unavailable and the page shows no tiles.
 */
export async function overview(get: (path: string) => Promise<Response>, today: Date = new Date()): Promise<McpOverviewResponse> {
  const res = await get('/admin/overview');
  if (res.ok) return await res.json() as McpOverviewResponse;
  if (res.status !== 404) return { available: false };
  const list = await get('/admin/testers');
  if (!list.ok) return { available: false };
  const { testers } = await list.json() as { testers: McpTester[] };
  const logs = await Promise.all(testers.map(async t => {
    const r = await get(`/admin/testers/${encodeURIComponent(t.name)}/log?limit=${MCP_USAGE_LOG_LIMIT}`);
    return r.ok ? ((await r.json()) as { calls: McpTesterCall[] }).calls : null;
  }));
  if (logs.some(l => l == null || l.length >= MCP_USAGE_LOG_LIMIT)) return { available: false };
  // The worker's read start (usageSince): midnight UTC a day before the first Toronto day needed.
  const since = `${shiftDay(usageDay(today), -MCP_OVERVIEW_READ_DAYS)}T00:00:00.000Z`;
  const rows = new Map<string, McpOverviewRow>();
  const before = new Set<string>();
  testers.forEach((t, i) => {
    const tags = tagsOfLink(t.kind, t.automated);
    for (const c of logs[i]!) {
      if (new Date(c.at).getTime() < Date.parse(since)) { before.add(t.name); continue; }
      const hour = new Date(c.at).toISOString().slice(0, 13);
      const key = JSON.stringify([hour, t.name, c.question_id ?? null]);
      const row = rows.get(key) ?? { hour, tester: t.name, q: c.question_id ?? null, tags, calls: 0 };
      row.calls++;
      rows.set(key, row);
    }
  });
  return { available: true, today: usageDay(today), rows: [...rows.values()], before: [...before] };
}

/**
 * CIV-5530: one link's calls and questions per day, the last MCP_LINK_USAGE_DAYS Toronto days (a day with none as 0), from its
 * call log by the same rule as the page's usage chart (usageFromCalls). Not complete where the log reached its limit.
 */
export async function linkUsage(get: (path: string) => Promise<Response>, name: string, today: Date = new Date()): Promise<McpUsageResponse> {
  const until = usageDay(today);
  const since = shiftDay(until, -(MCP_LINK_USAGE_DAYS - 1));
  const res = await get(`/admin/testers/${encodeURIComponent(name)}/log?limit=${MCP_USAGE_LOG_LIMIT}`);
  if (!res.ok) return { available: false };
  const calls = ((await res.json()) as { calls: McpTesterCall[] }).calls;
  const days = fillDays(usageFromCalls(calls.filter(c => usageDay(c.at) >= since)), since, until);
  return { available: true, days, complete: calls.length < MCP_USAGE_LOG_LIMIT };
}

/**
 * Changes a link from the MCP page (CIV-2202, CIV-4222, CIV-4237): make, stop, its settings (kind, daily cap, an Internal
 * link's full link), rename, and add or remove a row. The page sends a JSON body (McpLinkChange), so a full link never sits
 * in a URL. Only a POST from the MCP page itself: it must carry MCP_TESTERS_CHANGE_HEADER and a localhost origin (a browser
 * always names one on a POST), so another site open in the browser can't make a link and read it.
 */
export async function change(request: Request, send: (path: string, body?: unknown, method?: 'POST' | 'DELETE') => Promise<Response>): Promise<Response> {
  const origin = request.headers.get('origin');
  if (request.headers.get(MCP_TESTERS_CHANGE_HEADER) !== '1' || !origin || !isLocalOrigin(origin)) return json({ error: 'Refused' }, 403);
  const c = await request.json().catch(() => null) as McpLinkChange | null;
  if (!c || typeof c.name !== 'string') return json({ error: 'Not found' }, 404);
  const at = `/admin/testers/${encodeURIComponent(c.name)}`;
  let res: Response;
  let answer: (body: Record<string, unknown>) => unknown;
  switch (c.action) {
    case 'make':
      res = await send('/admin/testers', { name: c.name, kind: c.kind, dailyCap: c.dailyCap ?? null, ...(c.expiresDays !== undefined ? { expiresDays: c.expiresDays } : {}) });
      answer = b => ({ name: b.name, link: b.link });
      break;
    case 'stop':
      res = await send(`${at}/revoke`);
      answer = b => ({ revoked: b.revoked === true });
      break;
    case 'settings': {
      // Only the fields the page sent change; a blank cap (null) means the shared one.
      const body: Record<string, unknown> = {};
      if (c.kind !== undefined) body.kind = c.kind;
      if (c.dailyCap !== undefined) body.dailyCap = c.dailyCap;
      if (c.link !== undefined) body.link = c.link;
      if (c.automated !== undefined) body.automated = c.automated;
      res = await send(`${at}/settings`, body);
      answer = b => ({ updated: b.updated === true });
      break;
    }
    case 'rename':
      res = await send(`${at}/rename`, { to: c.to });
      answer = b => ({ updated: b.renamed === true });
      break;
    case 'addRow':
      res = await send(`${at}/rows`, { city: c.city, kinds: c.kinds });
      answer = b => ({ updated: b.added === true });
      break;
    case 'removeRow':
      res = await send(`${at}/rows/${Number(c.id)}`, undefined, 'DELETE');
      answer = b => ({ updated: b.removed === true });
      break;
    default:
      return json({ error: 'Not found' }, 404);
  }
  const body = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) return json({ error: typeof body.error === 'string' ? body.error : null }, res.status);
  return json(answer(body));
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (!isLocalRequest(request.headers)) return json({ error: 'Refused' }, 403); // CIV-6079: reads too, not only changes
    const token = adminToken();
    const params0 = new URL(request.url).searchParams;
    // CIV-4222: every call's totals per app and tool, hosted (GET /admin/calls) and this Mac's local server's log.
    if (params0.has('calls') && request.method === 'GET') {
      // CIV-5978: `since` for the tools chart's day window. Claimed only when the hosted server applied it too (it echoes it;
      // one deployed before doesn't), so a window never mixes windowed and all-time totals.
      let since = callsSinceOf(params0.get('since'));
      let hosted: McpCallGroup[] | null = null;
      if (token) {
        try {
          const res = await fetch(`${MCP_PILOT_ORIGIN}/admin/calls${since ? `?since=${encodeURIComponent(since)}` : ''}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
          if (res.ok) {
            const body = (await res.json()) as { groups: McpCallGroup[]; since?: string };
            hosted = body.groups;
            if (since && body.since !== since) since = null;
          }
        } catch { hosted = null; }
      }
      let local: McpCallGroup[] | null = null;
      try { local = localCallGroups(undefined, since); } catch { local = null; }
      // CIV-5498 (Ryan: "what is the difference idgi" on two 0.33.8 builds): each version's build date, its commit's date.
      const builtOn: Record<string, string> = {};
      for (const v of new Set([...(hosted ?? []), ...(local ?? [])].map(g => g.version).filter((v): v is string => !!v))) {
        const sha = versionCommit(v);
        if (!sha) continue;
        try { const d = execFileSync('git', ['show', '-s', '--format=%cs', sha], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) builtOn[v] = d; } catch { /* a commit this checkout doesn't have */ }
      }
      return json({ hosted, local, builtOn, ...(since ? { since } : {}) } satisfies McpCallsResponse);
    }
    if (!token) return json({ available: false });
    if (request.method === 'POST') {
      const post = (path: string, body?: unknown, method: 'POST' | 'DELETE' = 'POST') => fetch(`${MCP_PILOT_ORIGIN}${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
      try { return await change(request, post); } catch { return json({ error: null }, 502); }
    }
    const params = new URL(request.url).searchParams;
    if (params.has('usage')) {
      const get = (path: string) => fetch(`${MCP_PILOT_ORIGIN}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
      const one = params.get('name');
      try { return json(one ? await linkUsage(get, one) : await usage(get)); } catch { return json({ available: false }); }
    }
    if (params.has('overview')) {
      const get = (path: string) => fetch(`${MCP_PILOT_ORIGIN}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
      try { return json(await overview(get)); } catch { return json({ available: false }); }
    }
    const name = params.get('name');
    // CIV-4237: the Agency links' latest calls (GET /admin/agency-calls).
    // CIV-5775: the questions External links asked (GET /admin/questions); CIV-5772: a page at a time, by offset.
    const path = params.has('externalQuestions') ? `/admin/questions?limit=${MCP_EXTERNAL_QUESTIONS_SHOWN}&offset=${offsetOf(params.get('offset'))}` : params.has('agencyCalls') ? `/admin/agency-calls?limit=${MCP_AGENCY_CALLS_SHOWN}` : name ? `/admin/testers/${encodeURIComponent(name)}/log?limit=${MCP_TESTER_CALLS_SHOWN}` : '/admin/testers?links=1'; // the MCP page shows Internal links' full links
    try {
      const res = await fetch(`${MCP_PILOT_ORIGIN}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return json({ available: false, status: res.status });
      return json({ available: true, ...(await res.json() as object) });
    } catch {
      return json({ available: false });
    }
  },
};
