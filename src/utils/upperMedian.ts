/**
 * The upper-middle value of a list (the element at index floor(n / 2) once sorted; 0 for an empty list). Not
 * shared/segmentStats.ts's median, which averages the middle pair of an even list.
 */
export function upperMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
