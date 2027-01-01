#!/usr/bin/env npx tsx
/**
 * CIV-6370: the daily R2 operations check. Reads yesterday's R2 operations by bucket and billing class (Cloudflare's
 * GraphQL analytics, read-only) and compares each with the 14 days before. A day well past its normal range (over
 * SPIKE_RATIO times the median and over the class's floor) opens or updates one issue in Transit-Atlas/Atlas-Internal
 * naming the bucket, the counts, the busiest hours and the jobs that ran in them (this repo's Actions runs); the issue
 * closes itself on a normal day. The hourly check-in reads that issue. Before it, a run of rebuilds wrote 383k objects in
 * a day and the month's bill reached $40.82 (Nov 18 to Dec 17 2026) with nothing saying so.
 *
 * CIV-7596: it also prints the month's bill at the current pace every day (cloudflareBudget.ts), and the same issue opens,
 * naming the two biggest causes, while its writes or reads are on pace to pass the month's limit.
 *
 * CIV-7818: its log names the cloud jobs that read storage and how much each read (namedReaders.ts).
 *
 * CIV-7781: its log also gives each Worker's failed runs by kind and hour (workerErrors.ts), so one that Cloudflare marked as over a limit is named.
 *
 *   npx tsx scripts/ops/r2-ops-check.ts [--dry-run] [--day YYYY-MM-DD]   (--dry-run: print the report and what it would
 *   post; post nothing. --day: check that day instead of yesterday)
 *
 * Env: CLOUDFLARE_API_TOKEN (Account Analytics read), CLOUDFLARE_ACCOUNT_ID, GITHUB_TOKEN (actions: read, for the run
 * list and the runs' logs), ISSUES_TOKEN. No token value is printed.
 */
import { CODE_REPO } from '../../shared/codeRepo.ts';
import { releaseBuiltAt } from '../../pipeline/releaseDayLimit.ts';
import { releaseMcpPrefix } from '../../shared/rules/paths.ts';
import { budgetLine, budgetMarks, budgetPace, billingMonth, type BudgetPace, type DayCount, type OpClass } from './cloudflareBudget.ts';
import { jobReads, readerLines, type LoggedRun, type Ops } from './namedReaders.ts';
import { workerStorage } from './workerStorage.ts';
import { workerCpu, workerCpuLines, workerErrorLines, workerRuns, workerHourLines, workerHours } from './workerErrors.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';

export const R2_OPS_ISSUE_TITLE = 'R2 operations above normal';
/** A day counts as well past normal above this many times the median of the 14 days before... */
export const SPIKE_RATIO = 3;
/** ...and above this many operations, so a quiet bucket going from 10 to 40 says nothing. R2 gives 1M Class A and 10M
 * Class B free a month, about 33k and 330k a day. */
export const SPIKE_FLOOR = { A: 30_000, B: 300_000 } as const;
export const BASELINE_DAYS = 14;

/** R2's billing class for an operation name as the analytics give it (https://developers.cloudflare.com/r2/pricing/). */
export function opClass(action: string): OpClass {
  if (/^(DeleteObject|DeleteObjects|DeleteBucket|AbortMultipartUpload)$/.test(action)) return 'free';
  if (/^(ListBuckets|PutBucket|ListObjects|ListObjectsV2|PutObject|CopyObject|CompleteMultipartUpload|CreateMultipartUpload|LifecycleStorageTierTransition|ListMultipartUploads|UploadPart|UploadPartCopy|ListParts|PutBucketEncryption|PutBucketCors|PutBucketLifecycleConfiguration)$/.test(action)) return 'A';
  return 'B';
}

