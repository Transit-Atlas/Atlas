/**
 * CIV-5194 (#1605): Kingston 2's AM peak card line "every 30 min from 6:56 AM" named no stop: its rows have no stretches, and the
 * stop its own edge (rowPeriodEdge) is read at wasn't recorded. The pipeline records it (rowPeriodEdgeStop) and the one
 * measuring-stop reader falls back to it.
 */
import { describe, expect, it } from 'vitest';
import { rowReadStop } from '../measuringStop';

describe("a row's read stop (CIV-5194)", () => {
  it("is the main stretch's measuring stop where there is one", () => {
    expect(rowReadStop({ stretchMeta: { main: { refStop: '8071' } }, rowPeriodEdgeStop: '9999' })).toBe('8071');
  });
  it("is the stop the row's own edge is read at, on a row with no stretches", () => {
    expect(rowReadStop({ rowPeriodEdgeStop: '00850' })).toBe('00850');
  });
  it('is null where the row records neither', () => {
    expect(rowReadStop({})).toBeNull();
    expect(rowReadStop(null)).toBeNull();
  });
});
