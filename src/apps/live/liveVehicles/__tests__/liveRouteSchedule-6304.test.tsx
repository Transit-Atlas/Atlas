// CIV-6304: Studio's card built its own timetable rows without Live's 90-day rule, so it set live buses against a schedule long over.
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Agency } from '../../../../App';

const rows = vi.hoisted(() => ({ scheduled: vi.fn(() => [{ key: 'East' }]), notRunning: vi.fn(() => 'Not running right now.') }));
vi.mock('../../../../../shared/liveScheduledHeadway', () => ({ liveScheduledRowsNow: rows.scheduled, liveNotRunningNow: rows.notRunning }));

import { useLiveRouteSchedule } from '../useLiveRouteSchedule';

const agency = (lastFeedExpiry: string) => [{ slug: 'ttc', name: 'TTC', lastFeedExpiry }] as unknown as Agency[];
const layer = () => undefined;
const read = (agencies: Agency[], route: { agencySlug: string; routeShortName: string } | null = { agencySlug: 'ttc', routeShortName: '504' }) => {
  const { scheduledRowsFor, noTripsAt } = renderHook(() => useLiveRouteSchedule(route, layer, agencies)).result.current;
  return [scheduledRowsFor(0, 'East'), noTripsAt(Date.now())];
};
beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-16T17:00:00Z'), toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); });

it("gives the timetable's rows and not-running line while the schedule is current, or ended within 90 days", () => {
  for (const end of ['20270425', '20261201']) expect(read(agency(end))).toEqual([[{ key: 'East' }], 'Not running right now.']);
});
it('gives neither for a schedule that ended over 90 days ago, nor with no route open', () => {
  expect(read(agency('20260801'))).toEqual([null, null]);
  expect(read(agency('20270425'), null)).toEqual([null, null]);
});
it('keeps the same functions between redraws, so the card reads the timetable only when the route changes', () => {
  const agencies = agency('20270425');
  const { result, rerender } = renderHook(() => useLiveRouteSchedule({ agencySlug: 'ttc', routeShortName: '504' }, layer, agencies));
  const first = result.current;
  rerender();
  expect(result.current.scheduledRowsFor).toBe(first.scheduledRowsFor);
  expect(result.current.noTripsAt).toBe(first.noTripsAt);
});