export interface Spike { bucket: string; cls: 'A' | 'B'; count: number; median: number; actions: Array<[string, number]> }

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Each bucket and class whose count on `day` is over SPIKE_RATIO times its median over the days before and over the floor. */
export function findSpikes(rows: readonly DayCount[], day: string): Spike[] {
  const byKey = new Map<string, Map<string, number>>();
  const actionsOn = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const cls = opClass(r.action);
    if (cls === 'free') continue;
    const key = `${r.bucket}\u0000${cls}`;
    const days = byKey.get(key) ?? new Map<string, number>();
    days.set(r.date, (days.get(r.date) ?? 0) + r.requests);
    byKey.set(key, days);
    if (r.date === day) {
      const acts = actionsOn.get(key) ?? new Map<string, number>();
      acts.set(r.action, (acts.get(r.action) ?? 0) + r.requests);
      actionsOn.set(key, acts);
    }
  }
  const spikes: Spike[] = [];
  for (const [key, days] of byKey) {
    const [bucket, cls] = key.split('\u0000') as [string, 'A' | 'B'];
    const count = days.get(day) ?? 0;
    const before = [...days].filter(([d]) => d < day).sort().slice(-BASELINE_DAYS).map(([, n]) => n);
    while (before.length < BASELINE_DAYS) before.unshift(0); // a day with no row had no operations
    const med = median(before);
    if (count > SPIKE_FLOOR[cls] && count > SPIKE_RATIO * med) {
      spikes.push({ bucket, cls, count, median: med, actions: [...(actionsOn.get(key) ?? [])].sort((a, b) => b[1] - a[1]) });
    }
  }
  return spikes.sort((a, b) => b.count - a.count);
}

/** The hours (UTC, "HH") holding most of a spike's operations: the busiest first, until 80% of the day is covered (at most 4). */
export function busiestHours(hourly: ReadonlyArray<{ hour: string; requests: number }>): string[] {
  const total = hourly.reduce((n, h) => n + h.requests, 0);
  const out: string[] = [];
  let covered = 0;
  for (const h of [...hourly].sort((a, b) => b.requests - a.requests)) {
    if (out.length >= 4 || covered >= 0.8 * total) break;
    out.push(h.hour); covered += h.requests;
  }
  return out.sort();
}

export interface Run { name: string; created_at: string; updated_at: string; html_url: string }
/** The workflows whose runs overlapped the busy hours on `day`, most overlapping first, with how many runs each. */
export function likelyJobs(runs: readonly Run[], day: string, hours: readonly string[]): Array<{ name: string; runs: number; url: string }> {
  const windows = hours.map(h => [Date.parse(`${day}T${h}:00:00Z`), Date.parse(`${day}T${h}:59:59Z`)] as const);
  const hit = new Map<string, { runs: number; url: string }>();
  for (const r of runs) {
    const from = Date.parse(r.created_at), to = Date.parse(r.updated_at);
    if (!windows.some(([a, b]) => from <= b && to >= a)) continue;
    const seen = hit.get(r.name) ?? { runs: 0, url: r.html_url };
    seen.runs++;
    hit.set(r.name, seen);
  }
  return [...hit].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.runs - a.runs);
}

const fmt = (n: number) => n.toLocaleString('en-US');

interface Jobs { hours: string[]; jobs: Array<{ name: string; runs: number; url: string }> }
/** The month's pace and its two biggest causes, each with the jobs that ran in its busiest hours of the day checked. */
export interface BudgetReport { pace: BudgetPace; causes: Array<BudgetPace['causes'][number] & Jobs> }
const hoursAndJobs = (s: Jobs) => `Busiest hours (UTC): ${s.hours.join(', ') || 'none'}. Likely jobs: ${s.jobs.length ? s.jobs.slice(0, 4).map(j => `[${j.name}](${j.url}) (${j.runs} run${j.runs === 1 ? '' : 's'})`).join(', ') : 'no Actions run in those hours (a Worker or a local script)'}.`;

export function r2OpsIssueBody(day: string, items: ReadonlyArray<Spike & Jobs>, runUrl?: string, budget?: BudgetReport): string {
  const lines: string[] = [];
  if (budget?.pace.over) {
    lines.push(`**${budgetLine(budget.pace)}**`, '', 'The two biggest causes this month:', '');
    for (const c of budget.causes) lines.push(`- **${c.bucket}, Class ${c.cls}: ${fmt(c.count)}** so far.`, `  On ${day}: ${hoursAndJobs(c)}`);
    if (items.length) lines.push('');
  }
  if (items.length || !budget?.pace.over) lines.push(`R2 operations on ${day} (UTC) ran well past the 14 days before (over ${SPIKE_RATIO}x the median and the class floor). R2 bills Class A (writes, lists) at $4.50 and Class B (reads) at $0.36 per million past the free 1M and 10M a month.`, '');
  for (const s of items) {
    lines.push(`- **${s.bucket}, Class ${s.cls}: ${fmt(s.count)}** (median ${fmt(Math.round(s.median))}). ${s.actions.slice(0, 3).map(([a, n]) => `${a} ${fmt(n)}`).join(', ')}.`);
    lines.push(`  ${hoursAndJobs(s)}`);
  }
  if (runUrl) lines.push('', `Check run: ${runUrl}`);
  lines.push('', `<!-- r2-ops-check: ${issueMarks(day, items, budget?.pace).join(',')} -->`);
  return lines.join('\n');
}

