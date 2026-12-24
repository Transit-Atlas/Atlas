import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// CIV-6658: the pipeline typecheck passes only when tsc finished. A stand-in npx plays tsc.
const SCRIPT = resolve('scripts/ops/typecheck-pipeline.mjs');
const dirs: string[] = [];
const run = (npx: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'typecheck-pipeline-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'npx'), `#!/bin/sh\n${npx}\n`);
  chmodSync(join(dir, 'npx'), 0o755);
  return spawnSync(process.execPath, [SCRIPT], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: 'utf8' });
};
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('typecheck-pipeline (CIV-6658)', () => {
  it('passes when tsc exits 0', () => {
    const r = run('exit 0');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('pipeline typecheck passed');
  });
  it('fails on a type error', () => {
    const r = run('echo "pipeline/a.ts(1,1): error TS2322: no"; exit 2');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('1 pipeline type error(s).');
  });
  it('fails when tsc is killed', () => {
    const r = run('kill -9 $$');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('SIGKILL');
    expect(r.stdout).not.toContain('passed');
  });
  it('fails, with the output, when npx fails without a type error', () => {
    const r = run('echo "npm error could not determine executable" >&2; exit 134');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('could not determine executable');
    expect(r.stderr).toContain('exited 134');
  });
});
