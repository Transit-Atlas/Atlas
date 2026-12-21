import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs with no types: it runs as git's merge driver with no build step
import { mergeChangelog, mergeEntries } from '../ops/changelog-merge.mjs';

// CIV-6419: CHANGELOG.md merged with git's union driver, so branches made before the Dec 19 sort brought the old flat
// [Unreleased] list back (342 sorted entries grew to 1,049). The list driver keeps main's list plus the branch's own
// new entries. Checked on the real branches that did it (fix/civ-6368-zone-note-once at 7d085871d and
// ux/civ-6384-stretches-race at 88030c6bb, each made before the sort, merged into the sorted main 157061605): the union
// driver gave 1,012 and 1,013 entries, this one 343 (the 342 plus each branch's one new entry, at the top).

const file = (unreleased: string[], released = '## [3.6.0] - 2026-12-13\n\n- **Old**: shipped.\n') =>
  `# Changelog\n\nIntro.\n\n${unreleased.length ? `## [Unreleased]\n${unreleased.join('\n')}\n\n` : ''}${released}`;

const flat = ['- **A**: one.', '- **B**: two.', '- **C**: three.', '- **D**: four.'];
const sorted = ['', '### Map', '', '- **C**: three.', '- **A**: one.', '', '### Live', '', '- **D**: four.'];

describe('the CHANGELOG merge driver (CIV-6419)', () => {
  it('merges an old branch into a sorted main as main plus the branch\'s own entry', () => {
    const base = file(flat);
    const main = file(sorted); // B dropped as a repeat, the rest sorted
    const branch = file(['- **New**: the branch.', ...flat]);
    const { text, clean } = mergeChangelog(base, main, branch);
    expect(clean).toBe(true);
    expect(text).toBe(file(['- **New**: the branch.', ...sorted]));
  });

  it('merges a sorted main into an old branch, and that branch back, the same way', () => {
    const base = file(flat);
    const main = file(sorted);
    const branch = file(['- **New**: the branch.', ...flat]);
    const updated = mergeChangelog(base, branch, main).text; // main merged into the branch
    expect(updated).not.toMatch(/\*\*B\*\*/);
    expect(updated).toMatch(/\*\*New\*\*/);
    // The branch then merges into main from its new merge base (main).
    expect(mergeChangelog(main, main, updated).text).toBe(file(['- **New**: the branch.', ...sorted]));
  });

  it('takes a sort made on a branch, and keeps main\'s newer entries', () => {
    const base = file(flat);
    const main = file(['- **Newer**: on main.', ...flat]);
    const branch = file(sorted);
    expect(mergeChangelog(base, main, branch).text).toBe(file(['- **Newer**: on main.', ...sorted]));
  });

  it('puts a reworded entry in its old place, and drops what either side deleted', () => {
    expect(mergeEntries(
      ['- **A**: one.', '- **B**: two.', '- **C**: three.'],
      ['- **A**: one.', '- **C**: three.'],
      ['- **A** ([#1](https://x/1)): one, better.', '- **B**: two.', '- **C**: three.'],
    )).toEqual(['- **A** ([#1](https://x/1)): one, better.', '- **C**: three.']);
  });

  it('adds both sides\' new entries once each', () => {
    expect(mergeEntries(['- **A**: one.'], ['- **X**: ours.', '- **A**: one.'], ['- **Y**: theirs.', '- **A**: one.']))
      .toEqual(['- **X**: ours.', '- **Y**: theirs.', '- **A**: one.']);
  });

  it('starts a new [Unreleased] above a release cut on main for an older branch\'s entry', () => {
    const base = file(flat);
    const cut = `# Changelog\n\nIntro.\n\n## [3.7.0] - 2026-12-22\n\n${flat.join('\n')}\n\n## [3.6.0] - 2026-12-13\n\n- **Old**: shipped.\n`;
    const branch = file(['- **New**: the branch.', ...flat]);
    const { text, clean } = mergeChangelog(base, cut, branch);
    expect(clean).toBe(true);
    expect(text).toBe(`# Changelog\n\nIntro.\n\n## [Unreleased]\n- **New**: the branch.\n\n## [3.7.0] - 2026-12-22\n\n${flat.join('\n')}\n\n## [3.6.0] - 2026-12-13\n\n- **Old**: shipped.\n`);
  });

  it('gives back the file unchanged when nothing changed', () => {
    const text = readFileSync(resolve(__dirname, '../../CHANGELOG.md'), 'utf8');
    expect(mergeChangelog(text, text, text)).toEqual({ text, clean: true });
  });

  it('leaves a real clash in a released section as a conflict', () => {
    const base = file(['- **A**: one.']);
    const ours = file(['- **A**: one.'], '## [3.6.0] - 2026-12-13\n\n- **Old**: ours.\n');
    const theirs = file(['- **A**: one.'], '## [3.6.0] - 2026-12-13\n\n- **Old**: theirs.\n');
    const { text, clean } = mergeChangelog(base, ours, theirs);
    expect(clean).toBe(false);
    expect(text).toMatch(/<<<<<<<[\s\S]*ours[\s\S]*=======[\s\S]*theirs[\s\S]*>>>>>>>/);
  });

  describe('as git runs it', () => {
    let dir = '';
    afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

    it('is the driver .gitattributes names for CHANGELOG.md, set up by changelog-merge-setup.sh', () => {
      expect(readFileSync(resolve(__dirname, '../../.gitattributes'), 'utf8')).toMatch(/^CHANGELOG\.md merge=atlas-changelog$/m);
      expect(readFileSync(resolve(__dirname, '../ops/merge-batch-lib.sh'), 'utf8')).toMatch(/changelog-merge-setup\.sh/);
      expect(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')).toMatch(/"prepare": "[^"]*changelog-merge-setup\.sh/);
    });

    it('merges an old branch with git merge and git merge-tree', () => {
      dir = mkdtempSync(join(tmpdir(), 'changelog-merge-6419-'));
      const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'Test');
      git('config', 'user.email', 'test@example.invalid');
      git('config', 'core.hooksPath', '/dev/null');
      git('config', 'merge.atlas-changelog.driver', `node "${resolve(__dirname, '../ops/changelog-merge.mjs')}" %O %A %B`);
      writeFileSync(join(dir, '.gitattributes'), 'CHANGELOG.md merge=atlas-changelog\n');
      writeFileSync(join(dir, 'CHANGELOG.md'), file(flat));
      git('add', '.');
      git('commit', '-q', '-m', 'base');
      git('switch', '-q', '-c', 'old');
      writeFileSync(join(dir, 'CHANGELOG.md'), file(['- **New**: the branch.', ...flat]));
      git('commit', '-q', '-am', 'branch entry');
      git('switch', '-q', 'main');
      writeFileSync(join(dir, 'CHANGELOG.md'), file(['- **Main**: on main.', ...sorted]));
      git('commit', '-q', '-am', 'sort');
      const want = file(['- **Main**: on main.', '- **New**: the branch.', ...sorted]);
      const tree = git('merge-tree', '--write-tree', '--no-messages', 'main', 'old').split('\n')[0];
      expect(git('show', `${tree}:CHANGELOG.md`) + '\n').toBe(want);
      git('merge', '-q', '--no-edit', 'old');
      expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toBe(want);
    });
  });
});