/** Everything the issue is open for: the spikes, and the month's pace while it is over a limit. */
export const issueMarks = (day: string, items: ReadonlyArray<Pick<Spike, 'bucket' | 'cls'>>, pace?: BudgetPace): string[] => [...spikeMarks(day, items), ...(pace ? budgetMarks(pace) : [])].sort();

/** What the issue's marker records: each spike with its day, so a new day above normal updates the issue. */
export const spikeMarks = (day: string, items: ReadonlyArray<Pick<Spike, 'bucket' | 'cls'>>): string[] => items.map(s => `${day} ${s.bucket}:${s.cls}`).sort();

/** The spikes an open issue names (its marker), or null with none open. */
export function markedSpikes(body: string | null): string[] | null {
  const m = /<!-- r2-ops-check: ([^>]*) -->/.exec(body ?? '');
  return m ? m[1].split(',').filter(Boolean) : null;
}

async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set');
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Cloudflare analytics answered HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> | null };
  if (body.errors?.length) throw new Error(`Cloudflare analytics: ${body.errors.map(e => e.message).join('; ').slice(0, 300)}`);
  return body.data!;
}

type Groups<D> = { viewer: { accounts: Array<{ r2OperationsAdaptiveGroups: Array<{ sum: { requests: number }; dimensions: D }> }> } };

async function dailyCounts(account: string, from: string, to: string): Promise<DayCount[]> {
  const q = `query($a:String!,$from:Date!,$to:Date!){viewer{accounts(filter:{accountTag:$a}){r2OperationsAdaptiveGroups(limit:10000,filter:{date_geq:$from,date_leq:$to}){sum{requests}dimensions{date bucketName actionType}}}}}`;
  const d = await graphql<Groups<{ date: string; bucketName: string; actionType: string }>>(q, { a: account, from, to });
  return (d.viewer.accounts[0]?.r2OperationsAdaptiveGroups ?? []).map(g => ({ date: g.dimensions.date, bucket: g.dimensions.bucketName, action: g.dimensions.actionType, requests: g.sum.requests }));
}

interface Stored { date: string; bucket: string; bytes: number }
/** The most each bucket held on each day, as Cloudflare measured it. */
async function dailyStored(account: string, from: string, to: string): Promise<Stored[]> {
  const q = `query($a:String!,$from:Date!,$to:Date!){viewer{accounts(filter:{accountTag:$a}){r2StorageAdaptiveGroups(limit:10000,filter:{date_geq:$from,date_leq:$to}){max{payloadSize metadataSize}dimensions{date bucketName}}}}}`;
  type Data = { viewer: { accounts: Array<{ r2StorageAdaptiveGroups: Array<{ max: { payloadSize: number; metadataSize: number }; dimensions: { date: string; bucketName: string } }> }> } };
  const d = await graphql<Data>(q, { a: account, from, to });
  return (d.viewer.accounts[0]?.r2StorageAdaptiveGroups ?? []).map(g => ({ date: g.dimensions.date, bucket: g.dimensions.bucketName, bytes: g.max.payloadSize + g.max.metadataSize }));
}

/** The account holds other projects' buckets too. */
const isAtlas = (bucket: string): boolean => /^atlas(-|$)/.test(bucket);
/** A day's reads, writes and listings of Atlas's own buckets. */
export function atlasOps(rows: readonly DayCount[], day: string): Ops {
  const ops: Ops = { read: 0, write: 0, list: 0, listsIn: {} };
  for (const r of rows) {
    const cls = r.date === day && isAtlas(r.bucket) ? opClass(r.action) : null;
    if (cls !== 'A' && cls !== 'B') continue;
    const op = cls === 'B' ? 'read' : r.action.startsWith('List') ? 'list' : 'write';
    ops[op] += r.requests;
    if (op === 'list') ops.listsIn[r.bucket] = (ops.listsIn[r.bucket] ?? 0) + r.requests;
  }
  return ops;
}

/** One line per bucket for the log: the day's writes and lists, its reads, and what it holds with the size a week before.
 * The log is public and the account holds other projects' buckets, so only Atlas's own are named. */
