import { describe, expect, it } from 'vitest';
import { endStopListIsOwn } from '../rowHeadline.js';

// CIV-6483: a time-limited row counts its whole day from the headsign's end-stop list. The list is the row's own when
// no other feature shares the headsign (every pattern of it is absorbed into this row); CIV-1069 keeps rejecting it
// when a sibling feature has the extra trips (SEPTA 98 weekday's 4-trip Norristown variant).
describe('end-stop list of a time-limited row (CIV-6483)', () => {
  it('counts every absorbed pattern of a lone row (SEPTA 115 to Airport: 23 trips, 3 on the drawn shape)', () => {
    expect(endStopListIsOwn(23, 3, false)).toBe(true);
  });

  it('counts a lone row whose other pattern has no feature (SEPTA 40 to 2nd-Lombard: 76 trips, 62 on the drawn shape)', () => {
    expect(endStopListIsOwn(76, 62, false)).toBe(true);
  });

  it('stays on its own trips when a sibling feature shares the headsign (SEPTA 98: the main pattern is the sibling\'s)', () => {
    expect(endStopListIsOwn(30, 4, true)).toBe(false);
  });

  it('still accepts a list no longer than the row\'s own, and an empty list never counts', () => {
    expect(endStopListIsOwn(4, 4, true)).toBe(true);
    expect(endStopListIsOwn(3, undefined, true)).toBe(true);
    expect(endStopListIsOwn(0, 3, false)).toBe(false);
  });
});
