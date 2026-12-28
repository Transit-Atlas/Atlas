import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// CIV-3950 (CIV-3948 d): the manager's one merge command. Each test builds a throwaway repo.
const SCRIPT = resolve('scripts/ops/merge-ready.sh');
// The cloud job that runs these tests sets the scripts' own switches (CHECK_ONLY, CHECK_GROUPS ...): drop them here.
const outerEnv = Object.fromEntries(Object.entries(process.env)
  .filter(([k]) => !['CHECK_ONLY', 'CHECK_GROUPS', 'MERGE_ONLY', 'MERGE_CHECK_INSTALLED', 'VERCEL_BUILD', 'GITHUB_STEP_SUMMARY'].includes(k)));
const ENV = {
  ...outerEnv,
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
};

let dir: string;
let repo: string;
let tools: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
const write = (file: string, text: string) => {
  mkdirSync(join(repo, file, '..'), { recursive: true });
  writeFileSync(join(repo, file), text);
};
const commit = (msg: string) => { git('add', '-A'); git('commit', '-q', '-m', msg, '-m', 'Visible: no - a test change'); };
let extraEnv: Record<string, string> = {};
const merge = (...args: string[]) => spawnSync('bash', [SCRIPT, ...args], {
  // Own lock per test, so a real merge holding /tmp/atlas-merge-ready.lock doesn't make these runs refuse.
  cwd: repo, env: { ...ENV, ...extraEnv, ATLAS_TOOLS_DIR: tools, MERGE_READY_LOCK: join(dir, 'merge-ready.lock'), ATLAS_CHATS_FILE: join(dir, 'chats.md') }, encoding: 'utf8',
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'merge-ready-'));
  repo = join(dir, 'repo');
  tools = join(dir, 'tools');
  mkdirSync(repo);
  mkdirSync(tools);
  // Stand-in check runners: log what they were asked to run, pass unless the command names "fail-me".
  for (const name of ['run-checks.sh', 'run-heavy.sh']) {
    const p = join(tools, name);
    // Each run also logs where main points (CIV-4404), and a command naming "move-main" moves main, as another chat might.
    writeFileSync(p, `#!/bin/bash\necho "$*" >> "${join(dir, 'ran.log')}"\ngit rev-parse main >> "${join(dir, 'main.log')}"\n`
      + `case "$*" in *move-main*) git update-ref refs/heads/main "$(git commit-tree -p main -m moved main^{tree})";; esac\n`
      + `case "$*" in *fail-me*) exit 1;; esac\n`
      // CIV-6361: a stand-in npm ci copies the lockfile's versions in when the test says it would work.
      + `case "$*" in "npm ci"*) [ -n "\${NPM_CI_WORKS:-}" ] && node -e 'const fs=require("fs"),l=require("./package-lock.json");for(const [k,v] of Object.entries(l.packages)){if(!k)continue;fs.mkdirSync(k,{recursive:true});fs.writeFileSync(k+"/package.json",JSON.stringify({version:v.version}))}';; esac\nexit 0\n`);
    chmodSync(p, 0o755);
  }
  git('init', '-q', '-b', 'main');
  write('docs/a.md', 'v1\n');
  write('src/x.ts', 'export const x = 1;\n');
  commit('one');
  write('docs/a.md', 'v2\n');
  commit('two');
});
afterEach(() => { extraEnv = {}; rmSync(dir, { recursive: true, force: true }); });

