// CIV-6036 applied to a carried year: a year with no schedule kept only carries between two v1 schedules read the
// same way. Across a single-to-re-read boundary the earlier figure would read as the grade in the gap year though
// the two schedules are never compared; between two single saves (or two re-reads) the carry stands (#1591).
import { describe, expect, it } from 'vitest';
import { routeHistory } from './atlasData/history';
import { useStore } from './atlasData/state';
import type { AtlasStore } from '../shared/mcpStore';

const v1 = (label: string, year: number, by: Record<string, number>, single: boolean) => ({
  label, year, weekdayHeadwayMin: null, headwayByPeriod: by, ...(single ? { olderReading: true as const } : {}),
});
// STM 64 shape: a single-direction save in 2015, a re-read save in 2020, nothing kept for 2018.
const boundary = { routeShortName: '64', routeName: 'Example', snapshots: [
  v1('Oct 2015', 2015, { amPeak: 30, midday: 30 }, true),
  v1('Oct 2020', 2020, { amPeak: 8, midday: 16 }, false),
] };
// Two single saves: 2018 still carries the 2015 figure, as older data always has (#1591).
const twoSingle = { routeShortName: '65', routeName: 'Example', snapshots: [
  v1('Oct 2015', 2015, { amPeak: 30, midday: 30 }, true),
  v1('Oct 2020', 2020, { amPeak: 20, midday: 20 }, true),
] };
const store = {
  historyIndex: async (slug: string) => slug === 'boundary' ? [['64', 'Example']] : slug === 'singles' ? [['65', 'Example']] : null,
  historyRoute: async (slug: string) => slug === 'boundary' ? boundary : twoSingle,
} as unknown as AtlasStore;

describe('route_history never carries across a change in reading way (CIV-6036)', () => {
  useStore(store);

  it('2018 between a single save and a re-read save is the nearest schedule kept, not a carried year', async () => {
    const h = await routeHistory({ slug: 'boundary', name: 'Example Transit' } as never, '64', 'Weekday', { from_date: 2018 }) as any;
    expect(h.comparison.from.match).toBe('nearest Atlas has');
    expect(h.comparison.from.schedule).toBe('Oct 2020');
    expect(h.comparison.from.says).not.toContain('no schedule kept for 2018');
  });

  it('2018 between two single saves still carries, naming the schedule each figure comes from', async () => {
    const h = await routeHistory({ slug: 'singles', name: 'Example Transit' } as never, '65', 'Weekday', { from_date: 2018 }) as any;
    expect(h.comparison.from.match).toBe('carried from earlier schedules');
    const am = h.comparison.byPartOfDay.find((r: any) => r.partOfDay === 'AM peak');
    expect(am).toMatchObject({ from: 'every 30 min', fromCarriedFrom: 'Oct 2015' });
  });
});
