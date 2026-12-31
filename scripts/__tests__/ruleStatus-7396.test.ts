/**
 * CIV-7396: each settled rule says whether its fix is on main, a merge changes the line by itself, and a wrong line is named.
 * The git parts run in throwaway repos.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { disagreements, itemsFinished, markMerged, readStatus, saysNothingVisible, statusProblems } from '../ops/ruleStatus';

const SHA = 'a2ff7eee5b';
describe('a Status: line', () => {
  it('reads each settled form, and nothing else', () => {
    expect(readStatus('- Status: CIV-1 not on main yet.')).toMatchObject({ item: 'CIV-1', state: 'open' });
    expect(readStatus('  - Status: CIV-1 item 2 not on main yet (the all-day figure); built as part of CIV-9.')).toMatchObject({ item: 'CIV-1 item 2', state: 'open', within: 'CIV-9' });
    expect(readStatus(`- Status: CIV-1 on main since 2026-12-26 (${SHA}); shows in agency data built after that.`)).toMatchObject({ state: 'on main', date: '2026-12-26', sha: SHA });
    expect(readStatus('- Status: CIV-1 dropped 2026-12-26: another rule replaced it.')).toMatchObject({ state: 'dropped' });
    for (const bad of ['CIV-1 built, not merged.', 'CIV-1 not on main yet', 'CIV-1 on main.', 'CIV-1 dropped 2026-12-26:']) expect(readStatus(`- Status: ${bad}`), bad).toBeNull();
  });

  it('is asked of decisions and rules from December 27 on, never older ones', () => {
    const entry = (date: string, ...lines: string[]) => [`### ${date} — Something (CIV-1)`, 'Words.', ...lines].join('\n');
    expect(statusProblems('2026-12.md', entry('2026-12-26'))).toEqual([]);
    expect(statusProblems('2026-12.md', entry('2026-12-27'))).toEqual([expect.stringMatching(/^2026-12\.md:1 has no Status: line/)]);
    expect(statusProblems('2026-12.md', entry('2026-12-27', '- Status: CIV-1 not on main yet.'))).toEqual([]);
    expect(statusProblems('2026-12.md', entry('2026-12-27', '- Status: CIV-1 nothing to build.'))).toEqual([]);
    expect(statusProblems('2026-12.md', entry('2026-12-27', '- Status: nothing to build.'))).toEqual([expect.stringContaining('settled forms')]);
    const rule = (date: string) => `- **Private title**\n  - What: x\n  - Source: [decision log](2026-12.md) (${date}, CIV-1)`;
    expect(statusProblems('rules-map.md', rule('2026-12-26'))).toEqual([]);
    expect(statusProblems('rules-map.md', rule('2027-01-02'))).toEqual([expect.stringMatching(/^rules-map\.md:1 has no Status: line/)]);
    expect(statusProblems('rules-map.md', rule('2027-01-02')).join()).not.toContain('Private title');
    expect(statusProblems('rules-map.md', '- Status: CIV-1 soon.')).toEqual([expect.stringContaining('settled forms')]);
  });

  it('changes for the items a merge finishes, and those built as part of them', () => {
    const text = ['  - Status: CIV-1 not on main yet (rows).', '- Status: CIV-2 not on main yet; built as part of CIV-1.', '- Status: CIV-3 not on main yet.', '- Status: CIV-2 not on main yet; built as part of CIV-4.'].join('\n');
    expect(markMerged(text, { items: ['CIV-1', 'CIV-2'], date: '2026-12-27', sha: SHA, storedData: false }).split('\n')).toEqual([
      `  - Status: CIV-1 on main since 2026-12-27 (${SHA}).`, `- Status: CIV-2 on main since 2026-12-27 (${SHA}).`,
      '- Status: CIV-3 not on main yet.', '- Status: CIV-2 not on main yet; built as part of CIV-4.']);
    expect(markMerged(text, { items: ['CIV-3'], date: '2026-12-27', sha: SHA, storedData: true })).toContain(`- Status: CIV-3 on main since 2026-12-27 (${SHA}); shows in agency data built after that.`);
  });

  it('counts an item as finished by its own merge or commits, not by a mention or a "Part of:"', () => {
    expect(itemsFinished('Merge a/b (CIV-1: x)', ['CIV-2: y', 'Words for CIV-3'], ['CIV-2'])).toEqual(['CIV-1']);
    expect(itemsFinished('Merge a/b (CIV-1: x)', ['CIV-1: part'], ['CIV-1'])).toEqual([]);
  });

  it('stays open after a merge that changed nothing on screen, and names that merge once (CIV-8056)', () => {
    expect(saysNothingVisible(['CIV-1: a\n\nVisible: no - moved code', 'CIV-1: b\n\nVisible: no - code moved back'])).toBe(true);
    for (const last of ['CIV-1: b\n\nVisible: yes', 'CIV-1: b']) expect(saysNothingVisible(['CIV-1: a\n\nVisible: no - moved code', last]), last).toBe(false);
    expect(saysNothingVisible([])).toBe(false);
    const merged = (sha: string, quiet: boolean) => ({ items: ['CIV-1'], date: '2026-12-30', sha, storedData: false, quiet });
    const note = (sha: string) => `merged ${sha} with nothing changed on screen`;
    const once = markMerged('  - Status: CIV-1 not on main yet (rows).\n- Status: CIV-2 not on main yet; built as part of CIV-1.', merged(SHA, true));
    expect(once.split('\n')).toEqual([`  - Status: CIV-1 not on main yet (rows; ${note(SHA)}).`, `- Status: CIV-2 not on main yet (${note(SHA)}); built as part of CIV-1.`]);
    expect(once.split('\n').map(l => readStatus(l)?.state)).toEqual(['open', 'open']);
    expect(markMerged(once, merged('0123456789', true))).toBe(once.replaceAll(SHA, '0123456789'));
    expect(markMerged(once, merged('0123456789', false)).split('\n')[0]).toBe('  - Status: CIV-1 on main since 2026-12-30 (0123456789).');
  });

  it('must say the same in the log and the rule', () => {
    const at = (file: string, state: 'open' | 'on main') => ({ file, lines: [{ line: 3, item: 'CIV-1', state }] });
    expect(disagreements([at('a.md', 'open'), at('b.md', 'open')])).toEqual([]);
    expect(disagreements([at('a.md', 'open'), at('b.md', 'on main')])).toEqual(['CIV-1: not on main at a.md:3, on main at b.md:3']);
  });
});

describe('against a real main', { timeout: 60_000 }, () => {
  const script = resolve('scripts/ops/rule-status.ts');
  let dir: string, clock: number;
  const env = () => ({ ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_COMMITTER_DATE: `${clock} +0000`, GIT_AUTHOR_DATE: `${clock} +0000`, ATLAS_INTERNAL_DIR: join(dir, 'internal') });
  const git = (repo: string, ...args: string[]) => { clock += 60; return execFileSync('git', args, { cwd: join(dir, repo), env: env(), encoding: 'utf8' }).trim(); };
  const put = (repo: string, file: string, text: string, ...message: string[]) => {
    mkdirSync(join(dir, repo, file, '..'), { recursive: true });
    writeFileSync(join(dir, repo, file), text);
    git(repo, 'add', '--', file); git(repo, 'commit', '-q', ...message.flatMap(m => ['-m', m]));
  };
  const LOG = 'docs/product/decisions/2026-12.md', RULES = 'docs/product/decisions/rules-map.md';
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: join(dir, 'atlas'), env: env(), encoding: 'utf8' });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const mergeItem = (item: string, file: string, ...body: string[]) => {
    git('atlas', 'switch', '-q', '-c', `b/${item.toLowerCase()}`);
    put('atlas', file, item, `${item}: a fix`, ...body);
    git('atlas', 'switch', '-q', 'main');
    git('atlas', 'merge', '-q', '--no-ff', '-m', `Merge b/${item.toLowerCase()} (${item}: a fix)`, `b/${item.toLowerCase()}`);
    return git('atlas', 'rev-parse', 'HEAD').slice(0, 10);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rule-status-test-'));
    clock = Math.floor(Date.parse('2026-12-20T17:00:00Z') / 1000);
    for (const r of ['atlas', 'internal']) mkdirSync(join(dir, r));
    git('atlas', 'init', '-q', '-b', 'main'); git('internal', 'init', '-q', '-b', 'main');
    put('atlas', 'a.txt', 'a', 'start');
    put('internal', LOG, '### 2026-12-20 — One (CIV-1)\n- Status: CIV-1 not on main yet.\n- Status: CIV-2 not on main yet.\n', 'log');
    put('internal', RULES, '- **One**\n  - What: x\n  - Status: CIV-1 not on main yet.\n', 'rule');
    execFileSync('git', ['clone', '-q', '--bare', join(dir, 'internal'), join(dir, 'hub.git')]);
    git('internal', 'remote', 'add', 'origin', join(dir, 'hub.git'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  // The script compares with its own repo unless told: the test's copy is checked through the exported function.
  const check = async () => (await import('../ops/rule-status')).wrongStatusLines(join(dir, 'atlas'), join(dir, 'internal'), 'main');

  it('names a line a later merge proved wrong, a commit main lacks and a wrong day', async () => {
    expect(await check()).toEqual([]);
    const sha = mergeItem('CIV-1', 'pipeline/x.ts');
    mergeItem('CIV-2', 'b.txt', 'Part of: CIV-2');
    expect(await check()).toEqual([
      expect.stringContaining(`2026-12.md:2 says CIV-1 is not on main, but CIV-1 merged on 2026-12-20 (${sha})`),
      expect.stringContaining('rules-map.md:3 says CIV-1 is not on main')]);
    put('internal', LOG, '- Status: CIV-4 nothing to build.\n', 'nothing');
    put('internal', RULES, '', 'none');
    expect(await check()).toEqual([]);
    mergeItem('CIV-4', 'c.txt');
    expect(await check()).toEqual([expect.stringContaining('2026-12.md:1 says CIV-4 has nothing to build, but CIV-4 merged on')]);
    put('internal', LOG, `- Status: CIV-1 on main since 2026-12-19 (${sha}).\n- Status: CIV-3 on main since 2026-12-19 (0123456789).\n`, 'wrong');
    put('internal', RULES, `- Status: CIV-1 on main since 2026-12-20 (${sha}).\n`, 'right');
    expect(await check()).toEqual([
      expect.stringContaining(`2026-12.md:1 says 2026-12-19, but ${sha} is from 2026-12-20`),
      expect.stringContaining("2026-12.md:2 says CIV-3 is on main in 0123456789, and main doesn't have that commit")]);
  });

  it('writes the merged item on GitHub, and leaves an open item, a part and the shared checkout alone', () => {
    const before = git('atlas', 'rev-parse', 'HEAD');
    const one = mergeItem('CIV-1', 'pipeline/x.ts');
    const two = mergeItem('CIV-2', 'b.txt');
    writeFileSync(join(dir, 'internal', LOG), "another chat's unsaved work");
    const r = run('merged', before, two, '--open', 'CIV-2');
    expect(r, r.out).toMatchObject({ status: 0, out: expect.stringContaining('2 Status lines now say "on main"') });
    const hub = (file: string) => execFileSync('git', ['--git-dir', join(dir, 'hub.git'), 'show', `main:${file}`], { encoding: 'utf8' });
    const line = `- Status: CIV-1 on main since 2026-12-20 (${one}); shows in agency data built after that.`;
    expect(hub(LOG)).toContain(`${line}\n- Status: CIV-2 not on main yet.`);
    expect(hub(RULES)).toContain(`  ${line}`);
    expect(readFileSync(join(dir, 'internal', LOG), 'utf8')).toBe("another chat's unsaved work");
    expect(git('internal', 'worktree', 'list').split('\n')).toHaveLength(1);
  });

  // CIV-7034's merge, December 26, 2026: the merge step held it open, the writer said no line waited, and the check named both.
  it('names the lines of an item that merged but is held open, in the log and under a rule, and writes them once it is let go', async () => {
    put('internal', LOG, '### 2026-12-24 — A list (CIV-7034)\n- Status: CIV-7034 not on main yet.\n', 'log');
    put('internal', RULES, '- **A list**\n  - Status: CIV-7034 not on main yet.\n  - What: x\n', 'rule');
    git('internal', 'push', '-q', 'origin', 'main');
    const before = git('atlas', 'rev-parse', 'HEAD');
    const sha = mergeItem('CIV-7034', 'shared/list.ts');
    const held = run('merged', before, sha, '--open', 'CIV-7034').out;
    expect(held).toContain('merged but still open, so not changed: CIV-7034 at 2026-12.md:2, CIV-7034 at rules-map.md:2.');
    expect(held).not.toContain('no Status line waits');
    const wrong = async (open: string[]) => (await import('../ops/rule-status')).wrongStatusLines(join(dir, 'atlas'), join(dir, 'internal'), 'main', open);
    expect(await wrong(['CIV-7034'])).toEqual([]);
    expect(await wrong([])).toHaveLength(2);

    expect(run('merged', before, sha).out).toContain('2 Status lines now say "on main"');
    git('internal', 'pull', '-q', 'origin', 'main');
    expect(readFileSync(join(dir, 'internal', LOG), 'utf8')).toContain(`\n- Status: CIV-7034 on main since 2026-12-20 (${sha}).\n`);
    expect(readFileSync(join(dir, 'internal', RULES), 'utf8')).toContain(`\n  - Status: CIV-7034 on main since 2026-12-20 (${sha}).\n`);
    expect(await wrong([])).toEqual([]);
  });

  // CIV-8056: on December 30, 2026 a merge that only moved CIV-7605's functions to their own files made its rule read "on main".
  it('leaves an item open when its merge only prepares the rule, until someone says the rule is whole', async () => {
    git('internal', 'push', '-q', 'origin', 'main');
    const before = git('atlas', 'rev-parse', 'HEAD');
    const sha = mergeItem('CIV-1', 'shared/moved.ts', 'Visible: no - moved code only, nothing reads differently');
    clock += 60;
    const out = run('merged', before, sha).out;
    expect(out).toContain('so still "not on main yet": CIV-1 at 2026-12.md:2, CIV-1 at rules-map.md:3.');
    expect(out).not.toContain('now say');
    git('internal', 'pull', '-q', 'origin', 'main');
    expect(readFileSync(join(dir, 'internal', LOG), 'utf8')).toContain(`- Status: CIV-1 not on main yet (merged ${sha} with nothing changed on screen).\n- Status: CIV-2 not on main yet.`);
    expect(await check()).toEqual([]);

    expect(run('merged', before, sha, '--done', 'CIV-1').out).toContain('2 Status lines now say "on main"');
    git('internal', 'pull', '-q', 'origin', 'main');
    expect(readFileSync(join(dir, 'internal', LOG), 'utf8')).toContain(`- Status: CIV-1 on main since 2026-12-20 (${sha}).`);
  });

  it('the check after a merge also names a badly written Scope: or Decided by: line (CIV-8056)', () => {
    // No open line, so the script has nothing to look up in this repo's own history.
    put('internal', LOG, '### 2026-12-31 — One (CIV-1)\n- Status: CIV-1 dropped 2026-12-31: not needed.\n', 'log');
    put('internal', RULES, '- **One**\n  - What: x\n  - Status: CIV-1 dropped 2026-12-31: not needed.\n', 'rule');
    const out = run('check', join(dir, 'internal')).out;
    expect(out).toMatch(/rules-map\.md:1 .*Scope/);
    expect(out).toMatch(/2026-12\.md:1 .*Decided by/);
  });
});
