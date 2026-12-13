/** CIV-5321: reading "Fixes" refs out of commit messages, and the commit-msg hook's warning on a bare #N. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fixRefs } from '../ops/internalFixRefs';

describe('fixRefs (CIV-5321)', () => {
  it('reads the full Atlas-Internal form and the bare form apart', () => {
    expect(fixRefs('CIV-1: x\n\nFixes Transit-Atlas/Atlas-Internal#1525')).toEqual({ full: [1525], bare: [] });
    expect(fixRefs('Merge fix/1660 (CIV-5302: ... (Fixes #1660, #1619))')).toEqual({ full: [], bare: [1619, 1660] });
    expect(fixRefs('closes #3 and Transit-Atlas/Atlas-Internal#4; Resolved: #5')).toEqual({ full: [4], bare: [3, 5] });
  });
  it('ignores refs with no closing keyword, and words that only contain one', () => {
    expect(fixRefs('refs #2344; see #12; prefixes #9; the fix for #7 is later')).toEqual({ full: [], bare: [] });
  });
});

const HOOK = resolve(import.meta.dirname, '../../.githooks/commit-msg');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
function runHook(message: string) {
  const dir = mkdtempSync(join(tmpdir(), 'fixrefs-hook-'));
  dirs.push(dir);
  spawnSync('git', ['init', '-q'], { cwd: dir });
  writeFileSync(join(dir, 'MSG'), message);
  return spawnSync('sh', [HOOK, join(dir, 'MSG')], { cwd: dir, encoding: 'utf8' });
}

describe('commit-msg: bare Fixes #N warning (CIV-5321)', () => {
  it('warns on a bare ref but lets the commit through', () => {
    const r = runHook('CIV-1: x\n\nFixes #12\n');
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('Transit-Atlas/Atlas-Internal#N');
  });
  it('says nothing for the full form', () => {
    const r = runHook('CIV-1: x\n\nFixes Transit-Atlas/Atlas-Internal#12\n');
    expect(r.status).toBe(0);
    expect(r.stderr).not.toContain('CIV-5321');
  });
});
