import { describe, expect, it } from 'vitest';
import { comparableChange } from './atlasData/historyDates';

// GitHub #1514 (CIV-4849, MCP round 5 AG23): Brampton 1 Evening, Oct 2017 (one number for the whole route, every 18) against
// Dec 2026 (slowest part every 20, shared main stretch every 18). The row must say which measure each figure is, give no
// change between them, and name the route's own slower wait, never another route's example.
const cell = (minutes: number, trunk: number | null = null) => ({ text: `every ${minutes} min`, minutes, trunk, none: false, doubtful: false });

describe('route_history comparison names each figure\'s measure (#1514)', () => {
  it('reads "every 18 → every 20" with the main stretch 18 in both as not comparable, saying which is which', () => {
    const row = comparableChange(cell(18), cell(20, 18));
    expect(row).toMatchObject({ changeMinutes: null, direction: 'not comparable', mainStretchMinutes: { from: 18, to: 18 } });
    expect(row.change).toContain('main stretch every 18 min in both');
    expect(row.change).toContain('In the first, every 18 min is one number for the whole route; in the second, every 20 min is that schedule\'s slowest part of the route.');
  });

  it('names the stretch side\'s own slower wait, on either side', () => {
    const later = comparableChange(cell(18), cell(20, 18)) as { measuresDiffer?: string };
    expect(later.measuresDiffer).toContain('it may have run every 20 min too');
    const earlier = comparableChange(cell(25, 12), cell(15)) as { measuresDiffer?: string; change: string };
    expect(earlier.measuresDiffer).toContain('it may have run every 25 min too');
    expect(earlier.change).toContain('In the first, every 25 min is that schedule\'s slowest part of the route; in the second, every 15 min is one number for the whole route.');
  });

  it('types no wait of its own into the explanation: every number in it comes from the two schedules', () => {
    const { measuresDiffer, change } = comparableChange(cell(18), cell(20, 18)) as { measuresDiffer: string; change: string };
    const numbers = new Set(`${measuresDiffer} ${change}`.match(/\d+/g));
    expect([...numbers].sort()).toEqual(['18', '20']);
  });
});
