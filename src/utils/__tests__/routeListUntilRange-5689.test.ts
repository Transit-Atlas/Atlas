import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { untilRangeShape } from '../../../shared/headwayText';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import ttc505json from './fixtures/ttc-505-saturday-5689.json';
import mmojson from './fixtures/miami-mmo-weekday-5689.json';

// CIV-5689 (Ryan, 2026-12-14, picked 1, "1 and nexr"): when a route's directions run at one spacing but stop at different
// times, the list shows the range of end times instead of no end time (Atlas-Internal#1767).
const ttc505 = ttc505json as unknown as ShapeProperties[];
const mmo = mmojson as unknown as ShapeProperties[];

describe('directions at one spacing that stop at different times read a range of end times (CIV-5689)', () => {
  it('TTC 505 Saturday Late: eastbound until 1:22 AM, westbound until 1:19 AM, reads "every 8 min until 1:19–1:22 AM"', () => {
    const d = routeListDisplay(ttc505, 'late');
    expect(d.headway).toBe(8);
    expect(d.edgeText).toBe('every 8 min until 1:19–1:22 AM');
  });

  it('times past midnight sort after the evening ones, and AM/PM shows on both ends across noon or midnight', () => {
    expect(untilRangeShape(['every 8 min until 1:22 AM', 'every 8 min until 1:19 AM'])).toBe('every 8 min until 1:19–1:22 AM');
    expect(untilRangeShape(['every 30 min until 12:37 AM', 'every 30 min until 11:58 PM'])).toBe('every 30 min until 11:58 PM–12:37 AM');
    expect(untilRangeShape(['every 30 min until 9:32 PM', 'every 30 min until 10:19 PM'])).toBe('every 30 min until 9:32–10:19 PM');
    expect(untilRangeShape(['every 15 min until 10 PM', 'every 15 min until 9:45 PM'])).toBe('every 15 min until 9:45–10 PM');
  });

  it('held: Miami-Dade Metromover weekday evening keeps "every 2 min" with its later end, 10:11 PM (#1887), never the card\'s "every 5 min until 10–10:06 PM" (CIV-5697)', () => {
    expect(routeListDisplay(mmo, 'evening').edgeText).toBe('every 2 min until 10:11 PM');
  });

  it('legitimate: anything but plain "every N min until <time>" at one N keeps today\'s rule (no words)', () => {
    expect(untilRangeShape(['every 8 min until 1:15 AM', 'every 10 min until 1:27 AM'])).toBeUndefined();
    expect(untilRangeShape(['every 15 min until 8:57 PM, then every 30 min', 'every 15 min until 9:10 PM'])).toBeUndefined();
    expect(untilRangeShape(['every 9 min from 7:12 AM', 'every 9 min until 9:10 AM'])).toBeUndefined();
    expect(untilRangeShape(['every 8 min until 1:19 AM'])).toBeUndefined();
  });
});
