import { describe, expect, it } from 'vitest';
import { routeReading } from '../../../shared/routeReading';
import fixture from './fixtures/listWordsPlainRow-1946.json';
import type { ShapeProperties } from '../../hooks/useIntervalStats';

/**
 * #1946 (CIV-3195): TTC 927 weekday midday read "every 10 min from 2:29 PM" in route lists and the MCP, from a branch that
 * starts that afternoon, while the same direction's Shared stretch runs every 9 all midday. Words naming a time stand for the
 * route only where its direction has no plain reading at that number or better. Rows from the published release.
 */
const rows = (k: string) => (fixture as Record<string, unknown[]>)[k] as unknown as ShapeProperties[];

describe('a list reads the number where the direction already runs at it all period (#1946)', () => {
  it('TTC 927 weekday midday: "every 10 min", not "every 10 min from 2:29 PM"', () => {
    expect(routeReading(rows('ttc-927-Weekday'), 'midday').text()).toBe('every 10 min');
  });
  it('TTC 25 weekday evening: one branch ends at 9:54 PM, the direction runs every 10 on: "every 10 min"', () => {
    expect(routeReading(rows('ttc-25-Weekday'), 'evening').text()).toBe('every 10 min');
  });
  // CIV-2954's Irregular here is superseded by CIV-5966 (Ryan, 2026-12-15, picked 2: "2 and next"): service that ends partway
  // through the part of the day reads the card's words, while the map stays grey.
  it('CIV-5966 (superseding CIV-2954 for this row): Halifax 1 weekday late reads "every 15 min until 1:07 AM" beside its grey map, the later of its two ends (#1887)', () => {
    expect(routeReading(rows('halifax-1-Weekday'), 'late').text()).toBe('every 15 min until 1:07 AM');
  });
  it('legitimate: TTC 927 AM peak and PM peak are unchanged', () => {
    expect(routeReading(rows('ttc-927-Weekday'), 'amPeak').text()).toBe('every 5–10 min');
    expect(routeReading(rows('ttc-927-Weekday'), 'pmPeak').text()).toBe('every 10 min');
  });
});
