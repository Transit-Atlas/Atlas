import { describe, expect, it } from 'vitest';
import { directionSplitsOf, mergeDirectionSplitRoutes } from '../directionSplitRoutes';

// Shapes of the #1285 sweep: BART publishes each line once per direction ("Yellow-S" Antioch to SFO,
// "Yellow-N" SFO to Antioch), on direction-specific platforms under one parent station; SEPTA's
// Chestnut Hill East and West are two lines, each run both ways, on different stations.
const route = (route_id: string, route_short_name: string, route_long_name: string, route_type = '1', route_color = 'FFFF33') =>
  ({ route_id, route_short_name, route_long_name, route_type, route_color });
const stations = ['ANTC', 'PITT', 'MONT', 'SFIA', 'MLBR'];
const stops = stations.flatMap(s => [
  { stop_id: `${s}-1`, stop_name: `${s} platform 1`, parent_station: s, stop_lat: '0', stop_lon: '0' },
  { stop_id: `${s}-2`, stop_name: `${s} platform 2`, parent_station: s, stop_lat: '0', stop_lon: '0' },
]);
function trips(routeId: string, dir: string, n: number, platform: '1' | '2', at = stations) {
  return Array.from({ length: n }, (_, i) => ({ trip: { trip_id: `${routeId}-${dir}-${i}`, route_id: routeId, service_id: 'wk', direction_id: dir }, platform, at }));
}
function feed(routes: ReturnType<typeof route>[], runs: ReturnType<typeof trips>[]) {
  const all = runs.flat();
  return {
    routes,
    stops,
    trips: all.map(r => r.trip),
    stopTimes: all.flatMap(r => r.at.map((s, i) => ({ trip_id: r.trip.trip_id, stop_id: `${s}-${r.platform}`, stop_sequence: String(i + 1) }))),
    fareRules: [{ fare_id: 'f', route_id: 'Y-N' }],
  } as never;
}