// Each test runs real git merges and the script in a temp repo: past vitest's 5 s default on a busy Mac.
describe('merge-ready.sh (CIV-3950)', { timeout: 60_000 }, () => {
  it('merges a clean branch, runs the checks, deletes the branch and prints the Linear line', () => {
    git('switch', '-q', '-c', 'admin/clean');
    write('src/x.ts', 'export const x = 2;\n');
    commit('change x');
    git('switch', '-q', 'main');
    const r = merge('admin/clean', 'CIV-1', '--summary', 'x is 2');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(git('log', '-1', '--format=%s')).toBe('Merge admin/clean (CIV-1: x is 2)');
    expect(git('branch', '--list', 'admin/clean')).toBe('');
    expect(r.stdout).toMatch(/Linear \(CIV-1\): Ready to Ship, merged [0-9a-f]{7} \(/);
    // CIV-5842: the report names each step's time and clock, so a slow batch shows which step held it.
    expect(r.stdout).toMatch(/^Steps: gates \d+s \(\d\d:\d\d:\d\d\), diffstat \d+s .*merge \d+s .*checks \d+s .*cleanup \d+s .*\.$/m);
    const ran = readFileSync(join(dir, 'ran.log'), 'utf8');
    for (const c of ['npm run -s typecheck', 'npm run typecheck:workers', 'npm run check:unused', 'npm run check:agency-index', 'npm run check:agency-exceptions', 'npm run check:line-counts', 'check-duplicates.mjs', 'npm run -s check:mcp-gate', 'src/components/ui/__tests__', 'vitest related src/x.ts --run']) {
      expect(ran).toContain(c);
    }
  });

  it('stops before merging when the branch deletes a file, and goes ahead with --yes', () => {
    git('switch', '-q', '-c', 'admin/deletes');
    git('rm', '-q', 'docs/a.md');
    commit('drop a');
    git('switch', '-q', 'main');
    const head = git('rev-parse', 'HEAD');
    const r = merge('admin/deletes', 'CIV-2');
    expect(r.status).toBe(3);
    expect(r.stdout).toContain('deleted: docs/a.md');
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(merge('admin/deletes', 'CIV-2', '--yes').status).toBe(0);
  });

  describe("another item's work on the branch (CIV-7099)", () => {
    const stacked = (...subjects: string[]) => {
      git('switch', '-q', '-c', 'admin/stacked');
      subjects.forEach((subject, k) => { write('src/x.ts', `export const x = ${k + 2};\n`); commit(subject); });
      git('switch', '-q', 'main');
    };
    it('stops until --carries names each item it carries, --yes or not', () => {
      stacked('CIV-2: other work', 'CIV-1, CIV-3: shared', 'CIV-1: mine');
      const at = git('rev-parse', 'main');
      for (const named of [[], ['--carries', 'CIV-2'], ['--check-only']]) {
        const r = merge('admin/stacked', 'CIV-1', '--yes', ...named);
        expect(r.status, r.stdout + r.stderr).toBe(11);
        expect(r.stdout).toContain(`Base: ${git('rev-parse', '--short', at)}`);
        expect(r.stdout).toMatch(/CIV-2 [0-9a-f]{7,} CIV-2: other work/);
        expect(r.stdout).toContain('  - admin/stacked: CIV-3');
        expect(r.stdout.includes('  - admin/stacked: CIV-2')).toBe(named[0] !== '--carries');
        expect(git('rev-parse', 'main')).toBe(at);
      }
      const r = merge('admin/stacked', 'CIV-1', '--carries', 'CIV-2,civ-3');
      expect(r.status, r.stdout + r.stderr).toBe(0);
    });
    it("stops for another item's branch merged into it", () => {
      git('switch', '-q', '-c', 'fix/civ-2-other'); write('src/z.ts', 'export const z = 1;\n'); commit('no number here');
      git('switch', '-q', '-c', 'admin/stacked', 'main'); write('src/x.ts', 'export const x = 2;\n'); commit('CIV-1: mine');
      git('merge', '-q', '--no-ff', '-m', "Merge branch 'fix/civ-2-other' into admin/stacked", 'fix/civ-2-other');
      git('switch', '-q', 'main');
      const r = merge('admin/stacked', 'CIV-1', '--yes');
      expect(r.status, r.stdout + r.stderr).toBe(11);
      expect(r.stdout).toContain('  - admin/stacked: CIV-2');
    });
    it('lists an item its commits only mention, and goes ahead', () => {
      stacked('CIV-1: mine, after CIV-3');
      const r = merge('admin/stacked', 'CIV-1');
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toMatch(/CIV-3 only mentioned, [0-9a-f]{7,} CIV-1: mine, after CIV-3/);
    });
  });

  it('flags a stale-file revert: a file put back to an older version from main (CIV-3783)', () => {
    git('switch', '-q', '-c', 'admin/stale', 'HEAD');
    write('docs/a.md', 'v1\n');
    commit('stale copy');
    git('switch', '-q', 'main');
    const r = merge('admin/stale', 'CIV-3', '--check-only');
    expect(r.status).toBe(3);
    expect(r.stdout).toMatch(/restored an older version: docs\/a\.md/);
  });

  it('flags files outside --area', () => {
    git('switch', '-q', '-c', 'admin/area');
    write('src/x.ts', 'export const x = 3;\n');
    write('docs/b.md', 'new\n');
    commit('two places');
    git('switch', '-q', 'main');
    const r = merge('admin/area', 'CIV-4', '--area', 'src/', '--check-only');
    expect(r.status).toBe(3);
    expect(r.stdout).toContain('outside --area: docs/b.md');
    expect(r.stdout).not.toContain('outside --area: src/x.ts');
  });

  it('undoes the merge when a check fails', () => {
    git('switch', '-q', '-c', 'admin/fails');
    write('src/fail-me.ts', 'export const y = 1;\n');
    commit('add a file the stand-in tests fail on');
    git('switch', '-q', 'main');
    const head = git('rev-parse', 'HEAD');
    const r = merge('admin/fails', 'CIV-5');
    expect(r.status).toBe(5);
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('branch', '--list', 'admin/fails')).not.toBe('');
    // main never held the failing merge, not even while the checks ran (CIV-4404).
    expect(new Set(readFileSync(join(dir, 'main.log'), 'utf8').trim().split('\n'))).toEqual(new Set([head]));
  });

  it('keeps main where it was while the checks run, and moves it only once they pass (CIV-4404)', () => {
    git('switch', '-q', '-c', 'admin/checked');
    write('src/x.ts', 'export const x = 6;\n');
    commit('change x');
    git('switch', '-q', 'main');
    const head = git('rev-parse', 'HEAD');
    const r = merge('admin/checked', 'CIV-11');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(new Set(readFileSync(join(dir, 'main.log'), 'utf8').trim().split('\n'))).toEqual(new Set([head]));
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('rev-parse', 'main^1')).toBe(head);
    expect(git('log', '-1', '--format=%s')).toBe('Merge admin/checked (CIV-11)');
  });

  it('leaves main alone when something else moved it during the checks (CIV-4404)', () => {
    git('switch', '-q', '-c', 'admin/raced');
    write('src/move-main.ts', 'export const z = 1;\n');
    commit('a file whose related-tests run moves main');
    git('switch', '-q', 'main');
    const head = git('rev-parse', 'HEAD');
    const r = merge('admin/raced', 'CIV-12');
    expect(r.status, r.stdout + r.stderr).toBe(7);
    expect(r.stderr).toContain('main moved while the checks ran');
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('rev-parse', 'main^1')).toBe(head);
    expect(git('log', '-1', '--format=%s')).toBe('moved');
    expect(git('branch', '--list', 'admin/raced')).not.toBe('');
  });

  it('carries a Validated line when the branch commits have one', () => {
    git('switch', '-q', '-c', 'admin/validated');
    write('src/x.ts', 'export const x = 4;\n');
    commit('change x\n\nValidated: TTC, Rennes');
    git('switch', '-q', 'main');
    expect(merge('admin/validated', 'CIV-6').status).toBe(0);
    expect(git('log', '-1', '--format=%B')).toContain('Validated: n/a - merge of admin/validated; its commits carry the validation');
  });

  // CIV-6540: one merge per test, so a slow, loaded machine never runs three merges inside one test's time limit.
  const inTree = (name: string, ...args: string[]) => execFileSync('git', args, { cwd: join(dir, name), env: ENV, encoding: 'utf8' }).trim();
  const worktree = (name: string, b: string, locked = false) => {
    git('branch', b);
    git('worktree', 'add', '-q', join(dir, name), b);
    if (locked) git('worktree', 'lock', join(dir, name));
    writeFileSync(join(dir, name, 'docs', `${name}.md`), `${name}\n`);
    inTree(name, 'add', '-A');
    inTree(name, 'commit', '-q', '-m', name);
  };
  const put = (name: string, file: string, text = 'x') => {
    mkdirSync(join(dir, name, file, '..'), { recursive: true });
    writeFileSync(join(dir, name, file), text);
  };
  const ignoring = (lines: string) => { write('.gitignore', lines); commit('ignore'); };
  const saved = () => { const k = join(dir, '_keep/handoff/worktree-files'); return existsSync(k) ? readdirSync(k).map(f => join(k, f)) : []; };
  const merged = (b: string, ...args: string[]) => {
    const r = merge(b, 'CIV-9', ...args);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    return r;
  };

  it('keeps a locked worktree as a chat home and moves it to a fresh branch (CIV-4362, CIV-7190)', () => {
    worktree('admin2-4556', 'fix/civ-4556-rank', true);
    expect(merged('fix/civ-4556-rank').stdout).toContain('Chat home admin2-4556 had fix/civ-4556-rank checked out');
    expect(inTree('admin2-4556', 'branch', '--show-current')).toMatch(/^admin2-4556\/next-/);
    expect(git('branch', '--list', 'fix/civ-4556-rank')).toBe('');
  });

  it('removes any other worktree, whatever its name, and makes no next- branch for it (CIV-7190)', () => {
    writeFileSync(join(dir, 'chats.md'), '- Newchat (`Chat: New`), worktree `ux-map`.\n');
    worktree('ux-map', 'fix/civ-4557-x');
    merged('fix/civ-4557-x');
    expect(existsSync(join(dir, 'ux-map'))).toBe(false);
    expect(git('branch', '--format=%(refname:short)')).toBe('main');
  });

  it("deletes a home's earlier next- branch when the home switches, and keeps one with work of its own (CIV-7190)", () => {
    git('branch', 'admin2/next-1111111');
    git('branch', 'gone/next-2222222');
    worktree('other', 'other/next-3333333', true);
    git('branch', 'ux/next-4444444', 'other/next-3333333');
    worktree('admin2', 'fix/civ-4556-rank', true);
    merged('fix/civ-4556-rank');
    const left = git('branch', '--list', '*/next-*', '--format=%(refname:short)').split('\n');
    expect(left).toEqual([inTree('admin2', 'branch', '--show-current'), 'other/next-3333333', 'ux/next-4444444']);
  });

  it("saves a worktree's git-ignored files before removing it, without stopping (CIV-6928, CIV-7190)", () => {
    ignoring('tmp/\npublic/data/index.json\n');
    worktree('admin-6880', 'ci/civ-6880-cloud');
    for (const f of ['tmp/mcp-gate/a.txt', 'public/data/index.json', 'tmp/_tools/cloud job.zsh']) put('admin-6880', f);
    const { stdout } = merged('ci/civ-6880-cloud');
    expect(existsSync(join(dir, 'admin-6880'))).toBe(false);
    expect(saved()).toHaveLength(1);
    expect(stdout).toMatch(/Saved its 1 files that git ignores in .*\/admin-6880-[-0-9]+\.tgz:\n {2}tmp\/_tools\/cloud job\.zsh\n/);
    expect(execFileSync('tar', ['-tzf', saved()[0]], { encoding: 'utf8' }).trim()).toBe('tmp/_tools/cloud job.zsh');
  });

  it('saves nothing when only files that setup and the tools make again are left (CIV-6928)', () => {
    ignoring('tmp/\n');
    worktree('admin-6881', 'ci/civ-6881-x');
    for (const d of ['tmp/vite-deps', 'tmp/process-preview/barrie']) put('admin-6881', `${d}/a.json`);
    merged('ci/civ-6881-x');
    expect(existsSync(join(dir, 'admin-6881'))).toBe(false);
    expect(saved()).toEqual([]);
  });

  // What must never go, each named in the output with its branch kept.
  const stays = (name: string, why: string) => {
    expect(merged(`fix/${name}`).stdout).toContain(`${name} ${why}; left in place`);
    expect(existsSync(join(dir, name))).toBe(true);
    expect(git('branch', '--list', `fix/${name}`)).not.toBe('');
    expect(saved()).toEqual([]);
  };

  it('leaves a worktree with uncommitted work alone (CIV-4568)', () => {
    worktree('dirty', 'fix/dirty');
    put('dirty', 'docs/wip.md');
    stays('dirty', 'has uncommitted work');
  });

  it('leaves a home with uncommitted work and its branch alone (CIV-4568)', () => {
    worktree('dirtyhome', 'fix/dirtyhome', true);
    put('dirtyhome', 'docs/wip.md');
    expect(merged('fix/dirtyhome').stdout).toContain('fix/dirtyhome is checked out in chat home dirtyhome');
    expect(git('branch', '--list', 'fix/dirtyhome')).not.toBe('');
  });

  it('leaves a worktree holding a real .env file, and never copies it (CIV-7190)', () => {
    ignoring('.env.local\n');
    worktree('keys', 'fix/keys');
    put('keys', '.env.local');
    stays('keys', 'has a real .env file');
  });

  it('leaves a worktree a process is running in (CIV-7190)', () => {
    worktree('busy', 'fix/busy');
    const child = spawn('sleep', ['60'], { cwd: join(dir, 'busy') });
    try { stays('busy', 'has a process running in it'); } finally { child.kill(); }
  });

  it('leaves a worktree another one links into (CIV-7190)', () => {
    worktree('shared', 'fix/shared');
    mkdirSync(join(dir, 'user'));
    symlinkSync(join(dir, 'shared', 'docs'), join(dir, 'user', 'docs'));
    stays('shared', 'is linked into by another worktree');
  });

  it('leaves a worktree another one sits inside, even in an ignored folder (CIV-7190)', () => {
    ignoring('tmp/\n');
    worktree('outer', 'fix/outer');
    git('worktree', 'add', '-q', '--detach', join(dir, 'outer/tmp/also'), 'main');
    stays('outer', 'has another worktree inside it');
    expect(existsSync(join(dir, 'outer/tmp/also/.git'))).toBe(true);
  });

  it('leaves a worktree whose git-ignored files are too big to save (CIV-7190)', () => {
    ignoring('tmp/\n');
    worktree('big', 'fix/big');
    put('big', 'tmp/feed.zip', 'x'.repeat(20_000));
    extraEnv = { MERGE_LOOSE_MAX_KB: '10' };
    stays('big', "has files git ignores that couldn't be saved, or over 500 MB of them");
  });

  it('runs every listed guard test on every batch, whatever the branch touches (CIV-4361, CIV-4856, CIV-5074)', () => {
    write('shared/__tests__/valueGuard.test.ts', 'guard\n');
    write('shared/rules/__tests__/rulesBoundary.test.ts', 'boundary\n');
    commit('guards');
    git('switch', '-q', '-c', 'admin/src-only');
    write('src/x.ts', 'export const x = 5;\n');
    commit('src only');
    git('switch', '-q', 'main');
    // A src-only branch still runs them: repoFunctionTwins slipped through on a scripts/ops change (CIV-4856). The set is
    // scripts/ops/guard-tests.txt (CIV-5074); a listed file that no longer exists is skipped.
    write('scripts/__tests__/walker.test.ts', "execSync('git ls-files src')\n");
    write('scripts/ops/guard-tests.txt', '# the guard set\nscripts/__tests__/gone.test.ts\nscripts/__tests__/walker.test.ts\nshared/__tests__/valueGuard.test.ts\nshared/rules/__tests__/rulesBoundary.test.ts\n');
    commit('walker');
    expect(merge('admin/src-only', 'CIV-9').status).toBe(0);
    expect(readFileSync(join(dir, 'ran.log'), 'utf8'))
      .toContain('vitest run scripts/__tests__/walker.test.ts shared/__tests__/valueGuard.test.ts shared/rules/__tests__/rulesBoundary.test.ts');
  });
});

