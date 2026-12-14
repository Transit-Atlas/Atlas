import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../../shared/config';
import { routeGradeByPeriod } from '../../shared/routeGradeByPeriod';
import { routeFilterReading } from '../../shared/routeHeadwayFilter';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { periodsOf } from '../historyRoutePeriods';

// CIV-4881: History's per-period figures (periodsOf, weekday rep and weekend days) took the largest raw stamp across rows,
// skipping the filter's row and span check (#1247) and the trunk value, so History gave "every 79" where the map reads
// Irregular (MBTA 29 weekday Late). Ryan picked 1 ("1 and next?"): History reads through the map's own reader
// (routeGradeByPeriod over routeFilterReading), never a copy of it.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const fixture = (name: string): Array<Record<string, unknown>> =>
  JSON.parse(read(`./fixtures/history-list-low-end/${name}-weekday.json`));
const loaded = (features: Array<Record<string, unknown>>) => {
  const copies = features.map(f => ({ properties: { ...f } }));
  normalizeRouteFilterFeatures(copies);
  return copies.map(c => c.properties);
};

describe('History reads each part of the day as the map filter does (CIV-4881)', () => {
  it('real routes: every period is routeFilterReading\'s wait on the rows as the app loads them', () => {
    for (const name of ['ttc-102', 'grt-10', 'stm-1']) {
      const features = fixture(name);
      const p = periodsOf(features);
      expect(p, name).toBeDefined();
      expect(p, name).toEqual(routeGradeByPeriod(loaded(features)));
      for (const k of Object.keys(p!) as PeriodKey[]) expect(p![k], `${name} ${k}`).toBe(routeFilterReading(loaded(features), k).wait);
    }
  });

  it('a span route the map never grades is no figure, not the largest stored value (#1247)', () => {
    const row = (directionId: number, midday: number) => ({ tier: 'span', directionId, routeFilterHeadwayByPeriod: { midday }, headwayByPeriod: { midday }, routeRunsByPeriod: { midday: true } });
    expect(periodsOf([row(0, 45), row(1, 50)])).toEqual({ midday: null });
    expect(periodsOf([{ ...row(0, 45), tier: '60' }, { ...row(1, 50), tier: '60' }])).toEqual({ midday: 45 });
  });

  it('no stored period values: undefined, as before', () => {
    expect(periodsOf([{ routeAllDayHeadway: 20 }])).toBeUndefined();
  });

  it('periodsOf calls the map\'s reader and reads no period stamp of its own', () => {
    const src = read('../historyRoutePeriods.ts');
    expect(src).toMatch(/import \{ routeGradeByPeriod \} from '\.\.\/shared\/routeGradeByPeriod\.js'/);
    expect(src).toMatch(/return routeGradeByPeriod\(/);
    const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(code).not.toMatch(/routeFilterHeadwayByPeriod|worstDirectionHeadwayByPeriod|tileEffectiveHeadwayExpr|NO_PERIOD_SERVICE_TILE_VALUE|\brv_|Math\.max/);
  });
});