export function bucketLines(rows: readonly DayCount[], stored: readonly Stored[], day: string): string[] {
  const weekBefore = new Date(Date.parse(`${day}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const held = (bucket: string, date: string) => stored.find(s => s.bucket === bucket && s.date === date)?.bytes;
  const gb = (bytes: number) => (bytes / 1e9).toFixed(1);
  const counts = new Map<string, { A: number; B: number }>(), kinds = new Map<string, Map<string, number>>();
  for (const s of stored) if (s.date === day) counts.set(s.bucket, { A: 0, B: 0 });
  for (const r of rows) {
    const cls = opClass(r.action);
    if (r.date !== day || cls === 'free') continue;
    const n = counts.get(r.bucket) ?? { A: 0, B: 0 };
    n[cls] += r.requests;
    counts.set(r.bucket, n);
    if (cls !== 'A') continue;
    const k = kinds.get(r.bucket) ?? kinds.set(r.bucket, new Map()).get(r.bucket)!;
    k.set(r.action, (k.get(r.action) ?? 0) + r.requests);
  }
  return [...counts].filter(([bucket]) => isAtlas(bucket)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([bucket, n]) => {
    const now = held(bucket, day), then = held(bucket, weekBefore);
    const size = now === undefined ? 'size not given' : `${gb(now)} GB${then === undefined ? '' : ` (${gb(then)} a week before)`}`;
    const byKind = [...(kinds.get(bucket) ?? [])].sort(([, a], [, b]) => b - a).map(([kind, k]) => `${kind} ${fmt(k)}`).join(', ');
    return `  ${bucket}: Class A ${fmt(n.A)}${byKind ? ` (${byKind})` : ''}, Class B ${fmt(n.B)}, ${size}`;
  });
}

/** Every bucket's writes and lists on `day`, by kind and hour of the day (UTC), for a hand run: which hour a job ran in says whose they are. */
export function hourLines(groups: ReadonlyArray<{ bucket: string; action: string; hour: string; requests: number }>): string[] {
  const by = new Map<string, number[]>();
  for (const g of groups) {
    if (opClass(g.action) !== 'A' || !/^atlas(-|$)/.test(g.bucket)) continue;
    const key = `${g.bucket} ${g.action}`, hours = by.get(key) ?? by.set(key, Array<number>(24).fill(0)).get(key)!;
    hours[Number(g.hour)] += g.requests;
  }
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, hours]) => `  ${key} by hour, 00 to 23: ${hours.join(' ')}`);
}

async function hourlyKinds(account: string, day: string): Promise<Parameters<typeof hourLines>[0]> {
  const q = `query($a:String!,$from:Time!,$to:Time!){viewer{accounts(filter:{accountTag:$a}){r2OperationsAdaptiveGroups(limit:10000,filter:{datetime_geq:$from,datetime_leq:$to}){sum{requests}dimensions{datetimeHour bucketName actionType}}}}}`;
  const d = await graphql<Groups<{ datetimeHour: string; bucketName: string; actionType: string }>>(q, { a: account, from: `${day}T00:00:00Z`, to: `${day}T23:59:59Z` });
  return (d.viewer.accounts[0]?.r2OperationsAdaptiveGroups ?? []).map(g => ({ bucket: g.dimensions.bucketName, action: g.dimensions.actionType, hour: g.dimensions.datetimeHour.slice(11, 13), requests: g.sum.requests }));
}

/**
 * CIV-7609: the main bucket's files by kind, as name patterns (% is any text). `releases` covers `tiles` and `mcp` too, and is
 * shown without them; no other file is in two. Cloudflare doesn't say who made a
 * read, but the kind says whose it can be: only map views read the tiles, only the MCP and our cloud jobs a release's MCP files.
 */
export const MAIN_BUCKET = 'atlas';
export const READ_KINDS = {
  tiles: ['map tiles', 'atlas/releases/%.pmtiles'],
  mcp: ["releases' MCP files", `${releaseMcpPrefix('%')}/%`],
  releases: ["releases' other files (agency files mostly)", 'atlas/releases/%'],
  runs: ["runs' own copies", 'atlas/runs/%'],
  live: ['Live files', 'atlas/live/%'],
} as const;
type ReadKind = keyof typeof READ_KINDS;
export interface HourOf { action: string; hour: string; requests: number }

/** The main bucket's reads on a day by kind of file and hour (UTC), most first, and what no kind covers. */
export function readKindLines(all: readonly HourOf[], kinds: Readonly<Record<ReadKind, readonly HourOf[]>>): string[] {
  const hours = (rows: readonly HourOf[]) => {
    const out = Array<number>(24).fill(0);
    for (const r of rows) if (opClass(r.action) === 'B') out[Number(r.hour)] += r.requests;
    return out;
  };
  const sum = (xs: readonly number[]) => xs.reduce((n, x) => n + x, 0);
  const tiles = hours(kinds.tiles), mcp = hours(kinds.mcp);
  const named = (Object.keys(READ_KINDS) as ReadKind[]).map(k => ({ name: READ_KINDS[k][0] as string, hours: hours(kinds[k]).map((n, h) => (k === 'releases' ? n - tiles[h] - mcp[h] : n)) })).sort((a, b) => sum(b.hours) - sum(a.hours));
  const rest = hours(all).map((n, h) => n - sum(named.map(k => k.hours[h])));
  return [...named, { name: 'everything else', hours: rest }].map(k => `  ${MAIN_BUCKET} reads, ${k.name}: ${fmt(sum(k.hours))}; by hour, 00 to 23: ${k.hours.join(' ')}`);
}

/**
 * The words of a file's path this log may say. It is public and an agency that isn't shown on the site can have files, so whatever
 * isn't one of these is shown as `*`: an agency, a route, or a file this list doesn't know.
 */
const SAID = new Set([
  'atlas', 'releases', 'agencies', 'mcp', 'rows', 'timetable', 'history', 'rank', 'labels', 'Weekday', 'Saturday', 'Sunday', 'runs',
  'live', 'on-demand', 'search', 'upcoming', 'history-v2-shapes',
  'release.json', 'data-version.json', 'history-config.json', 'atlas.pmtiles', 'atlas-overview.pmtiles', 'manifest.json', 'catalog.json', 'meta.json',
  'places.json', 'stopped-routes.json', 'ordinary-days.json', 'agencies.json', 'route-names.json', 'years.json', 'network.json', 'index.json', 'stops.json',
  'routes.json', 'comparison.json', 'vehicles.json', 'stop-edges.json', 'rows.pack.json', 'timetable.pack.json', 'pack.json',
  ...['Weekday', 'Saturday', 'Sunday'].flatMap(day => [`summary-${day}.json`, `waits-${day}.json`, `labels-${day}.json`]),
]);
const SUFFIX = /(?:-(?:timetable|stops|corridors|sections|stop-edges|stretches|day-(?:weekday|saturday|sunday|shared)))?\.(?:json|pmtiles|pack)$/;
/** Atlas's first releases came after this day. A name that reads as an earlier time, or as one still to come, isn't a release's. */
const BEFORE_RELEASES = Date.parse('2026-07-01');
const isReleaseId = (name: string): boolean => {
  const built = releaseBuiltAt(name)?.getTime() ?? 0;
  return built > BEFORE_RELEASES && built <= Date.now();
};
/** A file's name with its agency, route and any hash or number taken out, so the same kind of file at every agency counts together.
 * The release stays where its id is the time it was made, as every real one is. */
export function nameShape(key: string): string {
  const parts = key.split('/'), last = parts.length - 1;
  return parts.map((part, i) => {
    if (i === 2 && parts[1] === 'releases' && isReleaseId(part)) return part;
    // An agency's own place in the path is never said, whatever its name is.
    const agency = i > 0 && ['agencies', 'labels'].includes(parts[i - 1]) || (parts[i - 1] === 'history' && i < last);
    if (SAID.has(part) && !agency) return part;
    if (i < last) return '*';
    const pack = /^(rows|timetable)-[0-9a-f]+\.pack$/.exec(part);
    if (pack) return `${pack[1]}-#.pack`;
    return /^\d+\.json$/.test(part) ? 'N.json' : `*${SUFFIX.exec(part)?.[0] ?? ''}`;
  }).join('/');
}

