import { describe, expect, it } from 'vitest';
import { computePeriodMaxGaps, innerMaxGapInWindow } from '../headway-utils';
import { periodTopGaps } from '../headway/periods';
import { PERIOD_MINUTES } from '../../shared/config';

// CIV-4831: TransLink 321 toward Surrey Central, GTFS (20261201): Saturday AM at Oxford St @ Russell Ave, weekday Late at King George Blvd @ 96 Ave.
const t = (s: string) => s.split(' ').map(x => { const [h, m] = x.split(':').map(Number); return h * 60 + m; });
const SAT_AM = t('6:08 6:17 6:25 6:41 6:49 6:57 7:05 7:13 7:33 7:53 8:03 8:14 8:36 8:48 9:00');
const WKDAY_LATE = t('22:48 23:03 23:22 23:43 24:04 24:34 25:05 25:45');

describe('CIV-4831: a period\'s three longest gaps', () => {
  it('Saturday AM: 22, 20, 20, inner and clipped', () => {
    const { start, end } = PERIOD_MINUTES.amPeak;
    expect(periodTopGaps(SAT_AM, start, end, false)).toEqual([22, 20, 20]);
    expect(periodTopGaps(SAT_AM, start, end, true)).toEqual([22, 20, 20]);
  });

  it('weekday Late: 40, 31, 30', () => {
    const { start, end } = PERIOD_MINUTES.late;
    expect(periodTopGaps(WKDAY_LATE, start, end, false)).toEqual([40, 31, 30]);
  });

  it('the longest matches the published longest gap of the same reading', () => {
    for (const key of ['amPeak', 'late'] as const) {
      const times = key === 'amPeak' ? SAT_AM : WKDAY_LATE;
      const { start, end } = PERIOD_MINUTES[key];
      expect(periodTopGaps(times, start, end, true)?.[0]).toBe(computePeriodMaxGaps(times)[key]);
      expect(periodTopGaps(times, start, end, false)?.[0]).toBe(innerMaxGapInWindow(times, start, end));
    }
  });

  it('fewer gaps fill with 0; no gap gives null', () => {
    expect(periodTopGaps(t('10:00 10:30'), 600, 660, false)).toEqual([30, 0, 0]);
    expect(periodTopGaps(t('10:00'), 600, 660, false)).toBeNull();
  });
});
