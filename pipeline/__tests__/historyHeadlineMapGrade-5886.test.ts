// CIV-5886 (Ryan picked 1, 2026-12-15): History's whole-day headline in the refresh's change files is the route's map
// grade (the all-day stamp the map's 'all' filter reads), not the Weekday direction-0 feature's own headway. Before,
// direction 0 at 30 headlined a route the map graded 20 (both directions together); 1,442 routes (13%) changed grade.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const puts = new Map<string, string>();
vi.mock('../r2.js', () => ({
  r2GetArchive: vi.fn(async () => null),
  r2PutArchiveJson: vi.fn(async (key: string, body: string) => { puts.set(key, body); }),
}));

const { writeHistorySnapshot } = await import('../refresh/historySnapshot.js');

const feature = (props: Record<string, unknown>) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { day: 'Weekday', routeShortName: '5', ...props } });
const write = async (features: unknown[]) => {
  puts.clear();
  await writeHistorySnapshot('test', JSON.stringify({ type: 'FeatureCollection', features }), '20270101', null);
  return JSON.parse(puts.get('history/test/5/20270101.json')!) as { headway: number };
};

describe('History headline is the map grade (CIV-5886)', () => {
  beforeEach(() => puts.clear());

  it('a route the map grades 20 headlines 20, not direction 0\'s 30', async () => {
    const out = await write([
      feature({ directionId: 0, headway: 30, routeAllDayHeadway: 20 }),
      feature({ directionId: 1, headway: 15, routeAllDayHeadway: 20 }),
    ]);
    expect(out.headway).toBe(20);
  });

  it('a route the map grades worse than direction 0 headlines the map grade (60, not 30)', async () => {
    const out = await write([
      feature({ directionId: 0, headway: 30, routeAllDayHeadway: 60 }),
      feature({ directionId: 1, headway: 60, routeAllDayHeadway: 60 }),
    ]);
    expect(out.headway).toBe(60);
  });

  it('a route with no map stamp keeps the direction-0 value (nothing invented)', async () => {
    const out = await write([feature({ directionId: 0, headway: 30 }), feature({ directionId: 1, headway: 15 })]);
    expect(out.headway).toBe(30);
  });
});
