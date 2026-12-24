/**
 * What our own AI jobs spend on the Claude API, one line per run in Atlas-Internal at records/api-spend/<YYYY-MM>.jsonl.
 * Written by the jobs (scripts/agents/lib/spend.ts and mcp/weekly-bank.py), read on this Mac by the Build stats job
 * (local-api/build-stats.ts) with no key: the page only ever shows the total, never a line itself.
 * This file is the one definition of a line and of the totals, shared by writers, reader and page.
 */
import { roundTo } from './numberText.js';

/** The jobs that call the Claude API and record what a run spent. */
export const API_SPEND_JOBS = ['data-watch', 'feed-watch', 'bug-triage', 'mcp-bank', 'link-finder'] as const;
export type ApiSpendJob = (typeof API_SPEND_JOBS)[number];

/** One run's spend: its day (YYYY-MM-DD), job, model, tokens in and out by kind, cost in US dollars and the run's link. */
export interface SpendRecord {
  date: string;
  job: ApiSpendJob;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  runUrl: string | null;
}

/** The figure the Build stats page shows: the total, the first day recorded, and each day's spend for its bars (CIV-6105). */
export interface ApiSpendFigure {
  totalUsd: number;
  firstDate: string;
  /** US dollars by day (YYYY-MM-DD), days with a record only. */
  byDay: Record<string, number>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A record's day is YYYY-MM-DD; the link finder's own day is YYYYMMDD (todayUtcYmd), so it converts here (CIV-6389). */
export const isSpendDay = (date: unknown): date is string => typeof date === 'string' && DAY.test(date);
export function spendDayOfYmd(ymd: string): string {
  return /^\d{8}$/.test(ymd) ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : ymd;
}
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
export const roundUsd = (n: number): number => roundTo(n, 4);

/** The month file a day's record goes in: records/api-spend/<YYYY-MM>.jsonl. */
export const spendMonthOf = (date: string): string => date.slice(0, 7);
export const spendFileName = (date: string): string => `${spendMonthOf(date)}.jsonl`;

/** Parses spend lines, skipping any that is not a well-formed record. */
export function parseSpendLines(text: string): SpendRecord[] {
  const out: SpendRecord[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let d: Partial<SpendRecord>;
    try { d = JSON.parse(line) as Partial<SpendRecord>; } catch { continue; }
    if (!isSpendDay(d.date)) continue;
    if (typeof d.job !== 'string' || !(API_SPEND_JOBS as readonly string[]).includes(d.job)) continue;
    out.push({
      date: d.date,
      job: d.job as ApiSpendJob,
      model: typeof d.model === 'string' && d.model ? d.model : 'unknown',
      inputTokens: num(d.inputTokens),
      outputTokens: num(d.outputTokens),
      cacheReadTokens: num(d.cacheReadTokens),
      cacheWriteTokens: num(d.cacheWriteTokens),
      costUsd: num(d.costUsd),
      runUrl: typeof d.runUrl === 'string' && d.runUrl ? d.runUrl : null,
    });
  }
  return out;
}

/** The total across every record and the first day recorded, or null when nothing was recorded. */
export function apiSpendFigure(records: readonly SpendRecord[]): ApiSpendFigure | null {
  if (!records.length) return null;
  let total = 0;
  let firstDate = records[0].date;
  const byDay: Record<string, number> = {};
  for (const r of records) {
    total += r.costUsd;
    byDay[r.date] = (byDay[r.date] ?? 0) + r.costUsd;
    if (r.date < firstDate) firstDate = r.date;
  }
  for (const d of Object.keys(byDay)) byDay[d] = roundUsd(byDay[d]);
  return { totalUsd: roundUsd(total), firstDate, byDay };
}


/**
 * CIV-6676 (Ryan, of the card reading $0.01: "How is $0.01 API spend right"): the job records above miss every key that
 * writes none (the MCP rounds, the API chats), so the card reads Anthropic's own cost report instead, the figure the
 * console shows. Atlas's keys live in these workspaces of the Civic Minds organization; the Default workspace holds other
 * projects' keys and is left out.
 */
export const ATLAS_API_WORKSPACES = ['Atlas API chats', 'MCP tests', 'Atlas agents'] as const;

/** One day of the cost report (/v1/organizations/cost_report, bucket_width 1d, grouped by workspace_id). */
export interface CostReportBucket {
  starting_at: string;
  results: Array<{ amount: string; currency?: string; workspace_id?: string | null }>;
}

/**
 * The card's figure from the cost report: Atlas's workspaces only, by day. The report gives amounts in cents (US),
 * as decimal strings. Null when no Atlas workspace is named or the report has no days, so a failed read never shows as $0.
 */
export function costReportFigure(buckets: readonly CostReportBucket[], workspaceNames: ReadonlyMap<string, string>): ApiSpendFigure | null {
  const atlasIds = new Set([...workspaceNames].filter(([, name]) => (ATLAS_API_WORKSPACES as readonly string[]).includes(name)).map(([id]) => id));
  if (!atlasIds.size || !buckets.length) return null;
  const byDay: Record<string, number> = {};
  let total = 0;
  let firstDate = '';
  for (const b of buckets) {
    const date = b.starting_at.slice(0, 10);
    if (!DAY.test(date)) continue;
    if (!firstDate || date < firstDate) firstDate = date;
    for (const r of b.results) {
      if (!r.workspace_id || !atlasIds.has(r.workspace_id)) continue;
      const usd = Number(r.amount) / 100;
      if (!Number.isFinite(usd)) continue;
      total += usd;
      byDay[date] = (byDay[date] ?? 0) + usd;
    }
  }
  if (!firstDate) return null;
  for (const d of Object.keys(byDay)) byDay[d] = roundUsd(byDay[d]);
  return { totalUsd: roundUsd(total), firstDate, byDay };
}
