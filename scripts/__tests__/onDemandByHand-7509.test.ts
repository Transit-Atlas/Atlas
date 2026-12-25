import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BETA_R2_BUCKET, DEFAULT_BETA_R2_PUBLIC_URL } from '../../shared/rules/paths';

/** CIV-7509: the hand-started publish of the on-demand zones' beta release. Reads the workflow; listed in scripts/ops/guard-tests.txt. */
const ROOT = join(import.meta.dirname, '../..');
type Step = { name?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, string> };
type Job = { needs?: string; if?: string; concurrency?: { group: string; 'cancel-in-progress': boolean }; steps: Step[] };
type Workflow = { on: Record<string, { inputs: Record<string, { type: string; default: unknown }> }>; concurrency?: { group: string }; jobs: Record<string, Job> };
const read = <T>(path: string) => load(readFileSync(join(ROOT, path), 'utf8')) as T;
const wf = read<Workflow>('.github/workflows/on-demand-publish.yml');
const daily = read<Workflow>('.github/workflows/vercel-daily-deploy.yml');
const SCRIPT = join(ROOT, '.github/scripts/publish-on-demand-beta.sh');
const ACTION = './.github/actions/data-release-queue-free';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'by-hand-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const bash = (args: string[], env: Record<string, string>) =>
  spawnSync('bash', args, { cwd: dir, encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, ...env } });
const standIn = (name: string, body: string) => { writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`); chmodSync(join(dir, name), 0o755); };

describe('on-demand-publish.yml', () => {
  it('starts by hand only, as a dry run with nothing let through', () => {
    expect(Object.keys(wf.on)).toEqual(['workflow_dispatch']);
    const { write, allow } = wf.on.workflow_dispatch.inputs;
    expect([write.type, write.default, allow.type, allow.default]).toEqual(['boolean', false, 'string', '']);
  });

  it("publishes inside the daily deploy's queue, and checks that queue from outside it first", () => {
    expect(wf.jobs.publish.concurrency).toEqual({ group: daily.concurrency!.group, 'cancel-in-progress': false });
    expect(wf.jobs.publish.needs).toBe('queue');
    expect(wf.jobs.publish.if).toBeUndefined();
    expect(wf.concurrency).toBeUndefined();
    expect(wf.jobs.queue.concurrency).toBeUndefined();
    expect(wf.jobs.queue.steps.find(s => s.uses === ACTION)!.with!.group).toBe(daily.concurrency!.group);
  });

  it.each([
    ['refs/heads/main', '', 0],
    ['refs/heads/main', 'edmonton:zone-drop', 0],
    ['refs/heads/main', 'chandler-flex:zone-drop', 0],
    ['refs/heads/fix/x', '', 1],
    ['refs/tags/main', '', 1],
    ['refs/heads/main', 'edmonton:invalid', 1],
    ['refs/heads/main', 'edmonton', 1],
    ['refs/heads/main', ':zone-drop', 1],
    ['refs/heads/main', '--write:zone-drop', 1],
    ['refs/heads/main', 'edmonton:zone-drop --audience public', 1],
    ['refs/heads/main', 'edmonton:zone-drop\nyork:zone-drop', 1],
  ])('from %s with allow "%s" the input check exits %i', (ref, allow, code) => {
    const check = wf.jobs.queue.steps[0].run!;
    expect(bash(['-e', '-o', 'pipefail', '-c', check], { GITHUB_REF: ref, ALLOW: allow }).status).toBe(code);
  });

  it.each([
    ['false', '', ['--stop-if-held']],
    ['true', '', ['--stop-if-held', '--write']],
    ['true', 'edmonton:zone-drop', ['--stop-if-held', '--allow', 'edmonton:zone-drop', '--write']],
  ])('write=%s allow="%s" runs the script with %j', (write, allow, args) => {
    const step = wf.jobs.publish.steps.at(-1)!;
    expect(step.run).toContain('bash .github/scripts/publish-on-demand-beta.sh');
    const run = step.run!.replace('bash .github/scripts/publish-on-demand-beta.sh', "printf '%s\\n'");
    expect(bash(['-e', '-o', 'pipefail', '-c', run], { WRITE: write, ALLOW: allow }).stdout.trim().split('\n')).toEqual(args);
  });
});

describe('publish-on-demand-beta.sh', () => {
  it("has the daily deploy step's own commands: the same bucket lookup, env file and publish", () => {
    const step = daily.jobs.deploy.steps.find(s => s.name === "Publish the on-demand zones' beta release")!;
    const parts = (text: string) => ({
      lookup: /npx tsx -e ".*"/.exec(text)?.[0],
      umask: /^\s*umask \d+$/m.exec(text)?.[0].trim(),
      env: [...text.matchAll(/^\s*echo "(R2_\w+=.*)"$/gm)].map(m => m[1]),
      file: /^\s*\} > (\S+)$/m.exec(text)?.[1],
      publish: /npm run -s publish-on-demand --/.exec(text)?.[0],
    });
    const mine = parts(readFileSync(SCRIPT, 'utf8'));
    expect(mine).toEqual(parts(step.run!));
    expect(mine.env).toHaveLength(5);
    expect(Object.values(mine).every(Boolean)).toBe(true);
  });

  const KEYS = { R2_ACCOUNT_ID: 'acct-x', R2_ACCESS_KEY_ID: 'key-x', R2_SECRET_ACCESS_KEY: 'secret-x' };
  const run = (npm: string, ...args: string[]) => {
    standIn('npx', `echo "${BETA_R2_BUCKET} ${DEFAULT_BETA_R2_PUBLIC_URL}"`);
    standIn('npm', `cp .env.staging seen; echo "$@" > args; ${npm}`);
    return bash([SCRIPT, ...args], KEYS);
  };

  it.each([['works', 'exit 0', 0], ['fails', 'exit 1', 1]])('names the beta bucket, prints no key and removes the file when the publish %s', (_, npm, code) => {
    const r = run(npm, '--write');
    expect(r.status).toBe(code);
    expect(readFileSync(join(dir, 'seen'), 'utf8')).toContain(`R2_BUCKET_NAME=${BETA_R2_BUCKET}\nR2_PUBLIC_URL=${DEFAULT_BETA_R2_PUBLIC_URL}\n`);
    expect(readFileSync(join(dir, 'args'), 'utf8').trim()).toBe('run -s publish-on-demand -- --write');
    expect(existsSync(join(dir, '.env.staging'))).toBe(false);
    expect(r.stdout + r.stderr).not.toMatch(/acct-x|key-x|secret-x/);
  });

  it('stops when it cannot read the bucket', () => {
    standIn('npx', 'exit 1');
    standIn('npm', 'touch ran');
    expect(bash([SCRIPT, '--write'], KEYS).status).toBe(1);
    expect(existsSync(join(dir, 'ran'))).toBe(false);
  });
});
