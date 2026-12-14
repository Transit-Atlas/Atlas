import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { readCardAtMapStop } from '../../../shared/routeCardMapStop';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, reportRowValueText } from '../../../shared/routeCardRows';
import { routeCardHourSeries } from '../routeCardHourSeries';
import { directionHourly, rowStretch } from '../../../shared/measuringStop';

// CIV-3676 (Ryan, 2026-12-01, picked 1: "Should they not measure the same things"): the route card reads each row's hour bars,
// headline and times at the stretch's measuring stop, the map's, never at the row's own end stop. KCM 7 toward Downtown Seattle,
// weekday PM peak: the map grades every 8; the row's own end stop (Virginia St) read "every 11 until 5:51 PM, then every 19".
const hourly = { 15: 8, 16: 8, 17: 8, 18: 8 };
const own = { 15: 11, 16: 11, 17: 14, 18: 19 };
const feature = (over: Record<string, unknown> = {}) => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
  properties: {
    routeId: '7', agencySlug: 'kcm', day: 'Weekday', directionId: 1, routeShortName: '7', routeLongName: null, headsign: 'Downtown Seattle',
    tier: 'frequent', headway: 8, stretchRole: 'main', stretchIndex: 0, stopOrder: ['a', 'b', 'c', 'd', 'e', 'f'],
    headwayByPeriod: { pmPeak: 11 }, maxGapByPeriod: { pmPeak: 19 }, headwayByPeriodSustained: { pmPeak: true }, headwayByHour: own,
    departuresByHour: { 15: 5, 16: 5, 17: 4, 18: 3 }, directionFilterHeadwayByPeriod: { pmPeak: 8 },
    stretchMeta: {
      main: {
        refStop: 'mid', trips: 32, stops: 6, period: { pmPeak: 8 }, noRegular: [], maxGap: { pmPeak: 10 },
        departuresByHour: { 15: 8, 16: 8, 17: 8, 18: 8 }, span: { first: 300, last: 1600 },
        rows: { cadence: { pmPeak: 8 }, longestGap: { pmPeak: 10 }, consistent: ['pmPeak'], hourly },
      },
      tails: [],
    },
    ...over,
  },
}) as unknown as GeoJSON.Feature;

describe('the route card reads the map\'s stop (CIV-3676)', () => {
  const route = buildCurrentRoute('kcm::7', { kcm: { type: 'FeatureCollection', features: [feature()] } }, 'Weekday', 'pmPeak')!;
  const row = route.directions[0] as ShapeProperties;

  it('a row\'s headline values come from its stretch\'s values (rowStretch), not its own end stop', () => {
    const rows = rowStretch(row)!.rows!;
    expect(row.headwayByPeriod?.pmPeak).toBe(rows.cadence.pmPeak);
    expect(row.maxGapByPeriod?.pmPeak).toBe(rows.longestGap.pmPeak);
    expect(row.headwayByPeriodSustained?.pmPeak).toBe(true);
  });

  it('the hour chart\'s bars come from the direction\'s hourly (directionHourly), as the map\'s stop counts them', () => {
    // Through the card's own chart function (routeCardHourSeries reads each direction through its reading, CIV-3890).
    const defaultMerged = routeCardHourSeries(route.directions as ShapeProperties[], undefined, 'pmPeak');
    const mapStop = directionHourly(row)!;
    for (const h of [15, 16, 17, 18]) expect(defaultMerged[h]).toBe(mapStop[h]);
  });

  it('the row says "every 8 min", never the end stop\'s "every 11 min until …, then every 19 min"', () => {
    const groups = buildDirectionGroups(route, 'pmPeak');
    const model = buildRouteCardModel({ directions: route.directions, routeShortName: '7', routeLongName: null, directionGroups: groups, period: 'pmPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
    expect(reportRowValueText(model.groups[0].rows[0])).toBe('every 8 min');
  });

  it('a row with no stretch readings (a variant, older data) is read as published', () => {
    const variant = feature({ stretchRole: 'variant' }).properties as unknown as ShapeProperties;
    expect(readCardAtMapStop(variant)).toBe(variant);
  });

  // CIV-4165 (Ryan, 2026-12-07, picked 1): the lists read the card's range at the map's stop too (routeListRange.ts); the map's
  // filter and colour, a stop's destination rows (CIV-3852, CIV-4280) and History's stored weeks keep the published rows (History itself reads the main stretch, CIV-4374).
  it('is applied by the route card\'s route and the lists\' card range, from rowStretch, never by reading stretchMeta itself', () => {
    for (const reader of ['routeCardRoute.ts', 'routeListRange.ts']) {
      expect(readFileSync(`${__dirname}/../../../shared/${reader}`, 'utf8')).toMatch(/readCardAtMapStop/);
    }
    const src = readFileSync(`${__dirname}/../../../shared/routeCardMapStop.ts`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(src).toMatch(/rowStretch\(/);
    expect(src).not.toMatch(/stretchMeta/);
    for (const other of ['effectiveHeadway.ts', 'routeListDisplay.ts', 'stopRoutes.ts', 'routeHeadwayFilter.ts', 'tileFilterExprs.ts', 'worstDirection.ts', '../pipeline/historyV2.ts']) {
      expect(readFileSync(`${__dirname}/../../../shared/${other}`, 'utf8')).not.toMatch(/readCardAtMapStop/);
    }
    // CIV-4374: History's stored weeks are rebuilt under the main-stretch rule, so its low end no longer asks for the published rows.
    const historySrc = readFileSync(`${__dirname}/../../../pipeline/historyV2.ts`, 'utf8');
    expect(historySrc).toMatch(/routeListLowEnd\(/);
    expect(historySrc).not.toMatch(/routeListLowEnd\(.*'published'\)/);
  });
});
