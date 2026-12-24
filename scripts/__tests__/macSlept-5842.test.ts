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
  // CIV-6713: a closed Mac's brief background wakes reset the kernel's last sleep time, so a run marks its own start.
  it.runIf(process.platform === 'darwin')('counts every stretch of sleep since the mark', () => {
    const run = (...args: string[]) => execFileSync('bash', ['scripts/ops/mac-slept.sh', ...args], { encoding: 'utf8' });
    const mark = Number(run('--mark'));
    expect(mark).toBeGreaterThanOrEqual(0);
    expect(run('0', String(mark))).toBe('');
    if (mark >= 7200) expect(run('0', String(mark - 6605))).toBe('110\n');
  });
  it.runIf(process.platform !== 'darwin')('prints nothing off a Mac, with or without a mark', () => {
    expect(execFileSync('bash', ['scripts/ops/mac-slept.sh', '--mark'], { encoding: 'utf8' })).toBe('');
    expect(execFileSync('bash', ['scripts/ops/mac-slept.sh', '0', ''], { encoding: 'utf8' })).toBe('');
  });
  it('is read by merge-ready from its run start', () => {
    const script = readFileSync('scripts/ops/merge-ready.sh', 'utf8');
    expect(script).toMatch(/mac-slept\.sh" "\$RUN_START" "\$SLEEP_MARK"/);
    expect(script).toMatch(/SLEEP_MARK=\$\(.*mac-slept\.sh" --mark\)/);
    expect(script).toContain('The Mac slept ${slept} min during this run');
  });
});
