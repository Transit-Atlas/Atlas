import { describe, expect, it } from 'vitest';
import { endStopListIsOwn, wholeHeadsignList } from '../rowHeadline.js';

// CIV-6483: a time-limited row counts its whole day from the headsign's end-stop list. The list is the row's own when
// no other feature shares the headsign (every pattern of it is absorbed into this row); CIV-1069 keeps rejecting it
// when a sibling feature has the extra trips, and for any row that is not time-limited (SEPTA 98 weekday's 4-trip
// Norristown variant; CT Transit 274 to City Point's drawn 10 trips of 35).
describe('end-stop list of a time-limited row (CIV-6483)', () => {
  it('counts every absorbed pattern of a lone row (SEPTA 115 to Airport: 23 trips, 3 on the drawn shape)', () => {
    expect(endStopListIsOwn(23, 3, true)).toBe(true);
  });

  it('counts a lone row whose other pattern has no feature (SEPTA 40 to 2nd-Lombard: 76 trips, 62 on the drawn shape)', () => {
    expect(endStopListIsOwn(76, 62, true)).toBe(true);
  });

  it('stays on its own trips when a sibling feature shares the headsign (SEPTA 98: the main pattern is the sibling\'s)', () => {
    expect(endStopListIsOwn(30, 4, false)).toBe(false); // sibling feature: limitedAlone is false
  });

  it('keeps the guard for a row that is not time-limited, even alone under its headsign (CT Transit 16224: 6 own of 29)', () => {
    expect(endStopListIsOwn(35, 6, false)).toBe(false);
  });

  it('still accepts a list no longer than the row\'s own, and an empty list never counts', () => {
    expect(endStopListIsOwn(4, 4, true)).toBe(true);
    expect(endStopListIsOwn(3, undefined, true)).toBe(true);
    expect(endStopListIsOwn(0, 3, true)).toBe(false);
  });
});

describe('whole headsign list of a lone time-limited row (CIV-6483)', () => {
  const branch = Array.from({ length: 20 }, (_, i) => i * 10);
  const headsign = Array.from({ length: 23 }, (_, i) => i * 10);
  it('reads every trip of the headsign at the end stop where the branch pool dropped some (SEPTA 115 to Airport: 20 of 23)', () => {
    expect(wholeHeadsignList(branch, headsign, true)).toHaveLength(23);
  });
  it('keeps the branch list for any other row, and when the headsign list is not longer', () => {
    expect(wholeHeadsignList(branch, headsign, false)).toBe(branch);
    expect(wholeHeadsignList(headsign, branch, true)).toBe(headsign);
    expect(wholeHeadsignList(undefined, undefined, true)).toBeUndefined();
  });
});
