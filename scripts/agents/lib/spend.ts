/**
 * Records what a background agent run spent on the Claude API, for the Build stats page (shared/apiSpend.ts).
 * The workflow gives $API_SPEND_FILE a path in its temp folder; each run appends its lines there and the workflow
 * commits them to Atlas-Internal at records/api-spend/<YYYY-MM>.jsonl. With no file set (a local run) nothing is
 * written. A failed write warns and never fails the job.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { UsageTotals } from './claude.js';
import { isSpendDay, type ApiSpendJob, type SpendRecord } from '../../../shared/apiSpend.js';

/** A finished Claude run's spend, as runAgent returns it. */
export interface SpendResultLike {
  servedBy: string;
  usage: UsageTotals;
  costUsd: number;
}

/** The Actions run's link, from the environment GitHub sets; null outside Actions. */
export function runUrlFromEnv(env: Record<string, string | undefined> = process.env): string | null {
  return env.GITHUB_RUN_ID && env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY
    ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
    : null;
}

/**
 * One record per model served (a fallback can switch models mid-run; most runs use one): each run's tokens and
 * cost added up under the model that served it. The day is the UTC day the job ran on.
 */
export function spendRecordsFromResults(
  job: ApiSpendJob,
  results: readonly SpendResultLike[],
  opts: { date?: string; runUrl?: string | null } = {},
): SpendRecord[] {
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const runUrl = opts.runUrl === undefined ? runUrlFromEnv() : opts.runUrl;
  const byModel = new Map<string, SpendRecord>();
  for (const r of results) {
    const rec = byModel.get(r.servedBy) ?? byModel.set(r.servedBy, {
      date, job, model: r.servedBy, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, runUrl,
    }).get(r.servedBy)!;
    rec.inputTokens += r.usage.inputTokens;
    rec.outputTokens += r.usage.outputTokens;
    rec.cacheReadTokens += r.usage.cacheReadTokens;
    rec.cacheWriteTokens += r.usage.cacheWriteTokens;
    rec.costUsd += r.costUsd;
  }
  for (const rec of byModel.values()) rec.costUsd = Number(rec.costUsd.toFixed(6));
  return [...byModel.values()];
}

function writeSpendRecords(records: readonly SpendRecord[], file: string | undefined): boolean {
  if (!records.length) return true;
  // CIV-6389: a line whose day isn't YYYY-MM-DD is skipped when it is recorded, so its spend never counts; say so here.
  const bad = records.filter(r => !isSpendDay(r.date));
  if (bad.length) console.warn(`::warning::${bad.length} API spend line(s) have a day that isn't YYYY-MM-DD (${String(bad[0].date)}) and will not be recorded.`);
  const target = file ?? process.env.API_SPEND_FILE;
  if (!target) return true;
  try {
    mkdirSync(dirname(target), { recursive: true });
    appendFileSync(target, records.map(r => JSON.stringify(r)).join('\n') + '\n');
    return true;
  } catch (err) {
    // Public log: the path is the runner's own temp folder; the error's first line only.
    console.warn(`::warning::API spend was not recorded: ${err instanceof Error ? err.message.split('\n')[0] : 'write failed'}.`);
    return false;
  }
}

/** Records finished runs' spend. Never throws: a failed record warns and the job goes on. */
export function recordSpend(
  job: ApiSpendJob,
  results: readonly SpendResultLike[],
  opts: { date?: string; runUrl?: string | null; file?: string } = {},
): boolean {
  return writeSpendRecords(spendRecordsFromResults(job, results, opts), opts.file);
}

/** Records spend already totalled by the caller (the link finder, whose cost includes web searches). Never throws. */
export function recordSpendRecords(records: readonly SpendRecord[], opts: { file?: string } = {}): boolean {
  return writeSpendRecords(records, opts.file);
}
