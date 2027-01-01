/**
 * CIV-7190: what the hourly check-in reports as left behind: local branches holding work main doesn't have with no commit
 * for two days, and idle worktrees whose item is closed. Read only: no branch or worktree is changed.
 *
 * "Work main doesn't have" is by patch, not by SHA: a cherry-picked or rebased commit counts as on main, and so does a
 * branch whose merge into main would change nothing (a squash).
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const IDLE_HOURS = 48;
const OLDEST_SHOWN = 5;
const WORKTREES_SHOWN = 8;
const CLOSED = ['completed', 'canceled', 'duplicate'];

export interface Branch { name: string; tip: string; lastCommit: number; ids: string[] }
export interface Worktree { name: string; ids: string[]; untracked: string[] }
export interface ItemState { name: string; type: string }

const run = (cwd: string, args: string[], input?: string, env?: NodeJS.ProcessEnv) =>
  execFileSync('git', args, { cwd, input, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', ...env } });
const lines = (text: string) => text.split('\n').filter(Boolean);

/** CIV ids in a branch or folder name ("civ-12", "civ12"), else in the given commit subjects. */
export function itemIds(name: string, subjects: readonly string[] = []): string[] {
  const named = [...name.matchAll(/civ-?(\d+)/gi)];
  const found = named.length ? named : subjects.flatMap(s => [...s.matchAll(/\bCIV-(\d+)/g)]);
  return [...new Set(found.map(m => `CIV-${m[1]}`))];
}

/** commit → patch id, for the commits named. */
function patchIds(cwd: string, shas: readonly string[]): Map<string, string> {
  if (!shas.length) return new Map();
  const out = execFileSync('sh', ['-c', 'git log --stdin --no-walk -p --no-textconv --no-ext-diff --no-renames | git patch-id --stable'],
    { cwd, input: shas.join('\n'), encoding: 'utf8', maxBuffer: 1 << 26 });
  return new Map(lines(out).map(l => { const [patch, sha] = l.split(' '); return [sha, patch]; }));
}

/**
 * The branches whose merge into main would leave main's files as they are. Its scratch objects go to a temp folder. Every branch is
 * tried first without merging CHANGELOG.md, and only those that then change no other file are tried again with it merged: that
 * merge starts five programs a branch (scripts/ops/changelog-merge.mjs), and 500 branches took the check-in past its three minutes.
 */
