/**
 * CIV-5075: a worker's as-merge check (scripts/ops/worker-merge-check.sh, run-checks.sh --cloud --as-merge) runs exactly
 * what the merge runs, from the one list in scripts/ops/merge-batch-lib.sh, so the two can't drift. Merges kept bouncing
 * on checks workers never ran (2026-12-12: a pins.json reader, an NJT drop, a conflict).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const OPS = join(ROOT, 'scripts/ops');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const lib = read('scripts/ops/merge-batch-lib.sh');
const worker = read('scripts/ops/worker-merge-check.sh');
const mergeReady = read('scripts/ops/merge-ready.sh');
const cloud = read('scripts/ops/merge-check-cloud.sh');
const workflow = read('.github/workflows/merge-check-tag.yml');

describe('worker as-merge check runs the merge\'s own checks (CIV-5075)', () => {
  it('has one check list: check_head in merge-batch-lib.sh, sourced by the merge, the cloud run and the worker check', () => {
    for (const script of [mergeReady, cloud, worker]) expect(script).toMatch(/\. "\$here\/merge-batch-lib\.sh"/);
    const definers = readdirSync(OPS).filter(f => f.endsWith('.sh') && /^\s*check_head\(\)/m.test(readFileSync(join(OPS, f), 'utf8')));
    expect(definers).toEqual(['merge-batch-lib.sh']);
  });

  it('the list holds every check the merge promises', () => {
    const body = lib.slice(lib.indexOf('check_head() {'), lib.indexOf('\n}\n', lib.indexOf('check_head() {')));
    for (const check of ['npm run -s typecheck', 'npm run typecheck:workers', 'npm run check:unused', 'npm run check:agency-index',
      'npm run check:line-counts', 'check-duplicates.mjs', 'npm run -s check:lint', 'npm run -s check:mcp-gate',
      'src/components/ui/__tests__ src/content/__tests__', 'scripts/ops/guard-tests.txt', 'vitest related']) {
      expect(body).toContain(check);
    }
  });

  it('runs the related tests for every kind of code file, .mts included (CIV-7301)', () => {
    const kinds = [...lib.matchAll(/case "\$f" in (?:''\|)?(\*\.ts\|[^)]*)\)/g)].map(m => m[1]);
    expect(kinds).toHaveLength(2);
    expect(kinds[0]).toBe(kinds[1]);
    expect(kinds[0].split('|')).toContain('*.mts');
  });

  it('the worker check and merge-ready --cloud go through the same tag, workflow and result reader', () => {
    expect(mergeReady).toMatch(/cloud_run_tag "\$name"/);
    expect(worker).toMatch(/cloud_run_tag "\$name"/);
    expect(worker).toMatch(/name="check\//);
    expect(workflow).toMatch(/- 'check\/\*\*'/);
    expect(workflow).toContain('scripts/ops/merge-check-cloud.sh');
    // Nothing in the worker script runs a check of its own: every check is the cloud run's.
    expect(worker).not.toMatch(/npm run|vitest|tsc /);
  });
});

describe('worker-merge-check.sh before any push (CIV-5075)', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  function repo() {
    const dir = mkdtempSync(join(tmpdir(), 'as-merge-'));
    dirs.push(dir);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    git('config', 'core.hooksPath', '/dev/null');
    mkdirSync(join(dir, 'scripts/ops'), { recursive: true });
    for (const f of ['merge-batch-lib.sh', 'worker-merge-check.sh']) copyFileSync(join(OPS, f), join(dir, 'scripts/ops', f));
    writeFileSync(join(dir, 'a.txt'), 'base\n');
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    // No origin: a run that got as far as pushing would fail with exit 2, never 4.
    const check = (env: Record<string, string> = {}) => spawnSync('bash', ['scripts/ops/worker-merge-check.sh', 'CIV-1'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...env } });
    return { dir, git, check };
  }

  it('fails on an MCP pin changed with no reason, naming the commit, before pushing anything (CIV-6058)', () => {
    const { dir, git, check } = repo();
    mkdirSync(join(dir, '.githooks'));
    copyFileSync(join(ROOT, '.githooks/commit-msg'), join(dir, '.githooks/commit-msg'));
    copyFileSync(join(OPS, 'pins-explained.sh'), join(dir, 'scripts/ops/pins-explained.sh'));
    git('add', '.');
    git('commit', '-q', '-m', 'hook');
    git('switch', '-q', '-c', 'mcp/pins');
    mkdirSync(join(dir, 'mcp/gate/pins'), { recursive: true });
    writeFileSync(join(dir, 'mcp/gate/pins/a.txt'), 'answer\n');
    git('add', '.');
    git('commit', '-q', '-m', 'Change an answer');
    const r = check();
    expect(r.status).toBe(1);
    expect(r.stdout).toContain(`No reason given by: ${git('rev-parse', '--short', 'HEAD').trim()} Change an answer`);
    expect(git('tag')).toBe('');
  });

  it('names a conflict with main and stops before pushing anything', () => {
    const r = repo();
    r.git('switch', '-q', '-c', 'work');
    writeFileSync(join(r.dir, 'a.txt'), 'branch\n');
    r.git('commit', '-q', '-am', 'branch edit');
    r.git('switch', '-q', 'main');
    writeFileSync(join(r.dir, 'a.txt'), 'main\n');
    r.git('commit', '-q', '-am', 'main edit');
    r.git('switch', '-q', 'work');
    const out = r.check();
    expect(out.status).toBe(4);
    expect(out.stdout).toContain('CONFLICT');
    expect(out.stdout).toContain('a.txt');
    expect(r.git('tag', '--list')).toBe('');
  });

  it('pushes nothing, and names the file, when the private-file check finds one or can\'t run (CIV-7131)', () => {
    const r = repo();
    const origin = mkdtempSync(join(tmpdir(), 'as-merge-origin-'));
    dirs.push(origin);
    execFileSync('git', ['init', '-q', '--bare', origin]);
    r.git('remote', 'add', 'origin', origin);
    r.git('switch', '-q', '-c', 'work');
    writeFileSync(join(r.dir, 'story.md'), 'a draft\n');
    r.git('add', 'story.md');
    r.git('commit', '-q', '-m', 'draft');
    const checker = join(origin, 'check.py');
    writeFileSync(checker, 'import sys\nprint(sys.argv[1], "story.md: same as a private file")\nsys.exit(1)\n');
    for (const [path, says] of [[checker, 'commit story.md: same as a private file'], [join(origin, 'missing.py'), 'missing.py']]) {
      const out = r.check({ PRIVATE_FILES_CHECK: path });
      expect(out.status).toBe(2);
      expect(out.stderr).toContain('Nothing pushed');
      expect(out.stderr).toContain(says);
      expect(r.git('tag', '--list')).toBe('');
      expect(execFileSync('git', ['tag', '--list'], { cwd: origin, encoding: 'utf8' })).toBe('');
    }
  });

  it('every push of the merge scripts goes through the private-file check (CIV-7131)', () => {
    const body = lib.slice(lib.indexOf('cloud_run_tag() {'));
    expect(body.indexOf('private_refusal "$tip"')).toBeGreaterThan(0);
    expect(body.indexOf('private_refusal "$tip"')).toBeLessThan(body.indexOf('git push --quiet origin "refs/tags/$name"'));
    for (const script of [mergeReady, worker]) expect(script).not.toMatch(/^[^#]*git push/m);
  });

  it('refuses uncommitted changes, and main itself', () => {
    const r = repo();
    expect(r.check().status).toBe(2);
    r.git('switch', '-q', '-c', 'work');
    writeFileSync(join(r.dir, 'a.txt'), 'edited, not committed\n');
    const out = r.check();
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('Uncommitted');
  });
});
