import { describe, expect, it } from 'vitest';
import { hasNoPeriodService, hasPeriodCoverageValue } from '../periodEligibility';

describe('period eligibility policy', () => {
  it('recognizes explicit no-service values', () => {
    const fields = { headwayByPeriod: { overnight: null, lateNight: 20 } };
    expect(hasNoPeriodService(fields, 'overnight')).toBe(true);
    expect(hasNoPeriodService(fields, 'late')).toBe(false);
  });

  it('counts a worst-direction coverage value as coverage data', () => {
    const fields = {
      periodCoverageHeadway: { overnight: 180 },
      worstDirectionPeriodCoverageHeadway: { overnight: 210 },
    };
    expect(hasPeriodCoverageValue(fields, 'overnight')).toBe(true);
  });
});
