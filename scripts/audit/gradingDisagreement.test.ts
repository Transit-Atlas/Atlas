import { describe, expect, it } from 'vitest';
import {
  buildDisagreementReport,
  formatReport,
  singleTierForTimes,
  sustainedTierForTimes,
  type GradingRow,
} from './gradingDisagreement';
import type { PeriodKey } from '../../shared/rules/periods';

/** Departure times (from 06:00) whose gaps are `gaps`. */
const timesFromGaps = (gaps: readonly number[]): number[] => {
  const times = [360];
  for (const gap of gaps) times.push(times[times.length - 1] + gap);
  return times;
};

const row = (routeLabel: string, period: PeriodKey, gaps: readonly number[], directionId = '0'): GradingRow => ({
  agency: 'Test Transit',
  routeId: routeLabel,
  routeLabel,
  directionId,
  day: 'Weekday',
  period,
  departureTimes: timesFromGaps(gaps),
});

const constGaps = (gap: number, count: number): number[] => Array(count).fill(gap);

/** Mostly `base` gaps with one long one: the median grades fast, the sustained grade cannot hold it. */
const oneLongGap = (base: number, long: number, count = 9): number[] => [...Array(count - 1).fill(base), long];

describe('grading disagreement report (synthetic rows)', () => {
  it('grades a steady row the same both ways, and a long gap past the scale as span vs infrequent', () => {
    expect(sustainedTierForTimes(timesFromGaps(constGaps(10, 9)))).toBe('10');
    expect(singleTierForTimes(timesFromGaps(constGaps(10, 9)))).toBe('10');

    const ragged = timesFromGaps(oneLongGap(10, 30));
    expect(sustainedTierForTimes(ragged)).toBe('30');
    expect(singleTierForTimes(ragged)).toBe('10');

    const pastScale = timesFromGaps(constGaps(75, 9));
    expect(sustainedTierForTimes(pastScale)).toBe('span');
    expect(singleTierForTimes(pastScale)).toBe('infrequent');
  });

  it('buckets disagreements by (sustained tier, single tier, period) and lists example routes', () => {
    const rows: GradingRow[] = [
      row('10', 'amPeak', constGaps(10, 9)), // agree: 10 / 10
      row('60', 'pmPeak', constGaps(45, 9)), // agree: 60 / 60
      row('20', 'midday', oneLongGap(10, 30)), // disagree: 30 / 10
      row('30', 'midday', oneLongGap(10, 30), '1'), // disagree: 30 / 10
      row('40', 'evening', constGaps(75, 9)), // disagree: span / infrequent
      row('50', 'amPeak', oneLongGap(15, 45)), // disagree: 60 / 15
      // Only one departure in the period: not compared.
      { agency: 'Test Transit', routeId: '70', routeLabel: '70', directionId: '0', day: 'Weekday', period: 'midday', departureTimes: [600] },
    ];

    const report = buildDisagreementReport(rows);
    expect(report.totalCompared).toBe(6);
    expect(report.agreeCount).toBe(2);
    expect(report.disagreeCount).toBe(4);
    expect(report.buckets).toEqual([
      { sustainedTier: '30', singleTier: '10', period: 'midday', count: 2 },
      { sustainedTier: '60', singleTier: '15', period: 'amPeak', count: 1 },
      { sustainedTier: 'span', singleTier: 'infrequent', period: 'evening', count: 1 },
    ]);
    expect(report.examples.map(example => example.routeLabel)).toEqual(['20', '30', '40', '50']);
    expect(report.examples[0]).toMatchObject({
      sustainedTier: '30',
      singleTier: '10',
      medianHeadway: 10,
      gapCount: 9,
      maxGap: 30,
      agree: false,
    });

    const text = formatReport(report);
    expect(text).toContain('Total compared: 6');
    expect(text).toContain('Agree: 2');
    expect(text).toContain('Disagree: 4');
    expect(text).toContain('sustained=30 single=10 period=midday count=2');
  });

  it('caps examples without changing the counts, and reports an empty run as zeros', () => {
    const rows = [row('20', 'midday', oneLongGap(10, 30)), row('30', 'midday', oneLongGap(10, 30))];
    const capped = buildDisagreementReport(rows, 1);
    expect(capped.disagreeCount).toBe(2);
    expect(capped.examples).toHaveLength(1);

    expect(buildDisagreementReport([])).toEqual({
      totalCompared: 0,
      agreeCount: 0,
      disagreeCount: 0,
      buckets: [],
      examples: [],
    });
    expect(formatReport(buildDisagreementReport([]))).toContain('Total compared: 0');
  });
});
