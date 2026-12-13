import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-5482: the population study runs in this public repo only because its Actions are free. Like coverage-grid.yml
// (CIV-3293): artifacts keep 1 day, nothing goes on the run page, read-only, and only a study/ tag starts it.
const wf = readFileSync('.github/workflows/study-civ5482-pop2019.yml', 'utf8');
const code = wf.split('\n').filter(line => !line.trim().startsWith('#')).join('\n');

describe('CIV-5482 population study workflow', () => {
  it('starts only on a study/civ-5482-pop tag', () => {
    expect(code).toMatch(/on:\n  push:\n    tags: \['study\/civ-5482-pop\*'\]\n\n/);
    expect(code).not.toMatch(/branches:|workflow_dispatch|schedule:|pull_request/);
  });
  it('keeps every artifact for 1 day', () => {
    const uploads = code.split('actions/upload-artifact').slice(1);
    expect(uploads.length).toBe(3);
    for (const u of uploads) expect(u.match(/retention-days:\s*(\d+)/)?.[1]).toBe('1');
  });
  it('is read-only: no figures on the run page, no commits, read-only R2 keys only, pipeline in dry run', () => {
    expect(code).toMatch(/permissions:\n  contents: read\n/);
    expect(code).not.toMatch(/GITHUB_STEP_SUMMARY|git (commit|push)|contents: write/);
    expect([...code.matchAll(/secrets\.(R2_[A-Z_]+)/g)].map(m => m[1]).filter(k => /KEY/.test(k) && !/^R2_RO_/.test(k))).toEqual([]);
    expect([...code.matchAll(/process-gtfs\.ts[^\n]*/g)].every(m => m[0].includes('--dry-run'))).toBe(true);
  });
});
