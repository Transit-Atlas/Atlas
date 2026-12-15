import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { canShow, itemsOf, type AskRecord } from './askCheck';

/** CIV-6029: what ask-check and the merge read from git. Run from any worktree of the repo. */
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 << 20 });

/** The check records' folder: in the git folder all worktrees share, so a worker's check is there for the merge. */
export const recordsDir = (): string => join(resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir').trim()), 'ask-checks');
export const recordFile = (item: string): string => join(recordsDir(), `${item}.json`);
export function readRecord(item: string): AskRecord | null {
  const file = recordFile(item);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as AskRecord : null;
}

export interface BranchChange { commit: string; /** The files that can show on the site. */ files: string[]; /** Their diff against main, with no context lines. */ diff: string; messages: string; items: string[]; patch: string }

/** The branch's own change (against where it left main, so merging main in doesn't count as a change). */
export function branchChange(branch: string, given: string): BranchChange {
  const range = `main...${branch}`;
  const files = git('diff', '--name-only', '--no-renames', range).split('\n').filter(f => f && canShow(f));
  const diff = files.length ? git('diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', range, '--', ...files) : '';
  const subjects = files.length ? git('log', '--no-merges', '--format=%s', `main..${branch}`, '--', ...files).split('\n') : [];
  // Line numbers and blob ids move when main is merged in; the changed lines don't.
  const lines = diff.split('\n').filter(l => !/^(@@|index )/.test(l)).join('\n');
  return { commit: git('rev-parse', branch).trim(), files, diff, messages: git('log', '--format=%B', `main..${branch}`), items: itemsOf(given, subjects), patch: createHash('sha256').update(lines).digest('hex').slice(0, 16) };
}

/**
 * Whether the branch was built on the commit another item's check looked at, with no commit for that item since. Then
 * that check still counts: the branch's own item answers for what it changed on top.
 */
export function builtOnChecked(branch: string, item: string, checked: string): boolean {
  try { git('merge-base', '--is-ancestor', checked, branch); } catch { return false; }
  return !itemsOf('', git('log', '--no-merges', '--format=%s', `${checked}..${branch}`, '--not', 'main').split('\n')).includes(item);
}
