/** The daily feed check's refresh must publish: a dispatched refresh-feeds run defaults to no-write (CIV-4139). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('daily feed check dispatches a write refresh', () => {
  it('passes mode=write to every refresh-feeds dispatch', () => {
    const yml = readFileSync('.github/workflows/daily-feed-check.yml', 'utf8');
    const dispatches = yml.split('\n').filter(l => /gh workflow run refresh-feeds\.yml/.test(l));
    expect(dispatches.length).toBeGreaterThan(0);
    for (const l of dispatches) expect(l).toMatch(/-f mode=write\b/);
  });
  it('refresh-feeds still defaults a dispatch to no-write, which is why the flag is needed', () => {
    const yml = readFileSync('.github/workflows/refresh-feeds.yml', 'utf8');
    expect(yml).toMatch(/default: no-write/);
  });
});
