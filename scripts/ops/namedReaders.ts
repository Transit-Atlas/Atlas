/**
 * CIV-7818: who read our storage. Cloudflare's figures name the file, never the reader, so each cloud job's scripts say at their end
 * what they read (count-reads.mjs), and the daily storage check adds those lines up by job here and sets them beside Cloudflare's
 * total, with what each Worker counted of its own (workerStorage.ts, CIV-7876). A chat's own cloud job (run-heavy.sh --cloud) says it in one line of its own (cloudJobData.ts). What is left has no name yet:
 * a hosted Worker whose count isn't on, visitors, scripts and test browsers on the Mac, a job that was killed, and an earlier try of one run again.
 */
import { basename } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { CHAT_JOB_READS } from './cloudJobData.ts';
import { WORKER_ROW } from './workerStorage.ts';

export interface LoggedRun { id: number; name: string; path: string; head_branch: string | null; created_at: string; updated_at: string }
/** Paid requests by what they do. */
export interface Ops { read: number; write: number; list: number; /** The listings again, by bucket. */ listsIn: Record<string, number> }
export interface JobReads { job: string; runs: number; read: number; write: number; list: number; kinds: Record<string, number> }

/** The chats' own cloud jobs run in the same workflow as their code checks, told apart by the tag. */
const isChatJob = (run: Pick<LoggedRun, 'head_branch'>): boolean => run.head_branch?.startsWith('wcheck/job-') ?? false;
/** Runs of these only test code or watch GitHub, hold no storage keys (a test build asks the public address for a few files, which refuses GitHub's machines), and are half a day's: their logs aren't fetched, and the table says how many there were. */
const CODE_CHECKS = /\/(?:worker-check-tag|merge-check-tag|batch-check|decision-check|close-internal-fixes|schedule-watch|r2-ops-check)\.yml$|codeql|dependabot/;
export const isCodeCheck = (run: Pick<LoggedRun, 'path' | 'head_branch'>): boolean => CODE_CHECKS.test(run.path) && !isChatJob(run);

const LINE = /^\S+Z Storage reads by \S+: ([\d,]+)(?: \(([^)]*)\))?; ([\d,]+) writes, ([\d,]+) lists\s*$/;
const num = (s: string) => Number(s.replaceAll(',', ''));
/** Adds a line's kinds (`agency files 12, other 3`) to a job's. */
function addKinds(to: Record<string, number>, said: string | undefined): void {
  for (const part of said?.split(/, (?=\D)/) ?? []) {
    const [, kind, n] = /^(.*) ([\d,]+)$/.exec(part) ?? [];
    if (kind) to[kind] = (to[kind] ?? 0) + num(n);
  }
}
/** A timetable cloud-job-feeds.ts saved for a chat's job. From a checkout older than the counter (December 28) it is the only sign of that read. */
const SAVED_FEED = /^\S+Z tmp\/feeds\/\S+\.zip is \S+\.zip\s*$/, FEEDS_COUNTED = 'Storage reads by cloud-job-feeds.ts: ';
/** A run's lines on `day` (UTC), added up; null when it has none. */
export function readsInLog(text: string, day: string): Omit<JobReads, 'job' | 'runs'> | null {
  const sum = { read: 0, write: 0, list: 0, kinds: {} as Record<string, number> };
  let any = false, savedFeeds = 0;
  for (const line of text.split('\n')) {
    if (!line.startsWith(day)) continue;
    if (SAVED_FEED.test(line)) { savedFeeds++; continue; }
    const chat = CHAT_JOB_READS.exec(line.slice(line.indexOf(' ') + 1));
    if (chat) { any = true; sum.read += Number(chat[1]); sum.list += Number(chat[3] ?? 0); addKinds(sum.kinds, chat[2]); continue; }
    const m = LINE.exec(line);
    if (!m) continue;
    any = true;
    sum.read += num(m[1]); sum.write += num(m[3]); sum.list += num(m[4]);
    addKinds(sum.kinds, m[2]);
  }
  if (savedFeeds && !text.includes(FEEDS_COUNTED)) { any = true; sum.read += savedFeeds; addKinds(sum.kinds, `timetable zips ${savedFeeds}`); }
  return any ? sum : null;
}

/** Each job's whole log out of a run's zip. The zip holds every step's log again in a folder for its job, which would count twice. */
export const jobLogs = (zip: Uint8Array): string => Object.values(unzipSync(zip, { filter: f => !f.name.includes('/') && f.name.endsWith('.txt') })).map(b => strFromU8(b)).join('\n');

