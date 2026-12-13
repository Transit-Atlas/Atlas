import { describe, it, expect } from 'vitest';
import { metricValueForPeriod } from '../routeFacts';

// CIV-4880: a period's figure comes only from the published period values, never from the lowest hour in the period.
describe('metricValueForPeriod reads no hour as a period (CIV-4880)', () => {
  it('ignores a bunching hour when the period is missing, and reads the metric value', () => {
    const m = { value: 20, byPeriod: { amPeak: 15 }, byHour: { 10: 2, 11: 18 }, provenance: 'period-summary' as const };
    expect(metricValueForPeriod(m, 'midday')).toBe(20);
    expect(metricValueForPeriod(m, 'amPeak')).toBe(15);
  });
});
