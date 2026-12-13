import { describe, expect, it } from 'vitest';
import { median } from '../segmentStats';

// CIV-4825: the pipeline's one median (running times, trip flags, history reference days, release diffs).
describe('median', () => {
  it('is null for no values', () => expect(median([])).toBeNull());
  it('is the middle value of an odd count, unsorted input', () => expect(median([9, 1, 5])).toBe(5));
  it('averages the two middle values of an even count', () => expect(median([4, 1, 3, 2])).toBe(2.5));
  it('leaves its input unsorted', () => { const xs = [3, 1, 2]; median(xs); expect(xs).toEqual([3, 1, 2]); });
});