/** The day's reads by job, most first. `log` gives a run's zip; one that can't be read is counted, never passed over in silence. */
export async function jobReads(runs: readonly LoggedRun[], day: string, log: (id: number) => Promise<Uint8Array>, { atOnce = 8, forMs = 4 * 60_000 } = {}): Promise<{ jobs: JobReads[]; unread: number; checks: number }> {
  // The timed jobs first, then the chats' longest: should GitHub's limit stop it, what is missing is small.
  const took = (r: LoggedRun) => Date.parse(r.updated_at) - Date.parse(r.created_at);
  const todo = runs.filter(r => !isCodeCheck(r)).sort((a, b) => Number(isChatJob(a)) - Number(isChatJob(b)) || took(b) - took(a)), by = new Map<string, JobReads>();
  // It stops well inside the check's own time, so the rest of the check always runs.
  const until = Date.now() + forMs;
  let unread = 0, next = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (next < todo.length) {
      const run = todo[next++];
      if (Date.now() > until) { unread++; continue; }
      let got: ReturnType<typeof readsInLog>;
      try { got = readsInLog(jobLogs(await log(run.id)), day); } catch { unread++; continue; }
      if (!got) continue;
      const name = isChatJob(run) ? "The chats' own cloud jobs" : basename(run.path), job = by.get(name) ?? { job: name, runs: 0, read: 0, write: 0, list: 0, kinds: {} };
      job.runs++; job.read += got.read; job.write += got.write; job.list += got.list;
      for (const [k, n] of Object.entries(got.kinds)) job.kinds[k] = (job.kinds[k] ?? 0) + n;
      by.set(name, job);
    }
  }));
  return { jobs: [...by.values()].sort((a, b) => b.read - a.read), unread, checks: runs.length - todo.length };
}

const fmt = (n: number) => n.toLocaleString('en-US');
export function readerLines({ jobs, unread, checks }: Awaited<ReturnType<typeof jobReads>>, { read: total, listsIn, ...others }: Ops, day: string): string[] {
  const named = jobs.reduce((s, j) => s + j.read, 0), left = total - named;
  /** Listings cost as much as writes, over ten times a read, so what has no name is said for both. */
  const other = (op: 'write' | 'list', word: string): string => {
    const counted = jobs.reduce((s, j) => s + j[op], 0), most = jobs.filter(j => j[op]).sort((a, b) => b[op] - a[op]).slice(0, 5);
    const gap = others[op] - counted;
    return `  ${word}: ${fmt(counted)} of ${fmt(others[op])} counted, ${gap >= 0 ? `${fmt(gap)} not named` : `${fmt(-gap)} more than Cloudflare has`}${most.length ? `. Most: ${most.map(j => `${j.job} ${fmt(j[op])}`).join(', ')}` : ''}`;
  };
  return [
    `Who read storage on ${day}: our jobs and Workers counted ${fmt(named)} of ${fmt(total)} reads (${total ? Math.round(100 * named / total) : 0}%).`,
    ...jobs.map(j => `  ${fmt(j.read)}  ${j.job}, ${j.runs} ${j.job.startsWith(WORKER_ROW) ? 'record' : 'run'}${j.runs === 1 ? '' : 's'}: ${Object.entries(j.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${fmt(n)}`).join(', ') || 'kinds not said'}; ${fmt(j.write)} writes, ${fmt(j.list)} lists`),
    left >= 0 ? `  ${fmt(left)}  not named: any hosted Worker with no line above, visitors, and scripts and test browsers on the Mac don't report here yet, nor does a job that was killed or run again`
      : `  ${fmt(-left)} more counted than Cloudflare has: something is counted twice, or its figures aren't complete yet`,
    other('list', 'Listings'),
    `    by bucket, as Cloudflare has them: ${Object.entries(listsIn).sort((a, b) => b[1] - a[1]).map(([b, n]) => `${b} ${fmt(n)}`).join(', ') || 'none'}`,
    other('write', 'Writes'),
    ...(unread ? [`  ${unread} run${unread === 1 ? "'s log" : "s' logs"} could not be read, so what they asked for is among what's not named.`] : []),
    `  ${fmt(checks)} runs that only test code or watch GitHub weren't looked at.`,
  ];
}
