// CIV-4276: the copied-code check covers pipeline/ and scripts/, and its baseline may only shrink. Each case runs the
// real script against a small throwaway repo (the script finds its root from its own folder).
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, '..', 'audit', 'check-duplicates.mjs');

// Twelve distinct code lines: over the 10-line window, so a second copy anywhere is a copied pair.
const BLOCK = Array.from({ length: 12 }, (_, i) => `  const v${i} = input.field${i} ?? fallback.other${i}(seed);`).join('\n');
const source = (name: string) => `export function ${name}(input: any, fallback: any, seed: any) {\n${BLOCK}\n  return seed;\n}\n`;

let root = '';
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); root = ''; });

function repo(files: Record<string, string>, baseline: object = {}) {
  root = mkdtempSync(join(tmpdir(), 'dup-check-'));
  for (const d of ['src', 'shared', 'pipeline', 'scripts/audit']) mkdirSync(join(root, d), { recursive: true });
  copyFileSync(SCRIPT, join(root, 'scripts/audit/check-duplicates.mjs'));
  writeFileSync(join(root, 'scripts/duplicates-baseline.json'), JSON.stringify({ pairs: {}, functions: {}, gapRule: {}, ...baseline }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

function run(...args: string[]) {
  try {
    return { code: 0, out: execFileSync('node', [join(root, 'scripts/audit/check-duplicates.mjs'), ...args], { encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e: any) {
    return { code: e.status as number, out: `${e.stdout}${e.stderr}` };
  }
}

describe('check-duplicates (CIV-4276)', () => {
  it('passes with one copy of the code', () => {
    repo({ 'pipeline/a.ts': source('readA') });
    expect(run().code).toBe(0);
  });

  it('fails on a copy planted in scripts/ from pipeline/', () => {
    repo({ 'pipeline/a.ts': source('readA'), 'scripts/audit/b.ts': source('readB') });
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain('Copied code (1)');
    expect(r.out).toContain('pipeline/a.ts');
    expect(r.out).toContain('scripts/audit/b.ts');
  });

  it('fails on a copy between two pipeline/ files', () => {
    repo({ 'pipeline/a.ts': source('readA'), 'pipeline/refresh/b.ts': source('readB') });
    expect(run().code).toBe(1);
  });

  it('skips test folders and fixtures', () => {
    repo({ 'pipeline/a.ts': source('readA'), 'pipeline/__tests__/b.ts': source('readB'), 'scripts/__fixtures__/c.ts': source('readC') });
    expect(run().code).toBe(0);
  });

  it('a listed pair passes; once it is gone it still passes and --shrink drops it (one-way, CIV-5077)', () => {
    repo({ 'pipeline/a.ts': source('readA'), 'scripts/audit/b.ts': source('readB') });
    run('--seed-pipeline-scripts');
    expect(run().code).toBe(0);
    rmSync(join(root, 'scripts/audit/b.ts'));
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain('shrank or are gone');
    run('--shrink');
    expect(run().out).not.toContain('shrank or are gone');
    // The room it left is not refilled: the same copy planted again is new and fails.
    writeFileSync(join(root, 'scripts/audit/b.ts'), source('readB'));
    expect(run().code).toBe(1);
  });

  it('the seed never lists a src/ or shared/ copy', () => {
    repo({ 'src/a.ts': source('readA'), 'shared/b.ts': source('readB') });
    run('--seed-pipeline-scripts');
    expect(run().code).toBe(1);
  });
});
