/**
 * CIV-6261: a long wait that starts in a part of the day and ends after it is named where it starts, at its real length
 * (Ryan, 2026-12-16, Metro Transit 54: "shouldn't it be 15 mins with one 23 minute wait or 30 min wait or whatever").
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { periodLongGaps, periodOneGap } from '../periodEdges';
import { periodEdgeWithEdgeWaits, stretchFilterValue, stretchPeriods } from '../stretchPeriods';
import { periodShapeLongestGap, withLongGaps } from '../../shared/headwayText';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../shared/routeCardRows';

const at = (...hhmm: string[]) => hhmm.map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let t = from; t <= to; t += step) out.push(t); return out; };
const EVENING = [1140, 1380] as const;
// Metro Transit 54 toward the airport at 7th St & Lexington Pkwy, Wednesday December 16, 2026.
const AIRPORT = at('18:54', '19:09', '19:24', '19:39', '19:53', '20:08', '20:23', '20:38', '20:53', '21:08', '21:23', '21:38', '21:53', '22:08', '22:23', '22:38', '23:08', '23:36', '24:06', '24:34');

describe('CIV-6261: the wait across the end of a part of the day', () => {
  it('the 54 toward the airport: every 15, with one 30 min gap, not "until 10:38 PM"', () => {
    expect(periodOneGap(AIRPORT, ...EVENING)).toEqual({ every: 15, gap: 30, acrossEnd: true });
    expect(periodEdgeWithEdgeWaits(AIRPORT, ...EVENING, 15)).toBeNull();
    // Words only: the number the map reads is untouched.
    const evening = stretchPeriods({ kind: 'main', stops: ['a'], refStop: 'a', lengthKm: 8, times: AIRPORT, nightTimes: [], tripCount: AIRPORT.length } as never).evening;
    expect(stretchFilterValue(evening)).toBe(15);
  });

  it('service that stops, or comes back after more than an hour, keeps its "until"', () => {
    const stops = AIRPORT.filter(t => t < 1380);
    expect(periodOneGap(stops, ...EVENING)).toBeNull();
    expect(periodEdgeWithEdgeWaits(stops.filter(t => t <= 1343), ...EVENING, 15)).toMatchObject({ until: 1343, every: 15 });
    const back = [...AIRPORT.filter(t => t < 1380), 1358 + 75];
    expect(periodOneGap(back, ...EVENING)).toBeNull();
    expect(periodEdgeWithEdgeWaits(back, ...EVENING, 15)).toMatchObject({ until: 1358, every: 15 });
  });

  it('a wait that is not long by the shared test names nothing', () => {
    expect(periodOneGap([...every(1140, 1365, 15), 1389], ...EVENING)).toBeNull(); // 24 against 15: only 9 longer
  });

  it('a second wait across the end joins the first in the words, and the number keeps reading the first', () => {
    const t = [...every(1140, 1230, 15), ...every(1265, 1370, 15), 1408];
    expect(periodOneGap(t, ...EVENING)).toEqual({ every: 15, gap: 35, gaps: [35, 38] });
  });

  it('three long waits name none', () => {
    const t = [...every(1140, 1200, 10), ...every(1225, 1265, 10), ...every(1290, 1370, 10), 1395];
    expect(periodOneGap(t, ...EVENING)).toBeNull();
    expect(periodLongGaps(t, ...EVENING)?.gaps).toEqual([25, 25]);
    expect(periodLongGaps(t, ...EVENING, true)).toBeNull();
  });
});

it('CIV-6261: a list compares rows by the longest wait their words name, one gap or two', () => {
  expect(periodShapeLongestGap(withLongGaps('every 20 min', [30]))).toBe(30);
  expect(periodShapeLongestGap(withLongGaps('every 20 min', [30, 30]))).toBe(30);
  expect(periodShapeLongestGap(withLongGaps('every 15 min', [38, 35]))).toBe(38);
  expect(periodShapeLongestGap('every 15 min until 10:38 PM')).toBeNull();
});

describe('CIV-6261: the Shared stretch line names the wait beside branch lines', () => {
  it('the 54, weekday evening, both directions', () => {
    const fc = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/metro-transit-54-card-civ6261.json'), 'utf8')) as GeoJSON.FeatureCollection;
    const lines = (gap: boolean) => {
      const features = fc.features.map(f => ({ ...f, properties: { ...f.properties, ...(gap ? { stretchPeriodGap: { evening: { every: 15, gap: 30 } } } : {}) } }));
      const current = buildCurrentRoute('mt::54', { mt: { type: 'FeatureCollection', features } }, 'Weekday', 'evening')!;
      const model = buildRouteCardModel({ directions: current.directions, directionGroups: buildDirectionGroups(current, 'evening'), agencyFeatures: features, period: 'evening', maxHeadway: Infinity, nightView: false, stableColors: false } as never);
      return model.groups.map(g => [g.shared?.headway, g.shared?.edgeText]);
    };
    expect(lines(false)).toEqual([[15, undefined], [15, undefined]]);
    expect(lines(true)).toEqual([[15, 'every 15 min, with one 30 min gap'], [15, 'every 15 min, with one 30 min gap']]);
  });
});
