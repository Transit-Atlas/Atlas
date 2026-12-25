/** CIV-7190: the check-in lists a two-day-old branch only when main lacks its work by patch, and idle closed-item worktrees. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closed, countLine, counts, idleWorktrees, itemIds, staleBranches, summary } from '../ops/unmergedBranches';

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86400;
const root = mkdtempSync(join(tmpdir(), 'unmerged-test-'));
const repo = join(root, 'repo');

let clock = NOW - 10 * DAY;
function git(...args: string[]) {
  const date = `@${clock} +0000`;
  return execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args],
    { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
}
function commit(file: string, text: string, message = file) {
  clock += 60;
  writeFileSync(join(repo, file), text);
  git('add', file);
  git('commit', '-qm', message);
}
function branch(name: string, ...files: string[]) {
  git('switch', '-qc', name, 'main');
  for (const f of files) commit(f, `${name} ${f}\n`);
  git('switch', '-q', 'main');
}

beforeAll(() => {
  execFileSync('git', ['init', '-qb', 'main', repo]);
  commit('base', 'base\n');
  branch('fix/civ-1-unmerged', 'a');
  branch('fix/civ-2-picked', 'b');
  branch('fix/civ-3-squashed', 'c', 'd');
  branch('fix/civ-4-merged', 'e');
  clock += 3600;
  commit('main-only', 'x\n');
  git('cherry-pick', 'fix/civ-2-picked');
  git('merge', '-q', '--squash', 'fix/civ-3-squashed');
  git('commit', '-qm', 'squash');
  git('merge', '-q', '--no-ff', '--no-edit', 'fix/civ-4-merged');
  clock = NOW - 3600;
  branch('fix/civ-5-recent', 'f');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('left-behind branches (CIV-7190)', () => {
  it('lists only old branches whose work main lacks by patch', () => {
    expect(staleBranches(repo, NOW).map(b => [b.name, b.ids])).toEqual([['fix/civ-1-unmerged', ['CIV-1']]]);
  });

  it('reads ids from the name, else from commit subjects', () => {
    expect(itemIds('count/civ7106-three', ['CIV-9: x'])).toEqual(['CIV-7106']);
    expect(itemIds('dry/thing', ['CIV-9: x', 'part of CIV-8'])).toEqual(['CIV-9', 'CIV-8']);
    expect(itemIds('dry/thing')).toEqual([]);
  });

  it('lists an idle worktree of a closed item with its untracked files, and skips one just touched', () => {
    const idle = join(root, 'idle'), touched = join(root, 'touched');
    git('worktree', 'add', '-q', idle, 'fix/civ-1-unmerged');
    git('worktree', 'add', '-q', touched, 'fix/civ-2-picked');
    writeFileSync(join(idle, 'notes'), 'x');
    utimesSync(join(idle, 'notes'), NOW - 5 * DAY, NOW - 5 * DAY);
    writeFileSync(join(touched, 'notes'), 'x');
    expect(idleWorktrees(repo, NOW, () => true)).toEqual([{ name: 'idle', ids: ['CIV-1'], untracked: ['notes'] }]);
    expect(idleWorktrees(repo, NOW, () => false)).toEqual([]);
  });

  it('gives a count, the statuses and the list file, and nothing when there is nothing', () => {
    const states = new Map([['CIV-1', { name: 'Done', type: 'completed' }]]);
    expect(closed(['CIV-1'], states)).toBe(true);
    expect(closed([], states)).toBe(false);
    const out = summary(staleBranches(repo, NOW), [], states, NOW, '/list');
    expect(out[0]).toContain('1 (item closed 1, not closed 0, no item 0)');
    expect(out[1]).toContain('fix/civ-1-unmerged: CIV-1 Done');
    expect(out.at(-1)).toContain('/list');
    expect(summary([], [], states, NOW, '/list')).toEqual([]);
  });

  it('counts worktrees and branches every time, and complains only past 60 and 120', () => {
    const trees = git('worktree', 'list').trim().split('\n').length - 1;
    expect(counts(repo)).toBe(`Worktrees: ${trees}. Branches: 6.`);
    expect(countLine(60, 120)).toBe('Worktrees: 60. Branches: 120.');
    expect(countLine(61, 120)).toContain('TOO MANY: worktrees over 60;');
    expect(countLine(61, 121)).toContain('TOO MANY: worktrees over 60, branches over 120;');
  });
});
