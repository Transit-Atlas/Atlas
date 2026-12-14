import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

/**
 * CIV-5672 (Atlas-Internal#1735): refresh run 49220428837 lost its refresh and agency pages pull requests. Its checkout
 * was main as it was when the run started; workflow files merged on main while it waited in the queue came back in the
 * bot's commit as reverts, and GitHub refuses a bot push that changes a workflow file. Every bot pull request step is now
 * preceded (after any earlier pull request step) by onto-fresh-main.mjs, which fetches main and moves the changes onto it.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
const SCRIPT = join(ROOT, '.github/scripts/onto-fresh-main.mjs');
const ONTO = 'node .github/scripts/onto-fresh-main.mjs onto';

type Step = { name?: string; id?: string; uses?: string; if?: string; run?: string; with?: Record<string, string> };

describe('every bot pull request step is built on current main (CIV-5672)', () => {
  const files = readdirSync(join(ROOT, '.github/workflows')).filter(f => f.endsWith('.yml'));
  const found: string[] = [];
  for (const file of files) {
    const wf = load(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as { jobs: Record<string, { steps?: Step[] }> };
    for (const [job, { steps = [] }] of Object.entries(wf.jobs)) {
      steps.forEach((step, i) => {
        if (!step.uses?.startsWith('peter-evans/create-pull-request')) return;
        found.push(`${file} ${job} ${step.with?.branch}`);
        it(`${file} > ${job} > ${step.name}`, () => {
          // The steps since the previous pull request step (or the job's start).
          let from = i - 1;
          while (from >= 0 && !steps[from].uses?.startsWith('peter-evans/create-pull-request')) from--;
          const between = steps.slice(from + 1, i);
          const at = between.findIndex(s => s.run?.includes(ONTO));
          expect(at, 'no onto-fresh-main.mjs onto step before it').toBeGreaterThanOrEqual(0);
          // Nothing after it may move the checkout back onto an older commit.
          for (const s of between.slice(at + 1)) expect(s.run ?? '').not.toMatch(/git (checkout|reset|switch)\b/);
          // A step limited to add-paths carries exactly those paths.
          const addPaths = step.with?.['add-paths']?.split('\n').map(p => p.trim()).filter(Boolean);
          const onto = between[at].run!;
          if (addPaths) for (const p of addPaths) expect(onto).toContain(p);
        });
      });
    }
  }
  it('finds the pull request steps', () => expect(found.length).toBeGreaterThanOrEqual(7));

  it('a run that moved onto current main goes back to its own commit before it builds anything more', () => {
    const refresh = readFileSync(join(ROOT, '.github/workflows/refresh-feeds.yml'), 'utf8');
    expect(refresh).toContain('git reset --quiet --hard "$SNAPSHOT_BASE"');
    expect(refresh).toContain('git diff --binary "$SNAPSHOT_BASE" "$SNAPSHOT_TREE"');
    expect(refresh).toContain('onto-fresh-main.mjs back "$ONTO_BASE" "$ONTO_SNAP" "$ONTO_BRANCH"');
    const rebuild = readFileSync(join(ROOT, '.github/workflows/rebuild-release.yml'), 'utf8');
    expect(rebuild).toContain('onto-fresh-main.mjs back "$ONTO_BASE" "$ONTO_SNAP" "$ONTO_BRANCH"');
  });
});

describe('onto-fresh-main.mjs (CIV-5672)', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (dir: string, file: string, text: string) => { mkdirSync(join(dir, file, '..'), { recursive: true }); writeFileSync(join(dir, file), text); };
  const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');
  const json = (o: object) => JSON.stringify(o, null, 2) + '\n';

  /** A clone at the old main, with the run's changes in its working tree, and main moved on origin since. */
  const setup = () => {
    const dir = mkdtempSync(join(tmpdir(), 'civ5672-'));
    const origin = join(dir, 'origin.git');
    const work = join(dir, 'work');
    const other = join(dir, 'other');
    git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
    for (const clone of [work, other]) {
      if (clone === work) git(dir, 'init', '-q', '-b', 'main', work);
      else git(dir, 'clone', '-q', origin, other);
      for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.hooksPath', '/dev/null']]) git(clone, 'config', k, v);
      if (clone === work) {
        git(work, 'remote', 'add', 'origin', origin);
        write(work, '.github/workflows/a.yml', 'one\n');
        write(work, 'config/agencies/x.json', json({ slug: 'x', name: 'X', lastFeedVersion: 'v1', lastFeedExpiry: '20261201' }));
        write(work, 'holds.txt', 'a\nb\nc\nd\ne\nf\n');
        write(work, 'gone.json', json({ a: 1 }));
        git(work, 'add', '.'); git(work, 'commit', '-q', '-m', 'base'); git(work, 'push', '-q', 'origin', 'HEAD:main');
        git(work, 'branch', '--set-upstream-to=origin/main');
      }
    }
    const base = git(work, 'rev-parse', 'HEAD');
    // Main moves on: a workflow edit, a config edit to another key of the same file, an edit elsewhere in holds.txt, a deletion.
    git(other, 'pull', '-q');
    write(other, '.github/workflows/a.yml', 'two\n');
    write(other, 'config/agencies/x.json', json({ slug: 'x', name: 'X Transit', lastFeedVersion: 'v1', lastFeedExpiry: '20261201' }));
    write(other, 'holds.txt', 'a\nb\nc\nd\ne\nF on main\n');
    rmSync(join(other, 'gone.json'));
    git(other, 'add', '-A'); git(other, 'commit', '-q', '-m', 'main moves'); git(other, 'push', '-q', 'origin', 'HEAD:main');
    // The run's changes, on the old main.
    write(work, 'config/agencies/x.json', json({ slug: 'x', name: 'X', lastFeedVersion: 'v2', lastFeedExpiry: '20270418' }));
    write(work, 'holds.txt', 'A by the run\nb\nc\nd\ne\nf\n');
    write(work, 'gone.json', json({ a: 2 }));
    write(work, 'new.txt', 'added\n');
    const run = (...args: string[]) => execFileSync('node', [SCRIPT, ...args], { cwd: work, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: join(dir, 'out') } });
    const outputs = () => Object.fromEntries(read(dir, 'out').trim().split('\n').map(l => l.split('=')));
    return { dir, work, origin, base, run, outputs };
  };

  it('moves the changes onto current main without bringing back its workflow files, then goes back', () => {
    const t = setup();
    try {
      t.run('onto');
      const fresh = git(t.work, 'rev-parse', 'origin/main');
      expect(fresh).not.toBe(t.base);
      expect(git(t.work, 'rev-parse', 'HEAD')).toBe(fresh);
      expect(git(t.work, 'symbolic-ref', '--short', 'HEAD')).toBe('main');
      // The workflow file is main's: nothing under .github differs from current main.
      expect(git(t.work, 'status', '--porcelain', '--', '.github')).toBe('');
      expect(JSON.parse(read(t.work, 'config/agencies/x.json'))).toEqual({ slug: 'x', name: 'X Transit', lastFeedVersion: 'v2', lastFeedExpiry: '20270418' });
      expect(read(t.work, 'holds.txt')).toBe('A by the run\nb\nc\nd\ne\nF on main\n');
      expect(read(t.work, 'new.txt')).toBe('added\n');
      expect(() => read(t.work, 'gone.json')).toThrow();   // deleted on main: stays deleted

      const { base, snap, branch } = t.outputs();
      expect(base).toBe(t.base);
      t.run('back', base, snap, branch);
      expect(git(t.work, 'rev-parse', 'HEAD')).toBe(t.base);
      expect(read(t.work, '.github/workflows/a.yml')).toBe('one\n');
      expect(JSON.parse(read(t.work, 'config/agencies/x.json')).lastFeedVersion).toBe('v2');
      expect(read(t.work, 'holds.txt')).toBe('A by the run\nb\nc\nd\ne\nf\n');
      expect(JSON.parse(read(t.work, 'gone.json'))).toEqual({ a: 2 });
    } finally { rmSync(t.dir, { recursive: true, force: true }); }
  });

  it('carries only the paths it is given', () => {
    const t = setup();
    try {
      t.run('onto', 'new.txt', 'missing.json');
      expect(read(t.work, 'new.txt')).toBe('added\n');
      expect(JSON.parse(read(t.work, 'config/agencies/x.json')).lastFeedVersion).toBe('v1');
      expect(git(t.work, 'status', '--porcelain', '--untracked-files=no')).toBe('');
    } finally { rmSync(t.dir, { recursive: true, force: true }); }
  });

  it('merges a JSON file key by key where the three-way merge conflicts', () => {
    const t = setup();
    try {
      // Main edits the same line the run edits, so the text merge conflicts.
      const other = join(t.dir, 'other');
      write(other, 'config/agencies/x.json', json({ slug: 'x', name: 'X', lastFeedVersion: 'v1b', lastFeedExpiry: '20261201', notes: 'main' }));
      git(other, 'commit', '-q', '-am', 'main edits the same key'); git(other, 'push', '-q', 'origin', 'HEAD:main');
      t.run('onto');
      expect(JSON.parse(read(t.work, 'config/agencies/x.json'))).toEqual({ slug: 'x', name: 'X', lastFeedVersion: 'v2', lastFeedExpiry: '20270418', notes: 'main' });
    } finally { rmSync(t.dir, { recursive: true, force: true }); }
  });
});
