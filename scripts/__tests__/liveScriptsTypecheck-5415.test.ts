/**
 * CIV-5415: the Live scripts (scripts/live) are type-checked in the merge checks, so a missing import like CIV-5237's (a function
 * used but never imported, which only failed when the script ran) fails the check instead. They are in the pipeline
 * typecheck's tsconfig, which `npm run typecheck` runs (scripts/ops/typecheck-pipeline.mjs) in every merge check.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('Live scripts are type-checked (CIV-5415)', () => {
  it('tsconfig.pipeline.json includes scripts/live and excludes none of it', () => {
    const config = JSON.parse(read('tsconfig.pipeline.json')) as { include: string[]; exclude?: string[] };
    expect(config.include).toContain('scripts/live');
    expect((config.exclude ?? []).filter(p => p.startsWith('scripts/live'))).toEqual([]);
  });

  it('npm run typecheck runs the pipeline typecheck, with no file skipped', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.typecheck).toContain('node scripts/ops/typecheck-pipeline.mjs');
    expect(read('scripts/ops/typecheck-pipeline.mjs')).toMatch(/const SKIPPED_FILES = \[\];/);
  });
});
