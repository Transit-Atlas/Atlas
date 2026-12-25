/**
 * CIV-4222 (Ryan, 2026-12-05: "I think we should record the chats calls somehow no?"; "keep in mind what is best for
 * analytics and debugging"): every atlas-studio tool call is recorded, on the hosted server (its D1 call log) and on the
 * Mac's local server (a JSON-lines file per month), with the app that called (MCP initialize clientInfo), the arguments,
 * whether it worked and the error, the time it took and the server version. The internal MCP page totals them.
 *
 * Keeping them (Ryan, 2026-12-05: "I think sure 12 months for external and infinitely for internal.", picked 1): calls
 * from our own chats and test runs are kept forever; a call through a tester's link is deleted 12 months after it was
 * made (docs/legal/PRIVACY.md #mcp).
 */
import { TAGS_SQL, type McpTagsKey } from './mcpInclude';
import { countedCall } from './mcpLinks';
import { MCP_TOOL_CHART_NAMES, MCP_TOOL_CHART_NAMES_MOST_CALLED } from './mcpTesters';

/** The app named in initialize, as far as the log keeps it. */
export interface McpClientInfo { name: string | null; version: string | null }
const CLIENT_NAME_MAX = 80;
const CLIENT_VERSION_MAX = 40;
export function clientInfoFrom(info: unknown): McpClientInfo {
  const i = (info ?? {}) as { name?: unknown; version?: unknown };
  const cut = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  return { name: cut(i.name, CLIENT_NAME_MAX), version: cut(i.version, CLIENT_VERSION_MAX) };
}

/** Bytes as base64url, no padding (the hosted MCP's session IDs and link tokens). */
export const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * The hosted server keeps no sessions, so the session id it hands back carries the app (CIV-3192: "claude-<random>"),
 * and now its name and version after a dot ("claude-<random>.<base64url JSON>"), for the call log.
 */
const b64urlText = (text: string) => b64url(new TextEncoder().encode(text));
const textOfB64url = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
export const sessionClientSuffix = (info: McpClientInfo) => (info.name || info.version ? `.${b64urlText(JSON.stringify([info.name, info.version]))}` : '');
export function clientInfoOfSession(id: string | null): McpClientInfo {
  const tail = id?.split('.')[1];
  if (!tail) return { name: null, version: null };
  try {
    const [name, version] = JSON.parse(textOfB64url(tail)) as unknown[];
    return clientInfoFrom({ name, version });
  } catch { return { name: null, version: null }; }
}

/** One app and tool's calls, as the hosted server's GET /admin/calls answers and the local log is added up. */
/** errors: failures only; badInput: answers to input the tool couldn't take (no such agency, route or stop), CIV-5198 (#1523). */
export interface McpCallGroup { client: string | null; tool: string; /** CIV-5501: the Atlas Studio version that answered (null before it was logged). */ version?: string | null; /** CIV-5502: the Include tags, as a key (absent from a server deployed before it). */ tags?: McpTagsKey | null; calls: number; errors: number; badInput: number; totalMs: number; maxMs: number }
/** Where the page's call totals came from: hosted and local, each null when it couldn't be read. */
export interface McpCallsResponse { hosted: McpCallGroup[] | null; local: McpCallGroup[] | null; /** CIV-5498: each version's build date (YYYY-MM-DD, its commit's date), where the dev server could read it. */ builtOn?: Record<string, string>; /** CIV-5978: the start (ISO time) of the window the totals cover; absent for all time (or a hosted server deployed before it). */ since?: string }

/** CIV-5498: the commit a stamped version names ("0.33.8+eca491f" -> "eca491f"), or null for a bare version. */
export const versionCommit = (version: string | null | undefined): string | null => /\+([0-9a-f]{7,40})$/.exec(version ?? '')?.[1] ?? null;