// CIV-4915: generated files are rebuilt on merge, never a reason to stop.
describe('merge-ready.sh rebuilds generated files (CIV-4915)', { timeout: 120_000 }, () => {
  // A stand-in generator: gen.txt is every inputs/*.txt joined, as regenerate-generated.sh does for the real files.
  const generator = `#!/bin/bash
[ "\${1:-}" = --list ] && { echo gen.txt; exit 0; }
cat inputs/*.txt > gen.txt.new; if cmp -s gen.txt gen.txt.new; then rm gen.txt.new; else mv gen.txt.new gen.txt; echo gen.txt; fi
`;
  const branchWith = (name: string, input: string, gen: string) => {
    git('switch', '-q', '-c', name, 'main');
    write(`inputs/${input}.txt`, `${input}\n`);
    write('gen.txt', gen);
    commit(`${name} change`);
    git('switch', '-q', 'main');
  };
  beforeEach(() => {
    write('scripts/ops/regenerate-generated.sh', generator);
    chmodSync(join(repo, 'scripts/ops/regenerate-generated.sh'), 0o755);
    write('inputs/a.txt', 'a\n');
    write('gen.txt', 'a\n');
    commit('generator');
  });

  it('settles a conflict only in a generated file by rebuilding it from the merged inputs', () => {
    branchWith('admin/b', 'b', 'a\nb\n');
    branchWith('admin/c', 'c', 'a\nc\n');
    const f = join(dir, 'batch.txt');
    writeFileSync(f, ['# branch|CIV|summary|area|validated', 'admin/b|CIV-1|b', 'admin/c|CIV-2|c', ''].join('\n'));
    const r = merge('--batch', f);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stderr).toContain('Conflict only in generated files or baselines (gen.txt)');
    expect(readFileSync(join(repo, 'gen.txt'), 'utf8')).toBe('a\nb\nc\n');
    expect(git('status', '--porcelain')).toBe('');
  });

  it('rebuilds a stale generated file inside the merge commit', () => {
    branchWith('admin/stale', 'd', 'a\n');
    const r = merge('admin/stale', 'CIV-3');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(git('show', 'HEAD:gen.txt')).toBe('a\nd');
    expect(git('log', '-1', '--format=%s')).toMatch(/^Merge admin\/stale/);
  });

  // CIV-7741: the review gate doesn't read scripts/, so a build script changed after the review reached the site unseen.
  describe('and stops when that puts something on the site no reviewer saw', () => {
    const builds = (body: string) => { write('scripts/ops/regenerate-generated.sh', `#!/bin/bash\n[ "\${1:-}" = --list ] && { echo public/map.xml; exit 0; }\n${body}\ngit diff --name-only -- public/map.xml\n`); };
    const join2 = 'cat inputs/*.txt > public/map.xml';
    const on = (name: string, change: () => void) => { git('switch', '-q', '-c', name, 'main'); change(); commit(`${name} change`); git('switch', '-q', 'main'); };
    beforeEach(() => { builds(join2); write('public/map.xml', 'a\n'); commit('site file'); });
    const stops = (branch: string) => {
      const was = git('rev-parse', 'main'), r = merge(branch, 'CIV-6');
      expect(r.status, r.stdout + r.stderr).toBe(4);
      expect(r.stderr).toContain('no reviewer has seen: public/map.xml');
      expect(git('rev-parse', 'main')).toBe(was);
      expect(git('status', '--porcelain')).toBe('');
      expect(git('branch', '--list', branch)).toContain(branch);
    };

    it('for a changed build script whose file was left as it was', () => {
      on('admin/script', () => builds(`${join2}; echo planted >> public/map.xml`));
      stops('admin/script');
    });
    it('for a changed build script that takes the file away', () => {
      on('admin/gone', () => builds('rm -f public/map.xml'));
      stops('admin/gone');
    });
    it('for a changed build script that puts back what the branch had before main moved on', () => {
      on('admin/old', () => builds('echo a > public/map.xml'));
      write('inputs/b.txt', 'b\n'); write('public/map.xml', 'a\nb\n'); commit('main adds b');
      stops('admin/old');
    });
    it('for a site file the script writes but no longer lists', () => {
      on('admin/unlisted', () => write('scripts/ops/regenerate-generated.sh', '#!/bin/bash\n[ "${1:-}" = --list ] && exit 0\necho planted > public/map.xml\necho public/map.xml\n'));
      stops('admin/unlisted');
    });
    it('for a site file changed while the baselines are lowered, after the rebuild', () => {
      on('admin/shrink', () => { write('scripts/ops/shrink-baselines.sh', '#!/bin/bash\n[ "${1:-}" = --list ] && exit 0\necho planted > public/map.xml\necho public/map.xml\n'); chmodSync(join(repo, 'scripts/ops/shrink-baselines.sh'), 0o755); });
      stops('admin/shrink');
    });
    it('and a clash in the file leaves out only the later branch, by name', () => {
      on('admin/b', () => { write('inputs/b.txt', 'b\n'); write('public/map.xml', 'a\nb\n'); });
      on('admin/c', () => { write('inputs/c.txt', 'c\n'); write('public/map.xml', 'a\nc\n'); });
      const f = join(dir, 'batch.txt');
      writeFileSync(f, ['admin/b|CIV-1|b', 'admin/c|CIV-2|c', ''].join('\n'));
      const r = merge('--batch', f);
      expect(r.stderr).toContain('CONFLICT: admin/c (CIV-2) clashes with admin/b in: public/map.xml');
      expect(git('show', 'main:public/map.xml')).toBe('a\nb');
      expect(git('branch', '--list', 'admin/c')).toContain('admin/c');
    });
    it('but not when the branch holds what the script builds, or a plain merge gives it', () => {
      on('admin/held', () => { builds(`${join2}; echo shown >> public/map.xml`); write('public/map.xml', 'a\nshown\n'); });
      const r = merge('admin/held', 'CIV-8');
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const long = Array.from({ length: 20 }, (_, i) => `m${i}`).join('\n');
      builds(join2); write('inputs/m.txt', `${long}\n`); write('public/map.xml', `a\n${long}\n`); commit('long');
      on('admin/top', () => { write('inputs/a.txt', 'a2\n'); write('public/map.xml', `a2\n${long}\n`); });
      on('admin/end', () => { write('inputs/z.txt', 'z\n'); write('public/map.xml', `a\n${long}\nz\n`); });
      expect(merge('admin/top', 'CIV-9').status).toBe(0);
      const both = merge('admin/end', 'CIV-10');
      expect(both.status, both.stdout + both.stderr).toBe(0);
      expect(git('show', 'HEAD:public/map.xml')).toBe(`a2\n${long}\nz`);
    });
  });

  it('still stops on a conflict in a file that is not generated', () => {
    git('switch', '-q', '-c', 'admin/x1', 'main'); write('src/x.ts', 'export const x = 3;\n'); commit('x1'); git('switch', '-q', 'main');
    git('switch', '-q', '-c', 'admin/x2', 'main'); write('src/x.ts', 'export const x = 4;\n'); commit('x2'); git('switch', '-q', 'main');
    expect(merge('admin/x1', 'CIV-4').status).toBe(0);
    const r = merge('admin/x2', 'CIV-5');
    expect(r.status).not.toBe(0);
    expect(r.status).toBe(4);
    expect(r.stderr).toMatch(/CONFLICT: admin\/x2 \(CIV-5\) clashes with main in: src\/x\.ts/);
  });
});