export interface NameOf extends HourOf { name: string; status: string }
/** The main bucket's reads by kind of name, most first: the total, how many different files, the failed ones, and each hour; the failed ones' hours too (CIV-7818), to match with the jobs that ran then. */
export function readNameLines(rows: readonly NameOf[], most = 30): string[] {
  const shapes = new Map<string, { total: number; failed: number; names: Set<string>; hours: number[]; failedHours: number[] }>();
  for (const r of rows) {
    if (opClass(r.action) !== 'B') continue;
    const shape = `${nameShape(r.name)} (${r.action})`;
    const s = shapes.get(shape) ?? { total: 0, failed: 0, names: new Set<string>(), hours: Array<number>(24).fill(0), failedHours: Array<number>(24).fill(0) };
    shapes.set(shape, s);
    s.total += r.requests; s.hours[Number(r.hour)] += r.requests; s.names.add(r.name);
    if (r.status !== 'success') { s.failed += r.requests; s.failedHours[Number(r.hour)] += r.requests; }
  }
  const top = [...shapes].sort((a, b) => b[1].total - a[1].total);
  return [
    ...top.slice(0, most).map(([name, s]) => `  ${name}: ${fmt(s.total)} reads of ${fmt(s.names.size)} files${s.failed ? `, ${fmt(s.failed)} failed` : ''}; by hour, 00 to 23: ${s.hours.join(' ')}${s.failed ? `; the failed: ${s.failedHours.join(' ')}` : ''}`),
    `  ${top.length} kinds of name in all, ${fmt(top.reduce((n, [, s]) => n + s.total, 0))} reads, ${fmt(top.reduce((n, [, s]) => n + s.failed, 0))} failed`,
  ];
}