/** The hosted server's totals per app and tool (client_name is null on calls logged before CIV-4222). */
/** CIV-5502: each group also by its link's Include tags, so the page's Include picks can filter it. */
/** One query for both windows: our own checks are left out (CIV-5974), and `also` adds conditions with AND, never by editing the text. */
const callGroupsSql = (...also: string[]): string => `SELECT client_name AS client, tool, COUNT(*) AS calls, SUM(CASE WHEN ok = 0 AND COALESCE(bad_input, 0) = 0 THEN 1 ELSE 0 END) AS errors, SUM(COALESCE(bad_input, 0)) AS badInput, SUM(ms) AS totalMs, MAX(ms) AS maxMs, server_version AS version, ${TAGS_SQL} AS tags FROM calls c LEFT JOIN testers t ON t.name = c.tester WHERE ${[countedCall(), ...also].join(' AND ')} GROUP BY client_name, tool, server_version, tags`;
export const CALL_GROUPS_SQL = callGroupsSql();

/** CIV-5978: CALL_GROUPS_SQL over calls from a time on (bound as its one parameter), for the tools chart's day window. */
export const CALL_GROUPS_SINCE_SQL = callGroupsSql('c.at >= ?');
/** CIV-5978: a `since` the call routes accept (an ISO time, as the logs record it), else null. */
export const callsSinceOf = (v: string | null | undefined): string | null => (v && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(v) ? v : null);

/** CIV-5529: each hosted link's calls per app (client_name; null before CIV-4222), for its card's app breakdown. */
export const LINK_APPS_SQL = `SELECT tester, client_name AS client, COUNT(*) AS calls FROM calls WHERE ${countedCall('')} GROUP BY tester, client_name`;

/** A line of the local server's call log (_reports/mcp-calls/<YYYY-MM>.jsonl in the main checkout). */
export interface McpLocalCall { at: string; client: string | null; clientVersion: string | null; tool: string; args: unknown; questionId: string | null; ok: boolean; /** CIV-5198: the error answered the input (absent on older lines). */ badInput?: boolean; error: string | null; ms: number; serverVersion: string }

export function groupCalls(calls: Iterable<Pick<McpLocalCall, 'client' | 'tool' | 'ok' | 'badInput' | 'ms'> & { serverVersion?: string | null }>, tagsOf?: (client: string | null) => McpTagsKey): McpCallGroup[] {
  const groups = new Map<string, McpCallGroup>();
  for (const c of calls) {
    const tags = tagsOf ? tagsOf(c.client) : null;
    const key = `${c.client ?? ''}\u001f${c.tool}\u001f${c.serverVersion ?? ''}\u001f${tags ?? ''}`;
    const g = groups.get(key) ?? { client: c.client, tool: c.tool, version: c.serverVersion ?? null, ...(tags ? { tags } : {}), calls: 0, errors: 0, badInput: 0, totalMs: 0, maxMs: 0 };
    g.calls++; if (!c.ok) { if (c.badInput) g.badInput++; else g.errors++; } g.totalMs += c.ms; g.maxMs = Math.max(g.maxMs, c.ms);
    groups.set(key, g);
  }
  return [...groups.values()];
}

export interface McpCallTotal { key: string | null; calls: number; errors: number; badInput: number; averageMs: number; maxMs: number }
/** Totals by app (`client`), tool or Atlas Studio version (CIV-5501), busiest first; an app or version missing from the log is null. */
export function callTotals(groups: readonly McpCallGroup[], by: 'client' | 'tool' | 'version'): McpCallTotal[] {
  const out = new Map<string | null, { calls: number; errors: number; badInput: number; totalMs: number; maxMs: number }>();
  for (const g of groups) {
    const k = by === 'client' ? g.client : by === 'version' ? (g.version ?? null) : g.tool;
    const t = out.get(k) ?? { calls: 0, errors: 0, badInput: 0, totalMs: 0, maxMs: 0 };
    t.calls += Number(g.calls); t.errors += Number(g.errors); t.badInput += Number(g.badInput ?? 0); t.totalMs += Number(g.totalMs); t.maxMs = Math.max(t.maxMs, Number(g.maxMs));
    out.set(k, t);
  }
  return [...out].map(([key, t]) => ({ key, calls: t.calls, errors: t.errors, badInput: t.badInput, averageMs: t.calls ? t.totalMs / t.calls : 0, maxMs: t.maxMs }))
    .sort((a, b) => b.calls - a.calls);
}

