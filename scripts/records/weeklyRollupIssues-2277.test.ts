import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'rollup-2277-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('weekly roll-up with issues it cannot read (Atlas-Internal #2277)', () => {
  it('fails with "not read" on an empty answer, and saves nothing', () => {
    // A token with no issues access: gh succeeds and lists nothing.
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "[]"\n');
    chmodSync(join(dir, 'gh'), 0o755);
    const out = join(dir, 'weekly.json');
    const result = spawnSync('npx', ['tsx', 'scripts/records/weekly-rollup.ts', '--records', dir, '--out', out, '--week', '2026-W51'],
      { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` } });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('issues not read');
    expect(existsSync(out)).toBe(false);
  }, 60_000);

  it('reads issues with the issues token', () => {
    const workflow = readFileSync(join(ROOT, '.github/workflows/change-record-weekly.yml'), 'utf8');
    expect(workflow).toContain('GH_TOKEN: ${{ secrets.ATLAS_INTERNAL_ISSUES_TOKEN }}');
  });
});
