/**
 * CIV-6676: what Atlas's Claude API keys spent, from Anthropic's cost report (the console's own figure), for the Build
 * stats card. Read by the daily counted job on this Mac with a read-only use of the organization's admin key, kept in the
 * keychain (service atlas-anthropic-admin-cost-read) and never printed. No key, or any failed read: null, and the job says
 * why, so the card never shows a partial or zero figure.
 */
import { execFileSync } from 'node:child_process';
import { costReportFigure, roundUsd, type ApiSpendFigure, type CostReportBucket } from '../shared/apiSpend.js';

export const COST_KEYCHAIN_SERVICE = 'atlas-anthropic-admin-cost-read';
/** The days the card covers, ending today. */
export const COST_DAYS = 30;
const API = 'https://api.anthropic.com/v1/organizations';

export function costKey(): string | null {
  try { return execFileSync('security', ['find-generic-password', '-s', COST_KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
}

type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Every page of a list endpoint; throws on any failed page. */
async function pages<T>(url: string, key: string, fetchFn: Fetch): Promise<T[]> {
  const out: T[] = [];
  let page: string | null = null;
  for (let i = 0; i < 50; i++) {
    const res = await fetchFn(page ? `${url}&page=${encodeURIComponent(page)}` : url, { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } });
    if (!res.ok) throw new Error(`${url.split('?')[0].split('/').pop()} answered ${res.status}`);
    const body = await res.json() as { data?: T[]; has_more?: boolean; next_page?: string | null };
    if (!Array.isArray(body.data)) throw new Error('the reply has no data');
    out.push(...body.data);
    if (!body.has_more || !body.next_page) return out;
    page = body.next_page;
  }
  throw new Error('too many pages');
}

/** One day of the usage report (/v1/organizations/usage_report/messages), grouped by model, context window and tier. */
export interface UsageBucket {
  starting_at: string;
  results: Array<{ model?: string | null; context_window?: string | null; service_tier?: string | null; inference_geo?: string | null; speed?: string | null; uncached_input_tokens?: number;
    cache_read_input_tokens?: number; output_tokens?: number; cache_creation?: Record<string, number> | null;
    server_tool_use?: { web_search_requests?: number } | null }>;
}
/** The cost report grouped by description: one line per model, context window, tier and token type. */
export interface CostLineBucket {
  starting_at: string;
  results: Array<{ amount: string; cost_type?: string | null; model?: string | null; context_window?: string | null; service_tier?: string | null; inference_geo?: string | null; speed?: string | null; token_type?: string | null }>;
}

/**
 * CIV-6676 (Strategy: Atlas spend only, the old atlas-mcp-tests key included by its key): an Atlas key outside Atlas's
 * workspaces is one named atlas-... in the Default workspace (no workspace id). Other projects' keys there stay out.
 */
export const isStrayAtlasKey = (k: { name: string; workspace_id?: string | null }): boolean => !k.workspace_id && /^atlas-/.test(k.name);

const tokenKinds = (r: UsageBucket['results'][number]): Array<[string, number]> => [
  ['uncached_input_tokens', r.uncached_input_tokens ?? 0], ['cache_read_input_tokens', r.cache_read_input_tokens ?? 0], ['output_tokens', r.output_tokens ?? 0],
  ...Object.entries(r.cache_creation ?? {}).map(([k, n]) => [`cache_creation.${k}`, n] as [string, number]),
];
/** One price line: every field the cost report prices by (model, context window, tier, data region, speed) and the token kind. */
type PriceFields = { model?: string | null; context_window?: string | null; service_tier?: string | null; inference_geo?: string | null; speed?: string | null };
const lineKey = (r: PriceFields, kind?: string | null) => `${r.model}|${r.context_window}|${r.service_tier}|${r.inference_geo}|${r.speed}|${kind}`;

/**
 * What some keys spent, by day, in US dollars: their tokens (usage report) at the price each token kind cost the whole
 * organization over the same days (cost report cents / usage report tokens), and web searches at the organization's cost
 * per search, so no price list is typed here. Null when any of it has no price to take: then the figure can't be exact,
 * and none is given.
 */
export function keysSpendByDay(keyUsage: readonly UsageBucket[], orgUsage: readonly UsageBucket[], orgCost: readonly CostLineBucket[]): Record<string, number> | null {
  const cents = new Map<string, number>();
  let searchCents = 0;
  let searches = 0;
  for (const b of orgUsage) for (const r of b.results) searches += r.server_tool_use?.web_search_requests ?? 0;
  for (const b of orgCost) for (const r of b.results) {
    if (r.cost_type === 'web_search') searchCents += Number(r.amount);
    if (r.cost_type !== 'tokens') continue;
    const k = lineKey(r, r.token_type);
    cents.set(k, (cents.get(k) ?? 0) + Number(r.amount));
  }
  const tokens = new Map<string, number>();
  for (const b of orgUsage) for (const r of b.results) for (const [kind, n] of tokenKinds(r)) {
    const k = lineKey(r, kind);
    tokens.set(k, (tokens.get(k) ?? 0) + n);
  }
  const byDay: Record<string, number> = {};
  for (const b of keyUsage) for (const r of b.results) {
    const date = b.starting_at.slice(0, 10);
    const searched = r.server_tool_use?.web_search_requests ?? 0;
    if (searched) {
      if (!searches || !Number.isFinite(searchCents)) return null;
      byDay[date] = (byDay[date] ?? 0) + (searchCents / searches) * searched / 100;
    }
    for (const [kind, n] of tokenKinds(r)) {
      if (!n) continue;
      const k = lineKey(r, kind);
      const c = cents.get(k), t = tokens.get(k);
      if (c == null || !t || !Number.isFinite(c)) return null;
      byDay[date] = (byDay[date] ?? 0) + (c / t) * n / 100;
    }
  }
  return byDay;
}

/** The card's figure for the last COST_DAYS days, or null (with a warning) when it can't be read whole. */
export async function readCostReport(now = new Date(), key = costKey(), fetchFn: Fetch = fetch as unknown as Fetch, warn: (s: string) => void = console.warn): Promise<ApiSpendFigure | null> {
  if (!key) { warn(`API spend: no admin key in the keychain (${COST_KEYCHAIN_SERVICE}); the card is left out.`); return null; }
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(end.getTime() - (COST_DAYS + 1) * 86_400_000);
  try {
    const workspaces = await pages<{ id: string; name: string }>(`${API}/workspaces?limit=100&include_archived=true`, key, fetchFn);
    const q = new URLSearchParams({ starting_at: start.toISOString(), ending_at: end.toISOString(), bucket_width: '1d', limit: '31' });
    q.append('group_by[]', 'workspace_id');
    const buckets = await pages<CostReportBucket>(`${API}/cost_report?${q}`, key, fetchFn);
    const figure = costReportFigure(buckets, new Map(workspaces.map(w => [w.id, w.name])));
    if (!figure) { warn('API spend: the cost report named none of Atlas\'s workspaces; the card is left out.'); return null; }
    // Atlas keys left in the Default workspace (the old atlas-mcp-tests): priced from the usage report, exact or not at all.
    const keys = (await pages<{ id: string; name: string; workspace_id?: string | null }>(`${API}/api_keys?limit=100`, key, fetchFn)).filter(isStrayAtlasKey);
    if (!keys.length) return figure;
    const u = new URLSearchParams(q);
    u.delete('group_by[]');
    for (const g of ['model', 'context_window', 'service_tier', 'inference_geo', 'speed']) u.append('group_by[]', g);
    const orgUsage = await pages<UsageBucket>(`${API}/usage_report/messages?${u}`, key, fetchFn);
    const ku = new URLSearchParams(u);
    for (const k of keys) ku.append('api_key_ids[]', k.id);
    const keyUsage = await pages<UsageBucket>(`${API}/usage_report/messages?${ku}`, key, fetchFn);
    const c = new URLSearchParams(q);
    c.delete('group_by[]');
    c.append('group_by[]', 'description');
    const orgCost = await pages<CostLineBucket>(`${API}/cost_report?${c}`, key, fetchFn);
    const extra = keysSpendByDay(keyUsage, orgUsage, orgCost);
    if (!extra) { warn(`API spend: ${keys.map(k => k.name).join(', ')} couldn't be priced exactly; the card is left out.`); return null; }
    return addSpend(figure, extra);
  } catch (e) {
    warn(`API spend: the cost report couldn't be read (${e instanceof Error ? e.message : e}); the card is left out.`);
    return null;
  }
}

/** The figure with more spend by day added in. */
export function addSpend(figure: ApiSpendFigure, extra: Readonly<Record<string, number>>): ApiSpendFigure {
  const byDay = { ...figure.byDay };
  let total = figure.totalUsd;
  for (const [d, usd] of Object.entries(extra)) { byDay[d] = roundUsd((byDay[d] ?? 0) + usd); total += usd; }
  return { ...figure, totalUsd: roundUsd(total), byDay };
}
