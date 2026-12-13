/**
 * CIV-4837 (Ryan, 2026-12-09, picked 1): "name one long wait when it's at least 1.5x the usual and at least 10 min longer".
 * One shared test; the 1.5 and the 10 live once, in shared/rules/frequency.ts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isLongWait, oneLongWait } from '../oneLongWait';
import { LONG_WAIT_MIN_EXTRA_MINUTES, ROW_GAP_WORDS_RATIO } from '../rules/frequency';

describe('isLongWait', () => {
  it('TransLink 321 Sat AM: 30 against 11 is long (30 >= 16.5, 19 >= 10)', () => {
    expect(isLongWait(30, 11)).toBe(true);
  });
  it('18 against 10 fails the 10 min bar', () => {
    expect(isLongWait(18, 10)).toBe(false);
  });
  it('a gap under 1.5x fails even when 10 min longer', () => {
    expect(isLongWait(70, 63)).toBe(false);
    expect(isLongWait(66, 63)).toBe(false);
  });
  it('both bars are inclusive', () => {
    expect(isLongWait(30, 20)).toBe(true);
    expect(isLongWait(15, 10)).toBe(false);
    expect(isLongWait(ROW_GAP_WORDS_RATIO * 40, 40)).toBe(true);
    expect(LONG_WAIT_MIN_EXTRA_MINUTES).toBe(10);
  });
});

describe('oneLongWait', () => {
  it('names the gap when exactly one is long', () => {
    expect(oneLongWait([11, 10, 12, 30, 11], 11)).toEqual({ every: 11, gap: 30 });
  });
  it('null when none or two are long', () => {
    expect(oneLongWait([11, 10, 12, 11], 11)).toBeNull();
    expect(oneLongWait([11, 30, 12, 31], 11)).toBeNull();
    expect(oneLongWait([10, 18, 10], 10)).toBeNull();
  });
  it('null without a usual wait', () => {
    expect(oneLongWait([30], 0)).toBeNull();
  });
});

describe('the 1.5 and the 10 are typed once', () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const READERS = ['shared/oneLongWait.ts', 'shared/rowTrips.ts', 'shared/rowHeadwayRules.ts', 'pipeline/periodEdges.ts'];
  for (const f of READERS) {
    it(`${f} has no 1.5 or 10 literal and no ratio copy`, () => {
      const code = strip(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'));
      expect(code).not.toMatch(/(?<![\w.])1\.5(?![\w])/);
      expect(code).not.toMatch(/(?<![\w.])10(?![\w.])/);
      if (f.startsWith('shared/row')) expect(code).not.toMatch(/\*\s*ROW_GAP_WORDS_RATIO/);
    });
  }
});