/**
 * CIV-7285 (Ryan: "what if we only label like 5 of these then the rest show on hover u know"): which tools the chart names,
 * in the order their names are placed: the MCP_TOOL_CHART_NAMES_MOST_CALLED most-called, then the slowest on average until
 * MCP_TOOL_CHART_NAMES are picked.
 */
export function toolsToName(tools: readonly McpCallTotal[]): string[] {
  const busiest = [...tools].sort((a, b) => b.calls - a.calls).slice(0, MCP_TOOL_CHART_NAMES_MOST_CALLED);
  const slowest = tools.filter(t => !busiest.includes(t)).sort((a, b) => b.averageMs - a.averageMs);
  return [...busiest, ...slowest].slice(0, MCP_TOOL_CHART_NAMES).map(t => t.key ?? '');
}

/**
 * Ryan, on the Calls by app table ("What is t", picked 1): apps with this many calls or fewer share one "Other" row (key
 * MCP_OTHER_APPS_KEY), so a one-off test client doesn't take a row of its own.
 */
export const MCP_OTHER_APPS_MAX_CALLS = 2;
export const MCP_OTHER_APPS_KEY = 'other';
export function withOtherApps(rows: readonly McpCallTotal[]): McpCallTotal[] {
  const few = rows.filter(r => r.calls <= MCP_OTHER_APPS_MAX_CALLS);
  if (few.length < 2) return [...rows];
  const calls = few.reduce((n, r) => n + r.calls, 0);
  const other: McpCallTotal = {
    key: MCP_OTHER_APPS_KEY,
    calls,
    errors: few.reduce((n, r) => n + r.errors, 0),
    badInput: few.reduce((n, r) => n + r.badInput, 0),
    averageMs: calls ? few.reduce((n, r) => n + r.averageMs * r.calls, 0) / calls : 0,
    maxMs: Math.max(...few.map(r => r.maxMs)),
  };
  return [...rows.filter(r => r.calls > MCP_OTHER_APPS_MAX_CALLS), other];
}

/**
 * CIV-5773 (Ryan: "we still have the same versionmultiple times omfg"): one row per version ("0.33.8"), its builds
 * ("0.33.8+eca491f", ...) folded inside, newest version first. Built from the hosted server's calls only: the local test
 * log's builds never reach it (one per chat's worktree, CIV-5773's 85 builds of 0.33.7).
 */
export interface McpVersionBuild extends McpCallTotal { built: string | null }
export interface McpVersionRow extends McpCallTotal { builds: McpVersionBuild[]; built: string | null }
/** "0.33.8" newest first, by each number in turn; null (calls before version tracking) last. */
export function compareVersionsNewestFirst(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
}
export function hostedVersionRows(hosted: readonly McpCallGroup[], builtOn: Record<string, string> = {}): McpVersionRow[] {
  const byVersion = new Map<string | null, McpVersionBuild[]>();
  for (const b of callTotals(hosted, 'version')) {
    const v = b.key == null ? null : b.key.split('+')[0];
    byVersion.set(v, [...(byVersion.get(v) ?? []), { ...b, built: b.key ? builtOn[b.key] ?? null : null }]);
  }
  return [...byVersion].map(([key, builds]) => {
    const calls = builds.reduce((n, b) => n + b.calls, 0);
    const built = builds.map(b => b.built).filter((d): d is string => d != null).sort().at(-1) ?? null;
    return {
      key, calls, built,
      errors: builds.reduce((n, b) => n + b.errors, 0), badInput: builds.reduce((n, b) => n + b.badInput, 0),
      averageMs: calls ? builds.reduce((n, b) => n + b.averageMs * b.calls, 0) / calls : 0, maxMs: Math.max(0, ...builds.map(b => b.maxMs)),
      builds: builds.sort((a, b) => (b.built ?? '').localeCompare(a.built ?? '') || b.calls - a.calls),
    };
  }).sort((a, b) => compareVersionsNewestFirst(a.key, b.key));
}

