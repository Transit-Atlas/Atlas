import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readCommits } from '../ops/closed-unmerged';
import { type BranchCommit, finishedWorkflows, isSmall, itemsNamed, lastWord, reachedMain, readCleared, reportLines, saysLeft, sortLines, workOffMain } from '../ops/closedUnmerged';

/** CIV-7417: closed items whose work never reached main. */
const commit = (over: Partial<BranchCommit>): BranchCommit => ({ sha: 'a'.repeat(40), at: 0, subject: '', body: '', files: [], added: [], ...over });

describe('work off main', () => {
  it('counts a commit for the items its subject or an "Also" line names, not for one it only mentions', () => {
    expect(itemsNamed('CIV-4684: settle the wording picks', 'Rule from CIV-4304.\nAlso: CIV-4927, the Connect line')).toEqual(['CIV-4684', 'CIV-4927']);
  });
  it('leaves out a commit whose lines all reached main another way, and a study', () => {
    const main = new Set(['const cutoff = readCutoff();']);
    const work = workOffMain([
      commit({ subject: 'CIV-1: brought over by hand', added: ['const cutoff = readCutoff();'] }),
      commit({ subject: 'Study CIV-2: read-only, not for merge', added: ['const never = merged();'] }),
      commit({ subject: 'CIV-3: left on a branch', added: ['const cutoff = readCutoff();', 'const never = merged();'] }),
    ], main);
    expect([...work.keys()]).toEqual(['CIV-3']);
    expect(work.get('CIV-3')![0]).toMatchObject({ missing: 1, added: 2 });
  });
  it('calls a few reworded lines small and a commit that never arrived not', () => {
    expect([isSmall({ missing: 1, added: 65 }), isSmall({ missing: 18, added: 727 }), isSmall({ missing: 97, added: 98 }), isSmall({ missing: 25, added: 25 })]).toEqual([true, true, false, false]);
  });
});

describe('what the last comment says', () => {
  const at = (day: number, body: string) => ({ body, createdAt: `2026-12-${day}T12:00:00.000Z` });
  it('reads past the stock closing lines, and nothing after the day asked about (CIV-5488)', () => {
    const comments = [at(24, 'All done.'), at(21, 'Fixed by Claude 462c71141 (on origin/main).'), at(20, 'GitHub: https://github.com/x/y/issues/1'), at(15, 'Checked, not closed: #1707 and #1713 are still open.')];
    expect(saysLeft(lastWord(comments, new Date('2026-12-21T23:59:59Z'))!.body)).toBe('Checked, not closed: #1707 and #1713 are still open.');
    expect(saysLeft(lastWord(comments, new Date('2026-12-25T00:00:00Z'))!.body)).toBeNull();
  });
  it('knows when an item last reached main, and that main going into a branch is not that', () => {
    const at = reachedMain('300\0Merge main into fix/x (CIV-1 wins)\n200\0Merge fix/y (CIV-1: done)\n100\0CIV-1, CIV-2: a start');
    expect([at.get('CIV-1'), at.get('CIV-2'), at.get('CIV-3')]).toEqual([200, 100, undefined]);
  });
  it('does not take an option Ryan was offered for something left', () => {
    expect(saysLeft('OK to ship?\n1. Yes\n2. Not yet, tell me what to change.')).toBeNull();
  });
});

describe('reading commits from git', () => {
  let dir = '';
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf8' });
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'closed-unmerged-'));
    git('init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'a.ts'), 'export const first = 1;\n'); git('add', 'a.ts'); git('commit', '-q', '-m', 'CIV-1: first');
    git('switch', '-q', '-c', 'side');
    writeFileSync(join(dir, 'a.ts'), 'export const first = 1;\nexport const second = 2;\n');
    writeFileSync(join(dir, 'data.json'), '{ "generated": "answer line" }\n');
    git('add', 'a.ts', 'data.json'); git('commit', '-q', '-m', 'CIV-2: second', '-m', 'Why it matters.\n\nAlso: CIV-3');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it('gives each commit its items and added lines, without generated files', async () => {
    const seen: BranchCommit[] = [];
    await readCommits(['side', '--not', 'main'], c => { seen.push(c); }, dir);
    expect(seen).toHaveLength(1);
    expect(itemsNamed(seen[0].subject, seen[0].body)).toEqual(['CIV-2', 'CIV-3']);
    expect(seen[0]).toMatchObject({ files: ['a.ts'], added: ['export const second = 2;'] });
  });
  it('fails rather than give a short list when git fails', async () => {
    await expect(readCommits(['no-such-branch'], () => {}, dir)).rejects.toThrow('so the list would be short');
  });
});

describe('only what is new since last time', () => {
  const work = (sha: string) => ({ sha: sha.repeat(40), subject: 'left behind', at: 0, missing: 9, added: 9, files: [] });
  const lines = reportLines([{ id: 'CIV-1', title: '', off: [work('a'), work('b'), { ...work('d'), missing: 1 }], left: null }, { id: 'CIV-2', title: '', off: [], left: 'Still to do: the docs.' }]);
  it('leaves out lines seen last time and lines someone cleared, and counts the seen ones', () => {
    expect(lines.map(l => l.key)).toEqual(['CIV-1 aaaaaaaaaa', 'CIV-1 bbbbbbbbbb', expect.stringMatching(/^CIV-2 note-[0-9a-f]{6}$/)]);
    const { open, fresh } = sortLines(lines, new Set(['CIV-1 bbbbbbbbbb']), readCleared('# why\nCIV-1 aaaaaaaaaa\ta draft, replaced by 6d08d5bef\n'));
    expect(open.map(l => l.key)).toEqual(lines.slice(1).map(l => l.key));
    expect(fresh.map(l => l.key)).toEqual([lines[2].key]);
  });
  it('stops on a cleared line with no reason or a cut key', () => {
    for (const bad of ['CIV-1 aaaaaaaaaa', 'CIV-1 aaaa\twhy', 'CIV-1\twhy']) expect(() => readCleared(bad)).toThrow('Line 1 of the cleared list');
  });
});

describe('one-off workflows left on (CIV-7649)', () => {
  const lines = finishedWorkflows(['ci.yml', 'study-6050.yml', 'study-civ5312-ttc.yml', 'study-civ5482-pop2019.yml', 'archive-pick-probe.yml'], new Set(['ci.yml']), new Set([5312, 5482]));
  it('lists one whose item is closed or not named, and leaves out one on main or whose item is open', () => {
    expect(lines.map(l => l.key)).toEqual(['workflow study-6050.yml', 'workflow archive-pick-probe.yml']);
    expect(lines.map(l => l.text)).toEqual([expect.stringContaining('CIV-6050 is closed'), expect.stringContaining("doesn't say which item")]);
  });
  it('can be cleared with a reason', () => {
    expect(sortLines(lines, new Set(), readCleared('workflow study-6050.yml\tan open item still builds on it\n')).open.map(l => l.key)).toEqual(['workflow archive-pick-probe.yml']);
  });
});
