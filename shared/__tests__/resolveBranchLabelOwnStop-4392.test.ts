import { describe, expect, it } from 'vitest';
import { resolveBranchLabel } from '../format';
import { LOOPS_BACK_HERE_ROW_LABEL } from '../noticeCopy';

// CIV-4392 (#2233): the stop card at Rubey Park listed RFTA BG as going "to Rubey Park". The card now reads the same
// rule as Atlas Studio (branchNamesStop): a headsign naming the stop being read is a loop back here.
describe('resolveBranchLabel at the stop its headsign names (CIV-4392)', () => {
  const base = { headsign: 'Rubey Park', shortName: 'BG', longName: 'Burlingame' };

  it('does not name the stop being read as a destination', () => {
    expect(resolveBranchLabel({ ...base, stopName: 'Rubey Park' })).toBe(LOOPS_BACK_HERE_ROW_LABEL);
    expect(resolveBranchLabel({ ...base, headsign: 'RUBEY PARK', stopName: 'Rubey Park' })).toBe(LOOPS_BACK_HERE_ROW_LABEL);
  });

  it('uses the direction word where the card shows one', () => {
    const label = resolveBranchLabel({ ...base, stopName: 'Rubey Park', directionId: 0, multipleDirections: true });
    expect(label).not.toMatch(/rubey/i);
    expect(label).not.toBe('');
  });

  it('still names the destination at any other stop, or without a stop', () => {
    expect(resolveBranchLabel({ ...base, stopName: 'Forge Rd + Molly Ct' })).toBe('to Rubey Park');
    expect(resolveBranchLabel(base)).toBe('to Rubey Park');
  });
});
