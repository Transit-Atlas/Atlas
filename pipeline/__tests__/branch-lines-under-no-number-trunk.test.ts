import { describe, expect, it } from 'vitest';
import { markBranchLinesUnderNoNumberTrunk } from '../../shared/branchLinesUnderNoNumberTrunk';
import brampton from '../../config/agencies/brampton.json';

// CIV-3777: only the listed routes carry the flag; stamping all of Brampton changed 338 rows on 62 routes (dry run 47572867797).
describe('markBranchLinesUnderNoNumberTrunk (CIV-3777)', () => {
  const features = () => ['1', '5', '9', '23', '51', '60', '511', '501'].map(routeShortName => ({ properties: { routeShortName } as Record<string, unknown> }));
  const flagged = (fs: ReturnType<typeof features>) => fs.filter(f => f.properties.branchLinesUnderNoNumberTrunk === true).map(f => f.properties.routeShortName);

  it("marks only Brampton's listed routes (1, 5, 31, 50, 511), never 9, 23, 51 or 60", () => {
    const fs = features();
    markBranchLinesUnderNoNumberTrunk(fs, brampton.branchLinesUnderNoNumberTrunk);
    expect(flagged(fs)).toEqual(['1', '5', '511']);
    expect(brampton.branchLinesUnderNoNumberTrunk).toEqual(['1', '5', '31', '50', '511']);
  });

  it('marks nothing without the setting or with an empty list', () => {
    const a = features(); markBranchLinesUnderNoNumberTrunk(a, undefined);
    const b = features(); markBranchLinesUnderNoNumberTrunk(b, []);
    expect(flagged(a)).toEqual([]);
    expect(flagged(b)).toEqual([]);
  });
});
