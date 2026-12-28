/**
 * CIV-7781: each Atlas Worker's requests and failed runs, by kind and hour, for the daily R2 operations check's log. Cloudflare counts
 * a run it stopped for memory or time under its own kind, and nothing else here saw those: the Live reader, the recorder and the
 * hosted MCP each have a memory limit. The log is public: Worker names, kinds and counts only.
 */
export interface WorkerRuns { worker: string; status: string; date: string; hour: string; requests: number }

/** How a run that worked ends; the last two are a visitor who left first. Any other kind is a failure, whatever Cloudflare calls it. */
const FINE = new Set(['success', 'clientDisconnected', 'responseStreamDisconnected']);
/** Stopped for passing a limit: memory or time. */
const isLimit = (status: string) => /^exceeded/i.test(status);
const ATLAS_WORKER = /^atlas-/;
/** The most rows Cloudflare answers one question with. */
const ROWS = 10_000;
const fmt = (n: number) => n.toLocaleString('en-US');
const sum = (rows: readonly WorkerRuns[]) => rows.reduce((n, r) => n + r.requests, 0);

/** One line per Atlas Worker with its requests, then one per kind of failure and day, by hour (UTC); last, the Workers stopped for memory or time. */
export function workerErrorLines(rows: readonly WorkerRuns[], from: string, to: string): string[] {
  const days = from === to ? `on ${to}` : `from ${from} to ${to}`;
  const ours = rows.filter(r => ATLAS_WORKER.test(r.worker));
  if (!ours.length) return [`Workers ${days}: Cloudflare gave no runs.`];
  const lines = [`Workers ${days}${rows.length >= ROWS ? ' (cut short: more rows than Cloudflare answers at once)' : ''}:`], stopped: string[] = [];
  for (const worker of [...new Set(ours.map(r => r.worker))].sort()) {
    const all = ours.filter(r => r.worker === worker), failed = all.filter(r => !FINE.has(r.status));
    lines.push(`  ${worker}: ${fmt(sum(all))} runs, ${fmt(sum(failed))} failed`);
    if (failed.some(r => isLimit(r.status))) stopped.push(worker);
    for (const at of [...new Set(failed.map(r => `${r.status} on ${r.date}`))].sort()) {
      const hours = Array<number>(24).fill(0);
      for (const r of failed) if (`${r.status} on ${r.date}` === at) hours[Number(r.hour)] += r.requests;
      lines.push(`    ${at}: ${fmt(hours.reduce((n, x) => n + x, 0))}; by hour, 00 to 23: ${hours.join(' ')}`);
    }
  }
  lines.push(stopped.length ? `  Stopped for memory or time: ${stopped.join(', ')}` : '  None was stopped for memory or time.');
  return lines;
}

type Graphql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;
export async function workerRuns(graphql: Graphql, account: string, from: string, to: string): Promise<WorkerRuns[]> {
  const q = `query($a:String!,$from:Time!,$to:Time!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:${ROWS},filter:{datetime_geq:$from,datetime_leq:$to}){sum{requests}dimensions{scriptName status datetimeHour}}}}}`;
  type Data = { viewer: { accounts: Array<{ workersInvocationsAdaptive: Array<{ sum: { requests: number }; dimensions: { scriptName: string; status: string; datetimeHour: string } }> }> } };
  const d = await graphql<Data>(q, { a: account, from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` });
  const got = d.viewer.accounts[0];
  if (!got) throw new Error('no figures for the account');
  return got.workersInvocationsAdaptive.map(g => ({ worker: g.dimensions.scriptName, status: g.dimensions.status, date: g.dimensions.datetimeHour.slice(0, 10), hour: g.dimensions.datetimeHour.slice(11, 13), requests: g.sum.requests }));
}
