/** CIV-7876: what each Worker counted of its own storage reads on a day (workers/storageCounts.ts), as a row of the daily check's table of readers. */
import { COUNTED, STORAGE_COUNTS_DATASET } from '../../workers/storageCounts.ts';
import type { JobReads } from './namedReaders.ts';

export const WORKER_ROW = 'Worker ';
/** Cloudflare keeps a sample of a busy day's records and says how many each stands for. */
export function workerStorageQuery(day: string): string {
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return `SELECT blob1 AS worker, SUM(_sample_interval) AS runs, ${COUNTED.map((_, i) => `SUM(_sample_interval * double${i + 1}) AS n${i}`).join(', ')} FROM ${STORAGE_COUNTS_DATASET}`
    + ` WHERE timestamp >= toDateTime('${day} 00:00:00') AND timestamp < toDateTime('${next} 00:00:00') GROUP BY worker FORMAT JSON`;
}
export function workerRows(answer: { data: Array<Record<string, string | number>> }): JobReads[] {
  return answer.data.map(row => {
    const got: JobReads = { job: `${WORKER_ROW}${row.worker}`, runs: Number(row.runs), read: 0, write: 0, list: 0, kinds: {} };
    COUNTED.forEach((what, i) => {
      const n = Number(row[`n${i}`]);
      if (what === 'list' || what === 'write') got[what] = n;
      else if (n) { got.read += n; got.kinds[what] = n; }
    });
    return got;
  });
}
export async function workerStorage(account: string, day: string): Promise<JobReads[]> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: workerStorageQuery(day), signal: AbortSignal.timeout(30_000) });
  // The answer's own words can hold the account's id, and this log is public.
  if (!res.ok) throw new Error(`Cloudflare answered HTTP ${res.status}`);
  return workerRows(await res.json() as Parameters<typeof workerRows>[0]);
}
