/**
 * CIV-5194 (#1605): Kingston 2's AM peak card line "every 30 min from 6:56 AM" named no stop: its rows have no stretches, and the
 * stop its own edge (rowPeriodEdge) is read at wasn't recorded. The pipeline records it (rowPeriodEdgeStop) and the one
 * measuring-stop reader falls back to it.
 */
import { describe, expect, it } from 'vitest';
import { directionReadStop, rowOwnStop } from '../measuringStop';

describe("a direction's read stop (CIV-5194)", () => {
  it("is the main stretch's measuring stop where there is one", () => {
    expect(directionReadStop({ stretchMeta: { main: { refStop: '8071' } }, rowPeriodEdgeStop: '9999' })).toBe('8071');
  });
  it("is the stop the row's own edge is read at, on a row with no stretches", () => {
    expect(directionReadStop({ rowPeriodEdgeStop: '00850' })).toBe('00850');
  });
  it('is null where the row records neither', () => {
    expect(directionReadStop({})).toBeNull();
    expect(directionReadStop(null)).toBeNull();
  });
});

// CIV-6986: a branch row is read at its branch's stop, which directionReadStop doesn't give.
describe("a row's own stop (CIV-6986)", () => {
  const stretchMeta = { main: { refStop: 'main' }, tails: [{ refStop: 'first branch' }, { refStop: 'second branch' }] };
  it("is its own stretch's measuring stop", () => {
    expect(rowOwnStop({ stretchMeta, stretchRole: 'main' })).toBe('main');
    expect(rowOwnStop({ stretchMeta, stretchRole: 'tail', stretchIndex: 1 })).toBe('second branch');
    expect(directionReadStop({ stretchMeta })).toBe('main');
  });
  it("is null where the data doesn't give it, never the direction's stop", () => {
    expect(rowOwnStop({ stretchMeta, stretchRole: 'variant' } as Parameters<typeof rowOwnStop>[0])).toBeNull();
    expect(rowOwnStop({ stretchMeta, stretchRole: 'tail', stretchIndex: 2 })).toBeNull();
    expect(rowOwnStop({ stretchRole: 'main' })).toBeNull();
    expect(rowOwnStop(null)).toBeNull();
  });
});
