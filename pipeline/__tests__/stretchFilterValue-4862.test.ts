import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { periodFilterValue } from '../../shared/periodEligibility.js';
import { filterValueWithCap, stretchFilterValue } from '../stretchPeriods.js';
import type { StretchPeriod } from '../stretchPeriods.js';

// CIV-4862: a card row's edge reads the filter's value through stretchFilterValue, with its own exact coverage as capWait.
describe('row edge filter value goes through the stretch formula (CIV-4862)', () => {
  const values = [null, 5, 10, 15, 20, 30, 31, 45, 60, 90];
  it('gives what the inline periodFilterValue call gave, for every headway, coverage and steadiness', () => {
    for (const headway of values) for (const coverage of values) for (const sustained of [true, false]) {
      expect(filterValueWithCap({ headway, coverage, sustained }, coverage)).toBe(periodFilterValue({ headway, coverage, sustained }) ?? null);
    }
  });
  it('keeps the stretch default: capWait reads coverageClock when given', () => {
    expect(stretchFilterValue({ headway: 10, coverage: 31, coverageClock: 30, sustained: true } as StretchPeriod)).toBe(periodFilterValue({ headway: 10, coverage: 31, sustained: true, capWait: 30 }));
    expect(stretchFilterValue({ headway: 10, coverage: 40, sustained: false, uneven: true, value: 40 } as StretchPeriod)).toBe(40);
  });
  it('takes one argument, so .map(stretchFilterValue) never reads an index as capWait', () => {
    expect(stretchFilterValue.length).toBe(1);
    const p = { headway: 10, coverage: 25, sustained: true } as StretchPeriod;
    expect([p, p].map(stretchFilterValue)).toEqual([10, 10]);
  });
  it('rowPeriodValues has no copy of the formula of its own', () => {
    const src = readFileSync(new URL('../rowPeriodValues.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/periodFilterValue\(/);
    expect(src).toMatch(/filterValueWithCap\(/);
  });
});
