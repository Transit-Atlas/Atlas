import { describe, expect, it } from 'vitest';
import { withScheduleChanges } from '../shared/historyScheduleChanges';

// CIV-5110: route_history lists a route's extra schedule-change readings among its yearly ones, in date order.
describe('route_history schedule changes (CIV-5110)', () => {
  it('route_history reads the yearly and schedule-change readings in date order', () => {
    const snap = (label: string, year: number, refDate: string) => ({ label, year, v2: { refDate } });
    const route = {
      routeShortName: '1',
      snapshots: [snap('Oct 2022', 2022, '20221012'), snap('Sep 2023', 2023, '20230927')],
      scheduleChanges: [snap('Dec 2023', 2023, '20231206'), snap('Feb 2023', 2023, '20230208')],
    };
    expect(withScheduleChanges(route).map(s => s.label)).toEqual(['Oct 2022', 'Feb 2023', 'Sep 2023', 'Dec 2023']);
    expect(withScheduleChanges({ routeShortName: '2', snapshots: route.snapshots })).toBe(route.snapshots);
  });
});
