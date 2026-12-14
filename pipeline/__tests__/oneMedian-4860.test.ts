import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { median, medianOfSorted } from '../../shared/segmentStats';
// In pipeline/__tests__, not shared/: it reads pipeline code, which the Vercel build leaves out (.vercelignore), and its tsc covers shared/.
import { medianHeadway } from '../../shared/routeCardTrunk';
import { hasGenuineBranchPattern, headsignOverlapMinHeadway, MIN_OVERLAP_STOPS_FOR_MEDIAN } from '../headway/terminal';

// CIV-4860: one median. The two copies it replaced, kept here verbatim to prove the shared one gives the same answers.
const oldGaps = (s: number[]) => { const mid = Math.floor(s.length / 2); return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid]; };
const oldHeadway = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

describe('one median (CIV-4860)', () => {
  let seed = 4860;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lists = [[], [7], [5, 9], [9, 5], [10, 11], [3, 3, 3], [1.5, 2.25, 8], [12, 7, 30, 15]];
  for (let i = 0; i < 500; i++) lists.push(Array.from({ length: 1 + Math.floor(rand() * 12) }, () => Math.round(rand() * 1200) / (rand() < 0.3 ? 4 : 1)));

  it('matches both old copies on every list', () => {
    for (const xs of lists) {
      const sorted = [...xs].sort((a, b) => a - b);
      if (xs.length) expect(medianOfSorted(sorted)).toBe(oldGaps(sorted));
      expect(medianHeadway(xs)).toBe(oldHeadway(xs));
      expect(median(xs)).toBe(xs.length ? oldGaps(sorted) : null);
      // CIV-4861: headsignOverlapMinHeadway's median (every value under the baseline) rounds like medianHeadway.
      if (xs.length >= MIN_OVERLAP_STOPS_FOR_MEDIAN) expect(headsignOverlapMinHeadway(xs, Math.max(...xs) * 2 + 1)).toBe(oldHeadway(xs));
      // CIV-4861: hasGenuineBranchPattern's median, at thresholds on both sides of the ratio.
      for (const t of [1, 1.5, 2, 3]) {
        const terminal = 1 + Math.floor(rand() * 60);
        expect(hasGenuineBranchPattern(terminal, xs, t)).toBe(xs.length === 0 || oldGaps(sorted) / terminal >= t);
      }
    }
  });

  it('no file defines its own median of sorted gaps again', () => {
    for (const f of ['pipeline/headway/gaps.ts', 'pipeline/headway/windows.ts', 'pipeline/headway/terminal.ts', 'shared/routeCardTrunk.ts', 'shared/effectiveHeadway.ts', 'shared/routeListDisplay.ts']) {
      const src = readFileSync(join(__dirname, '../..', f), 'utf8');
      expect(src).not.toMatch(/Math\.floor\(\w+\.length \/ 2\)/);
      // CIV-4879: nor a lower (or upper) middle value picked by hand.
      expect(src).not.toMatch(/Math\.floor\(\(\w+\.length - 1\) \/ 2\)/);
    }
  });
});