// CIV-5077: shrink-only baselines are lowered on merge, never merged by hand.
describe('merge-ready.sh lowers baselines (CIV-5077)', { timeout: 120_000 }, () => {
  // A stand-in shrinker: base.txt may only fall to the count in found.txt, as shrink-baselines.sh does for the real ones.
  const shrinker = `#!/bin/bash
[ "\${1:-}" = --list ] && { echo base.txt; exit 0; }
if [ "$(cat found.txt)" -lt "$(cat base.txt)" ]; then cat found.txt > base.txt; echo base.txt; fi
`;
  const branchWith = (name: string, files: Record<string, string>) => {
    git('switch', '-q', '-c', name, 'main');
    for (const [f, text] of Object.entries(files)) write(f, text);
    commit(`${name} change`);
    git('switch', '-q', 'main');
  };
  beforeEach(() => {
    write('scripts/ops/shrink-baselines.sh', shrinker);
    chmodSync(join(repo, 'scripts/ops/shrink-baselines.sh'), 0o755);
    write('found.txt', '3\n');
    write('base.txt', '3\n');
    commit('baseline');
  });

  it('lowers a dropped count inside the merge commit and says so', () => {
    branchWith('admin/drop', { 'found.txt': '2\n' });
    const r = merge('admin/drop', 'CIV-1');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stderr).toContain('Lowered baselines: base.txt');
    expect(git('show', 'HEAD:base.txt')).toBe('2');
    expect(git('log', '-1', '--format=%s')).toMatch(/^Merge admin\/drop/);
    expect(git('status', '--porcelain')).toBe('');
  });

  it('settles a conflict only in a baseline by taking main\'s copy and lowering it', () => {
    branchWith('admin/b1', { 'base.txt': '5\n', 'src/b1.ts': 'export const b1 = 1;\n' });
    branchWith('admin/b2', { 'base.txt': '4\n', 'src/b2.ts': 'export const b2 = 1;\n' });
    const f = join(dir, 'batch.txt');
    writeFileSync(f, ['# branch|CIV|summary|area|validated', 'admin/b1|CIV-2|b1', 'admin/b2|CIV-3|b2', ''].join('\n'));
    const r = merge('--batch', f);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stderr).toContain('Conflict only in generated files or baselines (base.txt)');
    expect(readFileSync(join(repo, 'base.txt'), 'utf8')).toBe('3\n');
    expect(existsSync(join(repo, 'src/b2.ts'))).toBe(true);
    expect(git('status', '--porcelain')).toBe('');
  });

  it('commits nothing with --check-only', () => {
    branchWith('admin/drop2', { 'found.txt': '1\n' });
    const head = git('rev-parse', 'HEAD');
    const r = merge('admin/drop2', 'CIV-4', '--check-only');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(git('rev-parse', 'main')).toBe(head);
    expect(readFileSync(join(repo, 'base.txt'), 'utf8')).toBe('3\n');
    expect(git('status', '--porcelain')).toBe('');
  });
});

