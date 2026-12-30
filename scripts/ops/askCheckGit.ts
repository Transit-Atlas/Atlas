import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { canMoveFigures, canShow, itemsOf, MERGED, partOf, type AskRecord, type BranchCommit } from './askCheck';

/** CIV-6029: what ask-check and the merge read from git. Run from any worktree of the repo. */
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 << 20 });

/** The check records' folder: in the git folder all worktrees share, so a worker's check is there for the merge. */
export const recordsDir = (): string => join(resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir').trim()), 'ask-checks');
export const recordFile = (item: string): string => join(recordsDir(), `${item}.json`);
export function readRecord(item: string): AskRecord | null {
  const file = recordFile(item);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as AskRecord : null;
}

export const branchExists = (branch: string): boolean => { try { git('rev-parse', '--verify', '--quiet', `${branch}^{commit}`); return true; } catch { return false; } };

export interface BranchChange { commit: string; /** The files that can show on the site. */ files: string[]; /** Those that can change a figure. */ figures: string[]; /** The site files' diff against main, with no context lines. */ diff: string; commits: BranchCommit[]; items: string[]; /** The items a `Part of:` line names. */ umbrellas: string[]; patch: string }

/**
 * What `git diff` reads for the branch's own change: where it left main against its tip. A branch that merged main while main
 * took an earlier part of it has two such points, and git picks one, so main's own changes read as the branch's (CIV-6826:
 * CIV-6725 was stopped for CIV-6602's shared/rules/limits.ts). Then it is what merging the branch would change on main.
 */
function changeRange(branch: string): string[] {
  if (git('merge-base', '--all', 'main', branch).trim().split('\n').length < 2) return [`main...${branch}`];
  let out: string;
  try { out = git('merge-tree', '--write-tree', 'main', branch); } catch (error) {
    // Exit 1 is a conflict: the tree is still written, and the merge itself stops on the clash.
    const e = error as { status?: number; stdout?: string };
    if (e.status !== 1 || !e.stdout) throw error;
    out = e.stdout;
  }
  return ['main', out.split('\n')[0]];
}

/** The branch's own change (merging main in doesn't count as a change). */
export function branchChange(branch: string, given: string): BranchChange {
  const range = changeRange(branch);
  const all = git('diff', '--name-only', '--no-renames', ...range).split('\n').filter(Boolean);
  const files = all.filter(canShow);
  const diff = files.length ? git('diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', ...range, '--', ...files) : '';
  const subjects = files.length ? git('log', '--no-merges', '--format=%s', `main..${branch}`, '--', ...files).split('\n') : [];
  // Line numbers and blob ids move when main is merged in; the changed lines don't.
  const lines = diff.split('\n').filter(l => !/^(@@|index )/.test(l)).join('\n');
  const messages = git('log', '--format=%B', `main..${branch}`);
  // CIV-6826: each commit's own diff against its parent, so what a merge brings in from main is no commit's change here. Where no
  // commit made the change, a merge did (a clash settled by hand), so the merges answer for it.
  const touching = (...which: string[]) => files.length ? git('log', ...which, '--format=%h', `main..${branch}`, '--', ...files).split('\n').filter(Boolean) : [];
  const own = touching('--no-merges');
  const showing = new Set(own.length ? own : touching('--merges', '--full-history'));
  const commits = git('log', '--format=%h%x01%B%x00', `main..${branch}`).split('\0').map(c => c.trim()).filter(Boolean)
    .map(c => { const [sha, message] = c.split('\x01'); return { sha, message, canShow: showing.has(sha) }; });
  return { commit: git('rev-parse', branch).trim(), files, figures: all.filter(canMoveFigures), diff, commits, items: itemsOf(given, subjects, partOf(messages)), umbrellas: partOf(messages), patch: createHash('sha256').update(lines).digest('hex').slice(0, 16) };
}

/**
 * Whether the branch was built on the commit another item's check looked at, with no commit for that item since. Then
 * that check still counts: the branch's own item answers for what it changed on top.
 */
export function builtOnChecked(branch: string, item: string, checked: string): boolean {
  try { git('merge-base', '--is-ancestor', checked, branch); } catch { return false; }
  return !itemsOf('', git('log', '--no-merges', '--format=%s', `${checked}..${branch}`, '--not', 'main').split('\n')).includes(item);
}

/** The item a branch is named after ("ux/civ-6750-with-main"), as the merge is given it. */
export const itemOfBranch = (branch: string): string | null => branch.match(/\bciv-\d+/i)?.[0].toUpperCase() ?? null;

/**
 * CIV-7314: a branch's own item, the one the merge is given or the one in its name, can't be marked "Part of:". The gate would then ask
 * only for whatever other item a commit mentions, and the branch's own review would never be looked for. Null when it isn't.
 */
export function ownIsUmbrella(branch: string, given: string | null, change: Pick<BranchChange, 'umbrellas'>): string | null {
  const own = [given, itemOfBranch(branch)].find(i => i && change.umbrellas.includes(i));
  return own ? `${own} is this branch's own item, but a commit marks it "Part of:", so its review would be skipped. If the branch builds one part of it, name the branch after the part's item and merge it as that one; if not, take the line out` : null;
}

/**
 * CIV-6949: the change a record must be of to count for this branch: the branch as it is now, or, for another item the branch was built
 * on (`given` is its own), the change that was checked. The merge and `ask-check --status` both ask here, so they never disagree.
 */
export const patchThatCounts = (branch: string, item: string, given: string | null, record: AskRecord, change: { patch: string }): string =>
  given && item !== given && builtOnChecked(branch, item, record.commit) ? record.patch : change.patch;

/**
 * CIV-6949: the record moved to the branch's present commit without a new look, or why it can't be. It moves only where the commit that was
 * checked, set against main as it is now, makes the very change the branch makes: main was merged in, a lower branch it was built on
 * merged, or a commit was reworded, and none of the branch's own lines changed.
 */
export function carriedRecord(record: AskRecord, branch: string, at: string): { record: AskRecord } | { refused: string } {
  const short = (sha: string) => sha.slice(0, 7);
  if (record.patch === MERGED) return { refused: `the check of ${record.item} is of main, not of a branch` };
  try { git('cat-file', '-e', `${record.commit}^{commit}`); } catch { return { refused: `the checked commit ${short(record.commit)} is no longer in git: run ask-check again` }; }
  const now = branchChange(branch, record.item);
  if (branchChange(record.commit, record.item).patch !== now.patch) return { refused: `the branch's own lines changed since ${short(record.commit)}: run ask-check again` };
  if (record.commit === now.commit && record.patch === now.patch) return { refused: `nothing to carry: the check is already of ${short(now.commit)}` };
  return { record: { ...record, branch, commit: now.commit, patch: now.patch, carried: [...(record.carried ?? []), { from: record.commit, to: now.commit, at }] } };
}

/** The branch's own changed lines in one file, without line numbers or blob ids, which move when main is merged in. */
const ownLines = (range: string[], file: string): string =>
  git('diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', ...range, '--', file).split('\n').filter(l => !/^(@@|index )/.test(l)).join('\n');

/**
 * CIV-7905: the figure files whose own lines changed since the commit that was checked. The check's patch holds only site files, so a
 * change in mcp/ or pipeline/ alone leaves it as it was, and the check would carry on with nobody told.
 */
export function figuresSince(checked: string, branch: string): string[] {
  const was = changeRange(checked), now = changeRange(branch);
  return [...new Set([was, now].flatMap(range => git('diff', '--name-only', '--no-renames', ...range).split('\n')))]
    .filter(file => canMoveFigures(file) && !canShow(file) && ownLines(was, file) !== ownLines(now, file)).sort();
}

/**
 * What the merge, --status and --carry say when figure files changed after the reviewer looked, or ''. It stops nothing. It is measured
 * from the commit that was read, not from the last one the check was carried to, or a second carry would hide what the first one said.
 */
export function unseenFigures(record: AskRecord, branch: string, later?: { commit: string } | null): string {
  if (record.patch === MERGED) return '';
  const seen = later?.commit ?? record.carried?.[0]?.from ?? record.commit;
  let files: string[];
  try { git('cat-file', '-e', `${seen}^{commit}`); files = figuresSince(seen, branch); } catch { return `whether figure files changed since the review can't be told: ${seen.slice(0, 7)} can't be read in git`; }
  return files.length ? `changed since the review of ${seen.slice(0, 7)}, not reviewed: ${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more` : ''}` : '';
}

/** An item that is already on main, checked as main is now. Throws when no commit on main names it. */
export function mergedChange(item: string): { commit: string; patch: string } {
  const named = git('log', 'main', '--fixed-strings', `--grep=${item}`, '--format=%s%n%b').match(/\bCIV-\d+\b/g) ?? [];
  if (!named.includes(item)) throw new Error(`no commit on main names ${item}: check its branch instead`);
  return { commit: git('rev-parse', 'main').trim(), patch: MERGED };
}
