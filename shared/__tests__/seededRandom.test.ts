import { describe, expect, it } from 'vitest';
import { seededRandom, seededShuffle } from '../seededRandom';

// CIV-5316: the literals below were computed from the old private copies before they were deleted.
describe('seededRandom', () => {
  it('returns the old generator\'s first five values for seed 1', () => {
    const random = seededRandom(1);
    expect(Array.from({ length: 5 }, () => random())).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522, 0.9810509674716741, 0.9683778982143849,
    ]);
  });

  it('returns the old generator\'s first five values for seed 42', () => {
    const random = seededRandom(42);
    expect(Array.from({ length: 5 }, () => random())).toEqual([
      0.6011037519201636, 0.44829055899754167, 0.8524657934904099, 0.6697340414393693, 0.17481389874592423,
    ]);
  });
});

describe('seededShuffle', () => {
  it('gives the old shuffle order for seed 42 and leaves the input alone', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(seededShuffle(items, seededRandom(42))).toEqual([1, 8, 4, 6, 3, 2, 9, 10, 5, 7]);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});
