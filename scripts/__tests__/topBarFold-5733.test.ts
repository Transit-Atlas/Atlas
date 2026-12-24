import { describe, expect, it } from 'vitest';
import { foldFrames, foldProblem, MIN_FOLD_FRAMES, type BarFrame } from '../ci/topBarFoldRules';

/** CIV-5733: the frames check reads History's old close (one swap) as a failure and a fold as a pass. */
const bar = (w: number, o: number): BarFrame => ({ Mode: [w, o], Day: [40, 1] });

describe('top bar fold frames (CIV-5733)', () => {
  it('fails a bar that swaps in one frame', () => {
    expect(foldProblem([bar(0, 0), bar(0, 0), bar(49, 1), bar(49, 1)])).toMatch(/swapped with 0 part-way frames \(Mode\)/);
  });
  it('passes a bar that folds', () => {
    const steps = Array.from({ length: MIN_FOLD_FRAMES }, (_, i) => bar(49, 0.1 + i * 0.15));
    expect(foldProblem([bar(0, 0), ...steps, bar(49, 1)])).toBeNull();
    expect(foldFrames([bar(0, 0), ...steps, bar(49, 1)]).changed).toEqual(['Mode']);
  });
  it('fails a click that changed nothing', () => {
    expect(foldProblem([bar(49, 1), bar(49, 1)])).toBe('the top bar did not change');
  });
});
