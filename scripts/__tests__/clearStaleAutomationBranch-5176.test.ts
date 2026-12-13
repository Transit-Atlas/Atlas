import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

/**
 * CIV-5176: refresh run 48890373949 lost both pull requests because GitHub refuses a bot push that changes a workflow file,
 * and the leftover automation branches predated a workflow edit on main. Every bot pull request step is now preceded by a
 * step that deletes its branch when the branch's workflow files differ from main's and no open pull request needs it.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
const SCRIPT = join(ROOT, '.github/scripts/clear-stale-automation-branch.sh');

type Step = { name?: string; uses?: string; if?: string; run?: string; with?: { branch?: string }; 'continue-on-error'?: boolean };

describe('every bot pull request step clears a stale branch first (CIV-5176)', () => {
  const files = readdirSync(join(ROOT, '.github/workflows')).filter(f => f.endsWith('.yml'));
  const found: string[] = [];
  for (const file of files) {
    const wf = load(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as { jobs: Record<string, { steps?: Step[] }> };
    for (const [job, { steps = [] }] of Object.entries(wf.jobs)) {
      steps.forEach((step, i) => {
        if (!step.uses?.startsWith('peter-evans/create-pull-request')) return;
        found.push(`${file} ${job} ${step.with?.branch}`);
        it(`${file} > ${job} > ${step.name}`, () => {
          const before = steps[i - 1];
          expect(before?.run).toBe(`bash .github/scripts/clear-stale-automation-branch.sh ${step.with?.branch}`);
          expect(before?.if).toBe(step.if);
          expect(before?.['continue-on-error']).toBe(true);
        });
      });
    }
  }
  it('finds the pull request steps', () => expect(found.length).toBeGreaterThanOrEqual(7));
});

describe('clear-stale-automation-branch.sh (CIV-5176)', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const setup = (openPrs: number) => {
    const dir = mkdtempSync(join(tmpdir(), 'civ5176-'));
    const origin = join(dir, 'origin.git');
    const work = join(dir, 'work');
    git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
    git(dir, 'clone', '-q', origin, work);
    for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.hooksPath', '/dev/null']]) git(work, 'config', k, v);
    mkdirSync(join(work, '.github/workflows'), { recursive: true });
    writeFileSync(join(work, '.github/workflows/a.yml'), 'one\n');
    git(work, 'add', '.'); git(work, 'commit', '-q', '-m', 'base'); git(work, 'push', '-q', 'origin', 'HEAD:main');
    git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/automation/x');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho ${openPrs}\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    const run = () => execFileSync('bash', [SCRIPT, 'automation/x'], { cwd: work, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    const exists = () => git(work, 'ls-remote', '--heads', 'origin', 'automation/x') !== '';
    const editWorkflowOnMain = () => {
      writeFileSync(join(work, '.github/workflows/a.yml'), 'two\n');
      git(work, 'commit', '-q', '-am', 'workflow edit'); git(work, 'push', '-q', 'origin', 'HEAD:main');
    };
    return { dir, run, exists, editWorkflowOnMain };
  };

  it('keeps a branch whose workflow files match main', () => {
    const t = setup(0);
    try { expect(t.run()).toContain('nothing to clear'); expect(t.exists()).toBe(true); } finally { rmSync(t.dir, { recursive: true, force: true }); }
  });
  it('deletes a branch with older workflow files and no open pull request', () => {
    const t = setup(0);
    try { t.editWorkflowOnMain(); expect(t.run()).toContain('deleted'); expect(t.exists()).toBe(false); } finally { rmSync(t.dir, { recursive: true, force: true }); }
  });
  it('keeps a branch with an open pull request, with a warning', () => {
    const t = setup(1);
    try { t.editWorkflowOnMain(); expect(t.run()).toContain('::warning::'); expect(t.exists()).toBe(true); } finally { rmSync(t.dir, { recursive: true, force: true }); }
  });
  it('does nothing when the branch is not on origin', () => {
    const t = setup(0);
    try { t.editWorkflowOnMain(); t.run(); expect(t.run()).toContain('not on origin'); } finally { rmSync(t.dir, { recursive: true, force: true }); }
  });
});
