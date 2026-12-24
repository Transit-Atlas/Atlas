// CIV-6680: branches that split and rejoin are not one stretch: only stops every branch serves one after another count.
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { branchesRunOppositeWays } from '../routeBranchGeometry';
import { sharedRunEveryBranchServes, stopIdsEveryBranchServes } from '../routeCardTrunk';

const branch = (stopOrder: string[]) => ({ stopOrder, tier: '15' }) as unknown as ShapeProperties;

describe('sharedRunEveryBranchServes (CIV-6680)', () => {
  it('splits at a stop one branch has and the other does not', () => {
    const b = [branch(['1', '2', '3', '4', '5']), branch(['1', '2', '9', '4', '5'])];
    expect(stopIdsEveryBranchServes(b)).toEqual(['1', '2', '4', '5']);
    expect(sharedRunEveryBranchServes(b)).toEqual(['1', '2']);
  });
  it('keeps the longest run', () => {
    expect(sharedRunEveryBranchServes([branch(['1', '2', '3', '7', '4', '5', '6']), branch(['1', '2', '8', '3', '4', '5', '6'])])).toEqual(['4', '5', '6']);
  });
  it('a stretch the branches run together whole is unchanged', () => {
    expect(sharedRunEveryBranchServes([branch(['1', '2', '3', '4']), branch(['0', '1', '2', '3', '4', '9'])])).toEqual(['1', '2', '3', '4']);
  });
});

describe('branchesRunOppositeWays (CIV-6830)', () => {
  it('two ways of a route under one direction (Norwalk Transit 4), or one branch starting where another ends (PVTA G3)', () => {
    expect(branchesRunOppositeWays([branch(['1', '2', '3']), branch(['3', '2', '1'])])).toBe(true);
    expect(branchesRunOppositeWays([branch(['bay', '2', '3', 'mall']), branch(['mall', '7', '8', 'bay'])])).toBe(true);
    expect(branchesRunOppositeWays([branch(['1', '2', '3']), branch(['1', '2', '4']), branch(['5', '2', '1'])])).toBe(true);
  });
  it('branches that split, rejoin or meet at one stop run the same way', () => {
    expect(branchesRunOppositeWays([branch(['1', '2', '3', '4']), branch(['0', '1', '9', '3', '4'])])).toBe(false);
    expect(branchesRunOppositeWays([branch(['1', '2', '3']), branch(['3', '4', '5'])])).toBe(false);
    expect(branchesRunOppositeWays([branch(['1', '2']), { tier: '15' } as unknown as ShapeProperties])).toBe(false);
  });
});
