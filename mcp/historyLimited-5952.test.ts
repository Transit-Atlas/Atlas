// CIV-5952 (Ryan, 2026-12-15): route_history says a limited year is "limited" with no figure, never dropping
// the year as if unknown (Spokane 124 in 2025).
import { describe, expect, it } from 'vitest';
import { routeHistory } from './atlasData/history';
import { useStore } from './atlasData/state';
import { LIMITED_SERVICE_LABEL } from '../shared/noticeCopy';
import type { AtlasStore } from '../shared/mcpStore';

const limited = {
  routeShortName: '124', routeName: 'Example',
  snapshots: [
    { label: 'Sep 2025', year: 2025, weekdayHeadwayMin: null, v2: { refDate: '20250905', key: '124', rep: { lim: true }, flag: 'limited' } },
  ],
};
const limitedWithPeak = {
  routeShortName: '9', routeName: 'Peak only',
  snapshots: [
    { label: 'Sep 2025', year: 2025, weekdayHeadwayMin: null, headwayByPeriod: { amPeak: 45 }, v2: { refDate: '20250905', key: '9', rep: { lim: true, p: { amPeak: 45 } }, flag: 'limited' } },
  ],
};
const store = {
  historyIndex: async (slug: string) => slug === 'spokane' ? [['124', 'Example']] : slug === 'peak' ? [['9', 'Peak only']] : null,
  historyRoute: async (slug: string) => slug === 'spokane' ? limited : limitedWithPeak,
} as unknown as AtlasStore;

describe('route_history shows a limited year as limited (CIV-5952)', () => {
  useStore(store);

  it('names every part of the day limited and gives no figure', async () => {
    const h = await routeHistory({ slug: 'spokane', name: 'Spokane Transit' } as never, '124', 'Weekday') as any;
    expect(h.schedules).toHaveLength(1);
    const row = h.schedules[0];
    expect(row.schedule).toBe('Sep 2025');
    expect(row.Midday).toBe(LIMITED_SERVICE_LABEL);
    expect(row['AM peak']).toBe('limited');
    expect(Object.values(row).join(' ')).not.toContain('every');
  });

  it('keeps a real figure where the limited reading has one for that part of the day', async () => {
    const h = await routeHistory({ slug: 'peak', name: 'Example Transit' } as never, '9', 'Weekday') as any;
    const row = h.schedules[0];
    expect(row['AM peak']).toBe('every 45 min');
    expect(row.Midday).toBe('limited');
  });
});
