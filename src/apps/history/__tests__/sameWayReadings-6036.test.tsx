// CIV-6036: History shows a change only between two readings made the same way. STM 64, AM peak: 30 in 2015 (read the current
// way) and 8 in 2026 (an older save, one direction's own wait; the timetable says 31), so "30 to 8" was never a change.
import { describe, expect, it } from 'vitest';
import { readSameWay, snapshotReadingWay } from '../../../../shared/historyV2Reader';
import { changeSummary, historyEnds, historyStep } from '../historySnapshots';
import type { RouteHistoryEntry, RouteSnapshot } from '../types';

const v2 = (amPeak: number) => ({ refDate: '20150901', rep: { p: { amPeak } } });
/** A save as the History file holds it; `body` and `olderReading` say how it was read. */
const snap = (year: number, amPeak: number, how: { v2?: boolean; olderReading?: true }): RouteSnapshot => ({
  label: `Sep ${year}`, year, weekdayHeadwayMin: amPeak, headwayByPeriod: { amPeak },
  ...(how.v2 ? { v2: v2(amPeak) } : {}), ...(how.olderReading ? { olderReading: true } : {}),
} as unknown as RouteSnapshot);
const route = (...snapshots: RouteSnapshot[]): RouteHistoryEntry => ({ routeShortName: '64', routeName: 'Grenet', snapshots });

const CURRENT = { v2: true }, OLDER = { v2: true, olderReading: true as const }, SINGLE = { olderReading: true as const }, REREAD = {};

describe('History compares only readings made the same way (CIV-6036)', () => {
  it('names each way of reading, and only the same way compares, never two one-direction saves', () => {
    const ways = [CURRENT, OLDER, SINGLE, REREAD].map(h => snap(2020, 10, h));
    expect(ways.map(snapshotReadingWay)).toEqual(['current', 'older', 'single', 'reread']);
    ways.forEach((a, i) => ways.forEach((b, j) => expect(readSameWay(a, b)).toBe(i === j && a !== ways[2])));
  });

  it('STM 64: "30 to 8" shows no box, no step and no line colour', () => {
    const [old, now] = [snap(2015, 30, CURRENT), snap(2026, 8, SINGLE)];
    const stm = route(old, now);
    expect(changeSummary(stm, 'amPeak')).toBeNull();
    expect(historyStep(now, old, 'amPeak')).toBeNull();
    expect(historyEnds(stm, 'amPeak')).toMatchObject({ firstMin: 30, lastMin: 8, comparable: false });
  });

  it('STM 64: 33 in 2025 and 8 in 2026, both one direction\'s own wait, show no step or change', () => {
    const [old, now] = [snap(2025, 33, SINGLE), snap(2026, 8, SINGLE)];
    expect(historyStep(now, old, 'amPeak')).toBeNull();
    expect(changeSummary(route(old, now), 'amPeak')).toBeNull();
  });

  it('ends through a chosen year stop at that year, so a later change cannot order an earlier scrub', () => {
    const r = route(snap(2010, 30, CURRENT), snap(2015, 15, CURRENT), snap(2024, 60, CURRENT));
    expect(historyEnds(r, 'amPeak', 'Weekday', 2015)).toMatchObject({ firstMin: 30, lastMin: 15, comparable: true });
    expect(historyEnds(r, 'amPeak', 'Weekday', 2014)).toBeNull();
    // Without a year limit the ends are still the whole history (the route card's compare).
    expect(historyEnds(r, 'amPeak')).toMatchObject({ firstMin: 30, lastMin: 60 });
  });

  it('two readings made the same way still show their change', () => {
    for (const how of [CURRENT, OLDER, REREAD]) {
      const [old, now] = [snap(2015, 30, how), snap(2026, 8, how)];
      expect(changeSummary(route(old, now), 'amPeak')?.worse).toBe(false);
      expect(historyStep(now, old, 'amPeak')).toBe(-22);
      expect(historyEnds(route(old, now), 'amPeak')?.comparable).toBe(true);
    }
  });
});
