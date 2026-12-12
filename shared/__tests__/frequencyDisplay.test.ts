import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { frequencyShown, frequencyText, frequencyWithLowText } from '../frequencyDisplay';
import { headwayAboutRange, headwayEvery, headwayEveryList, headwayEveryRange } from '../headwayText';
import { joinList } from '../overflowText';
import { PUBLIC_TIER_MAXES, STEADY_STREAM_MAX_MINUTES } from '../rules/frequency';
import { expectOnlyShrinks, stripComments } from './onlyShrinks';

// CIV-3746 / CIV-3749: one source for "one number or a range".
describe('frequencyShown / frequencyText', () => {
  it('shows a range only where headwayRangeShown allows it', () => {
    expect(frequencyText(10, 20)).toBe(headwayEveryRange(10, 20));
    expect(frequencyText(10, 12)).toBe(headwayEvery(10)); // under 5 min apart
    expect(frequencyText(7, 30)).toBe(headwayEvery(7)); // over the ratio cap (TTC 102 PM)
    expect(frequencyText(4, 12)).toBe(headwayEvery(4)); // low end under 5
    expect(frequencyText(10, null)).toBe(headwayEvery(10));
    expect(frequencyText(10, 8)).toBe(headwayEvery(10)); // a faster "slow end" is no range
  });

  it('words it as the surface asks', () => {
    expect(frequencyText(15, 28, 'about')).toBe(headwayAboutRange(15, 28));
    expect(frequencyText(15, 28, 'everyCompact')).toBe(headwayEveryRange(15, 28, true));
    expect(frequencyText(15, null, 'everyCompact')).toBe(headwayEveryRange(15, 15, true));
  });

  it('reads a number with a faster low end: the range when shown, else the number itself (CIV-3752: History, stop rows)', () => {
    expect(frequencyWithLowText(52, 15)).toBe(headwayEveryRange(15, 52));
    expect(frequencyWithLowText(12, 4)).toBe(headwayEvery(12)); // low end under 5: the number, not the low end
    expect(frequencyWithLowText(30, 7)).toBe(headwayEvery(30)); // over the ratio cap
    expect(frequencyWithLowText(20, null)).toBe(headwayEvery(20));
    expect(frequencyWithLowText(28, 15, 'about')).toBe(headwayAboutRange(15, 28));
  });

  it('lets a list lift the ratio cap, and a settled rule show any slower end', () => {
    expect(frequencyShown(7, 30, { maxRatio: Infinity })).toEqual({ value: 7, top: 30 });
    expect(frequencyShown(60, 62, { settledRule: 'CIV-2232 rule D' })).toEqual({ value: 60, top: 62 });
    expect(frequencyShown(null, 30)).toBeNull();
  });
});

// The guard: screens that still decide or word a range themselves, or write "every ${n}" by hand. Each file's count can
// only shrink as P9-b..e (CIV-3746) move them onto frequencyText; a new screen that does it itself fails here.
const OWNERS = ['shared/headwayText.ts', 'shared/frequencyDisplay.ts', 'src/utils/headwayText.ts'];
// Docs that show a worked example of the range wording itself, with fixed numbers, not a route's figure (CIV-3862). A
// second call in one of these files still counts.
const WORKED_EXAMPLES: Record<string, number> = {
  'src/apps/FrequentServiceStory.tsx': 1, // "When it gives a range, such as every 15–20 min, we used the slower number"
  'src/pages/AboutDocsPage.tsx': 1, // the "Every N min" glossary entry: "A range such as every 8–25 min means ..."
};
const RANGE_CALL = /\b(headwayEveryRange|headwayAboutRange|headwayRangeShown)\s*\(/g;
const HAND_WRITTEN = /`[^`]*\bevery \$\{/g;

describe('frequency text goes through frequencyDisplay.ts (CIV-3746)', () => {
  const files = execSync('git ls-files src shared mcp local-api workers api', { encoding: 'utf8' })
    .split('\n').filter(f => /\.(ts|tsx|mts)$/.test(f) && !/__tests__\/|\.test\.|\.spec\.|\.d\.ts$/.test(f));

  it('reads real source files', () => {
    expect(files.length).toBeGreaterThan(300);
    for (const f of OWNERS) expect(files).toContain(f);
  });

  it('range decisions, range wordings and hand-written "every ${…}" outside it only shrink', () => {
    const found: Record<string, number> = {};
    for (const f of files) {
      if (OWNERS.includes(f)) continue;
      const text = stripComments(readFileSync(f, 'utf8'));
      const n = (text.match(RANGE_CALL)?.length ?? 0) + (text.match(HAND_WRITTEN)?.length ?? 0);
      const counted = n - (WORKED_EXAMPLES[f] ?? 0);
      if (counted > 0) found[f] = counted;
    }
    expectOnlyShrinks('frequencyDisplay', found, { about: 'CIV-3746: per file, calls to headwayEveryRange, headwayAboutRange or headwayRangeShown, and hand-written `every ${…}` templates, outside shared/frequencyDisplay.ts and shared/headwayText.ts. Screens get one number or a range from frequencyText; P9-b..e move each site and lower its count.' });
  });

  it('names a grade list through headwayEveryList, the same words as before (CIV-3862)', () => {
    expect(headwayEveryList(PUBLIC_TIER_MAXES)).toBe(`every ${joinList(PUBLIC_TIER_MAXES.map(String), { conjunction: 'or' })}`);
    expect(headwayEveryList(PUBLIC_TIER_MAXES, 'comma')).toBe(`every ${PUBLIC_TIER_MAXES.join(', ')}`);
    expect(headwayEveryList([STEADY_STREAM_MAX_MINUTES])).toBe(`every ${STEADY_STREAM_MAX_MINUTES}`);
  });

  it('catches the slip it was written for', () => {
    expect('const t = `every ${n} min`;'.match(HAND_WRITTEN)).not.toBeNull();
    expect('headwayRangeShown(low, high)'.match(RANGE_CALL)).not.toBeNull();
  });
});
