import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import type { TimePeriod } from '../../../shared/cardTypes';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import { markBranchLinesUnderNoNumberTrunk } from '../../../shared/branchLinesUnderNoNumberTrunk';
import brampton from '../../../config/agencies/brampton.json';
import translink from '../../../config/agencies/translink.json';
import brampton5 from './fixtures/brampton-5-weekday-civ4956.json';
import translink314 from './fixtures/translink-314-weekday-civ4956.json';
import translink321 from './fixtures/translink-321-saturday-civ4956.json';

/**
 * CIV-4956 (Atlas-Internal #1365). Fixtures: each route-day's line features from the 2026-12-09 release, with the agency's
 * branchLinesUnderNoNumberTrunk setting stamped from config as the pipeline does.
 * Pick 1 (Ryan, 2026-12-10): buses that start partway get their own "from X" row even when the direction already has a branch row.
 * Pick 2 (Ryan, 2026-12-10): TransLink 314 joins the CIV-3777 branch-rows setting, by route.
 */
const lines = (fc: unknown, listed: string[] | undefined, period: TimePeriod) => {
  const features = structuredClone((fc as GeoJSON.FeatureCollection).features);
  markBranchLinesUnderNoNumberTrunk(features as never, listed);
  normalizeRouteFilterFeatures(features);
  const feats = features.map(f => f.properties as unknown as ShapeProperties);
  const route = { routeShortName: feats[0].routeShortName ?? null, routeLongName: feats[0].routeLongName ?? null, directions: routeCardDirectionOrder(feats, period) };
  const model = buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: features,
    period, maxHeadway: Infinity, nightView: false, stableColors: true, hideSpan: false,
  });
  return model.groups.flatMap(g => g.rows.map(r => {
    const v = r.display(null).value;
    return { dir: g.dirId, label: r.label, headway: v.shownHeadway ?? v.headway ?? null, edge: v.edgeText ?? null };
  }));
};

describe('starting legs keep their own "from" row beside a branch row (CIV-4956 pick 1)', () => {
  it('Brampton 5 weekday evening: the Gore Meadows starts get a row beside "to Bovaird West"', () => {
    const rows = lines(brampton5, brampton.branchLinesUnderNoNumberTrunk, 'evening').filter(r => r.dir === 1);
    expect(rows.map(r => r.label)).toEqual(['to Bovaird West', 'from Gore Meadows CC - Route 5A/35 NB Stop']);
    expect(rows[1]).toMatchObject({ headway: 71, edge: 'every 71 min until 9:31 PM' });
  });

  it('TransLink 321 Saturday AM peak: the King George Blvd starts get a row beside "to Surrey Central"', () => {
    const rows = lines(translink321, translink.branchLinesUnderNoNumberTrunk, 'amPeak').filter(r => r.dir === 0);
    expect(rows.map(r => r.label)).toEqual(['to Surrey Central', 'from Northbound King George Blvd @ 1100 Block']);
    expect(rows[1].headway).toBe(42);
  });
});

describe('TransLink 314 joins the branch-rows setting, by route (CIV-4956 pick 2)', () => {
  it('lists route 314 only', () => {
    expect(translink.branchLinesUnderNoNumberTrunk).toEqual(['314']);
  });

  it('weekday AM peak: the River Rd starts read their own row under the no-number shared stretch', () => {
    const row = lines(translink314, translink.branchLinesUnderNoNumberTrunk, 'amPeak').find(r => r.label === 'from Eastbound River Rd @ Centre St');
    expect(row).toMatchObject({ dir: 0, headway: 40 });
  });

  it('without the setting the same card has no River Rd row', () => {
    expect(lines(translink314, undefined, 'amPeak').some(r => r.label.includes('River Rd'))).toBe(false);
  });
});
