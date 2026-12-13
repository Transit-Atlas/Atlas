import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { SHARED_LINE_BRANCHING_ONLY_AGENCIES } from '../../../shared/routeCardModel';
import oc40json from './fixtures/octranspo-40-weekday-civ3965.json';

// OC Transpo 40 weekday (release-mx9g1u6i), geometry cut to two points. Northbound (direction 0) is one pattern to St-Laurent;
// southbound (direction 1) branches to Elmvale and Greenboro.
const oc40 = (oc40json as unknown as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);
const relabelled = (slug: string) => oc40.map(d => ({ ...d, agencySlug: slug }) as ShapeProperties);

function group(directions: ShapeProperties[], period: TimePeriod, dirId: number) {
  const current = { routeShortName: '40', routeLongName: '', directions };
  const model = buildRouteCardModel({
    directions, routeShortName: '40', routeLongName: '', directionGroups: buildDirectionGroups(current, period),
    agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  });
  return model.groups.find(g => g.dirId === dirId)!;
}

describe('CIV-3965: the Shared stretch line shows only in a direction that branches, for OC Transpo only', () => {
  it('the set holds OC Transpo', () => {
    expect([...SHARED_LINE_BRANCHING_ONLY_AGENCIES]).toEqual(['octranspo']);
  });

  it('OC Transpo 40 toward St-Laurent (one row, one destination) has no Shared stretch line', () => {
    for (const period of ['amPeak', 'midday'] as TimePeriod[]) {
      const g = group(oc40, period, 0);
      expect(g.rows.map(r => r.label)).toEqual(['to St-Laurent']);
      expect(g.shared).toBeNull();
    }
  });

  it('OC Transpo 40 toward Elmvale and Greenboro (branches) keeps its Shared stretch line', () => {
    expect(group(oc40, 'midday', 1).shared).toMatchObject({ headway: 15 });
  });

  it('the same features under another agency keep the line toward St-Laurent', () => {
    for (const period of ['amPeak', 'midday'] as TimePeriod[]) {
      const g = group(relabelled('other-agency'), period, 0);
      expect(g.rows.map(r => r.label)).toEqual(['to St-Laurent']);
      expect(g.shared).not.toBeNull();
    }
  });
});
