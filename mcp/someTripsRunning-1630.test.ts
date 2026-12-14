/**
 * Transit-Atlas/Atlas-Internal#1630 (CIV-5271): routes_at_frequency's routesRunningInPeriod counts routes with a regular
 * frequency, so GO Transit Weekday Overnight read 0 while route 21 has 12 trips. Routes with some trips are counted and named.
 */
import { describe, expect, it } from 'vitest';
import { hasSomeTripsOnly, meetingFromRoutes } from './atlasData/routes';
import type { RouteSummary } from '../shared/mcpStore';

const route = (name: string, shown: string, waitMinutes: number | null) => ({ name, longName: null, mode: 'Bus', figures: { overnight: { period: 'Overnight', hours: '2–5 AM', waitMinutes, shown } } } as unknown as RouteSummary);

describe('routes with some trips but no regular frequency (#1630)', () => {
  it('are told apart from routes with no service', () => {
    expect(hasSomeTripsOnly({ waitMinutes: null, shown: 'some trips (12), but no regular frequency' })).toBe(true);
    expect(hasSomeTripsOnly({ waitMinutes: null, shown: 'no service' })).toBe(false);
    expect(hasSomeTripsOnly({ waitMinutes: 30, shown: 'every 30 min' })).toBe(false);
  });
  it('are listed beside the routes running, most trips first, and the running count keeps its meaning', () => {
    const res = meetingFromRoutes([
      route('12', 'some trips (2), but no regular frequency', null),
      route('21', 'some trips (12), but no regular frequency', null),
      route('31', 'no service', null),
      route('40', 'every 30 min', 30),
    ], 'overnight' as never, 60);
    expect(res.routesRunningInPeriod).toBe(1);
    expect(res.someTripsOnly.map(r => r.route)).toEqual(['21', '12']);
  });
});