/** The most rows Cloudflare answers one question with. */
const NAME_ROWS = 10_000;
async function readsByName(account: string, day: string): Promise<{ rows: NameOf[]; cut: string[] }> {
  const q = `query($a:String!,$from:Time!,$to:Time!,$b:String!){viewer{accounts(filter:{accountTag:$a}){g:r2OperationsAdaptiveGroups(limit:${NAME_ROWS},orderBy:[sum_requests_DESC],filter:{datetime_geq:$from,datetime_leq:$to,bucketName:$b,actionType_in:["GetObject","HeadObject"]}){sum{requests}dimensions{objectName actionType actionStatus}}}}}`;
  const rows: NameOf[] = [], cut: string[] = [];
  for (let h = 0; h < 24; h++) {
    const hour = String(h).padStart(2, '0');
    const d = await graphql<Groups<{ objectName: string; actionType: string; actionStatus: string }>>(q, { a: account, from: `${day}T${hour}:00:00Z`, to: `${day}T${hour}:59:59Z`, b: MAIN_BUCKET });
    const got = d.viewer.accounts[0]?.g ?? [];
    if (got.length === NAME_ROWS) cut.push(hour);
    for (const g of got) rows.push({ name: g.dimensions.objectName, action: g.dimensions.actionType, status: g.dimensions.actionStatus, hour, requests: g.sum.requests });
  }
  return { rows, cut };
}

async function readsByKind(account: string, day: string): Promise<Parameters<typeof readKindLines>> {
  const at = (name: string, more = '') => `${name}:r2OperationsAdaptiveGroups(limit:10000,filter:{datetime_geq:$from,datetime_leq:$to,bucketName:$b${more}}){sum{requests}dimensions{datetimeHour actionType}}`;
  const kinds = Object.keys(READ_KINDS) as ReadKind[];
  const q = `query($a:String!,$from:Time!,$to:Time!,$b:String!){viewer{accounts(filter:{accountTag:$a}){${[at('all'), ...kinds.map(k => at(k, `,objectName_like:${JSON.stringify(READ_KINDS[k][1])}`))].join(' ')}}}}`;
  type Rows = Array<{ sum: { requests: number }; dimensions: { datetimeHour: string; actionType: string } }>;
  const d = await graphql<{ viewer: { accounts: Array<Record<ReadKind | 'all', Rows>> } }>(q, { a: account, from: `${day}T00:00:00Z`, to: `${day}T23:59:59Z`, b: MAIN_BUCKET });
  const got = d.viewer.accounts[0];
  if (!got) throw new Error('no figures for the account');
  const rows = (r: Rows): HourOf[] => r.map(g => ({ action: g.dimensions.actionType, hour: g.dimensions.datetimeHour.slice(11, 13), requests: g.sum.requests }));
  return [rows(got.all), Object.fromEntries(kinds.map(k => [k, rows(got[k])])) as unknown as Record<ReadKind, HourOf[]>];
}

