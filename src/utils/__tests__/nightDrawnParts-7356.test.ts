import { describe, expect, it } from 'vitest';
import { nightDrawnParts } from '../nightDrawnParts';
import { nightRoutesInView } from '../nightRoutesInView';

// A made-up line running east, five stops a degree apart.
const STOPS = ['a', 'b', 'c', 'd', 'e'], AT = [0, 0.25, 0.5, 0.75, 1];
const row = (properties: Record<string, unknown>): GeoJSON.Feature<GeoJSON.LineString> => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [4, 0]] },
  properties: { routeShortName: '1', directionId: 0, nightService30: true, nightService60: true, nightService90: true, stopOrder: STOPS, stopPositions: AT, ...properties },
});
const ends = (f: GeoJSON.Feature<GeoJSON.LineString>, g: 30 | 60 | 90) => nightDrawnParts(f, g).map(p => [p.grade, p.coordinates[0][0], p.coordinates.at(-1)![0]]);

describe('CIV-7356: what the Night Service view draws of a route', () => {
  it('draws the whole line when nothing says only part of it runs', () => {
    expect(ends(row({}), 60)).toEqual([[30, 0, 4]]);
  });

  it('draws only the stops served, and a stretch every 60 as every 60', () => {
    const part = row({ nightServicePartOfRoute: true, nightServiceStops: { 30: ['a', 'b'], 60: ['a', 'b', 'c', 'd'], 90: ['a', 'b', 'c', 'd'] } });
    expect(ends(part, 30)).toEqual([[30, 0, 1.5]]);
    expect(ends(part, 60)).toEqual([[30, 0, 1.5], [60, 1.5, 3.5]]);
    // No words on the card (every stop passes some grade), but the line is still cut by grade.
    expect(ends(row({ nightServiceStops: { 30: ['a', 'b'], 60: STOPS, 90: STOPS } }), 30)).toEqual([[30, 0, 1.5]]);
  });

  it('cuts a row with no stop list by its own line, and draws none of a row the night buses miss', () => {
    const line = { stopOrder: undefined, stopPositions: undefined, nightServicePartOfRoute: true, nightServiceLine: { stops: STOPS, positions: AT } };
    expect(ends(row({ ...line, nightServiceStops: { 30: ['a', 'b'], 60: ['a', 'b'], 90: ['a', 'b'] } }), 30)).toEqual([[30, 0, 1.5]]);
    expect(ends(row({ ...line, nightServiceStops: { 30: [], 60: [], 90: [] } }), 30)).toEqual([]);
  });

  it('keeps older releases as they were: one list, cut at every 60 and whole at every 30', () => {
    const old = row({ nightServicePartOfRoute: true, nightServiceStops: ['a', 'b'] });
    expect(ends(old, 30)).toEqual([[30, 0, 4]]);
    expect(ends(old, 60)).toEqual([[30, 0, 1.5]]);
  });

  it('lists a route only where the part it draws is in view', () => {
    const layers = { x: { type: 'FeatureCollection' as const, features: [row({ nightServicePartOfRoute: true, nightServiceStops: { 30: ['a', 'b'], 60: ['a', 'b'], 90: ['a', 'b'] } })] } };
    expect(nightRoutesInView(layers, 30, { n: 1, s: -1, w: 0, e: 1 })).toHaveLength(1);
    expect(nightRoutesInView(layers, 30, { n: 1, s: -1, w: 3, e: 5 })).toHaveLength(0);
  });
});