function mergesToNothing(cwd: string, main: string, tips: readonly string[]): Set<string> {
  if (!tips.length) return new Set();
  const objects = resolve(cwd, run(cwd, ['rev-parse', '--git-path', 'objects']).trim());
  const scratch = mkdtempSync(join(tmpdir(), 'unmerged-'));
  const env = { GIT_OBJECT_DIRECTORY: join(scratch, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: objects };
  try {
    mkdirSync(join(scratch, 'objects'));
    const mainTree = run(cwd, ['rev-parse', `${main}^{tree}`]).trim();
    /** The tree each branch merges to, leaving out those that conflict. */
    const merged = (tried: readonly string[], config: readonly string[] = []): [string, string][] => {
      if (!tried.length) return [];
      const tokens = run(cwd, [...config, 'merge-tree', '--write-tree', '--stdin', '--no-messages', '--name-only'], tried.map(t => `${main} ${t}\n`).join(''), env).split('\0');
      // One record a merge: clean flag, tree, any conflicted files, then an empty field.
      const out: [string, string][] = [];
      let i = 0;
      for (const tip of tried) {
        const clean = tokens[i++] === '1', tree = tokens[i++];
        while (tokens[i]) i++;
        i++;
        if (clean) out.push([tip, tree]);
      }
      return out;
    };
    // A branch that took main in more than once can end with its own changelog even here, so that file is left out of the comparison.
    const first = merged(tips, ['-c', 'merge.atlas-changelog.driver=true']), other = new Set<string>();
    let tree = '';
    const pairs = first.filter(([, t]) => t !== mainTree).map(([, t]) => `${mainTree} ${t}\n`).join('');
    for (const line of pairs ? lines(run(cwd, ['diff-tree', '--stdin', '--name-only', '-r'], pairs, env)) : []) {
      if (line.startsWith(`${mainTree} `)) tree = line.slice(mainTree.length + 1);
      else if (line !== 'CHANGELOG.md') other.add(tree);
    }
    return new Set(merged(first.filter(([, t]) => !other.has(t)).map(([tip]) => tip)).filter(([, t]) => t === mainTree).map(([tip]) => tip));
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

/** Local branches with work main doesn't have and no commit for IDLE_HOURS, oldest first. */
export function staleBranches(cwd: string, now: number, mainBranch = 'main'): Branch[] {
  // By SHA: a merge that lands while this runs would otherwise leave every branch with no work left looking unmerged.
  const main = run(cwd, ['rev-parse', `${mainBranch}^{commit}`]).trim();
  const refs = lines(run(cwd, ['for-each-ref', '--format=%(objectname) %(committerdate:unix) %(refname)', 'refs/heads']))
    .map(l => { const [tip, at, ref] = l.split(' '); return { tip, lastCommit: Number(at), name: ref.slice('refs/heads/'.length) }; })
    .filter(r => r.name !== mainBranch && now - r.lastCommit >= IDLE_HOURS * 3600);
  if (!refs.length) return [];
  // One walk for every branch: all their commits that main can't reach.
  const commits = new Map(lines(run(cwd, ['log', '--stdin', '--format=%H%x09%P%x09%at%x09%s'], `^${main}\n${refs.map(r => r.tip).join('\n')}\n`))
    .map(l => { const [sha, parents, at, ...subject] = l.split('\t'); return [sha, { parents: parents ? parents.split(' ') : [], at: Number(at), subject: subject.join('\t') }]; }));
  const ahead = refs.map(ref => {
    const seen = new Set<string>(), queue = [ref.tip];
    while (queue.length) {
      const sha = queue.pop()!;
      if (seen.has(sha) || !commits.has(sha)) continue;
      seen.add(sha);
      queue.push(...commits.get(sha)!.parents);
    }
    return { ref, shas: [...seen] };
  }).filter(a => a.shas.length);
  const work = [...new Set(ahead.flatMap(a => a.shas))].filter(sha => commits.get(sha)!.parents.length < 2);
  // A cherry-pick or rebase keeps the author date, and one made again by hand usually keeps the subject, so only main's commits
  // sharing either are worth a diff (all of main's takes over a minute).
  const dates = new Set(work.map(sha => commits.get(sha)!.at)), subjects = new Set(work.map(sha => commits.get(sha)!.subject));
  const since = work.reduce((min, sha) => Math.min(min, commits.get(sha)!.at), now) - 2 * 86400;
  const twins = lines(run(cwd, ['log', '--no-merges', `--since=@${since}`, '--format=%H%x09%at%x09%s', main]))
    .map(l => l.split('\t')).filter(([, at, ...subject]) => dates.has(Number(at)) || subjects.has(subject.join('\t'))).map(([sha]) => sha);
  const onMain = new Set(patchIds(cwd, twins).values());
  const mine = patchIds(cwd, work);
  const unmatched = ahead.filter(a => {
    const own = a.shas.filter(sha => commits.get(sha)!.parents.length < 2);
    // An empty commit has no patch id and holds no work.
    return !own.length || own.some(sha => mine.has(sha) && !onMain.has(mine.get(sha)!));
  });
  // A branch with no shared history can't be trial-merged; it stays listed.
  const rootless = (a: (typeof ahead)[number]) => a.shas.some(sha => !commits.get(sha)!.parents.length);
  const same = mergesToNothing(cwd, main, unmatched.filter(a => !rootless(a)).map(a => a.ref.tip));
  return unmatched.filter(a => !same.has(a.ref.tip))
    .map(a => ({ ...a.ref, ids: itemIds(a.ref.name, a.shas.map(sha => commits.get(sha)!.subject)) }))
    .sort((a, b) => a.lastCommit - b.lastCommit);
}

/** Unlocked worktrees (not the main checkout) with no commit and no changed file for IDLE_HOURS, with their untracked files. */
export function idleWorktrees(cwd: string, now: number, isClosed: (ids: string[]) => boolean): Worktree[] {
  const out: Worktree[] = [];
  const blocks = run(cwd, ['worktree', 'list', '--porcelain']).split('\n\n').filter(Boolean).slice(1);
  for (const block of blocks) {
    const field = (key: string) => block.split('\n').find(l => l.startsWith(`${key} `))?.slice(key.length + 1);
    const dir = field('worktree')!;
    if (/^(locked|prunable)/m.test(block)) continue;
    const branch = field('branch')?.slice('refs/heads/'.length);
    const name = dir.split('/').pop()!;
    const ids = itemIds(branch ?? name);
    if (!ids.length || !isClosed(ids)) continue;
    if (now - Number(run(cwd, ['log', '-1', '--format=%ct', field('HEAD')!]).trim()) < IDLE_HOURS * 3600) continue;
    let status: string[];
    try { status = run(dir, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']).split('\0').filter(Boolean); } catch { continue; }
    const recent = status.some(s => { try { return now - lstatSync(join(dir, s.slice(3))).mtimeMs / 1000 < IDLE_HOURS * 3600; } catch { return false; } });
    if (recent) continue;
    out.push({ name, ids, untracked: status.filter(s => s.startsWith('?? ')).map(s => s.slice(3)) });
  }
  return out;
}

/** The most worktrees and branches expected at once (manager, 2026-12-24); past either, the check-in complains. */
export const MOST_WORKTREES = 60;
export const MOST_BRANCHES = 120;

/** The check-in's count line, printed every time. The main checkout isn't counted. */
export function counts(cwd: string): string {
  const trees = lines(run(cwd, ['worktree', 'list', '--porcelain'])).filter(l => l.startsWith('worktree ')).length - 1;
  return countLine(trees, lines(run(cwd, ['for-each-ref', '--format=%(refname)', 'refs/heads'])).length);
}
export function countLine(trees: number, branches: number): string {
  const over = [trees > MOST_WORKTREES && `worktrees over ${MOST_WORKTREES}`, branches > MOST_BRANCHES && `branches over ${MOST_BRANCHES}`].filter(Boolean);
  return `Worktrees: ${trees}. Branches: ${branches}.${over.length ? ` TOO MANY: ${over.join(', ')}; clear merged ones.` : ''}`;
}

const describe = (ids: readonly string[], states: ReadonlyMap<string, ItemState> | null) =>
  ids.map(id => states ? `${id} ${states.get(id)?.name ?? 'not found'}` : id).join(', ') || 'no item';
export const closed = (ids: readonly string[], states: ReadonlyMap<string, ItemState> | null) =>
  ids.length > 0 && ids.every(id => CLOSED.includes(states?.get(id)?.type ?? ''));
const days = (from: number, now: number) => `${Math.floor((now - from) / 86400)}d`;

/** The full list, one branch or worktree a line. */
export function fullList(branches: readonly Branch[], trees: readonly Worktree[] | null, states: ReadonlyMap<string, ItemState> | null, now: number): string {
  const out = [`Branches with work not on main and no commit for ${IDLE_HOURS}h (${branches.length}), oldest first: idle, branch, item status`,
    ...branches.map(b => `${days(b.lastCommit, now)}\t${b.name}\t${describe(b.ids, states)}`)];
  if (trees) out.push('', `Worktrees with a closed item, unchanged for ${IDLE_HOURS}h (${trees.length}); look at untracked files before removing one`,
    ...trees.flatMap(t => [`${t.name}\t${describe(t.ids, states)}`, ...t.untracked.map(f => `\tuntracked: ${f}`)]));
  return `${out.join('\n')}\n`;
}

/** The few lines the hourly message carries; none when there's nothing to report. */
export function summary(branches: readonly Branch[], trees: readonly Worktree[] | null, states: ReadonlyMap<string, ItemState> | null, now: number, file: string): string[] {
  const out: string[] = [];
  if (branches.length) {
    const none = branches.filter(b => !b.ids.length).length, done = branches.filter(b => closed(b.ids, states)).length;
    const split = states ? `item closed ${done}, not closed ${branches.length - done - none}, no item ${none}` : `no item ${none}`;
    out.push(`Branches with work not on main, no commit for ${IDLE_HOURS / 24} days: ${branches.length} (${split}). Oldest:`,
      ...branches.slice(0, OLDEST_SHOWN).map(b => `  ${days(b.lastCommit, now)} ${b.name}: ${describe(b.ids, states)}`));
  }
  if (trees?.length) {
    const names = trees.slice(0, WORKTREES_SHOWN).map(t => t.untracked.length ? `${t.name} (${t.untracked.length} untracked)` : t.name);
    out.push(`Worktrees with a closed item, unchanged for ${IDLE_HOURS / 24} days (${trees.length}): ${names.join(', ')}${trees.length > WORKTREES_SHOWN ? ', ...' : ''}`);
  }
  if (out.length) out.push(`  Full list: ${file}`);
  return out;
}
