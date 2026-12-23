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

export interface BranchChange { commit: string; /** The files that can show on the site. */ files: string[]; /** Those that can change a figure. */ figures: string[]; /** The site files' diff against main, with no context lines. */ diff: string; commits: BranchCommit[]; items: string[]; patch: string }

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
  return { commit: git('rev-parse', branch).trim(), files, figures: all.filter(canMoveFigures), diff, commits, items: itemsOf(given, subjects, partOf(messages)), patch: createHash('sha256').update(lines).digest('hex').slice(0, 16) };
}

/**
 * Whether the branch was built on the commit another item's check looked at, with no commit for that item since. Then
 * that check still counts: the branch's own item answers for what it changed on top.
 */
export function builtOnChecked(branch: string, item: string, checked: string): boolean {
  try { git('merge-base', '--is-ancestor', checked, branch); } catch { return false; }
  return !itemsOf('', git('log', '--no-merges', '--format=%s', `${checked}..${branch}`, '--not', 'main').split('\n')).includes(item);
}

/** An item that is already on main, checked as main is now. Throws when no commit on main names it. */
export function mergedChange(item: string): { commit: string; patch: string } {
  const named = git('log', 'main', '--fixed-strings', `--grep=${item}`, '--format=%s%n%b').match(/\bCIV-\d+\b/g) ?? [];
  if (!named.includes(item)) throw new Error(`no commit on main names ${item}: check its branch instead`);
  return { commit: git('rev-parse', 'main').trim(), patch: MERGED };
}
