/**
 * CIV-7781: each Atlas Worker's requests and failed runs, by kind and hour, for the daily R2 operations check's log. Cloudflare counts
 * a run it stopped for memory or time under its own kind, and nothing else here saw those: the Live reader, the recorder and the
 * hosted MCP each have a memory limit. The log is public: Worker names, kinds and counts only.
 */
export interface WorkerRuns { worker: string; status: string; date: string; hour: string; requests: number }

/** How a run that worked ends; the last two are a visitor who left first. Any other kind is a failure, whatever Cloudflare calls it. */
const FINE = new Set(['success', 'clientDisconnected', 'responseStreamDisconnected']);
/** Cloudflare marked the run as over a limit: memory, time, or its general `exceededResources`. A run can also fail from too little memory under another kind. */
const isLimit = (status: string) => /^exceeded/i.test(status);
const ATLAS_WORKER = 'atlas-';
/** The most rows Cloudflare answers one question with. */
const ROWS = 10_000;
const fmt = (n: number) => n.toLocaleString('en-US');
const sum = (rows: readonly WorkerRuns[]) => rows.reduce((n, r) => n + r.requests, 0);

/** One line per Atlas Worker with its requests, then one per kind of failure and day, by hour (UTC); last, the Workers with a run over a limit. */
export function workerErrorLines(rows: readonly WorkerRuns[], from: string, to: string): string[] {
  const days = from === to ? `on ${to}` : `from ${from} to ${to}`;
  const ours = rows.filter(r => r.worker.startsWith(ATLAS_WORKER));
  const cut = rows.length >= ROWS;
  if (!ours.length) return [`Workers ${days}: Cloudflare gave no runs.`];
  const lines = [`Workers ${days}${cut ? ' (cut short: more rows than Cloudflare answers at once, so a failure may be missing)' : ''}:`], over: string[] = [];
  for (const worker of [...new Set(ours.map(r => r.worker))].sort()) {
    const all = ours.filter(r => r.worker === worker), failed = all.filter(r => !FINE.has(r.status));
    lines.push(`  ${worker}: ${fmt(sum(all))} runs, ${fmt(sum(failed))} failed`);
    if (failed.some(r => isLimit(r.status))) over.push(worker);
    for (const at of [...new Set(failed.map(r => `${r.status} on ${r.date}`))].sort()) {
      const hours = Array<number>(24).fill(0);
      for (const r of failed) if (`${r.status} on ${r.date}` === at) hours[Number(r.hour)] += r.requests;
      lines.push(`    ${at}: ${fmt(hours.reduce((n, x) => n + x, 0))}; by hour, 00 to 23: ${hours.join(' ')}`);
    }
  }
  lines.push(over.length ? `  Over a limit: ${over.join(', ')}` : `  Cloudflare marked no run as over a limit${cut ? ' in the rows it gave' : ''}.`);
  return lines;
}