describe('direction-split routes (#1285)', () => {
  it('BART Yellow: the two direction routes become one route "Yellow" with both directions', () => {
    const gtfs = feed(
      [route('Y-S', 'Yellow-S', "Antioch to SF Int'l Airport SFO/Millbrae"), route('Y-N', 'Yellow-N', "Millbrae/SF Int'l SFO to Antioch")],
      // Yellow-N runs some trips the other way (60 of 379 in the feed); its dominant direction still decides.
      [trips('Y-S', '1', 10, '1'), trips('Y-N', '0', 8, '2'), trips('Y-N', '1', 2, '1')],
    );
    const { gtfs: out, merged } = mergeDirectionSplitRoutes(gtfs) as { gtfs: any; merged: any[] };
    expect(merged).toEqual([{ base: 'Yellow', keptRouteId: 'Y-N', mergedRouteId: 'Y-S', overlap: 1, keptShortName: 'Yellow-N', mergedShortName: 'Yellow-S' }]);
    // CIV-1275: the artifact records the halves' old keys for History.
    expect(directionSplitsOf(merged)).toEqual([{ base: 'Yellow', halves: ['Yellow-N', 'Yellow-S'] }]);
    expect(out.routes).toEqual([expect.objectContaining({ route_id: 'Y-N', route_short_name: 'Yellow', route_long_name: "Millbrae/SF Int'l SFO ↔ Antioch" })]);
    expect(new Set(out.trips.map((t: any) => t.route_id))).toEqual(new Set(['Y-N']));
    // Each half is one travel direction: Yellow-N's two trips labelled direction 1 run its way too.
    expect(out.trips.filter((t: any) => t.direction_id === '1').map((t: any) => t.trip_id)).toEqual(Array.from({ length: 10 }, (_, i) => `Y-S-1-${i}`));
    expect(out.trips.filter((t: any) => t.direction_id === '0')).toHaveLength(10);
    expect(out.fareRules).toEqual([{ fare_id: 'f', route_id: 'Y-N' }]);
  });

  it('legitimate: BART Bus Bridge A and B (no direction suffix) are left alone', () => {
    const gtfs = feed(
      [route('BB-A', 'BridgeA', 'Bus Bridge', '3', '000000'), route('BB-B', 'BridgeB', 'Bus Bridge', '3', '000000')],
      [trips('BB-A', '0', 4, '1'), trips('BB-B', '1', 4, '2')],
    );
    expect(mergeDirectionSplitRoutes(gtfs).merged).toEqual([]);
  });

  it('legitimate: SEPTA Chestnut Hill East and West stay two lines (each runs both ways, different stations)', () => {
    const east = ['ANTC', 'PITT', 'MONT'], west = ['SFIA', 'MLBR', 'MONT'];
    const gtfs = feed(
      [route('CHE', 'CHE', 'Chestnut Hill East Line', '2', 'FF0000'), route('CHW', 'CHW', 'Chestnut Hill West Line', '2', 'FF0000')],
      [trips('CHE', '0', 4, '1', east), trips('CHE', '1', 4, '2', east), trips('CHW', '0', 4, '1', west), trips('CHW', '1', 4, '2', west)],
    );
    expect(mergeDirectionSplitRoutes(gtfs).merged).toEqual([]);
  });

  it('legitimate: one-way routes that share under 0.8 of their stations stay apart (Sudbury 1S and 1N)', () => {
    const gtfs = feed(
      [route('1S', '1S', 'Main Line South End', '3', '0000FF'), route('1N', '1N', 'Main Line New Sudbury', '3', '0000FF')],
      [trips('1S', '0', 4, '1', ['ANTC', 'PITT', 'MONT']), trips('1N', '1', 4, '2', ['MONT', 'SFIA', 'MLBR'])],
    );
    expect(mergeDirectionSplitRoutes(gtfs).merged).toEqual([]);
  });

  it('legitimate: a pair running the same direction, or of different colors, stays apart', () => {
    const same = feed([route('A', 'Red-N', 'x'), route('B', 'Red-S', 'y')], [trips('A', '0', 4, '1'), trips('B', '0', 4, '2')]);
    expect(mergeDirectionSplitRoutes(same).merged).toEqual([]);
    const colors = feed([route('A', 'Red-N', 'x'), route('B', 'Red-S', 'y', '1', '00FF00')], [trips('A', '0', 4, '1'), trips('B', '1', 4, '2')]);
    expect(mergeDirectionSplitRoutes(colors).merged).toEqual([]);
  });

  it('LADOT DASH Hollywood: the clockwise and counterclockwise loops become one route "Hollywood", clockwise direction 0', () => {
    const loop = (id: string, dir: string, n: number, at: string[]) => trips(id, dir, n, '1', at);
    const gtfs = feed(
      [route('564', 'Hollywood Clockwise', 'DASH Hollywood Clockwise', '3', '00ADC5'), route('565', 'Hollywood Counterclockwise', 'DASH Hollywood Counterclockwise', '3', '7DD0DE')],
      // Both loops are direction 0 and mostly serve different curbs.
      [loop('564', '0', 4, ['ANTC', 'PITT', 'MONT']), loop('565', '0', 4, ['MONT', 'SFIA', 'MLBR'])],
    );
    const { gtfs: out, merged } = mergeDirectionSplitRoutes(gtfs) as { gtfs: any; merged: any[] };
    expect(merged.map(m => [m.base, m.keptRouteId, m.mergedRouteId])).toEqual([['Hollywood', '564', '565']]);
    expect(out.routes).toEqual([expect.objectContaining({ route_id: '564', route_short_name: 'Hollywood', route_long_name: 'DASH Hollywood' })]);
    expect(out.trips.filter((t: any) => t.direction_id === '0').map((t: any) => t.trip_id)).toEqual(Array.from({ length: 4 }, (_, i) => `564-0-${i}`));
    expect(out.trips.filter((t: any) => t.direction_id === '1').map((t: any) => t.trip_id)).toEqual(Array.from({ length: 4 }, (_, i) => `565-0-${i}`));
  });

  it('a "Counter-Clockwise" spelling pairs too (LADOT Pacoima)', () => {
    const gtfs = feed([route('a', 'Pacoima Clockwise', 'x', '3', 'EB6559'), route('b', 'Pacoima Counter-Clockwise', 'y', '3', 'F7AB9C')], [trips('a', '0', 2, '1'), trips('b', '0', 2, '2')]);
    expect(mergeDirectionSplitRoutes(gtfs).merged.map(m => m.base)).toEqual(['Pacoima']);
  });

  it('legitimate: a lone "Clockwise" route with no partner stays as it is', () => {
    const gtfs = feed([route('a', 'Midtown Clockwise', 'DASH Midtown Clockwise', '3', 'BFAD00')], [trips('a', '0', 4, '1')]);
    expect(mergeDirectionSplitRoutes(gtfs).merged).toEqual([]);
  });

  it('legitimate: loops named clockwise only in the long name keep their route numbers (SD MTS 201 and 202 Super Loop)', () => {
    const gtfs = feed(
      [route('201', '201', 'Super Loop - Counterclockwise', '3', 'CC0000'), route('202', '202', 'Super Loop - Clockwise', '3', 'CC0000')],
      [trips('201', '1', 4, '1'), trips('202', '0', 4, '2')],
    );
    expect(mergeDirectionSplitRoutes(gtfs).merged).toEqual([]);
  });
});

