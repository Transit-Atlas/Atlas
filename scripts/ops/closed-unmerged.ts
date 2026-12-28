/**
 * CIV-7417: lists closed items with work that isn't on main, or whose last comment says something is left, and
 * the one-off workflows still on at GitHub after their item closed (CIV-7649; not with --as-of, --item or --json). Reads only: it
 * never opens, closes or changes an item, and it never touches a branch.
 *
 *   npx tsx scripts/ops/closed-unmerged.ts                      items closed in the last 7 days
 *   npx tsx scripts/ops/closed-unmerged.ts --since 2026-12-01   closed since a day
 *   npx tsx scripts/ops/closed-unmerged.ts --as-of 2026-12-21   as things stood at the end of that day
 *   npx tsx scripts/ops/closed-unmerged.ts --item CIV-4927,CIV-5488   these items, closed or not
 *   npx tsx scripts/ops/closed-unmerged.ts --seen <file> --cleared <file>   only the lines that weren't there last time, and the
 *       total. --seen keeps last time's lines; --cleared lists the ones someone has read, each with a reason (checkin.zsh runs this)
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { ranDirectly } from '../lib/ranDirectly';
import { type BranchCommit, type ReportLine, SKIPPED, finishedWorkflows, isSmall, itemsNamed, lastWord, lineKey, reachedMain, readCleared, reportLines, saysLeft, sortLines, workOffMain, workflowItem } from './closedUnmerged';
import { gh } from './findRuleFresh';
import { LINEAR_API, keychainKey } from './findRuleLinear';

/** Where finished or set-aside work sits. Check, batch and dry-run tags are copies of a branch, so they are left out. */
const KEPT_REFS = ['--branches', '--remotes', ...['archive', 'parked', 'handoff', 'src', 'analysis'].map(t => `--glob=refs/tags/${t}/*`)];
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/** Every commit `git log <range>` gives, with the lines it adds. */
export async function readCommits(range: string[], each: (c: BranchCommit) => void, cwd = process.cwd()): Promise<void> {
  const p = spawn('git', ['log', '-p', '--no-merges', '--no-color', '--no-ext-diff', '-U0', '--format=%x01%H%x00%ct%x00%s%x00%b%x02', ...range], { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  const done = new Promise<number | null>(r => p.on('close', r));
  let c: BranchCommit | null = null, body = false, skip = false;
  for await (const line of createInterface({ input: p.stdout, crlfDelay: Infinity })) {
    if (line.startsWith('\x01')) {
      if (c) each(c);
      const [sha, at, subject, rest = ''] = line.slice(1).split('\0');
      c = { sha, at: Number(at), subject, body: rest.replace('\x02', ''), files: [], added: [] };
      body = !rest.includes('\x02');
    } else if (!c) continue;
    else if (body) { if (line.includes('\x02')) body = false; c.body += `\n${line.replace('\x02', '')}`; }
    else if (line.startsWith('+++ ')) { const f = line.slice(6); skip = line === '+++ /dev/null' || SKIPPED.test(f); if (!skip) c.files.push(f); }
    else if (!skip && line.startsWith('+')) { const k = lineKey(line.slice(1)); if (k) c.added.push(k); }
  }
  if (c) each(c);
  const code = await done;
  if (code !== 0) throw new Error(`git log ended with ${code}, so the list would be short.`);
}

interface ClosedItem { identifier: string; title: string; completedAt: string | null; state: { type: string }; comments: { nodes: Array<{ body: string; createdAt: string }> }; history?: { nodes: Array<{ createdAt: string; toState: { type: string } | null }> } }

/** Every item finished in the window with its newest comments. Throws rather than return part of the list. */
async function closedItems(filter: object, withHistory = false): Promise<ClosedItem[]> {
  const key = keychainKey();
  if (!key) throw new Error('No Linear key in the keychain, so closed items can\'t be read.');
  const out: ClosedItem[] = [];
  for (let after: string | null = null; ;) {
    const res = await fetch(LINEAR_API, { method: 'POST', signal: AbortSignal.timeout(60_000), headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({
      query: `query Closed($after: String, $filter: IssueFilter!) { issues(first: 50, after: $after, includeArchived: true, filter: $filter) { nodes { identifier title completedAt state { type } comments(first: 20) { nodes { body createdAt } } ${withHistory ? 'history(first: 50) { nodes { createdAt toState { type } } }' : ''} } pageInfo { hasNextPage endCursor } } }`,
      variables: { after, filter } }) });
    const json = await res.json() as { data?: { issues: { nodes: ClosedItem[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }; errors?: Array<{ message: string }> };
    if (!json.data) throw new Error(`Linear answered ${res.status}: ${json.errors?.[0]?.message ?? 'no data'}`);
    out.push(...json.data.issues.nodes);
    if (!json.data.issues.pageInfo.hasNextPage) return out;
    after = json.data.issues.pageInfo.endCursor;
  }
}

const WORKFLOWS = '.github/workflows/';

/** GitHub's active workflows that main has no file for and whose item isn't open. An item Linear doesn't give counts as closed, so it is listed. */
async function workflowsLeftOn(main: string): Promise<ReportLine[]> {
  const active = (await gh(['api', '--paginate', 'repos/Transit-Atlas/Atlas/actions/workflows?per_page=100', '-q', '.workflows[]|select(.state=="active")|.path']))
    .split('\n').filter(p => p.startsWith(WORKFLOWS)).map(p => p.slice(WORKFLOWS.length));
  if (!active.length) throw new Error('GitHub gave no active workflows.');
  const onMain = new Set(git('ls-tree', '--name-only', main, WORKFLOWS).split('\n').map(p => p.slice(WORKFLOWS.length)));
  const numbers = [...new Set(active.filter(f => !onMain.has(f)).flatMap(f => workflowItem(f) ?? []))];
  const items = numbers.length ? await closedItems({ team: { key: { eq: 'CIV' } }, number: { in: numbers } }) : [];
  const open = items.filter(i => !['completed', 'canceled', 'duplicate'].includes(i.state.type)).map(i => Number(i.identifier.slice(4)));
  return finishedWorkflows(active, onMain, new Set(open));
}

async function main(): Promise<void> {
  const flags = process.argv.slice(2);
  assertKnownFlags(flags, { '--since': 'value', '--as-of': 'value', '--item': 'value', '--json': 'flag', '--seen': 'value', '--cleared': 'value' });
  const opt = (name: string) => { const i = flags.indexOf(name); return i >= 0 ? flags[i + 1] : undefined; };
  const asOf = opt('--as-of'), item = opt('--item'), seen = opt('--seen');
  // Read before anything slow, so a line it can't read stops the run at once. A cleared list that isn't there is an error too.
  const cleared = opt('--cleared') ? readCleared(readFileSync(opt('--cleared')!, 'utf8')) : new Set<string>();
  for (const d of [asOf, opt('--since')]) if (d && !/^\d{4}-\d\d-\d\d$/.test(d)) throw new Error(`Give a day as YYYY-MM-DD, not ${d}.`);
  const end = asOf ? new Date(`${asOf}T23:59:59`) : new Date();
  const since = opt('--since') ? new Date(`${opt('--since')}T00:00:00`) : new Date(end.getTime() - (asOf ? 1 : 7) * 86_400_000);

  // GitHub's main: this Mac's own may be ahead of what is live.
  const main = git('rev-list', '-1', '--first-parent', `--before=${end.toISOString()}`, 'origin/main');
  if (!main) throw new Error('No commit on origin/main that early.');
  const items = await closedItems(item ? { team: { key: { eq: 'CIV' } }, number: { in: item.split(',').map(i => Number(i.replace(/\D/g, ''))) } }
    : { team: { key: { eq: 'CIV' } }, completedAt: { gte: since.toISOString(), lte: end.toISOString() } });

  // Looking back at a day, an item closed then and reopened since counts as it stood: its history says so, its status doesn't.
  if (asOf && !item) {
    const inWindow = (t: string) => new Date(t) >= since && new Date(t) <= end;
    for (const i of await closedItems({ team: { key: { eq: 'CIV' } }, updatedAt: { gte: since.toISOString() }, or: [{ completedAt: { null: true } }, { completedAt: { gt: end.toISOString() } }] }, true)) {
      const closed = i.history?.nodes.find(h => h.toState?.type === 'completed' && inWindow(h.createdAt));
      if (closed) items.push({ ...i, completedAt: closed.createdAt });
    }
  }

  const onMain = new Set<string>(), mainNames = new Set<string>();
  const commits: BranchCommit[] = [];
  await Promise.all([
    readCommits([main], c => { for (const l of c.added) onMain.add(l); for (const id of itemsNamed(c.subject, c.body)) mainNames.add(id); }),
    readCommits([`--before=${end.toISOString()}`, ...KEPT_REFS, '--not', main], c => { commits.push(c); }),
  ]);
  const work = workOffMain(commits, onMain);
  const arrived = reachedMain(git('log', '--format=%ct%x00%s', main));
  const rows = items.map(i => {
    const said = lastWord(i.comments.nodes, end);
    // "Not merged yet" written before the item's work reached main is answered by the merge.
    const newest = said && Date.parse(said.createdAt) / 1000 > (arrived.get(i.identifier) ?? 0) ? said : null;
    return { id: i.identifier, title: i.title, closed: i.completedAt, state: i.state.type, off: work.get(i.identifier) ?? [], onMain: mainNames.has(i.identifier), left: newest ? saysLeft(newest.body) : null };
  }).filter(r => r.off.length || r.left);
  if (flags.includes('--json')) { console.log(JSON.stringify(rows)); return; }
  const workflows = asOf || item ? [] : await workflowsLeftOn(main);
  if (seen) {
    const { open, fresh } = sortLines([...reportLines(rows), ...workflows], new Set(existsSync(seen) ? readFileSync(seen, 'utf8').split('\n') : []), cleared);
    for (const l of fresh) console.log(`${l.key}  ${l.text}`);
    console.log(`Closed items: ${items.length} read, ${fresh.length} new lines, ${open.length} in all (npm run closed-unmerged).`);
    writeFileSync(`${seen}.new`, `${open.map(l => l.key).join('\n')}\n`);
    renameSync(`${seen}.new`, seen);
    return;
  }
  const big = rows.map(r => ({ ...r, off: r.off.filter(w => !isSmall(w)) }));
  const shown = big.filter(r => r.off.length || r.left);
  console.log(`${items.length} ${item ? '' : 'closed '}items read against GitHub's main ${main.slice(0, 10)}: ${big.filter(r => r.off.length).length} have work off main, ${rows.filter(r => r.left).length} say something is left.`);
  for (const r of shown.sort((a, b) => (b.off[0]?.missing ?? 0) - (a.off[0]?.missing ?? 0))) {
    console.log(`\n${r.id}  ${r.title.slice(0, 110)}${r.off.length && !r.onMain ? '  [nothing on main names it]' : ''}`);
    for (const w of r.off.slice(0, 3)) console.log(`  ${w.sha.slice(0, 10)}  ${w.missing} of ${w.added} lines not on main  ${w.subject.slice(0, 100)}`);
    if (r.off.length > 3) console.log(`  and ${r.off.length - 3} more commits`);
    if (r.left) console.log(`  last comment: ${r.left}`);
  }
  for (const w of workflows) console.log(`\n${w.key}  ${w.text}`);
  const small = big.filter(r => !r.off.length && rows.find(x => x.id === r.id)!.off.length).map(r => r.id);
  if (small.length) console.log(`\nOnly a few lines off main, most often reworded on the way: ${small.join(', ')}`);
}

if (ranDirectly(import.meta.url)) main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
