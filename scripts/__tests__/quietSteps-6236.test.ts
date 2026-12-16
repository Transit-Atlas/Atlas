import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/**
 * CIV-6236: no workflow step may fail without anyone being told, unless hidden-failures.json says why nobody needs to know.
 * These run the steps' own scripts against stand-in commands.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
interface Step { name?: string; id?: string; run?: string; env?: Record<string, string>; 'continue-on-error'?: boolean }
const stepsOf = (file: string) => Object.values((load(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as { jobs: Record<string, { steps?: Step[] }> }).jobs).flatMap(j => j.steps ?? []);
const step = (file: string, name: string) => stepsOf(file).find(s => s.name === name)!;
const why = JSON.parse(readFileSync(join(ROOT, 'scripts/ops/hidden-failures.json'), 'utf8')) as Record<string, Record<string, { why: string }>>;

/** Runs a step's script as GitHub does (bash -e) with stand-ins for its commands. */
function runStep(script: string, commands: Record<string, string>, env: Record<string, string> = {}, prepare: (dir: string) => void = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'quiet-'));
  try {
    mkdirSync(join(dir, 'bin'));
    for (const [name, body] of Object.entries(commands)) { writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`); chmodSync(join(dir, 'bin', name), 0o755); }
    prepare(dir);
    writeFileSync(join(dir, 'step.sh'), script.replace(/\$\{\{[^}]*\}\}/g, 'x'));
    const all = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, GITHUB_OUTPUT: join(dir, 'out'), GITHUB_STEP_SUMMARY: join(dir, 'summary'), OUT: join(dir, 'data'), ...env };
    try { return { code: 0, out: execFileSync('bash', ['-e', join(dir, 'step.sh')], { env: all, encoding: 'utf8', stdio: 'pipe' }) }; }
    catch (e) { const x = e as { status: number; stdout: string }; return { code: x.status, out: x.stdout }; }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('a step whose reason names an alarm is on that alarm\'s list', () => {
  const tellers = (file: string) => stepsOf(file).filter(s => s.run?.includes('tell-quiet-failures.ts'));
  it.each(['daily-feed-check.yml', 'refresh-feeds.yml', 'studio-live-refresh.yml'])('%s', file => {
    const [teller, ...more] = tellers(file);
    expect(more).toEqual([]);
    expect(teller['continue-on-error']).toBeUndefined();
    const listed = teller.env!.STEPS.trim().split('\n').map(l => /^\$\{\{ steps\.([\w-]+)\.outcome \}\} (.+)$/.exec(l.trim())!.slice(1));
    for (const [id, name] of listed) expect(step(file, name).id, name).toBe(id);
    const promised = Object.entries(why[file]).filter(([, e]) => e.why.includes(`"${teller.name}" opens an issue`)).map(([name]) => name);
    expect(listed.map(([, name]) => name).sort()).toEqual(promised.sort());
  });
  it('no reason admits that nobody is told', () => {
    expect(Object.values(why).flatMap(Object.values<{ why: string }>).filter(e => /NOT ANNOUNCED/.test(e.why))).toEqual([]);
  });
});

describe('looking for a pending release', () => {
  const script = step('publish-pending-release.yml', 'Find the pending release').run!;
  it('a failed lookup fails the job', () => {
    expect(runStep(script, { gh: 'echo "HTTP 502" >&2; exit 1' }).code).not.toBe(0);
  });
  it('none waiting is normal', () => {
    expect(runStep(script, { gh: 'exit 0' })).toEqual({ code: 0, out: 'No pending release.\n' });
  });
  it('one waiting is read as before', () => {
    const sha = 'a'.repeat(40);
    const { code, out } = runStep(script, { gh: `case "$*" in *artifacts*) echo "11 22";; *runs/22*) echo "${sha} .github/workflows/refresh-feeds.yml main";; *) exit 9;; esac` });
    expect({ code, out }).toEqual({ code: 0, out: `Pending release from refresh run 22 (commit ${sha}).\n` });
  });
});

describe('the History dry run', () => {
  const script = step('history-rebuild.yml', 'Diff every period and route against the published sidecars').run!;
  const agencies = (dir: string) => {
    for (const s of ['aaa', 'bbb', 'ccc']) { mkdirSync(join(dir, 'data', s, 'zips'), { recursive: true }); writeFileSync(join(dir, 'data', s, 'diff.md'), s); }
    for (const s of ['aaa', 'bbb']) writeFileSync(join(dir, 'data', s, 'zips/1.zip'), '');
  };
  const env = { LIST: 'aaa bbb ccc', MULTI: 'true', REPICK: 'true' };
  it('compares every agency and goes red when one could not be, but not for one with nothing to rebuild', () => {
    const bad = runStep(script, { npx: 'echo "diff $4"; [ "$4" != aaa ]' }, env, agencies);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('DIFF FAILED: aaa');
    expect(bad.out).toContain('diff bbb');
    expect(bad.out).toContain('Nothing rebuilt to compare: ccc');
    expect(runStep(script, { npx: 'echo ok' }, env, agencies).code).toBe(0);
  });
  it('a failed rebuild or a refused plan is no longer allowed to pass', () => {
    expect(step('history-rebuild.yml', 'Rebuild every period pinned to its published reference date')['continue-on-error']).toBeUndefined();
    const plan = step('history-notrip-sidecars.yml', 'Upload plan with the add-only check (dry run, read-only)').run!;
    const planned = (dir: string) => mkdirSync(join(dir, 'data/full-rebuild'), { recursive: true });
    expect(runStep(plan, { npx: 'echo "CONFLICT: x"; exit 1' }, { SLUG: 'aaa', TICKET: 'CIV-1' }, planned).code).toBe(1);
    expect(runStep(plan, { npx: 'echo ok' }, { SLUG: 'aaa', TICKET: 'CIV-1' }, planned).code).toBe(0);
  });
});
