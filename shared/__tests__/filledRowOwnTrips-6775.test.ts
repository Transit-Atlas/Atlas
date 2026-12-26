import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { buildRouteCardModel, cardGroupLines } from '../routeCardRows';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildCurrentRoute } from '../routeCardRoute';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { keepRowsThatWouldGo } from '../routeCardKeptRows';
import { ownTripsOfFilledRow } from '../keptRowWords';
import { readCardAtMapStop } from '../routeCardMapStop';
import indigo from './fixtures/filled-row-own-trips-6775.json';

/**
 * CIV-6775 (Strategy, 2026-12-23): a direction the card fills in (CIV-6218) counts only the row's own buses. IndiGO 6, weekday 3-7 PM: four trips
 * leave the stop where both run, 3:15 and 5:15 to Walmart, 3:30 and 5:30 to Indiana Mall; the row to Walmart said "4 trips". Real rows.
 */
const rows = indigo.map(f => f.properties) as unknown as ShapeProperties[];
const plain = (s: string) => s.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
// The site's card: read at the map's stop, with the rows only the last-stop reading has put back.
const lines = () => {
  const layer = { type: 'FeatureCollection', features: structuredClone(indigo) };
  normalizeRouteFilterFeatures(layer.features as never);
  const route = buildCurrentRoute('indigo::6', { indigo: layer } as never, 'Weekday', 'pmPeak')!;
  const card = (directions: ShapeProperties[]) => buildRouteCardModel({ directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName, directionGroups: buildDirectionGroups({ ...route, directions }, 'pmPeak'),
    agencyFeatures: layer.features as never, period: 'pmPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  const model = keepRowsThatWouldGo(card(route.directions), card(route.lastStopDirections), 'pmPeak');
  return model.groups.map((g, i) => cardGroupLines(g, i, model.limitedWord, false).map(l => plain(`${l.label}: ${l.value}`)));
};

describe('a filled-in row says its own trips', () => {
  it('IndiGO 6 to Walmart: its 2 trips, once, under the 4 the stretch runs', () => {
    const filled = lines().find(d => d.some(l => l.endsWith(': 4 trips from 3–4 PM and 5–6 PM')))!;
    expect(filled).toHaveLength(2);
    expect(filled[0]).toMatch(/: 4 trips from 3–4 PM and 5–6 PM$/);
    expect(filled[1]).toMatch(/Walmart.*: 2 trips from 3–7 PM$/); // the whole part of the day: #2252
  });

  it('leaves the reading alone where the row runs every bus on the stretch, or its own cannot be told', () => {
    const row = rows.map(r => readCardAtMapStop(r)).find(r => ownTripsOfFilledRow(r, 'pmPeak', 'none'))!;
    expect(ownTripsOfFilledRow(row, 'pmPeak', 'none')?.trips).toBe(2);
    expect(ownTripsOfFilledRow({ ...row, ownDeparturesByHour: row.departuresByHour }, 'pmPeak', 'none')).toBeUndefined();
    expect(ownTripsOfFilledRow({ ...row, stopOwnDepartures: { other: { pmPeak: 9 } } } as ShapeProperties, 'pmPeak', 'none')).toBeUndefined();
    expect(ownTripsOfFilledRow({ ...row, ownDeparturesByHour: undefined }, 'pmPeak', 'none')).toBeUndefined();
  });
});
