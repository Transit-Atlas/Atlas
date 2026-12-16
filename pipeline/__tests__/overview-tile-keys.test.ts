import { describe, expect, it } from 'vitest';
import { buildOverviewRoutes } from '../build-pmtiles';
import { pickTileRouteProperties } from '../../shared/pmtilesProps';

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

  it('carries exactly the shared tile property set, so the list cannot drift from the detailed tiles again', () => {
    const properties = {
      agencySlug: 'ttc', routeId: '507', routeShortName: '507', routeType: 3, day: 'Weekday',
      tier: '10', serviceClass: 'regular', headway: 25, bookingRequired: true,
      routeHasLimitedDirection: true, ppl_late: true,
      tv_midday: 8, rv_midday: 25, ewf_amPeak: 2, hph_midday: 11, srv_midday: 15,
      stopOrder: ['a'], directionMiddayWait: 3,
    };
    const [route] = buildOverviewRoutes([{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[-79.4, 43.7], [-79.3, 43.8]] },
      properties: { ...properties },
    } as any]);
    expect(route.properties).toEqual(pickTileRouteProperties(properties));
  });
});
