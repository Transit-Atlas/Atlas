import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { sharedStopIdsForBranches, stopIdsEveryBranchServes } from '../routeCardTrunk';

// #1622 (CIV-6621): TransLink Expo Line eastbound named its shared stretch Waterfront to Braid, though King George leaves
// the line at Columbia: two of the three branches run on to Braid together. The stretch every branch runs is Waterfront to Columbia.
const branch = (headsign: string, stopOrder: string[]) => ({ headsign, tier: 'frequent', stopOrder }) as unknown as ShapeProperties;
const trunk = ['waterfront', 'burrard', 'joyce', 'columbia'];
const braid = branch('Braid', [...trunk, 'sapperton', 'braid']);
const pwu = branch('Production Way-University', [...trunk, 'sapperton', 'braid', 'lougheed', 'pwu']);
const kingGeorge = branch('King George', [...trunk, 'scott-road', 'king-george']);

describe('the stretch every branch serves (#1622)', () => {
  it('ends where the first branch leaves, not where two of three part', () => {
    expect(sharedStopIdsForBranches([braid, kingGeorge, pwu]).at(-1)).toBe('braid');
    expect(stopIdsEveryBranchServes([braid, kingGeorge, pwu])).toEqual(trunk);
  });
  it('is the same as the two-branch shared stops when there are two', () => {
    expect(stopIdsEveryBranchServes([braid, pwu])).toEqual(sharedStopIdsForBranches([braid, pwu]));
  });
  it('leaves out a span branch, as the card does', () => {
    const span = { ...branch('Edmonds', ['waterfront', 'burrard', 'edmonds']), tier: 'span' } as unknown as ShapeProperties;
    expect(stopIdsEveryBranchServes([braid, kingGeorge, span])).toEqual(trunk);
  });
});
