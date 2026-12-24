import { describe, expect, it } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { routePieceProperties } from '../../../../../shared/frequencySegments';
import { buildServingStopMatchExpression } from '../routeStyle';
import { hoveredLineMatch } from '../hoveredLineMatch';

// CIV-6692 (#2001): Ride On's Flash Orange and Flash Blue share one routeId, and the tiles' route key carries the routeBranch.
// The serving-route keys left it out, so a click on an Orange stop dimmed Orange and lit Blue (whose live rows have no branch).
// The Blue branch below is made up, to test two branches of one route.
const line = (properties: Record<string, unknown>): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties,
});
const layers = {
  rideon: { type: 'FeatureCollection', features: [
    line({ agencySlug: 'rideon', routeId: 'F', routeBranch: 'Orange', stopHeadways: { s1: 15 } }),
    line({ agencySlug: 'rideon', routeId: 'F', routeBranch: 'Blue', stopHeadways: { s2: 15 } }),
    line({ agencySlug: 'rideon', routeId: '55', routeBranch: null, stopHeadways: { s1: 20 } }),
  ] },
} as Record<string, GeoJSON.FeatureCollection>;
const serves = (stopIds: string[], properties: Record<string, unknown>) =>
  featureFilter(buildServingStopMatchExpression(layers, { rideon: new Set(stopIds) }) as never, {} as never)
    .filter({ zoom: 12 } as never, { properties: { agencySlug: 'rideon', ...properties } } as never);

describe('the routes serving a clicked stop (CIV-6692)', () => {
  it('match a route branch that serves it, and not the branch that does not', () => {
    expect(serves(['s1'], { routeId: 'F', routeBranch: 'Orange' })).toBe(true);
    expect(serves(['s1'], { routeId: 'F', routeBranch: 'Blue' })).toBe(false);
    expect(serves(['s1', 's2'], { routeId: 'F', routeBranch: 'Blue' })).toBe(true);
  });

  it('still match a route without a branch', () => {
    expect(serves(['s1'], { routeId: '55' })).toBe(true);
    expect(serves(['s2'], { routeId: '55' })).toBe(false);
  });

  // The section colours (beta) take the same paint; without the branch, their pieces of a serving line faded.
  it('match the coloured pieces cut from a serving line too', () => {
    const [orange, blue] = layers.rideon.features.map(f => routePieceProperties(f.properties as never, 'rideon'));
    expect(serves(['s1'], { ...orange })).toBe(true);
    expect(serves(['s1'], { ...blue })).toBe(false);
  });
});

// CIV-6749: a hovered card row dims the other branches' coloured pieces with their lines, so a piece must match as its line does.
describe('a hovered card row and the coloured pieces', () => {
  it('match a piece exactly where they match its line, by direction, destination and pattern', () => {
    const match = (hovered: Parameters<typeof hoveredLineMatch>[0], properties: Record<string, unknown>) =>
      featureFilter(['all', ...hoveredLineMatch(hovered)] as never, {} as never).filter({ zoom: 12 } as never, { properties } as never);
    const lines = [['A', null, 0], ['A', 'B2', 0], ['B', null, 0], ['A', null, 1]].map(([headsign, routeVariant, directionId]) =>
      ({ agencySlug: 'x', routeId: '1', day: 'Weekday', headsign, routeVariant, directionId }));
    for (const routeVariant of ['', 'B2']) {
      const hits = lines.map(l => match({ directionId: 0, headsign: 'A', routeVariant }, { ...routePieceProperties(l as never, 'x') }));
      expect(hits).toEqual(lines.map(l => match({ directionId: 0, headsign: 'A', routeVariant }, l)));
      expect(hits.filter(Boolean)).toHaveLength(1);
    }
  });
});
