import { describe, expect, it } from 'vitest';
import { buildSharedHoverSegments } from '../sharedHoverSegments';

describe('buildSharedHoverSegments', () => {
  it('clips each matching branch to the shared stop range', () => {
    const makeFeature = (headsign: string, stopOrder: string[]) => ({
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: stopOrder.map((_, i) => [i * 0.01, 0]) },
      properties: {
        agencySlug: 'ttc',
        routeId: '94',
        directionId: 0,
        headsign,
        day: 'Weekday',
        stopOrder,
        stopPositions: stopOrder.map((_, i) => i / (stopOrder.length - 1)),
      },
    });

    const result = buildSharedHoverSegments({
      ttc: {
        type: 'FeatureCollection',
        features: [
          makeFeature('Ossington', ['a', 'b', 'c', 'd']),
          makeFeature('Wellesley Station', ['x', 'b', 'c', 'y']),
        ],
      },
    }, 'ttc::94', {
      directionId: 0,
      headsigns: ['Ossington', 'Wellesley Station'],
      isCore: true,
      sharedStopIds: ['b', 'c'],
      sharedHeadway: 10,
    }, 'Weekday');

    expect(result).toHaveLength(2);
    expect(result.every(feature => feature.geometry.coordinates[0][0] > 0)).toBe(true);
    expect(result.every(feature => feature.geometry.coordinates.at(-1)![0] < 0.03)).toBe(true);
  });

  // CIV-6814: a street one branch has to itself stays unlit, whether its stops say so or only its line does.
  it('leaves a street only one branch uses unlit', () => {
    const at: Record<string, [number, number]> = { a: [0, 0], b: [0.01, 0], x: [0.015, 0.01], c: [0.02, 0], d: [0.03, 0], e: [0.04, 0] };
    const branch = (headsign: string, stops: string[], via: Record<string, [number, number]> = {}) => {
      const coordinates = stops.flatMap(s => (via[s] ? [via[s], at[s]] : [at[s]]));
      const along = [0];
      for (let i = 1; i < coordinates.length; i++) along.push(along[i - 1] + Math.hypot(coordinates[i][0] - coordinates[i - 1][0], coordinates[i][1] - coordinates[i - 1][1]));
      return {
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates },
        properties: { agencySlug: 'ttc', routeId: '123', directionId: 1, headsign, day: 'Weekday', stopOrder: stops, stopPositions: stops.map(s => along[coordinates.indexOf(at[s])] / along[along.length - 1]) },
      };
    };
    const lit = (features: ReturnType<typeof branch>[], sharedStopIds: string[]) => buildSharedHoverSegments(
      { ttc: { type: 'FeatureCollection', features } }, 'ttc::123',
      { directionId: 1, headsigns: features.map(f => f.properties.headsign), isCore: true, sharedStopIds, sharedHeadway: 10 }, 'Weekday',
    ).map(f => [f.properties!.headsign, f.geometry.coordinates[0][0], f.geometry.coordinates.at(-1)![0], Math.max(...f.geometry.coordinates.map(c => c[1]))]);

    // One branch leaves the line between b and c for a stop of its own.
    expect(lit([branch('Main', ['a', 'b', 'c', 'd']), branch('Loop', ['a', 'b', 'x', 'c', 'd'])], ['a', 'b', 'c', 'd'])).toEqual([
      ['Main', 0, 0.01, 0], ['Main', 0.02, 0.03, 0], ['Loop', 0, 0.01, 0], ['Loop', 0.02, 0.03, 0],
    ].map(row => row.map(v => (typeof v === 'number' ? expect.closeTo(v, 6) : v))));
    // Three branches: the street only two of them run is not the row's shared stretch (TTC 123's Shorncliffe, which 123F leaves).
    const three = [branch('Main', ['a', 'b', 'c', 'd']), branch('Long', ['a', 'b', 'c', 'd', 'e']), branch('Loop', ['a', 'b', 'x'])];
    expect(lit(three, ['a', 'b', 'c', 'd']).map(row => row.slice(0, 3))).toEqual(['Main', 'Long', 'Loop'].map(name => [name, expect.closeTo(0, 6), expect.closeTo(0.01, 6)]));
    // Where no street has all three, the street two of them run is lit, so the row never lights nothing.
    expect(lit([branch('Main', ['a', 'b', 'c']), branch('Long', ['b', 'c', 'd']), branch('Far', ['d', 'e'])], ['b', 'c', 'd', 'e']).map(row => row[0])).toEqual(['Main', 'Long']);
    // It leaves it with no stop on the way, so only the lines differ.
    expect(lit([branch('Main', ['a', 'b', 'c', 'd']), branch('Loop', ['a', 'b', 'c', 'd'], { c: [0.015, 0.01] })], ['a', 'b', 'c', 'd'])).toHaveLength(4);
    // A stop one branch skips on the same street breaks nothing for the branch that skips it.
    expect(lit([branch('Main', ['a', 'b', 'd']), branch('Local', ['a', 'b', 'c', 'd'])], ['a', 'b', 'd'])[0]).toEqual(['Main', expect.closeTo(0, 6), expect.closeTo(0.03, 6), 0]);
  });

  // Atlas-Internal#2053: TransLink 503's main stretch is run whole by one line only.
  it('lights a main stretch no other line runs beside', () => {
    const line = (headsign: string, stopOrder: string[], y: number) => ({
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: stopOrder.map((_, i) => [i * 0.01, y]) },
      properties: { agencySlug: 'translink', routeId: '503', directionId: 1, headsign, day: 'Weekday', stopOrder, stopPositions: stopOrder.map((_, i) => i / (stopOrder.length - 1)) },
    });
    const layers = { translink: { type: 'FeatureCollection' as const, features: [line('Langley', ['a', 'b', 'c'], 0), line('Aldergrove', ['x', 'y'], 1)] } };
    const lit = buildSharedHoverSegments(layers, 'translink::503', { directionId: 1, headsigns: ['Langley'], isCore: true, sharedStopIds: ['a', 'b'], sharedHeadway: 15 }, 'Weekday');
    expect(lit.map(f => f.properties!.headsign)).toEqual(['Langley']);
  });

  it('returns nothing for a normal branch hover', () => {
    expect(buildSharedHoverSegments({}, 'ttc::94', { directionId: 0, headsign: 'Ossington' }, 'Weekday')).toEqual([]);
  });
});
