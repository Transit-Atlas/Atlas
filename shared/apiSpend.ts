/**
 * What our own AI jobs spend on the Claude API, one line per run in Atlas-Internal at records/api-spend/<YYYY-MM>.jsonl.
 * Written by the jobs (scripts/agents/lib/spend.ts and mcp/weekly-bank.py), read on this Mac by the Build stats job
 * (local-api/build-stats.ts) with no key: the page only ever shows totals by month and by job, never a line itself.
 * This file is the one definition of a line and of the totals, shared by writers, reader and page.
 */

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

/** One month's (or one job's) totals. Input tokens are kept apart by kind, as they cost differently. */
export interface SpendTotal {
  costUsd: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}

/** The figure the Build stats page shows: the total, the first day recorded, and the month and job breakdowns. */
export interface ApiSpendFigure {
  totalUsd: number;
  firstDate: string;
  byMonth: Array<{ month: string } & SpendTotal>;
  byJob: Array<{ job: ApiSpendJob } & SpendTotal>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const roundUsd = (n: number): number => Number(n.toFixed(4));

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
    if (typeof d.date !== 'string' || !DAY.test(d.date)) continue;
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

function addTotal(into: SpendTotal, r: SpendRecord): void {
  into.costUsd += r.costUsd;
  into.inputTokens += r.inputTokens;
  into.cacheReadTokens += r.cacheReadTokens;
  into.cacheWriteTokens += r.cacheWriteTokens;
  into.outputTokens += r.outputTokens;
}
const emptyTotal = (): SpendTotal => ({ costUsd: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 });
const finish = (t: SpendTotal): SpendTotal => ({ ...t, costUsd: roundUsd(t.costUsd) });

/** Totals by month (oldest first) and by job (costliest first), or null when nothing was recorded. */
export function apiSpendFigure(records: readonly SpendRecord[]): ApiSpendFigure | null {
  if (!records.length) return null;
  const byMonth = new Map<string, SpendTotal>();
  const byJob = new Map<ApiSpendJob, SpendTotal>();
  let total = 0;
  let firstDate = records[0].date;
  for (const r of records) {
    total += r.costUsd;
    if (r.date < firstDate) firstDate = r.date;
    const month = spendMonthOf(r.date);
    const m = byMonth.get(month) ?? byMonth.set(month, emptyTotal()).get(month)!;
    addTotal(m, r);
    const j = byJob.get(r.job) ?? byJob.set(r.job, emptyTotal()).get(r.job)!;
    addTotal(j, r);
  }
  return {
    totalUsd: roundUsd(total),
    firstDate,
    byMonth: [...byMonth].sort(([a], [b]) => a.localeCompare(b)).map(([month, t]) => ({ month, ...finish(t) })),
    byJob: [...byJob].sort((a, b) => b[1].costUsd - a[1].costUsd || a[0].localeCompare(b[0])).map(([job, t]) => ({ job, ...finish(t) })),
  };
}

/** US dollars with cents, grouped: $1,234.56. */
export const usdText = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