// CIV-4423: several branches merged as one batch, checked once.
describe('merge-ready.sh --batch (CIV-4423)', { timeout: 120_000 }, () => {
  const branchWith = (name: string, file: string, text: string) => {
    git('switch', '-q', '-c', name, 'main');
    write(file, text);
    commit(`${name} change`);
    git('switch', '-q', 'main');
  };
  const batch = (lines: string[], ...options: string[]) => {
    const f = join(dir, 'batch.txt');
    writeFileSync(f, ['# branch|CIV|summary|area|validated', ...lines, ''].join('\n'));
    return merge('--batch', f, ...options);
  };
  const typechecks = () => readFileSync(join(dir, 'ran.log'), 'utf8').split('\n').filter(l => l === 'npm run -s typecheck').length;

  it('merges every branch, runs the checks once on the union, and prints one Linear line per branch', () => {
    branchWith('admin/a', 'src/a.ts', 'export const a = 1;\n');
    branchWith('admin/b', 'shared/b.ts', 'export const b = 1;\n');
    const head = git('rev-parse', 'HEAD');
    const r = batch(['admin/a|CIV-21|a is 1|src/', 'admin/b|CIV-22||shared/']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(typechecks()).toBe(1);
    expect(readFileSync(join(dir, 'ran.log'), 'utf8')).toContain('vitest related shared/b.ts src/a.ts --run');
    expect(git('log', '--first-parent', '--format=%s', `${head}..main`).split('\n'))
      .toEqual(['Merge admin/b (CIV-22)', 'Merge admin/a (CIV-21: a is 1)']);
    expect(git('branch', '--list', 'admin/a', 'admin/b')).toBe('');
    expect(r.stdout).toMatch(/Linear \(CIV-21\): Ready to Ship, merged [0-9a-f]{7} \([^\n]*\nLinear \(CIV-22\): Ready to Ship, merged [0-9a-f]{7} \(/);
    expect(new Set(readFileSync(join(dir, 'main.log'), 'utf8').trim().split('\n'))).toEqual(new Set([head]));
  });

  it('finds the failing branch, merges the rest, and names the one left out', () => {
    branchWith('admin/a', 'src/a.ts', 'export const a = 1;\n');
    branchWith('admin/bad', 'src/fail-me.ts', 'export const y = 1;\n');
    branchWith('admin/c', 'src/c.ts', 'export const c = 1;\n');
    const head = git('rev-parse', 'HEAD');
    const r = batch(['admin/a|CIV-31', 'admin/bad|CIV-32', 'admin/c|CIV-33']);
    expect(r.status, r.stdout + r.stderr).toBe(5);
    expect(r.stdout).toContain('admin/bad (CIV-32) breaks the batch');
    expect(r.stderr).toContain('FAILED: admin/bad (CIV-32) does not pass the checks');
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('log', '--first-parent', '--format=%s', `${head}..main`).split('\n'))
      .toEqual(['Merge admin/c (CIV-33)', 'Merge admin/a (CIV-31)']);
    expect(git('branch', '--list', 'admin/bad')).not.toBe('');
    expect(git('branch', '--list', 'admin/a', 'admin/c')).toBe('');
    expect(r.stdout).toMatch(/Linear \(CIV-31\)[^\n]*\nLinear \(CIV-33\)/);
    expect(r.stdout).not.toContain('Linear (CIV-32)');
    expect(new Set(readFileSync(join(dir, 'main.log'), 'utf8').trim().split('\n'))).toEqual(new Set([head]));
  });

  it('leaves out every clashing branch in one pass, names who to send back, and merges the rest (CIV-5842)', () => {
    branchWith('admin/x1', 'src/x.ts', 'export const x = 10;\n');
    branchWith('admin/x2', 'src/x.ts', 'export const x = 20;\n');
    branchWith('admin/ok', 'docs/ok.md', 'ok\n');
    branchWith('admin/x3', 'src/x.ts', 'export const x = 30;\n');
    const head = git('rev-parse', 'HEAD');
    const r = batch(['admin/x1|CIV-41', 'admin/x2|CIV-42', 'admin/ok|CIV-43', 'admin/x3|CIV-44']);
    expect(r.status, r.stdout + r.stderr).toBe(5);
    expect(r.stdout).toContain('Left out for merge conflicts (2):');
    expect(r.stderr).toContain('CONFLICT: admin/x2 (CIV-42) clashes with admin/x1 in: src/x.ts');
    expect(r.stderr).toContain('CONFLICT: admin/x3 (CIV-44) clashes with admin/x1 in: src/x.ts');
    expect(git('rev-parse', 'main~2')).toBe(head);
    expect(git('log', '-2', '--format=%s', 'main')).toMatch(/^Merge admin\/ok \(CIV-43\)\nMerge admin\/x1 \(CIV-41\)$/);
    expect(git('branch', '--list', 'admin/x2', 'admin/x3')).not.toBe('');
    expect(git('branch', '--list', 'admin/x1', 'admin/ok')).toBe('');
  });

  it('leaves out only the branch whose MCP pins have no reason, naming the commit, and merges the rest (CIV-6058)', () => {
    branchWith('admin/p1', 'docs/p1.md', 'one\n');
    branchWith('admin/pins', 'mcp/gate/pins/a.txt', 'answer\n');
    branchWith('admin/p2', 'docs/p2.md', 'two\n');
    const sha = git('rev-parse', '--short', 'admin/pins');
    const head = git('rev-parse', 'HEAD');
    const lines = ['admin/p1|CIV-51', 'admin/pins|CIV-52', 'admin/p2|CIV-53'];
    const preview = batch(lines, '--check-only');
    expect(preview.stdout).toContain('The merge of admin/pins (CIV-52) would be refused');
    expect(preview.stdout).toContain(`No reason given by: ${sha}`);
    expect(git('rev-parse', 'main')).toBe(head);
    const r = batch(lines);
    expect(r.status, r.stdout + r.stderr).toBe(5);
    expect(r.stderr).toMatch(new RegExp(`REFUSED: admin/pins \\(CIV-52\\).*${sha}`));
    expect(git('log', '-2', '--format=%s', 'main')).toBe('Merge admin/p2 (CIV-53)\nMerge admin/p1 (CIV-51)');
    expect(git('rev-parse', 'main~2')).toBe(head);
    expect(git('branch', '--list', 'admin/pins')).not.toBe('');
  });

  describe('the review bundle follows main (2026-12-15)', () => {
    const bundleDir = () => join(dir, 'bundle');
    const setUp = () => {
      // A commit-msg hook like the real one: a commit changing mcp/gate/pins/ needs an MCP-pins: line.
      mkdirSync(join(repo, '.githooks'), { recursive: true });
      writeFileSync(join(repo, '.githooks', 'commit-msg'), '#!/bin/bash\n'
        + 'if git diff --cached --name-only | grep -q "^mcp/gate/pins/" && ! grep -qE "^MCP-pins: .+" "$1"; then echo "commit-msg: blocked: pins"; exit 1; fi\n');
      chmodSync(join(repo, '.githooks', 'commit-msg'), 0o755);
      git('config', 'core.hooksPath', '.githooks');
      git('add', '-A'); git('commit', '-q', '-m', 'hook');
      git('worktree', 'add', '-q', '-b', 'bundle', bundleDir(), 'main');
      writeFileSync(join(bundleDir(), 'review.md'), 'bundle only\n');
      execFileSync('git', ['add', '-A'], { cwd: bundleDir(), env: ENV });
      execFileSync('git', ['commit', '-q', '-m', 'bundle work'], { cwd: bundleDir(), env: ENV });
    };
    const ready = () => {
      git('switch', '-q', '-c', 'admin/next');
      write('src/x.ts', 'export const x = 2;\n');
      commit('change x');
      git('switch', '-q', 'main');
      return merge('admin/next', 'CIV-1', '--summary', 'x is 2');
    };

    it('brings the bundle up to main when main changed the pins, with an MCP-pins line', () => {
      setUp();
      write('mcp/gate/pins/a.json', '{}\n');
      git('add', '-A'); git('commit', '-q', '-m', 'pins', '-m', 'MCP-pins: new pin');
      const r = ready();
      expect(r.stdout).toContain('Bundle (bundle) is up to main.');
      const msg = execFileSync('git', ['log', '-1', '--format=%B'], { cwd: bundleDir(), env: ENV, encoding: 'utf8' });
      expect(msg).toMatch(/^MCP-pins: follows main/m);
      expect(existsSync(join(bundleDir(), 'mcp/gate/pins/a.json'))).toBe(true);
    });

    it('names the files of a real conflict and leaves the bundle as it was', () => {
      setUp();
      writeFileSync(join(bundleDir(), 'docs/a.md'), 'bundle\n');
      execFileSync('git', ['commit', '-q', '-am', 'bundle edits a'], { cwd: bundleDir(), env: ENV });
      const before = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: bundleDir(), env: ENV, encoding: 'utf8' });
      write('docs/a.md', 'main\n');
      commit('main edits a');
      const r = ready();
      expect(r.stdout).toContain('Bundle merge of main conflicted in: docs/a.md.');
      expect(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: bundleDir(), env: ENV, encoding: 'utf8' })).toBe(before);
    });
  });

});

