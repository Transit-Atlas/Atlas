import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../../shared/config';
import type { StopBranch } from '../../shared/stopRowFigures';
import { testStopRows, type UnevenMarks } from '../../shared/unevenStopRows';
import { unevenPeriods } from '../unevenStops';

// CIV-7566 (Strategy, 2026-12-30): "Where a stop card line of four or more buses comes unevenly and no range can be shown, it keeps today's number if its
// longest wait isn't a long one beside that number. Otherwise it gives its trips and hours." Real NJ Transit buses, week of December 28, 2026.
const at = (times: string) => times.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });

type Line = [name: string, today: number, longest: number, buses: string, period: PeriodKey];
const KEEPS: Line[] = [
  ['128 to New York at 3108, weekday 6–9 AM', 2, 7, '6:03 6:10 6:14 6:16 6:19 6:25 6:31 6:34 6:37 6:40 6:45 6:48 6:50 6:53 6:55 6:58 7:00 7:03 7:06 7:09 7:12 7:15 7:17 7:19 7:21 7:23 7:25 7:27 7:29 7:31 7:33 7:34 7:35 7:37 7:39 7:41 7:42 7:43 7:45 7:47 7:49 7:50 7:51 7:53 7:55 7:56 7:57 7:59 8:01 8:02 8:03 8:05 8:06 8:07 8:09 8:10 8:11 8:13 8:14 8:15 8:17 8:18 8:19 8:21 8:22 8:23 8:25 8:26 8:27 8:29 8:30 8:31 8:33 8:34 8:35 8:37 8:38 8:39 8:41 8:42 8:43 8:45 8:46 8:47 8:49 8:51 8:53 8:55 8:57 8:59', 'amPeak'],
  ['87 to Hoboken via Journal Sq at 2645, weekday 6–9 AM', 8, 12, '6:00 6:06 6:18 6:26 6:38 6:42 6:46 6:54 7:02 7:10 7:18 7:30 7:34 7:41 7:44 7:48 7:52 8:00 8:04 8:08 8:16 8:20 8:24 8:32 8:40 8:44 8:56', 'amPeak'],
  ['1 to Penn Station at 27678, weekday 6–9 AM', 28, 29, '6:29 6:38 7:07 7:16 7:24 7:27 7:40 8:08 8:30 8:48', 'amPeak'],
  ['31 to Vailsburg Dover St at 2253, weekday 9 AM to 3 PM', 60, 60, '9:08 9:21 9:48 10:02 11:02 12:02 13:02 13:44 13:56 14:08 14:20 14:44 14:52', 'midday'],
  ['Northeast Corridor to New York at 37953, Saturday 9 AM to 3 PM', 47, 50, '9:04 9:21 10:08 10:18 11:06 11:19 12:06 12:18 13:08 13:18 14:04 14:18', 'midday'],
];
const TRIPS: Line[] = [
  ['126 to New York via Clinton at 3123, weekday 6–9 AM', 2, 16, '6:06 6:22 6:32 6:38 6:41 6:46 6:50 6:56 7:04 7:08 7:14 7:19 7:22 7:24 7:28 7:29 7:32 7:34 7:37 7:41 7:44 7:46 7:49 7:50 7:52 7:54 7:57 7:58 8:01 8:02 8:04 8:06 8:07 8:09 8:11 8:12 8:14 8:16 8:18 8:19 8:21 8:22 8:23 8:25 8:25 8:25 8:26 8:27 8:28 8:30 8:30 8:32 8:34 8:36 8:37 8:38 8:40 8:42 8:43 8:47 8:49 8:52 8:56', 'amPeak'],
  ['111 to Jersey Gardens Mall at 3176, weekday 9 AM to 3 PM', 15, 100, '9:30 9:45 10:05 10:15 10:35 10:45 10:55 11:10 11:40 11:55 12:10 13:50', 'midday'],
];

const tested = (today: number, period: PeriodKey, marks: UnevenMarks['marks']) => {
  const row = { rKey: '1', headsign: 'A', directionId: 0, service: { value: today, byPeriod: { [period]: today } }, rowHeadway: today, marks } as unknown as StopBranch & UnevenMarks;
  testStopRows([row], period);
  return row.uneven;
};

describe('a stop card line that comes unevenly with no range to show (CIV-7566)', () => {
  it.each(KEEPS)('%s keeps its number', (_, today, longest, times, period) => {
    const marks = unevenPeriods(at(times), [{ [period]: today }]);
    // Uneven by the shared test, so only this rule keeps the number.
    expect(marks[period]).toMatchObject({ longest });
    expect(tested(today, period, { own: marks })).toBeUndefined();
  });

  it.each(TRIPS)('%s gives its trips: its longest wait is a long one', (_, today, longest, times, period) => {
    const marks = unevenPeriods(at(times), [{ [period]: today }]);
    expect(marks[period]).toMatchObject({ longest });
    expect(tested(today, period, { own: marks })).toBe('no number');
  });

  it('three buses still give their trips, however close their waits', () => {
    expect(tested(28, 'amPeak', { own: { amPeak: { low: 0, longest: 29 } } })).toBe('no number');
  });

  it('a range that can be shown is still shown', () => {
    expect(tested(14, 'amPeak', { own: { amPeak: { low: 13, longest: 21 } } })).toEqual({ low: 14, longest: 21 });
  });
});
