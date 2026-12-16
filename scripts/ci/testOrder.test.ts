import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evenPart, slowFirst, SLOW_TEST_SECONDS } from './testOrder';

const slow = Object.keys(SLOW_TEST_SECONDS);
const files = [...Array.from({ length: 500 }, (_, i) => `src/__tests__/quick${i}.test.ts`), ...slow];
const same = (path: string) => path;
const seconds = (paths: string[]) => paths.reduce((n, p) => n + (SLOW_TEST_SECONDS[p] ?? 0.4), 0);

describe('test order and parts (CIV-6187)', () => {
  it.each([1, 2, 3, 4, 8])('%i parts run every file exactly once, however the files are listed', count => {
    const parts = Array.from({ length: count }, (_, i) => evenPart(files, same, i + 1, count));
    expect(parts.flat().sort()).toEqual([...files].sort());
    expect(evenPart([...files].reverse(), same, 1, count)).toEqual(parts[0]);
  });

  it('four parts get even work: none above the average by more than the slowest file forces', () => {
    const work = Array.from({ length: 4 }, (_, i) => seconds(evenPart(files, same, i + 1, 4)));
    const average = seconds(files) / 4;
    expect(Math.max(...work)).toBeLessThanOrEqual(Math.max(average, Math.max(...Object.values(SLOW_TEST_SECONDS))) + 1);
  });

  it('the slowest file starts first, and the other files keep their order', () => {
    expect(slowFirst(['b.test.ts', slow[3], 'a.test.ts', slow[0]], same)).toEqual([slow[0], slow[3], 'b.test.ts', 'a.test.ts']);
    expect(slow[0]).toContain('cardRowSweep-1069');
  });

  it('every listed file is in the repo, so a renamed one is listed under its new name', () => {
    expect(slow.filter(path => !existsSync(path))).toEqual([]);
  });
});
