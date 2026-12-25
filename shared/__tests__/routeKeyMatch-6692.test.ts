import { describe, expect, it } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { routeKeyMatchExpression } from '../tileFilterExprs';
import { buildRouteKey } from '../routeKey';

// CIV-6692 (#2001): the map's filter and its paint match a route by this one expression. The filter used to compare the
// tiles' branched key itself, so Ride On's Flash Orange, keyed on its card without its branch, matched nothing.
const matches = (key: string, properties: Record<string, unknown>) =>
  featureFilter(routeKeyMatchExpression(key) as never, {} as never).filter({ zoom: 12 } as never, { properties } as never);
const orange = { agencySlug: 'rideon', routeId: '9129', routeBranch: 'Orange' };
const blue = { agencySlug: 'rideon', routeId: '9129' };

describe('a route key on the map (CIV-6692)', () => {
  it('without a branch matches every line of the route, and no other route', () => {
    const key = buildRouteKey('rideon', '9129');
    expect([orange, blue].map(p => matches(key, p))).toEqual([true, true]);
    expect(matches(key, { ...blue, routeId: '55' })).toBe(false);
    expect(matches(key, { ...blue, agencySlug: 'ttc' })).toBe(false);
  });

  it('with a branch matches that branch only', () => {
    const key = buildRouteKey('rideon', '9129', 'Orange');
    expect([orange, blue].map(p => matches(key, p))).toEqual([true, false]);
  });
});
