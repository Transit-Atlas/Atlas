// CIV-6126: route_history gives a change only where History would (CIV-6036's shared rule). STM 64, AM peak: 30 in 2015 (read
// today's way) and 8 in 2026 (an older save, one direction's own wait) was given as "more often: 22 min shorter".
import { describe, expect, it } from 'vitest';
import { routeHistory } from './atlasData/history';
import { useStore } from './atlasData/state';
import { readSameWay } from '../shared/historyV2Reader';
import type { AtlasStore } from '../shared/mcpStore';

type How = { v2?: true; olderReading?: true };
const CURRENT: How = { v2: true }, OLDER: How = { v2: true, olderReading: true }, SINGLE: How = { olderReading: true }, REREAD: How = {};
const save = (year: number, how: How, amPeak: number, trunk?: number) => ({
  label: `Sep ${year}`, year, weekdayHeadwayMin: null, headwayByPeriod: { amPeak },
  ...(trunk != null ? { trunkHeadwayByPeriod: { amPeak: trunk } } : {}),
  ...(how.v2 ? { v2: { refDate: `${year}0915`, key: '64', rep: { p: { amPeak } } } } : {}), ...(how.olderReading ? { olderReading: true } : {}),
});
let snapshots: ReturnType<typeof save>[] = [];
const store = { historyIndex: async () => [['64', 'Grenet']], historyRoute: async () => ({ routeShortName: '64', routeName: 'Grenet', snapshots }) } as unknown as AtlasStore;
const amPeak = async (saves: typeof snapshots, from_date: number, to_date: number) => {
  snapshots = saves;
  const h = await routeHistory({ slug: 'stm', name: 'STM' } as never, '64', 'Weekday', { from_date, to_date }) as any;
  return h.comparison.byPartOfDay.find((r: any) => r.partOfDay === 'AM peak');
};

describe('route_history compares only readings made the same way (CIV-6126)', () => {
  useStore(store);

  it('STM 64: 30 in 2015 and 8 in 2026 is no change, with both figures given', async () => {
    const row = await amPeak([save(2015, CURRENT, 30), save(2026, SINGLE, 8)], 2015, 2026);
    expect(row).toMatchObject({ from: 'every 30 min', to: 'every 8 min', changeMinutes: null, direction: 'not comparable' });
    expect(row.change).not.toMatch(/more often|less often/);
  });

  it('gives a change for exactly the pairs History compares', async () => {
    for (const a of [CURRENT, OLDER, SINGLE, REREAD]) for (const b of [CURRENT, OLDER, SINGLE, REREAD]) {
      const saves = [save(2015, a, 30), save(2026, b, 8)];
      const row = await amPeak(saves, 2015, 2026);
      expect(row.direction, JSON.stringify([a, b])).toBe(readSameWay(saves[0], saves[1]) ? 'more often' : 'not comparable');
    }
  });

  it('gives no main stretch change between two ways of reading either', async () => {
    const row = await amPeak([save(2015, CURRENT, 30, 10), save(2026, OLDER, 20)], 2015, 2026);
    expect(row).toMatchObject({ direction: 'not comparable', changeMinutes: null });
    expect(row).not.toHaveProperty('mainStretchMinutes');
    expect(row.change).not.toMatch(/more often|less often/);
  });

  it("one schedule's own figure is still the same as itself: asked twice, or beside a year that carries it", async () => {
    const saves = [save(2015, SINGLE, 30), save(2020, SINGLE, 20)];
    expect(await amPeak(saves, 2015, 2015)).toMatchObject({ changeMinutes: 0, direction: 'same' });
    expect(await amPeak(saves, 2015, 2018)).toMatchObject({ changeMinutes: 0, direction: 'same', toCarriedFrom: 'Sep 2015' });
    expect(await amPeak(saves, 2018, 2020)).toMatchObject({ direction: 'not comparable' });
  });
});
