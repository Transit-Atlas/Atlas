import { describe, expect, it } from 'vitest';
import { withDirectionLabels } from './liveTools';

// CIV-1615 (Atlas-Internal#1615): route_reliability's delivered-by-hour rows carried Live's direction numbers (TTC 505's 0 is
// westbound in Live, eastbound in route_frequency). They now carry the direction's label, at every depth (weekdays blocks too).
describe('Live answers name directions, never Live\'s numbers (CIV-1615)', () => {
  const labels = { 0: 'Westbound', 1: 'Eastbound' };
  it('relabels byHourDirection rows wherever they sit', () => {
    const band = { thisWeek: { delivered: { share: 0.9, byHourDirection: [{ hour: 7, directionId: 0, seen: 9, notSeen: 1 }] } },
      weekdays: { thisWeek: { delivered: { byHourDirection: [{ hour: 8, directionId: 1, seen: 5, notSeen: 0 }] } } } };
    const out = withDirectionLabels(band, labels);
    expect(out.thisWeek.delivered.byHourDirection).toEqual([{ direction: 'Westbound', hour: 7, seen: 9, notSeen: 1 }]);
    expect(out.weekdays.thisWeek.delivered.byHourDirection).toEqual([{ direction: 'Eastbound', hour: 8, seen: 5, notSeen: 0 }]);
    expect(JSON.stringify(out)).not.toContain('directionId');
  });
  it('leaves everything else as it is', () => {
    expect(withDirectionLabels({ share: 0.5, rows: [1, 2], none: null }, labels)).toEqual({ share: 0.5, rows: [1, 2], none: null });
  });
});
