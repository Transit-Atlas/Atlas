import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { routeGradeByPeriod } from '../../shared/routeGradeByPeriod';
import { routeFilterReading } from '../../shared/routeHeadwayFilter';

// GitHub #1515 (CIV-4851): History's "current" snapshot stored direction 0's own headway per part of the day (Brampton 1
// weekday Evening: 20) while the map, the route list and route_frequency grade it 37. Ryan picked 1 ("Do we need to
// refactor"): the builders call the map's own reader (routeFilterReading over tileEffectiveHeadwayExpr), never a copy.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const row = (directionId: number, own: number) => ({
  day: 'Weekday', directionId, routeRunsByPeriod: { evening: true, midday: true },
  headwayByPeriod: { evening: own, midday: 12 }, routeFilterHeadwayByPeriod: { evening: 37, midday: 12 },
});

describe('History current snapshots store the map grade per part of the day (#1515)', () => {
  it('gives the map\'s grade, not direction 0\'s own headway (Brampton 1 Evening: 37, not 20)', () => {
    const features = [row(0, 20), row(1, 22)];
    expect(routeGradeByPeriod(features)).toEqual({ evening: 37, midday: 12 });
    for (const k of ['evening', 'midday'] as const) expect(routeGradeByPeriod(features)![k]).toBe(routeFilterReading(features, k).wait);
  });

  it('is undefined where no row stores a period value (the builders keep the stored figure)', () => {
    expect(routeGradeByPeriod([{ directionId: 0, headwayByPeriod: { evening: 20 } }])).toBeUndefined();
  });

  it('both current-snapshot builders call the map\'s reader, before working out the main stretch, and read no grade of their own', () => {
    for (const file of ['../refresh/historySnapshot.ts', '../historyBuildCurrent.ts']) {
      const src = read(file);
      expect(src, file).toMatch(/import \{ routeGradeByPeriod \} from '(\.\.\/)+shared\/routeGradeByPeriod\.js'/);
      const at = src.indexOf('route.headwayByPeriod = (routeGradeByPeriod(');
      expect(at, file).toBeGreaterThan(-1);
      expect(at, file).toBeLessThan(src.indexOf('historyListLowEndByPeriod(weekdayByRoute'));
      const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code, file).not.toMatch(/routeFilterHeadwayByPeriod|worstDirectionHeadwayByPeriod|tileEffectiveHeadwayExpr|\brv_/);
    }
  });
});
