import { describe, expect, it } from 'vitest';
import { periodCell } from '../StudioRouteTable';

// CIV-5882: Studio's narrow cell read "15 min" over "then every 15 min from 6:38 AM": the spacing twice, the 6 AM bus nowhere.
describe("Studio's cell for one early bus before steady service (CIV-5882)", () => {
  it('names the early bus, then the steady spacing once', () => {
    const day = { headway: { amPeak: 38 }, edge: { amPeak: { from: 398, every: 15, before: 38 } }, runMinutes: [] } as unknown as Parameters<typeof periodCell>[0];
    expect(periodCell(day, 'amPeak')).toEqual({ main: 'At 6 AM', note: 'then every 15 min from 6:38 AM' });
  });
});
