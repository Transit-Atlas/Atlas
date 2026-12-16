import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Two byte-identical fixture copies were removed, because tests read the same bytes from the
// kept copy: fixtures/lacmta-105-weekday held the same nine files as fixtures/lacmta-105 (the
// tripSets LA Metro 105 cases now read lacmta-105), and src/utils/__tests__/fixtures/
// rtd-15-weekday-5512.json held the same bytes as civ-5418/rtd-15-weekday.json with no test
// reading it. This guard fails if either copy comes back.
describe('removed fixture duplicate copies stay removed', () => {
  it('the kept LA Metro 105 fixture is present and its weekday copy is gone', () => {
    expect(existsSync(resolve(__dirname, 'fixtures/lacmta-105/stop_times.txt'))).toBe(true);
    expect(existsSync(resolve(__dirname, 'fixtures/lacmta-105-weekday'))).toBe(false);
  });
  it('the kept RTD 15 fixture is present and its 5512 copy is gone', () => {
    expect(existsSync(resolve(__dirname, '../../src/utils/__tests__/fixtures/civ-5418/rtd-15-weekday.json'))).toBe(true);
    expect(existsSync(resolve(__dirname, '../../src/utils/__tests__/fixtures/rtd-15-weekday-5512.json'))).toBe(false);
  });
});
