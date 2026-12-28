/**
 * CIV-7818: who read our storage. Cloudflare's figures name the file, never the reader, so each cloud job's scripts say at their end
 * what they read (count-reads.mjs), and the daily storage check adds those lines up by job here and sets them beside Cloudflare's
 * total. What is left has no name yet: the hosted Workers, visitors, and scripts and test browsers on the Mac.
 */
import { strFromU8, unzipSync } from 'fflate';

export interface LoggedRun { id: number; name: string; path: string; created_at: string; updated_at: string }
export interface JobReads { job: string; runs: number; read: number; write: number; list: number; kinds: Record<string, number> }

/** Runs of these only test code, and are most of a day's: their logs aren't fetched, and the table says how many there were. */
const CODE_CHECKS = /\/(?:worker-check-tag|merge-check-tag|batch-check|ci)\.yml$|codeql|dependabot/;
export const isCodeCheck = (run: Pick<LoggedRun, 'path'>): boolean => CODE_CHECKS.test(run.path);

const LINE = /^(\d{4}-\d{2}-\d{2})T\S+Z Storage reads by \S+: ([\d,]+)(?: \(([^)]*)\))?; ([\d,]+) writes, ([\d,]+) lists\s*$/;
const num = (s: string) => Number(s.replaceAll(',', ''));
/** A run's lines on `day` (UTC), added up; null when it has none. */
export function readsInLog(text: string, day: string): Omit<JobReads, 'job' | 'runs'> | null {
  const sum = { read: 0, write: 0, list: 0, kinds: {} as Record<string, number> };
  let any = false;
  for (const line of text.split('\n')) {
    const m = LINE.exec(line);
    if (!m || m[1] !== day) continue;
    any = true;
    sum.read += num(m[2]); sum.write += num(m[4]); sum.list += num(m[5]);
    for (const part of m[3]?.split(/, (?=\D)/) ?? []) {
      const [, kind, n] = /^(.*) ([\d,]+)$/.exec(part) ?? [];
      if (kind) sum.kinds[kind] = (sum.kinds[kind] ?? 0) + num(n);
    }
  }
  return any ? sum : null;
}

/** Each job's whole log out of a run's zip. The zip holds every step's log again in a folder for its job, which would count twice. */
export const jobLogs = (zip: Uint8Array): string => Object.values(unzipSync(zip, { filter: f => !f.name.includes('/') && f.name.endsWith('.txt') })).map(b => strFromU8(b)).join('\n');

/** The day's reads by job, most first. `log` gives a run's zip; one that can't be read is counted, never passed over in silence. */
export async function jobReads(runs: readonly LoggedRun[], day: string, log: (id: number) => Promise<Uint8Array>, atOnce = 8): Promise<{ jobs: JobReads[]; unread: number; checks: number }> {
  const todo = runs.filter(r => !isCodeCheck(r)), by = new Map<string, JobReads>();
  let unread = 0, next = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (next < todo.length) {
      const run = todo[next++];
      let got: ReturnType<typeof readsInLog>;
      try { got = readsInLog(jobLogs(await log(run.id)), day); } catch { unread++; continue; }
      if (!got) continue;
      const job = by.get(run.name) ?? { job: run.name, runs: 0, read: 0, write: 0, list: 0, kinds: {} };
      job.runs++; job.read += got.read; job.write += got.write; job.list += got.list;
      for (const [k, n] of Object.entries(got.kinds)) job.kinds[k] = (job.kinds[k] ?? 0) + n;
      by.set(run.name, job);
    }
  }));
  return { jobs: [...by.values()].sort((a, b) => b.read - a.read), unread, checks: runs.length - todo.length };
}

const fmt = (n: number) => n.toLocaleString('en-US');
export function readerLines({ jobs, unread, checks }: Awaited<ReturnType<typeof jobReads>>, total: number, day: string): string[] {
  const named = jobs.reduce((s, j) => s + j.read, 0), left = total - named;
  return [
    `Who read storage on ${day}: cloud jobs counted ${fmt(named)} of ${fmt(total)} reads (${total ? Math.round(100 * named / total) : 0}%).`,
    ...jobs.map(j => `  ${fmt(j.read)}  ${j.job}, ${j.runs} run${j.runs === 1 ? '' : 's'}: ${Object.entries(j.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${fmt(n)}`).join(', ') || 'no reads'}; ${fmt(j.write)} writes, ${fmt(j.list)} lists`),
    left >= 0 ? `  ${fmt(left)}  not named: the hosted Workers, visitors, and scripts and test browsers on the Mac don't report here yet`
      : `  ${fmt(-left)} more counted than Cloudflare has: something is counted twice, or its figures aren't complete yet`,
    ...(unread ? [`  ${unread} run${unread === 1 ? "'s log" : "s' logs"} could not be read, so their reads are among those not named.`] : []),
    `  ${fmt(checks)} runs that only test code weren't looked at.`,
  ];
}
