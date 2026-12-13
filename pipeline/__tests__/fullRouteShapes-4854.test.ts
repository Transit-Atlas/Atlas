import { describe, expect, it } from 'vitest';
import { fullRouteShapeKeys } from '../fullRouteShapes';
import { buildShapeSelectionContext } from '../shape-selection';
import type { GtfsData, GtfsRoute } from '../../types/gtfs';

// CIV-4854: Ryan kept the 75% short-turn cut-off and asked to fix the full-route versions under it one by one. Broome 7's
// 7otb_No_AR is 0.707 of the longest shape but runs the same ends under the same headsign; named in the agency's config, it
// is read with the rest. Everything else keeps the cut-off.
function feed(): GtfsData {
  // Straight lines north from one point: full 0.10 deg, noAR 0.07 (0.70 of full), late 0.035.
  const line = (id: string, dLat: number) => ({ id, points: [[43, -76], [43 + dLat, -76]] });
  const trips: any[] = []; const stopTimes: any[] = [];
  const add = (shape: string, n: number) => { for (let i = 0; i < n; i++) {
    const id = `${shape}-${i}`;
    trips.push({ trip_id: id, route_id: 'r', service_id: 'S', direction_id: '0', trip_headsign: 'Oakdale Commons', shape_id: shape });
    ['a', 'b'].forEach((stop, seq) => stopTimes.push({ trip_id: id, stop_id: stop, stop_sequence: String(seq + 1), arrival_time: '08:00:00', departure_time: '08:00:00' }));
  } };
  add('full', 11); add('noAR', 27); add('late', 2);
  return {
    agencies: [], routes: [{ route_id: 'r', route_short_name: '7', route_type: '3' }], trips, stopTimes, calendar: [], calendarDates: [],
    shapes: [line('full', 0.1), line('noAR', 0.07), line('late', 0.035)],
    stops: [{ stop_id: 'a', stop_name: 'BC Junction', stop_lat: '43', stop_lon: '-76' }, { stop_id: 'b', stop_name: 'Oakdale Commons', stop_lat: '43.1', stop_lon: '-76' }],
  } as unknown as GtfsData;
}

describe('fullRouteShapes (CIV-4854): a hand-checked full-route version under the short-turn cut-off is read', () => {
  const route = { route_id: 'r', route_short_name: '7', route_type: '3' } as GtfsRoute;
  const build = (rows?: Parameters<typeof fullRouteShapeKeys>[1]) => {
    const g = feed();
    return buildShapeSelectionContext(g, new Map([['r', route]]), new Set(['S']), new Map([['Weekday', new Set(['S'])], ['Saturday', new Set<string>()], ['Sunday', new Set<string>()]] as const), 'broome', new Set(), fullRouteShapeKeys(g.routes, rows));
  };
  it('without a row the 0.7 shape is a short turn; the fallback reads the busiest', () => {
    expect([...build().routeDirToAnalysisShapes.get('r::0')!].sort()).toEqual(['noAR']);
  });
  it('the named shape is read beside the full one; the unnamed short turn stays out', () => {
    expect([...build([{ routeShortName: '7', directionId: 0, shapes: ['noAR', 'full'] }]).routeDirToAnalysisShapes.get('r::0')!].sort()).toEqual(['full', 'noAR']);
  });
  it('a row for another route or direction, or a shape the feed lacks, changes nothing', () => {
    expect([...build([{ routeShortName: '7', directionId: 1, shapes: ['late'] }, { routeShortName: '8', directionId: 0, shapes: ['late'] }, { routeShortName: '7', directionId: 0, shapes: ['gone'] }])
      .routeDirToAnalysisShapes.get('r::0')!].sort()).toEqual(['noAR']);
  });
});
