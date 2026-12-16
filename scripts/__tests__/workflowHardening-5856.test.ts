import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/**
 * CIV-5856 (security audit, 2026-12-14). Reads the workflows as text; scripts/ops/guard-tests.txt lists it.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
type Step = { name?: string; uses?: string; run?: string; env?: Record<string, unknown>; with?: Record<string, unknown> };
type Permissions = string | Record<string, string>;
type Workflow = { permissions?: Permissions; concurrency?: { group?: string; 'cancel-in-progress'?: boolean }; jobs?: Record<string, { permissions?: Permissions; steps?: Step[]; strategy?: { matrix?: Record<string, unknown> } }>; runs?: { steps?: Step[] } };
const list = (dir: string, files: string[]) => files.map(f => ({ file: f, yml: load(readFileSync(join(ROOT, dir, f), 'utf8')) as Workflow }));
const workflows = list('.github/workflows', readdirSync(join(ROOT, '.github/workflows')).filter(f => f.endsWith('.yml')));
const actions = list('.github/actions', readdirSync(join(ROOT, '.github/actions')).map(d => `${d}/action.yml`));
const steps = [...workflows, ...actions].flatMap(({ file, yml }) =>
  [...Object.values(yml.jobs ?? {}).flatMap(j => j.steps ?? []), ...(yml.runs?.steps ?? [])].map(step => ({ file, step })));
const workflow = (file: string) => workflows.find(w => w.file === file)!.yml;

describe('text a person or a branch name supplies never becomes shell code', () => {
  it('no run script holds an input, event or branch-name expression: it goes through env', () => {
    const bad = steps.flatMap(({ file, step }) => [...(step.run ?? '').matchAll(/\$\{\{([\s\S]*?)\}\}/g)]
      .filter(m => /\b(inputs\b|github\.(event\b|head_ref|base_ref|ref_name|ref\b))/.test(m[1])).map(m => `${file}: ${m[0]}`));
    expect(bad).toEqual([]);
  });

  it('refresh-feeds runs only real agencies, each as one argument, and refuses anything else', () => {
    const run = workflow('refresh-feeds.yml').jobs!.refresh.steps!.find(s => s.name === 'Refresh agency feeds')!.run!;
    const dir = mkdtempSync(join(tmpdir(), 'refresh-step-'));
    try {
      mkdirSync(join(dir, 'config/agencies'), { recursive: true });
      mkdirSync(join(dir, 'scripts/ci'), { recursive: true });
      for (const slug of ['ttc', 'yrt']) writeFileSync(join(dir, `config/agencies/${slug}.json`), '{}');
      writeFileSync(join(dir, 'scripts/ci/peak-memory.sh'), '#!/bin/bash\nprintf "[%s]" "$@"\n');
      chmodSync(join(dir, 'scripts/ci/peak-memory.sh'), 0o755);
      const go = (AGENCIES_INPUT: string, FORCE_INPUT = 'false') => {
        try { return execFileSync('bash', ['-e', '-c', run], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, AGENCIES_INPUT, ALLOW_INPUT: 'ttc:drop', FORCE_INPUT } }); } catch (e) { return `refused: ${(e as { stdout: string }).stdout.trim()}`; }
      };
      const start = '[Refresh][npm][run][refresh][--]';
      expect(go('ttc  yrt')).toBe(`${start}[ttc][yrt][--allow][ttc:drop]`);
      expect(go('')).toBe(`${start}[--allow][ttc:drop]`);
      expect(go('ttc', 'true')).toBe(`${start}[ttc][--allow][ttc:drop][--force]`);
      expect(go('', 'true')).toBe('refused: force needs agencies');
      for (const bad of ['ttc; echo hi', '$(echo ttc)', '*', '--force', 'not-an-agency', '../agencies/ttc']) expect(go(bad), bad).toMatch(/^refused: Not an Atlas agency/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('checkouts leave no token behind where none is needed', () => {
  it('data-landed-check, started by other runs, checks out main without a saved token and holds no write key', () => {
    const job = workflow('data-landed-check.yml').jobs!.check;
    const checkouts = job.steps!.filter(s => s.uses?.startsWith('actions/checkout@'));
    expect(checkouts).toHaveLength(1);
    expect(checkouts[0].with).toMatchObject({ ref: 'main', 'persist-credentials': false });
    expect(JSON.stringify(job)).not.toMatch(/secrets\.R2_(SECRET_)?ACCESS_KEY/);
  });

  it('every checkout of another repository (Atlas-Internal) saves no token in .git/config', () => {
    const others = steps.filter(({ step }) => step.uses?.startsWith('actions/checkout@') && step.with?.repository);
    expect(others.map(o => o.file)).toEqual(expect.arrayContaining(['change-record-weekly.yml', 'atlas-internal/action.yml', 'change-record/action.yml']));
    for (const { file, step } of others) expect(step.with!['persist-credentials'], file).toBe(false);
  });

  it('a step that pushes to Atlas-Internal brings the token itself', () => {
    const pushes = steps.filter(({ step }) => /\bgit push\b/.test(step.run ?? '') && /records\/changes/.test(step.run ?? ''));
    expect(pushes.map(p => p.file).sort()).toEqual(['change-record-weekly.yml', 'change-record/action.yml']);
    for (const { file, step } of pushes) {
      expect(step.run, file).toContain('GIT_CONFIG_KEY_0=http.https://github.com/.extraheader');
      expect(step.run, file).toContain('::add-mask::');
      expect(step.run!.indexOf('export GIT_CONFIG_COUNT'), file).toBeLessThan(step.run!.indexOf('git push'));
    }
  });
});

describe('write permission is given to a job, never to a whole data workflow', () => {
  const NEEDS = { contents: 'write', 'pull-requests': 'write', actions: 'write' };
  it.each([['refresh-feeds.yml', 'refresh'], ['publish-pending-release.yml', 'publish'], ['publish-built-release.yml', 'publish'], ['agency-derived-files.yml', 'rederive']])('%s: read at the top, %s holds exactly what its steps use', (file, job) => {
    const yml = workflow(file);
    expect(yml.permissions).toEqual({ contents: 'read' });
    expect(Object.entries(yml.jobs!).filter(([, j]) => j.permissions).map(([name, j]) => [name, j.permissions])).toEqual([[job, NEEDS]]);
  });
  it('no workflow asks for contents or pull-requests write, or write-all, at the top', () => {
    for (const { file, yml } of workflows) {
      expect(yml.permissions, file).toBeDefined();
      expect(yml.permissions, file).not.toBe('write-all');
      const top = yml.permissions as Record<string, string>;
      expect([top.contents, top['pull-requests']], file).not.toContain('write');
    }
  });
});

describe('ci.yml: superseded PR runs cancel, and the test shards split the slowest quarter', () => {
  const ci = workflow('ci.yml');

  it('groups pull request runs by their number, every other run by its commit', () => {
    expect(ci.concurrency?.group).toContain('github.event.pull_request.number');
    expect(ci.concurrency?.group).toContain('github.sha');
    expect(ci.concurrency?.['cancel-in-progress']).toBe(true);
  });

  it('shards the test job 8 ways, with the step denominator to match', () => {
    expect(ci.jobs!.test.strategy?.matrix?.shard).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const run = ci.jobs!.test.steps!.find(s => (s.run ?? '').includes('--shard='))!.run!;
    expect(run.trim()).toMatch(/--shard=\$\{\{\s*matrix\.shard\s*\}\}\/8$/);
  });
});
