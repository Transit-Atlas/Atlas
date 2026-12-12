import { describe, expect, it } from 'vitest';
import { median } from '../../shared/segmentStats';
import { sanitizeLabel } from '../sanitizeLabel';

// CIV-4588 / CIV-4589: the audit scripts and backfill scripts now import one shared copy; these pin the answers the
// removed copies gave, so the move changes no output.
describe('shared median (CIV-4588)', () => {
  // The copy the audit scripts had, verbatim.
  const oldMedian = (values: number[]): number | null => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
  };
  it.each([[[]], [[7]], [[3, 1, 2]], [[10, 2, 8, 4]], [[5, 5, 1, 9, 9, 0]], [[-3, 2.5, 1]]])('matches the old copy for %j', values => {
    const input = [...values];
    expect(median(input)).toBe(oldMedian(values));
    expect(input).toEqual(values);
  });
});

describe('shared sanitizeLabel (CIV-4589)', () => {
  it.each([
    [null, 'unknown'], [undefined, 'unknown'], ['', 'unknown'], ['---', 'unknown'],
    ['BART 2026/12 (Winter)', 'BART-2026-12-Winter'], ['ok_label-1', 'ok_label-1'], ['x'.repeat(90), 'x'.repeat(80)],
  ])('%j becomes %j', (input, out) => {
    expect(sanitizeLabel(input)).toBe(out);
  });
});
