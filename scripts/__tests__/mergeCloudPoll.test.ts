/**
 * 2026-12-14 (GitHub API limit hit, 0/5000 until 05:05 UTC): about 20 cloud merge checks each polled every 30 s and used up
 * the hourly limit for every chat. The poll now slows to 120 s after the first 2 minutes, and a rate-limit answer waits for
 * the reset without counting toward the wait cap.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const LIB = join(process.cwd(), 'scripts/ops/merge-batch-lib.sh');
const call = (fn: string, env: Record<string, string> = {}) =>
  execFileSync('bash', ['-c', `source "${LIB}" >/dev/null 2>&1; ${fn}`], { encoding: 'utf8', env: { ...process.env, MERGE_CLOUD_POLL_SEC: '', ...env } }).trim();

describe('cloud merge check polling (GitHub API limit)', () => {
  it('polls every 30 s for the first 2 minutes, then every 120 s', () => {
    expect(call('cloud_poll_sec 0')).toBe('30');
    expect(call('cloud_poll_sec 119')).toBe('30');
    expect(call('cloud_poll_sec 120')).toBe('120');
    expect(call('cloud_poll_sec 3000')).toBe('120');
  });
  it('a fixed MERGE_CLOUD_POLL_SEC still wins', () => {
    expect(call('cloud_poll_sec 3000', { MERGE_CLOUD_POLL_SEC: '45' })).toBe('45');
  });
  it('knows a rate-limit refusal from any other error', () => {
    expect(call('cloud_rate_limited "HTTP 403: API rate limit exceeded for user ID 1" && echo yes || echo no')).toBe('yes');
    expect(call('cloud_rate_limited "You have exceeded a secondary rate limit" && echo yes || echo no')).toBe('yes');
    expect(call('cloud_rate_limited "HTTP 404: Not Found" && echo yes || echo no')).toBe('no');
    expect(call('cloud_rate_limited "" && echo yes || echo no')).toBe('no');
  });
  it('the wait loop waits out a rate limit without counting it, and no longer hides gh errors', () => {
    const src = readFileSync(LIB, 'utf8');
    expect(src).toMatch(/if \[ -z "\$line" \] && cloud_rate_limited "\$err"; then cloud_rate_limit_wait; continue; fi/);
    expect(src).toMatch(/poll="\$\(cloud_poll_sec "\$waited"\)"/);
    expect(src).not.toMatch(/sleep "\$\{MERGE_CLOUD_POLL_SEC:-30\}"/);
  });
});
