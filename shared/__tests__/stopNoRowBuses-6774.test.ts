import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { ShapeProperties } from '../cardTypes';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { noRowBusesLeave } from '../stopOwnTripsRows';
import { buildStopRoutes, stopRowHeadway } from '../stopRoutes';

// CIV-6774 (Atlas-Internal#2025): a stop card lists a destination only where its own buses leave from the stop. Features from the
// live release (release-mxxwrg8t), cut to the stop.
const load = (name: string) => JSON.parse(readFileSync(join(__dirname, `fixtures/${name}.json`), 'utf8')).features;

function rowsAt(features: any[], slug: string, stopId: string, day: string, period: 'amPeak' | 'midday') {
  normalizeRouteFilterFeatures(features);
  const routes = buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set([stopId]) },
    routesByAgency: { [slug]: new Set([features[0].properties.routeId]) },
    layers: { [slug]: { type: 'FeatureCollection', features } },
    day,
    period,
  });
  return Object.fromEntries(routes.flatMap(r => r.branches.map(b => [`${b.directionId} ${b.headsign}`, stopRowHeadway(b, period)])));
}

describe('a stop card leaves off a destination none of whose buses leave from the stop (CIV-6774)', () => {
  // Both destinations are drawn as the same whole loop; all 11 weekday buses at stop 124 are Inbound.
  it.each(['amPeak', 'midday'] as const)('Texarkana 1 at 124, weekday %s: Inbound only', period => {
    expect(rowsAt(load('texarkana-1-weekday-124-6774'), 'texarkana', '124', 'Weekday', period)).toEqual({ '0 Inbound': 60 });
  });

  // 10940 is off the row's drawn line (the 51 branch, folded into the row drawn on the 51A), so its buses there were never counted:
  // 20 Saturday trips to Parma TC leave from it.
  it('legitimate: GCRTA 51 to Parma TC stays at 10940, a stop off its drawn line with no count', () => {
    expect(Object.keys(rowsAt(load('gcrta-51-saturday-10940-6774'), 'gcrta', '10940', 'Saturday', 'midday'))).toContain('1 Parma TC');
  });
});

describe('noRowBusesLeave', () => {
  const row = (p: Partial<ShapeProperties>) => ({ stopOrder: ['a', 'b'], stopHeadways: { a: 30, b: 30 }, stopOwnDepartures: { a: { midday: 6 } }, ...p }) as unknown as ShapeProperties;
  it('is true at a stop of the line with no count, and where the trips only arrive', () => {
    expect(noRowBusesLeave(row({}), 'b')).toBe(true);
    expect(noRowBusesLeave(row({ arriveOnlyStops: ['a'] }), 'a')).toBe(true);
  });
  it('legitimate: is false with a count, off the line, with a lone trip, or with no counts at all (older data)', () => {
    expect(noRowBusesLeave(row({}), 'a')).toBe(false);
    expect(noRowBusesLeave(row({}), 'c')).toBe(false);
    expect(noRowBusesLeave(row({ stopLoneDepartures: { b: [400] } }), 'b')).toBe(false);
    expect(noRowBusesLeave(row({ stopOwnDepartures: undefined }), 'b')).toBe(false);
  });
});
