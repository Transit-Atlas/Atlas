/**
 * CIV-7190: the hourly check-in's list of left-behind branches and worktrees (projects/atlas/checkin.zsh runs it from the
 * main checkout). Prints a few lines and writes the full list to ~/.cache/atlas-checkin/unmerged-branches.txt.
 * Item statuses come from Linear with find-rule's read-only key (keychain service atlas-find-rule-linear; never printed).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { keychainKey } from './findRuleLinear';
import { type ItemState, closed, counts, fullList, idleWorktrees, staleBranches, summary } from './unmergedBranches';

async function linearStates(ids: readonly string[]): Promise<Map<string, ItemState>> {
  const key = keychainKey();
  if (!key) throw new Error('no Linear key in the keychain');
  const states = new Map<string, ItemState>();
  for (let i = 0; i < ids.length; i += 100) {
    // A filter, not one lookup an id: a number with no item is left out instead of failing the whole read.
    const res = await fetch('https://api.linear.app/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key },
      body: JSON.stringify({ query: 'query States($numbers: [Float!]) { issues(first: 100, includeArchived: true, filter: { team: { key: { eq: "CIV" } }, number: { in: $numbers } }) { nodes { identifier state { name type } } } }',
        variables: { numbers: ids.slice(i, i + 100).map(id => Number(id.slice(4))) } }), signal: AbortSignal.timeout(20_000) });
    const json = res.ok ? await res.json() as { data?: { issues: { nodes: { identifier: string; state: ItemState }[] } } } : {};
    if (!json.data) throw new Error(`Linear answered ${res.status} with no data`);
    for (const n of json.data.issues.nodes) states.set(n.identifier, n.state);
  }
  return states;
}

const cwd = process.cwd();
const now = Math.floor(Date.now() / 1000);
console.log(counts(cwd));
const branches = staleBranches(cwd, now);
// Every id a branch or worktree could carry, so Linear is read once.
const treeIds: string[] = [];
idleWorktrees(cwd, now, ids => { treeIds.push(...ids); return false; });
let states: Map<string, ItemState> | null = null;
try { states = await linearStates([...new Set([...branches.flatMap(b => b.ids), ...treeIds])]); }
catch (e) { console.log(`NOT CHECKED: item statuses and closed-item worktrees (${(e as Error).message}); items are listed by ID only`); }
const trees = states ? idleWorktrees(cwd, now, ids => closed(ids, states)) : null;
const dir = join(homedir(), '.cache', 'atlas-checkin'), file = join(dir, 'unmerged-branches.txt');
mkdirSync(dir, { recursive: true });
writeFileSync(file, fullList(branches, trees, states, now));
for (const line of summary(branches, trees, states, now, file)) console.log(line);
