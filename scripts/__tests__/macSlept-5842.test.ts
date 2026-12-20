import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-5842: merge-ready (and run-heavy, outside git) say when the Mac slept during a run, so a sleep isn't read as a hang.
describe('mac-slept.sh (CIV-5842)', () => {
  it('prints nothing for a run that starts now (no sleep since)', () => {
    const out = execFileSync('bash', ['scripts/ops/mac-slept.sh', String(Math.floor(Date.now() / 1000) + 60)], { encoding: 'utf8' });
    expect(out).toBe('');
  });
  it('prints only whole minutes, or nothing', () => {
    const out = execFileSync('bash', ['scripts/ops/mac-slept.sh', '0'], { encoding: 'utf8' });
    expect(out).toMatch(/^(\d+\n)?$/);
  });
  it('is read by merge-ready from its run start', () => {
    const script = readFileSync('scripts/ops/merge-ready.sh', 'utf8');
    expect(script).toMatch(/mac-slept\.sh" "\$RUN_START"/);
    expect(script).toContain('The Mac slept ${slept} min during this run');
  });
});
