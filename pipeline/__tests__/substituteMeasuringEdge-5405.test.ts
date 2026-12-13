import { describe, expect, it } from 'vitest';
import { substituteMeasuringEdges } from '../stopDeparturesToward';
import { substituteEdgeText } from '../../shared/stopEdgeWords';

/**
 * CIV-5405 (Ryan, 2026-12-13, picked 1: "Read the end time at a stop those trips do pass"). YRT 85 toward Leslie St via
 * Rutherford GO, weekday evening: its buses only pass its measuring stop in the morning, so the evening read "every 30 min"
 * with no until. Its evening trips pass stop 3068, the last at 7:48 PM; the from / until is read there, words only.
 */
const at = (h: number, m: number) => h * 60 + m;
const MEASURING = 'm1';
// Morning trips at the measuring stop; evening trips only at 3068 (and fewer at 3070 further on).
const deps = new Map<string, number[]>([
  [MEASURING, [at(7, 0), at(7, 30), at(8, 0), at(8, 30)]],
  ['3068', [at(7, 5), at(7, 35), at(19, 0), at(19, 16), at(19, 32), at(19, 48)]],
  ['3070', [at(19, 52)]],
]);
const order = [MEASURING, '3068', '3070'];

describe('a period with no trips at the measuring stop reads its from / until where its trips pass (CIV-5405)', () => {
  it('YRT 85 evening: until 7:48 PM, read at stop 3068', () => {
    const out = substituteMeasuringEdges(deps, MEASURING, order, () => 4);
    expect(out.evening?.stop).toBe('3068');
    expect(out.evening?.until).toBe(at(19, 48));
    expect(substituteEdgeText({ rowSubstituteEdge: out }, 'evening', true)).toMatch(/until 7:48 PM/);
    // The measuring stop has its own morning trips, so the AM peak is never substituted.
    expect(out.amPeak).toBeUndefined();
  });

  it('skips a period where the row counts none of its own trips', () => {
    expect(substituteMeasuringEdges(deps, MEASURING, order, () => 0)).toEqual({});
  });

  it('skips words that would claim more trips than the chosen stop has', () => {
    // Two evening trips an hour apart at the only stop: "every N until" over the span would claim more than the 2 there.
    const thin = new Map<string, number[]>([[MEASURING, [at(7, 0)]], ['s', [at(19, 0), at(19, 2)]]]);
    const out = substituteMeasuringEdges(thin, MEASURING, [MEASURING, 's'], () => 2);
    expect(out.evening === undefined || out.evening.until == null || Math.floor((out.evening.until - at(19, 0)) / out.evening.every) + 1 <= 2).toBe(true);
  });

  it('is words only: nothing for a period the measuring stop has trips in', () => {
    expect(substituteEdgeText({ rowSubstituteEdge: undefined }, 'evening', true)).toBeUndefined();
  });
});
