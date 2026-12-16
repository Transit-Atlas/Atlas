import { describe, expect, it } from 'vitest';
import { buildOverviewRoutes } from '../build-pmtiles';
import { prepareAgencyRouteFeaturesForTiles, type RouteFeatureForTiles } from '../prepareAgencyRoutesForTiles';
import { HEADWAY_TIERS, PERIOD_KEYS } from '../../shared/config';
import { pickOverviewRouteProperties, pickTileRouteProperties } from '../../shared/pmtilesProps';
import {
  evaluateMapFilter, featurePassesHeadwayFilter, routeFilterColourHeadway, routeFilterHeadway, routeFilterTileProps, type HeadwayFilterPeriod,
} from '../../shared/routeHeadwayFilter';
import { tileLimitedServiceExpr, tileShownByIrregularFilterExpr } from '../../shared/tileFilterExprs';
import routeFeatures from '../../src/utils/__tests__/fixtures/ttc-505-routes.json';
import tileFeatures from '../../src/hooks/__tests__/fixtures/route-filter-parity.json';

describe('overview tiles keep the keys their filter reads (#899)', () => {
  it('keeps worstDirectionMiddayCap, so a capped route also fails the all-day filter at z<=7', () => {
    const [route] = buildOverviewRoutes([{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[-79.4, 43.7], [-79.3, 43.8]] },
      properties: { agencySlug: 'x', routeId: '1', worstDirectionHeadway: 20, worstDirectionMiddayCap: 999999, directionMiddayWait: null, stopOrder: ['a'] },
    } as any]);
    expect(route.properties).toMatchObject({ worstDirectionHeadway: 20, worstDirectionMiddayCap: 999999 });
    expect(route.properties).not.toHaveProperty('stopOrder');
  });

  it('keeps tv_, ewf_, routeHasLimitedDirection and bookingRequired, which the filter and colour read on both layers', () => {
    const [route] = buildOverviewRoutes([{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[-79.4, 43.7], [-79.3, 43.8]] },
      properties: {
        agencySlug: 'ttc', routeId: '507',
        tv_midday: 8, rv_midday: 25, ewf_midday: 4,
        routeHasLimitedDirection: true, bookingRequired: true,
        stopOrder: ['a'],
      },
    } as any]);
    expect(route.properties).toMatchObject({
      tv_midday: 8, rv_midday: 25, ewf_midday: 4,
      routeHasLimitedDirection: true, bookingRequired: true,
    });
    expect(route.properties).not.toHaveProperty('stopOrder');
  });

  it('leaves out only what no filter or colour reads, and a trunk value equal to the route value', () => {
    const picked = pickOverviewRouteProperties({
      agencySlug: 'ttc', routeId: '507', day: 'Weekday', headway: 25, agencyName: 'TTC', headsign: 'Long Branch',
      rv_midday: 8, tv_midday: 8, rv_late: 25, tv_late: 10, ewf_late: 4, ppl_late: true, stopOrder: ['a'],
    });
    expect(picked).toEqual({
      agencySlug: 'ttc', routeId: '507', day: 'Weekday', headway: 25, rv_midday: 8, rv_late: 25, tv_late: 10, ewf_late: 4,
    });
  });

  it('reads the same as the detailed tiles at every period and limit, on real routes (CIV-6207)', () => {
    const fixtures = [...(tileFeatures as Array<Record<string, unknown>>).map(p => pickTileRouteProperties(routeFilterTileProps(structuredClone(p)))),
      ...prepareAgencyRouteFeaturesForTiles(structuredClone(routeFeatures.features) as RouteFeatureForTiles[], 'ttc').map(f => f.properties ?? {})];
    // A trunk faster than its branches, an edge-wait mask, a limited direction and a booked route, on every real route too.
    const marked = fixtures.map(p => ({ ...p, rv_midday: 25, tv_midday: 8, rr_midday: true, ewf_midday: 4, routeHasLimitedDirection: true, bookingRequired: true }));
    const read = (props: Record<string, unknown>) => ({
      limited: evaluateMapFilter(tileLimitedServiceExpr(), props),
      irregular: evaluateMapFilter(tileShownByIrregularFilterExpr(), props),
      // what the mode filter reads (modes.ts); the test evaluator has no to-number
      mode: [props.bookingRequired, props.agencySlug, props.routeType, props.routeShortName, props.routeLongName],
      periods: (['all', ...PERIOD_KEYS] as HeadwayFilterPeriod[]).flatMap(period => [false, true].map(trunk => [
        routeFilterHeadway(props, period, trunk), routeFilterColourHeadway(props, period, trunk),
        ...HEADWAY_TIERS.map(t => featurePassesHeadwayFilter(props, period, t.max, trunk)),
      ])),
    });
    expect(fixtures.length).toBeGreaterThan(0);
    for (const props of [...fixtures, ...marked]) expect(read(pickOverviewRouteProperties(props))).toEqual(read(props));
  });
});