async function hourlyCounts(account: string, day: string, bucket: string, cls: 'A' | 'B'): Promise<Array<{ hour: string; requests: number }>> {
  const q = `query($a:String!,$from:Time!,$to:Time!,$b:String!){viewer{accounts(filter:{accountTag:$a}){r2OperationsAdaptiveGroups(limit:10000,filter:{datetime_geq:$from,datetime_leq:$to,bucketName:$b}){sum{requests}dimensions{datetimeHour actionType}}}}}`;
  const d = await graphql<Groups<{ datetimeHour: string; actionType: string }>>(q, { a: account, from: `${day}T00:00:00Z`, to: `${day}T23:59:59Z`, b: bucket });
  const byHour = new Map<string, number>();
  for (const g of d.viewer.accounts[0]?.r2OperationsAdaptiveGroups ?? []) {
    if (opClass(g.dimensions.actionType) !== cls) continue;
    const h = g.dimensions.datetimeHour.slice(11, 13);
    byHour.set(h, (byHour.get(h) ?? 0) + g.sum.requests);
  }
  return [...byHour].map(([hour, requests]) => ({ hour, requests }));
}

const github = (path: string) => fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY || CODE_REPO}/actions/runs${path}`, { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });

/** GitHub lists at most 1,000 runs for one question, and a busy day has more, so each quarter of the day is asked for by itself. */
export const quarters = (day: string): string[] => ['00', '06', '12', '18'].map(h => `${day}T${h}:00:00Z..${day}T${String(Number(h) + 5).padStart(2, '0')}:59:59Z`);
async function runsIn(created: string): Promise<Array<Run & LoggedRun>> {
  const runs: Array<Run & LoggedRun> = [];
  for (let page = 1; page <= 10; page++) {
    const res = await github(`?created=${created}&per_page=100&page=${page}`);
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for the run list`);
    const batch = ((await res.json()) as { workflow_runs: Array<Run & LoggedRun> }).workflow_runs;
    runs.push(...batch);
    if (batch.length < 100) break;
  }
  return runs;
}
async function runsOn(day: string): Promise<Array<Run & LoggedRun>> {
  return process.env.GITHUB_TOKEN ? (await Promise.all(quarters(day).map(runsIn))).flat() : [];
}
/** The day's runs, and those of the evening before that were still going: a job may take six hours. */
async function runsDuring(day: string): Promise<LoggedRun[]> {
  const before = quarters(new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10))[3];
  return [...(await runsIn(before)).filter(r => r.updated_at >= `${day}T`), ...await runsOn(day)];
}
/** GitHub lets this repo's jobs ask 1,000 times an hour between them; a busy day's logs are about 600. The last ones are left for other jobs. */
const KEEP_REQUESTS = 200;
let requestsLeft = Infinity;
async function runLog(id: number): Promise<Uint8Array> {
  if (requestsLeft < KEEP_REQUESTS) throw new Error('GitHub requests kept for other jobs');
  const res = await github(`/${id}/logs`);
  requestsLeft = Number(res.headers.get('x-ratelimit-remaining') ?? requestsLeft);
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for a log`);
  return new Uint8Array(await res.arrayBuffer());
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) throw new Error('CLOUDFLARE_ACCOUNT_ID is not set');
  // --day YYYY-MM-DD checks an earlier day (a hand run); by default, yesterday (UTC).
  const i = process.argv.indexOf('--day');
  const day = i >= 0 ? process.argv[i + 1] : new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) throw new Error('--day takes YYYY-MM-DD');
  const baseline = new Date(Date.parse(`${day}T00:00:00Z`) - BASELINE_DAYS * 86_400_000).toISOString().slice(0, 10);
  const from = [baseline, billingMonth(day).from].sort()[0];
  const rows = await dailyCounts(account, from, day);
  const spikes = findSpikes(rows.filter(r => r.date >= baseline), day);
  const totals = { A: 0, B: 0 };
  for (const r of rows) { const c = opClass(r.action); if (r.date === day && c !== 'free') totals[c] += r.requests; }
  console.log(`R2 operations on ${day}: Class A ${fmt(totals.A)}, Class B ${fmt(totals.B)}; ${spikes.length} above normal.`);
  // The sizes are only for the log, so failing to read them never stops the check.
  const stored = await dailyStored(account, baseline, day).catch((e: unknown) => { console.log(`Sizes not read: ${e instanceof Error ? e.message : e}`); return []; });
  for (const line of bucketLines(rows, stored, day)) console.log(line);
  if (dryRun) for (const line of hourLines(await hourlyKinds(account, day))) console.log(line);
  // Only for the log too.
  if (dryRun) console.log(await readsByKind(account, day).then(got => readKindLines(...got).join('\n'), (e: unknown) => `Reads by kind of file not split: ${e instanceof Error ? e.message : e}`));
  // CIV-7777: which files, so a job nobody thought of can be named. 24 questions, so hand runs only.
  if (dryRun) console.log(await readsByName(account, day).then(({ rows, cut }) => [`The ${MAIN_BUCKET} reads by name${cut.length ? `, less the least read files of hours ${cut.join(', ')}` : ''}:`, ...readNameLines(rows)].join('\n'), (e: unknown) => `Reads by name not split: ${e instanceof Error ? e.message : e}`));
  // CIV-7818: the reads each cloud job counted, and each Worker (CIV-7876). Only for the log.
  const byWorker = await workerStorage(account, day).catch((e: unknown) => { console.log(`Workers' own storage counts not read: ${e instanceof Error ? e.message : e}`); return []; });
  if (process.env.GITHUB_TOKEN) console.log(await runsDuring(day).then(runs => jobReads(runs, day, runLog)).then(got => readerLines({ ...got, jobs: [...got.jobs, ...byWorker].sort((a, b) => b.read - a.read) }, atlasOps(rows, day), day).join('\n'), (e: unknown) => `Readers not named: ${e instanceof Error ? e.message : e}`));
  // CIV-7781: the Workers' failures, by kind and hour: the day's, or a hand run's last 7 days. Only for the log, as the sizes are.
  const workersFrom = dryRun ? new Date(Date.parse(`${day}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10) : day;
  console.log(await workerRuns(graphql, account, workersFrom, day).then(got => workerErrorLines(got, workersFrom, day).join('\n'), (e: unknown) => `Worker failures not read: ${e instanceof Error ? e.message : e}`));
  // CIV-8047: their computing time, by day, over the same days. Only for the log.
  console.log(await workerCpu(graphql, account, workersFrom, day).then(got => workerCpuLines(got, workersFrom, day).join('\n'), (e: unknown) => `Workers' computing time not read: ${e instanceof Error ? e.message : e}`));
  // CIV-7779: a Worker's reads look like any other in the storage counts; its own hours help tell them apart, though what they count as requests isn't reads alone. Hand runs only.
  if (dryRun) console.log(await workerHours(graphql, account, day).then(got => workerHourLines(got, day).join('\n'), (e: unknown) => `Workers by hour not read: ${e instanceof Error ? e.message : e}`));
  const pace = budgetPace(rows, day, opClass);
  console.log(budgetLine(pace));
  const runs = spikes.length || pace.over ? await runsOn(day) : [];
  const jobRuns = runs.filter(r => !/check|uptime|codeql|dependabot/i.test(r.name));
  const hoursOf = async (s: { bucket: string; cls: 'A' | 'B' }) => { const hours = busiestHours(await hourlyCounts(account, day, s.bucket, s.cls)); return { hours, jobs: likelyJobs(jobRuns, day, hours) }; };
  const items = [];
  for (const s of spikes) {
    const at = await hoursOf(s);
    items.push({ ...s, ...at });
    console.log(`  ${s.bucket} Class ${s.cls}: ${fmt(s.count)} (median ${fmt(Math.round(s.median))}), hours ${at.hours.join(' ')}`);
  }
  const causes: BudgetReport['causes'] = [];
  if (pace.over) for (const c of pace.causes) causes.push({ ...c, ...(await hoursOf(c)) });
  const runUrl = process.env.GITHUB_RUN_ID ? `https://github.com/${process.env.GITHUB_REPOSITORY || CODE_REPO}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const body = r2OpsIssueBody(day, items, runUrl, { pace, causes });
  const open = dryRun ? null : await findOpenIssueByTitle(R2_OPS_ISSUE_TITLE);
  const action = oneIssueAction(issueMarks(day, items, pace), open ? markedSpikes(open.body) ?? [] : null);
  if (dryRun) { console.log(`Dry run: would ${action}.\n${body}`); return; }
  await applyIssueAction(action, { title: R2_OPS_ISSUE_TITLE, body, open, updateNote: `Updated for ${day}.`, closeNote: `R2 operations were back within range on ${day}, and the month is on pace to stay within its limits.` });
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