describe('unnumbered routes named by their two ends in opposite order (CIV-5284, #1643)', () => {
  // WSF: route 37 "Bainbridge Island - Seattle" and 73 "Seattle - Bainbridge Island", no short name, no direction_id
  // (synthesis gives both direction 0), each sailing one way between the same two terminals.
  const ferry = (route_id: string, route_long_name: string, route_short_name = '') => ({ route_id, route_short_name, route_long_name, route_type: '4', agency_id: '95' });
  const terminals = [
    { stop_id: 'bain', stop_name: 'Bainbridge Island', stop_lat: '0', stop_lon: '0' },
    { stop_id: 'sea', stop_name: 'Seattle', stop_lat: '0', stop_lon: '0' },
    { stop_id: 'kin', stop_name: 'Kingston', stop_lat: '0', stop_lon: '0' },
  ];
  const sail = (routeId: string, n: number, from: string, to: string) => Array.from({ length: n }, (_, i) => ({ trip_id: `${routeId}-${i}`, route_id: routeId, service_id: 'wk', direction_id: '0', from, to }));
  const ferryFeed = (routes: ReturnType<typeof ferry>[], runs: ReturnType<typeof sail>[], synthesized: string[] = []) => {
    const all = runs.flat();
    return {
      routes, stops: terminals,
      trips: all.map(({ from: _f, to: _t, ...t }) => t),
      stopTimes: all.flatMap(t => [{ trip_id: t.trip_id, stop_id: t.from, stop_sequence: '1' }, { trip_id: t.trip_id, stop_id: t.to, stop_sequence: '2' }]),
      synthesizedDirectionRouteIds: new Set(synthesized),
    } as never;
  };

  it('WSF Seattle-Bainbridge: the two one-way routes become one route with both directions', () => {
    const gtfs = ferryFeed([ferry('37', 'Bainbridge Island - Seattle'), ferry('73', 'Seattle - Bainbridge Island')],
      [sail('37', 23, 'bain', 'sea'), sail('73', 23, 'sea', 'bain')], ['37', '73']);
    const { gtfs: out, merged } = mergeDirectionSplitRoutes(gtfs) as { gtfs: any; merged: any[] };
    expect(merged).toEqual([{ base: '37', keptRouteId: '37', mergedRouteId: '73', overlap: 1, keptShortName: '37', mergedShortName: '73' }]);
    expect(out.routes).toEqual([expect.objectContaining({ route_id: '37', route_short_name: '', route_long_name: 'Bainbridge Island ↔ Seattle' })]);
    expect(out.trips.filter((t: any) => t.trip_id.startsWith('37-')).every((t: any) => t.route_id === '37' && t.direction_id === '0')).toBe(true);
    expect(out.trips.filter((t: any) => t.trip_id.startsWith('73-')).every((t: any) => t.route_id === '37' && t.direction_id === '1')).toBe(true);
    expect(out.synthesizedDirectionRouteIds).toEqual(new Set());
  });

  it('keeps the same id, name and direction 0 when a new file lists the pair the other way round (CIV-7806)', () => {
    const routes = [ferry('37', 'Bainbridge Island - Seattle'), ferry('73', 'Seattle - Bainbridge Island')];
    const run = (order: typeof routes) => mergeDirectionSplitRoutes(ferryFeed(order, [sail('37', 23, 'bain', 'sea'), sail('73', 23, 'sea', 'bain')], ['37', '73']));
    expect(run([...routes].reverse())).toEqual(run(routes));
  });

  it('keeps numbered reversed-name pairs apart: two route numbers are two routes (NYCT B43/B48)', () => {
    const gtfs = ferryFeed([ferry('37', 'Bainbridge Island - Seattle', 'B43'), ferry('73', 'Seattle - Bainbridge Island', 'B48')],
      [sail('37', 5, 'bain', 'sea'), sail('73', 5, 'sea', 'bain')]);
    expect(mergeDirectionSplitRoutes(gtfs).merged).toEqual([]);
  });

  it('keeps a route that already runs both ways, and routes on different terminals, apart', () => {
    const both = ferryFeed([ferry('37', 'Bainbridge Island - Seattle'), ferry('73', 'Seattle - Bainbridge Island')],
      [sail('37', 5, 'bain', 'sea'), sail('37', 5, 'sea', 'bain').map(t => ({ ...t, trip_id: `${t.trip_id}b`, direction_id: '1' })), sail('73', 5, 'sea', 'bain')]);
    expect(mergeDirectionSplitRoutes(both).merged).toEqual([]);
    const elsewhere = ferryFeed([ferry('37', 'Bainbridge Island - Seattle'), ferry('73', 'Seattle - Bainbridge Island')],
      [sail('37', 5, 'bain', 'sea'), sail('73', 5, 'kin', 'bain')]);
    expect(mergeDirectionSplitRoutes(elsewhere).merged).toEqual([]);
  });
});
