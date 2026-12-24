/**
 * CIV-6261: a long wait that starts in a part of the day and ends after it is named where it starts, at its real length
 * (Ryan, 2026-12-16, Metro Transit 54: "shouldn't it be 15 mins with one 23 minute wait or 30 min wait or whatever").
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { periodLongGaps, periodOneGap, periodWaitAcross } from '../periodEdges';
import { stretchFilterValue, stretchPeriods } from '../stretchPeriods';
import { routeListDisplay } from '../../shared/routeListDisplay';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { routeCardRowValue, type RouteCardRowContext } from '../../shared/routeCardRowValue';
import type { ShapeProperties } from '../../shared/cardTypes';
import { buildRouteCardModel } from '../../shared/routeCardRows';

const at = (...hhmm: string[]) => hhmm.map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let t = from; t <= to; t += step) out.push(t); return out; };
const EVENING = [1140, 1380] as const;
// Metro Transit 54 toward the airport at 7th St & Lexington Pkwy, Wednesday December 16, 2026.
const AIRPORT = at('18:54', '19:09', '19:24', '19:39', '19:53', '20:08', '20:23', '20:38', '20:53', '21:08', '21:23', '21:38', '21:53', '22:08', '22:23', '22:38', '23:08', '23:36', '24:06', '24:34');

describe('CIV-6261: the wait across the end of a part of the day', () => {
  it('the 54 toward the airport: one 30 min wait, kept apart from the readings that decide a number', () => {
    expect(periodWaitAcross(AIRPORT, ...EVENING)).toEqual({ every: 15, gap: 30 });
    expect(periodOneGap(AIRPORT, ...EVENING)).toBeNull();
    const evening = stretchPeriods({ kind: 'main', stops: ['a'], refStop: 'a', lengthKm: 8, times: AIRPORT, nightTimes: [], tripCount: AIRPORT.length } as never).evening;
    expect(stretchFilterValue(evening)).toBe(15);
  });

  it('service that stops, or comes back after more than an hour, keeps its "until"', () => {
    for (const times of [AIRPORT.filter(t => t < 1380), [...AIRPORT.filter(t => t < 1380), 1358 + 75]]) {
      expect(periodWaitAcross(times, ...EVENING)).toBeNull();
    }
  });

  it('a wait that is not long by the shared test names nothing', () => {
    expect(periodWaitAcross([...every(1140, 1365, 15), 1389], ...EVENING)).toBeNull(); // 24 against 15: only 9 longer
  });

  it('a period with a long wait inside it keeps its own words and number', () => {
    const t = [...every(1140, 1230, 15), ...every(1265, 1370, 15), 1408];
    expect(periodOneGap(t, ...EVENING)).toEqual({ every: 15, gap: 35 });
    expect(periodWaitAcross(t, ...EVENING)).toBeNull();
  });

  it('a period that already names two waits keeps its words', () => {
    const t = [...every(1140, 1200, 10), ...every(1225, 1265, 10), ...every(1290, 1370, 10), 1395];
    expect(periodLongGaps(t, ...EVENING)?.gaps).toEqual([25, 25]);
    expect(periodWaitAcross(t, ...EVENING)).toBeNull();
  });
});

describe('CIV-6261: the Shared stretch line names the wait beside branch lines', () => {
  it('the 54, weekday evening, both directions', () => {
    const fc = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/metro-transit-54-card-civ6261.json'), 'utf8')) as GeoJSON.FeatureCollection;
    const lines = (gap: boolean) => {
      const features = fc.features.map(f => ({ ...f, properties: { ...f.properties, ...(gap ? { stretchPeriodWaitAcross: { evening: { every: 15, gap: 30 } } } : {}) } }));
      const current = buildCurrentRoute('mt::54', { mt: { type: 'FeatureCollection', features } }, 'Weekday', 'evening')!;
      const model = buildRouteCardModel({ directions: current.directions, directionGroups: buildDirectionGroups(current, 'evening'), agencyFeatures: features, period: 'evening', maxHeadway: Infinity, nightView: false, stableColors: false } as never);
      return model.groups.map(g => [g.shared?.headway, g.shared?.edgeText]);
    };
    expect(lines(false)).toEqual([[15, undefined], [15, undefined]]);
    expect(lines(true)).toEqual([[15, 'every 15 min, with one 30 min gap'], [15, 'every 15 min, with one 30 min gap']]);
  });
});

it("CIV-6261: a main row whose own buses run less often than the stretch never takes the stretch's words (RTD 100)", () => {
  const row = (headway: number) => ({ routeId: '100', routeShortName: '100', day: 'Weekday', directionId: 0, headsign: 'Arvada Ridge', tier: '30', stretchRole: 'main',
    headwayByPeriod: { pmPeak: headway }, headwayByPeriodSustained: { pmPeak: true }, maxGapByPeriod: { pmPeak: 60 }, stretchPeriodWaitAcross: { pmPeak: { every: 30, gap: 60 } } }) as unknown as ShapeProperties;
  const ctx = { period: 'pmPeak', hoveredHour: null, stretchMode: true, allDay: undefined, contract: undefined, noRegularService: false, maxHeadway: Infinity } as unknown as RouteCardRowContext;
  expect(routeCardRowValue(row(60), ctx)).toMatchObject({ headway: 60, edgeText: undefined });
  expect(routeCardRowValue(row(30), ctx)).toMatchObject({ headway: 30, edgeText: 'every 30 min, with one 60 min gap' });
});

it('CIV-6261: the route list takes the same words, only beside the plain number they belong to', () => {
  const row = (extra: object) => [{ routeId: '11', routeShortName: '11', day: 'Weekday', directionId: 0, headsign: '46St-Nicollet', tier: '15', stretchRole: 'main', headwayByPeriod: { pmPeak: 15 },
    headwayByPeriodSustained: { pmPeak: true }, maxGapByPeriod: { pmPeak: 16 }, routeFilterHeadwayByPeriod: { pmPeak: 15 }, directionFilterHeadwayByPeriod: { pmPeak: 15 }, ...extra }] as unknown as ShapeProperties[];
  const plain = routeListDisplay(row({}), 'pmPeak'), named = routeListDisplay(row({ stretchPeriodWaitAcross: { pmPeak: { every: 15, gap: 30 } } }), 'pmPeak');
  expect(plain.edgeText).toBeUndefined();
  expect(named).toEqual({ ...plain, edgeText: 'every 15 min, with one 30 min gap' });
  expect(routeListDisplay(row({ stretchPeriodWaitAcross: { pmPeak: { every: 10, gap: 30 } } }), 'pmPeak')).toEqual(plain);
});
