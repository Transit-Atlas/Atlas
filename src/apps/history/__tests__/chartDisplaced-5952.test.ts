// CIV-5952 kept Spokane 124's January 2025 figure (every 24) as a dated schedule change when the year's own
// September reading proved limited, so the year reads "limited" on the map and the card rows. The chart line
// must not draw that displaced number as the year's point beside the limited reading, though the row stays.
import { describe, expect, it } from 'vitest';
import { historyChartSnapshots, routeHistorySnapshots } from '../historySnapshots';
import type { RouteHistoryEntry, RouteSnapshot } from '../types';

const snap = (label: string, year: number, refDate: string, rep: Record<string, unknown>): RouteSnapshot =>
  ({ label, year, weekdayHeadwayMin: null, v2: { refDate, key: '124', rep } }) as unknown as RouteSnapshot;

const spokane124: RouteHistoryEntry = {
  routeShortName: '124', routeName: 'North Express',
  snapshots: [
    snap('Sep 2024', 2024, '20240915', { h: 20 }),
    snap('Sep 2025', 2025, '20250921', { lim: true }),
    snap('Sep 2026', 2026, '20260920', { h: 30 }),
  ],
  scheduleChanges: [snap('Jan 2025', 2025, '20250119', { h: 24 })],
};

describe('the route chart does not draw a displaced number for a limited year (CIV-5952)', () => {
  it('Spokane 124 shape: the rows keep January 2025, the chart draws only the valued main readings', () => {
    expect(routeHistorySnapshots(spokane124).oldestFirst.map(s => s.label))
      .toEqual(['Sep 2024', 'Jan 2025', 'Sep 2025', 'Sep 2026']);
    expect(historyChartSnapshots(spokane124, 'all').map(s => s.label)).toEqual(['Sep 2024', 'Sep 2026']);
  });

  it('an ordinary schedule change in a valued year still draws on the chart (CIV-5227)', () => {
    const mbta: RouteHistoryEntry = {
      routeShortName: '1', routeName: 'Harvard - Nubian',
      snapshots: [snap('Oct 2022', 2022, '20221005', { h: 30 }), snap('Sep 2023', 2023, '20230906', { h: 10 }), snap('Sep 2024', 2024, '20240904', { h: 8 })],
      scheduleChanges: [snap('Dec 2023', 2023, '20231206', { h: 9 })],
    };
    expect(historyChartSnapshots(mbta, 'all').map(s => s.label)).toEqual(['Oct 2022', 'Sep 2023', 'Dec 2023', 'Sep 2024']);
  });

  it('a main reading valued in the chosen period keeps its schedule changes in that period only', () => {
    const route: RouteHistoryEntry = {
      routeShortName: '9', routeName: 'Example',
      snapshots: [
        snap('Sep 2024', 2024, '20240915', { h: 20, p: { amPeak: 20, midday: 20 } }),
        snap('Sep 2025', 2025, '20250921', { lim: true, p: { amPeak: 45 } }),
        snap('Sep 2026', 2026, '20260920', { h: 30, p: { amPeak: 30, midday: 30 } }),
      ],
      scheduleChanges: [snap('Jan 2025', 2025, '20250119', { h: 24, p: { amPeak: 24, midday: 24 } })],
    };
    // AM peak: the year's main reading has its own figure (45), so January's change is an ordinary point.
    expect(historyChartSnapshots(route, 'amPeak').map(s => s.label)).toContain('Jan 2025');
    // Midday: the main reading is limited there, so January's midday figure is displaced and stays off the chart.
    expect(historyChartSnapshots(route, 'midday').map(s => s.label)).not.toContain('Jan 2025');
  });

  it('a route with no schedule changes charts exactly its valued readings, as before', () => {
    const plain: RouteHistoryEntry = { ...spokane124, scheduleChanges: undefined };
    expect(historyChartSnapshots(plain, 'all').map(s => s.label)).toEqual(['Sep 2024', 'Sep 2026']);
  });
});
