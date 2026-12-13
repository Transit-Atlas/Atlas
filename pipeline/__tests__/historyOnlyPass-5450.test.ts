/**
 * CIV-5450: the weekly refresh builds a new History period from the map's features, which leave King County Metro's
 * streetcars out (CIV-1951, so the map doesn't draw them twice). A second pass reads only those routes, for History.
 */
import { describe, expect, it } from 'vitest';
import { filterGtfsToShortNames } from '../filterGtfs';
import { historyOnlyExcludedConfig, withHistoryOnlyFeatures } from '../historyFeedConfig';

describe('History-only pass over the routes the map excludes (CIV-5450)', () => {
  it('keeps only the named routes, with their trips', () => {
    const gtfs = {
      routes: [{ route_id: 'a', route_short_name: 'South Lake Union Streetcar' }, { route_id: 'b', route_short_name: '40' }],
      trips: [{ trip_id: 't1', route_id: 'a', service_id: 's' }, { trip_id: 't2', route_id: 'b', service_id: 's' }],
      stopTimes: [{ trip_id: 't1' }, { trip_id: 't2' }], shapes: [], frequencies: [], calendarDates: [], calendar: [{ service_id: 's' }],
    } as never;
    const kept = filterGtfsToShortNames(gtfs, ['South Lake Union Streetcar']) as { routes: Array<{ route_id: string }>; trips: Array<{ trip_id: string }> };
    expect(kept.routes.map(r => r.route_id)).toEqual(['a']);
    expect(kept.trips.map(t => t.trip_id)).toEqual(['t1']);
  });

  it('only a flagged agency gets the pass, over its excluded routes, main feed only', () => {
    const kcm = { slug: 'kingcountymetro', excludeRouteShortNames: ['South Lake Union Streetcar', 'First Hill Streetcar'], historyKeepsExcludedRoutes: true, supplementalFeedUrls: ['x'] };
    const pass = historyOnlyExcludedConfig(kcm)!;
    expect(pass.onlyRouteShortNames).toEqual(['South Lake Union Streetcar', 'First Hill Streetcar']);
    expect(pass.supplementalFeedUrls).toEqual([]);
    expect('excludeRouteShortNames' in pass).toBe(false);
    expect(historyOnlyExcludedConfig({ slug: 'x', excludeRouteShortNames: ['Shuttle'] })).toBeNull();
  });

  it('adds the pass\'s features after the main feed\'s, so each feed still splits by count', () => {
    const out = withHistoryOnlyFeatures(['m1', 'm2', 's1'], [{ url: null, count: 2 }, { url: 'rail', count: 1 }], ['x1']);
    expect(out.features).toEqual(['m1', 'm2', 'x1', 's1']);
    expect(out.featureSources).toEqual([{ url: null, count: 3 }, { url: 'rail', count: 1 }]);
    expect(withHistoryOnlyFeatures(['m1'], [{ url: null, count: 1 }], []).features).toEqual(['m1']);
  });
});
