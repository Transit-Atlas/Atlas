import { describe, expect, it } from 'vitest';
import { roundTenth } from '../liveFormat.js';

// CIV-4826: the one tenth rounding Live uses; same results as the inline Math.round(x * 10) / 10 it replaced.
describe('roundTenth (CIV-4826)', () => {
  it.each([
    [0, 0], [1, 1], [7.46, 7.5], [7.44, 7.4], [0.05, 0.1], [0.15, 0.2], [1.25, 1.3],
    [-0.05, -0], [-0.15, -0.1], [-1.26, -1.3], [-7.44, -7.4], [12.3456, 12.3],
  ])('roundTenth(%s) = %s', (x, want) => {
    expect(roundTenth(x)).toBe(Math.round(x * 10) / 10);
    expect(roundTenth(x)).toBe(want);
  });
});
