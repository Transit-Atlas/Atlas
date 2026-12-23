import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { SHARED_LINE_BRANCHING_ONLY_AGENCIES } from '../../../shared/routeCardModel';
import { rowIrregularInPeriod } from '../../../shared/rowHeadwayRules';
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

describe('CIV-6260: the Shared stretch line names only the buses its figure counts', () => {
  // The 40 toward Elmvale and Greenboro, as if the buses to Elmvale were the 40A.
  const lettered = (change: (d: ShapeProperties) => Partial<ShapeProperties> = () => ({})) => oc40.map(d => ({
    ...d, ...(/Elmvale/.test(d.headsign ?? '') ? { branchCode: '40A', ...change(d) } : {}),
  }) as ShapeProperties);

  it('names both where they run the same stretch', () => {
    expect(group(lettered(), 'midday', 1).shared?.label).toBe('Shared stretch of 40 and 40A');
  });

  it('CIV-6814: its hover carries every branch it names, one with an irregular row too', () => {
    const rows = lettered(d => ({
      headwayByPeriod: { ...d.headwayByPeriod!, midday: null }, headwayByPeriodSustained: { ...d.headwayByPeriodSustained!, midday: false },
      periodCoverageHeadway: { ...d.periodCoverageHeadway!, midday: 178 },
    } as Partial<ShapeProperties>));
    expect(rowIrregularInPeriod(rows.find(d => d.branchCode === '40A')!, 'midday')).toBe(true);
    const shared = group(rows, 'midday', 1).shared!;
    expect(shared.label).toBe('Shared stretch of 40 and 40A');
    expect(shared.hover.headsigns!.some(h => /Elmvale/.test(h))).toBe(true);
    expect(shared.hover.headsigns!.some(h => /Greenboro/.test(h))).toBe(true);
  });

  it("names none where the lettered bus is a route of its own, with its own stretch (Richmond's 1A beside the 1)", () => {
    const own = lettered(d => ({ routeId: `${d.routeId}A`, stretchMeta: { ...d.stretchMeta!, main: { ...d.stretchMeta!.main!, refStop: 'other', trips: 9 } } }));
    expect(group(own, 'midday', 1).shared?.label).toBe('Shared stretch');
  });

  it('names none at an agency whose settings turn it off', () => {
    expect(group(lettered().map(d => ({ ...d, branchLetter: false }) as ShapeProperties), 'midday', 1).shared?.label).toBe('Shared stretch');
  });

  it('leaves out a lettered bus that serves under half of the stretch', () => {
    expect(group(lettered(() => ({ trunkStopMask: '1,*30' })), 'midday', 1).shared?.label).toBe('Shared stretch');
  });
});
