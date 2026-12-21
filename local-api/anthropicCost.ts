/**
 * CIV-6676: what Atlas's Claude API keys spent, from Anthropic's cost report (the console's own figure), for the Build
 * stats card. Read by the daily counted job on this Mac with a read-only use of the organization's admin key, kept in the
 * keychain (service atlas-anthropic-admin-cost-read) and never printed. No key, or any failed read: null, and the job says
 * why, so the card never shows a partial or zero figure.
 */
import { execFileSync } from 'node:child_process';
import { costReportFigure, type ApiSpendFigure, type CostReportBucket } from '../shared/apiSpend.js';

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

/** The card's figure for the last COST_DAYS days, or null (with a warning) when it can't be read whole. */
export async function readCostReport(now = new Date(), key = costKey(), fetchFn: Fetch = fetch as unknown as Fetch, warn: (s: string) => void = console.warn): Promise<ApiSpendFigure | null> {
  if (!key) { warn(`API spend: no admin key in the keychain (${COST_KEYCHAIN_SERVICE}); the card is left out.`); return null; }
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(end.getTime() - (COST_DAYS + 1) * 86_400_000);
  try {
    const workspaces = await pages<{ id: string; name: string }>(`${API}/workspaces?limit=100`, key, fetchFn);
    const q = new URLSearchParams({ starting_at: start.toISOString(), ending_at: end.toISOString(), bucket_width: '1d', limit: '31' });
    q.append('group_by[]', 'workspace_id');
    const buckets = await pages<CostReportBucket>(`${API}/cost_report?${q}`, key, fetchFn);
    const figure = costReportFigure(buckets, new Map(workspaces.map(w => [w.id, w.name])));
    if (!figure) warn('API spend: the cost report named none of Atlas\'s workspaces; the card is left out.');
    return figure;
  } catch (e) {
    warn(`API spend: the cost report couldn't be read (${e instanceof Error ? e.message : e}); the card is left out.`);
    return null;
  }
}
