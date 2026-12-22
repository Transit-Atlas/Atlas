import { describe, expect, it } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { flattenPeriodHeadwayProps, pickTileRouteProperties } from '../pmtilesProps';
import { buildTileHeadwayFilterClause } from '../tileFilterExprs';
import { rowHasNoOwnTrips } from '../ownDepartures';

// CIV-6315 (#1912): Spokane 6's "Downtown Spokane Only" line runs four weekday trips (three from 6 to 8 AM, one after 11 PM)
// but drew grey over the route's every-30 line at midday: the route-wide "runs in this period" values let it through.
// A line with no trips of its own in a part of the day (rowHasNoOwnTrips, the card's CIV-5144 rule) isn't drawn there.
const downtownOnly = () => ({
  routeShortName: '6', day: 'Weekday', headsign: 'Downtown Spokane Only',
  stopOrder: ['A', 'B'],
  stopOwnDepartures: { A: { amPeak: 2, evening: 1, overnight: 1 }, B: { amPeak: 2, evening: 1, overnight: 1 } },
  headwayByPeriod: { amPeak: 30, midday: null },
  worstDirectionPeriodCoverageHeadway: { amPeak: 65, midday: 33 },
  routeRunsByPeriod: { amPeak: true, midday: true },
});
const drawn = (props: Record<string, unknown>, period: 'amPeak' | 'midday', maxHeadway = Infinity) => {
  const flat = { ...props }; flattenPeriodHeadwayProps(flat);
  const tile = pickTileRouteProperties(flat);
  return featureFilter(buildTileHeadwayFilterClause(period, maxHeadway) as never, {} as never).filter({ zoom: 12 } as never, { properties: tile } as never);
};

describe('a line with no trips of its own in a part of the day is not drawn there (CIV-6315)', () => {
  it('Spokane 6 "Downtown Spokane Only": hidden at midday, drawn in the AM peak, where it runs', () => {
    expect(rowHasNoOwnTrips(downtownOnly(), 'midday')).toBe(true);
    expect(drawn(downtownOnly(), 'midday')).toBe(false);
    expect(drawn(downtownOnly(), 'amPeak')).toBe(true);
  });

  it('hidden under a frequency grade too', () => {
    expect(drawn(downtownOnly(), 'midday', 60)).toBe(false);
  });

  it('the tile keeps only the true marks, and a tile built before them draws as before', () => {
    const flat: Record<string, unknown> = downtownOnly(); flattenPeriodHeadwayProps(flat);
    expect(pickTileRouteProperties(flat)).toMatchObject({ nt_midday: true });
    expect(pickTileRouteProperties(flat).nt_amPeak).toBeUndefined();
    const { stopOwnDepartures: _s, ...old } = downtownOnly();
    expect(drawn(old, 'midday')).toBe(true);
  });

  it('a line with a few trips of its own in the period still draws (only none hides it)', () => {
    const few = { ...downtownOnly(), stopOwnDepartures: { A: { midday: 1 }, B: { midday: 0 } } };
    expect(drawn(few, 'midday')).toBe(true);
  });
});
