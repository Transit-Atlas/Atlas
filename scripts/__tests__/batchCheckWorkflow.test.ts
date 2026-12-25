import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-4414: the full suite and the pre-push checks run in Actions on a batch/<sha> tag (CIV-4856: never a branch), and a pass is recorded as a
// "Batch check" commit status that the (git-excluded) pre-push hook reads before main goes up.
const wf = readFileSync('.github/workflows/batch-check.yml', 'utf8');
const code = wf.split('\n').filter(line => !line.trim().startsWith('#')).join('\n');

describe('batch check workflow (CIV-4414)', () => {
  it('runs only on batch/ tags, never a branch (CIV-4856)', () => {
    expect(code).toMatch(/push:\n\s+tags: \['batch\/\*\*'\]/);
    expect(code).not.toMatch(/pull_request|schedule|branches:/);
  });

  it('runs every part of the full suite, split across machines', () => {
    const shards = code.match(/shard: \[([\d, ]+)\]/)?.[1].split(',').map(Number) ?? [];
    expect(shards.length).toBeGreaterThan(1);
    expect(shards).toEqual(shards.map((_, i) => i + 1));
    expect(code).toContain(`npx vitest run --shard=\${{ matrix.shard }}/${shards.length}`);
  });

  // CIV-7390: the list was retyped here, so three checks the merge ran were missing from the pre-push one and nothing said so.
  it('runs every check the merge check runs, and the .vercelignore build (CIV-7390)', () => {
    const lib = readFileSync('scripts/ops/merge-batch-lib.sh', 'utf8');
    const checks = [...lib.matchAll(/^\s*(?:if .*then )?run "\$heavy" (.*?) \|\|/gm)].map(m => m[1]);
    expect(checks.length).toBeGreaterThan(8);
    // Whole commands: "npm run typecheck" is also the start of "npm run typecheck:workers", so a missing one would still be found.
    const runs = code.split('\n').map(line => line.trim().replace(/^(- )?run: /, '').replaceAll(' -s ', ' '));
    for (const check of checks) expect(runs).toContain(check.replace(' -s ', ' '));
  });

  it('installs before the build check, whose map check needs the packages in the checkout (CIV-7197)', () => {
    const job = code.slice(code.indexOf('  vercel-build:\n'), code.indexOf('  record:\n'));
    expect(job).toContain('- run: npm ci');
    expect(job.indexOf('- run: npm ci')).toBeLessThan(job.indexOf('npm run check:vercel'));
  });

  it('records success only when every job passed, under the context the hook reads', () => {
    expect(code).toMatch(/needs: \[tests, checks, vercel-build\]/);
    expect(code).toMatch(/needs\.tests\.result == 'success' && needs\.checks\.result == 'success' && needs\['vercel-build'\]\.result == 'success'/);
    expect(code).toContain('-f context="Batch check"');
  });

  it('writes nothing but the status and the batch/ tag removal', () => {
    expect(code).toContain('uses: ./.github/actions/delete-tag-if-unchanged');
    expect(code).not.toContain('git/refs/heads/');
    expect(code).not.toMatch(/git (commit|push)/);
    expect(code.match(/contents: write/g)).toHaveLength(1);
  });
});