type Graphql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;
export async function workerRuns(graphql: Graphql, account: string, from: string, to: string): Promise<WorkerRuns[]> {
  const q = `query($a:String!,$from:Time!,$to:Time!,$w:String!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:${ROWS},filter:{datetime_geq:$from,datetime_leq:$to,scriptName_like:$w}){sum{requests}dimensions{scriptName status datetimeHour}}}}}`;
  type Data = { viewer: { accounts: Array<{ workersInvocationsAdaptive: Array<{ sum: { requests: number }; dimensions: { scriptName: string; status: string; datetimeHour: string } }> }> } };
  const d = await graphql<Data>(q, { a: account, from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z`, w: `${ATLAS_WORKER}%` });
  const got = d.viewer.accounts[0];
  if (!got) throw new Error('no figures for the account');
  return got.workersInvocationsAdaptive.map(g => ({ worker: g.dimensions.scriptName, status: g.dimensions.status, date: g.dimensions.datetimeHour.slice(0, 10), hour: g.dimensions.datetimeHour.slice(11, 13), requests: g.sum.requests }));
}

export interface HourOfRuns { worker: string; hour: string; requests: number; subrequests: number }
/** CIV-7779: one day's runs of each Atlas Worker by hour, and Cloudflare's subrequests for them, to set beside the storage reads by hour. Its metrics page counts `fetch` calls as subrequests, its limits page storage and database calls too, so these hint at a Worker's reads and don't count them. */
export function workerHourLines(rows: readonly HourOfRuns[], day: string): string[] {
  const ours = rows.filter(r => r.worker.startsWith(ATLAS_WORKER));
  if (!ours.length) return [`Workers by hour on ${day}: Cloudflare gave no runs.`];
  const lines = [`Workers by hour on ${day}, 00 to 23 (UTC)${rows.length >= ROWS ? ' (cut short, so the real counts may be higher)' : ''}. The requests are Cloudflare's subrequests: calls to any site, Worker or database, and maybe not its storage reads:`];
  for (const worker of [...new Set(ours.map(r => r.worker))].sort()) for (const [what, of] of [['runs', 'requests'], ['requests they made', 'subrequests']] as const) {
    const hours = Array<number>(24).fill(0);
    for (const r of ours) if (r.worker === worker) hours[Number(r.hour)] += r[of];
    lines.push(`  ${worker} ${what}: ${fmt(hours.reduce((n, x) => n + x, 0))}; ${hours.join(' ')}`);
  }
  return lines;
}
export async function workerHours(graphql: Graphql, account: string, day: string): Promise<HourOfRuns[]> {
  const q = `query($a:String!,$from:Time!,$to:Time!,$w:String!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:${ROWS},filter:{datetime_geq:$from,datetime_leq:$to,scriptName_like:$w}){sum{requests subrequests}dimensions{scriptName datetimeHour}}}}}`;
  type Data = { viewer: { accounts: Array<{ workersInvocationsAdaptive: Array<{ sum: { requests: number; subrequests: number }; dimensions: { scriptName: string; datetimeHour: string } }> }> } };
  const d = await graphql<Data>(q, { a: account, from: `${day}T00:00:00Z`, to: `${day}T23:59:59Z`, w: `${ATLAS_WORKER}%` });
  const got = d.viewer.accounts[0];
  if (!got) throw new Error('no figures for the account');
  return got.workersInvocationsAdaptive.map(g => ({ worker: g.dimensions.scriptName, hour: g.dimensions.datetimeHour.slice(11, 13), requests: g.sum.requests, subrequests: g.sum.subrequests }));
}

export interface DayOfCpu { worker: string; date: string; requests: number; cpuUs: number }
/** CIV-8047: each Atlas Worker's computing time by day, which the bill counts, and the average for a run, so a change that should save some can be checked. */
export function workerCpuLines(rows: readonly DayOfCpu[], from: string, to: string): string[] {
  const ours = rows.filter(r => r.worker.startsWith(ATLAS_WORKER));
  const days = from === to ? `on ${to}` : `from ${from} to ${to}`;
  if (!ours.length) return [`Workers' computing time ${days}: Cloudflare gave no runs.`];
  const lines = [`Workers' computing time ${days} (UTC), in seconds, and milliseconds a run${rows.length >= ROWS ? ' (cut short, so some may be missing)' : ''}:`];
  for (const worker of [...new Set(ours.map(r => r.worker))].sort()) {
    const byDay = ours.filter(r => r.worker === worker).sort((a, b) => a.date.localeCompare(b.date));
    lines.push(`  ${worker}: ${byDay.map(r => `${r.date} ${fmt(Math.round(r.cpuUs / 1e6))} s, ${(r.cpuUs / 1e3 / Math.max(r.requests, 1)).toFixed(1)} ms`).join('; ')}`);
  }
  return lines;
}
export async function workerCpu(graphql: Graphql, account: string, from: string, to: string): Promise<DayOfCpu[]> {
  const q = `query($a:String!,$from:Time!,$to:Time!,$w:String!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:${ROWS},filter:{datetime_geq:$from,datetime_leq:$to,scriptName_like:$w}){sum{requests cpuTimeUs}dimensions{scriptName date}}}}}`;
  type Data = { viewer: { accounts: Array<{ workersInvocationsAdaptive: Array<{ sum: { requests: number; cpuTimeUs: number }; dimensions: { scriptName: string; date: string } }> }> } };
  const d = await graphql<Data>(q, { a: account, from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z`, w: `${ATLAS_WORKER}%` });
  const got = d.viewer.accounts[0];
  if (!got) throw new Error('no figures for the account');
  return got.workersInvocationsAdaptive.map(g => ({ worker: g.dimensions.scriptName, date: g.dimensions.date, requests: g.sum.requests, cpuUs: g.sum.cpuTimeUs }));
}