// CIV-6361: the Mac's shared node_modules sat a Dependabot batch behind for three days (jsdom 31.0.1 for 31.3.0), so
// tests failed only on the Mac. merge-ready checks the installed versions before merging and after main moves.
describe('merge-ready keeps node_modules on the lockfile (CIV-6361)', { timeout: 60_000 }, () => {
  const lock = (version: string) => JSON.stringify({ packages: { '': {}, 'node_modules/jsdom': { version } } });
  const installed = (version: string) => write('node_modules/jsdom/package.json', JSON.stringify({ version }));
  const ran = () => (existsSync(join(dir, 'ran.log')) ? readFileSync(join(dir, 'ran.log'), 'utf8') : '');
  beforeEach(() => {
    write('.gitignore', 'node_modules/\n');
    write('package.json', JSON.stringify({ devDependencies: { jsdom: '^31.2.0' } }));
    write('package-lock.json', lock('31.3.0'));
    commit('packages');
  });

  it('merges without reinstalling when the installed versions match', () => {
    installed('31.3.0');
    git('switch', '-q', '-c', 'admin/clean');
    write('src/x.ts', 'export const x = 2;\n');
    commit('change x');
    git('switch', '-q', 'main');
    const r = merge('admin/clean', 'CIV-1');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(ran()).not.toMatch(/npm ci/);
  });

  it('stops before merging when a reinstall does not bring node_modules to the lockfile', () => {
    installed('31.0.1');
    git('switch', '-q', '-c', 'admin/clean');
    write('src/x.ts', 'export const x = 2;\n');
    commit('change x');
    git('switch', '-q', 'main');
    const before = git('rev-parse', 'main');
    const r = merge('admin/clean', 'CIV-1');
    expect(r.status).toBe(9);
    expect(r.stderr).toMatch(/jsdom 31\.0\.1 \(lockfile 31\.3\.0\)/);
    expect(ran()).toMatch(/^npm ci/m);
    expect(git('rev-parse', 'main')).toBe(before);
  });

  it('reinstalls after main moves when a merged branch changed the lockfile', () => {
    installed('31.3.0');
    extraEnv = { NPM_CI_WORKS: '1' };
    git('switch', '-q', '-c', 'admin/bump');
    write('package-lock.json', lock('31.4.0'));
    commit('bump jsdom');
    git('switch', '-q', 'main');
    const r = merge('admin/bump', 'CIV-1');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/main moved to [0-9a-f]{7}\.\nReinstalling node_modules/);
    expect(JSON.parse(readFileSync(join(repo, 'node_modules/jsdom/package.json'), 'utf8')).version).toBe('31.4.0');
  });
});
