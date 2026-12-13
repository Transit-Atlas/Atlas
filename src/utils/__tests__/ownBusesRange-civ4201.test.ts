import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { OWN_BUSES_RANGE_ROUTES, OWN_BUSES_RANGE_RULE } from '../../../shared/routeCardRowValue';
import { frequencyText } from '../../../shared/frequencyDisplay';
import { PUBLIC_TIER_MAXES } from '../../../shared/rules/frequency';
import xp1json from './fixtures/carta-xp1-civ4201.json';
import it9x from './fixtures/intercitytransit-9x-weekday.json';
import rtd15 from './fixtures/rtd-15-weekday.json';
import go40 from './fixtures/go-40-weekday.json';
import broome35 from './fixtures/broome-35-saturday.json';

// CARTA XP1 (release-mx9g1u6i), geometry cut to two points. Toward James Island, weekday AM peak: the stretch reads every 28 at
// Calhoun at St Philip, where two short trips (8:17 and 8:43) pass, while its own buses reach James Island every 32.
const xp1 = (xp1json as unknown as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);
const under = (slug: string) => xp1.map(d => ({ ...d, agencySlug: slug }) as ShapeProperties);

function rows(directions: ShapeProperties[], period: TimePeriod) {
  const current = { routeShortName: 'XP1', routeLongName: '', directions };
  const model = buildRouteCardModel({
    directions, routeShortName: 'XP1', routeLongName: '', directionGroups: buildDirectionGroups(current, period),
    agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  });
  return Object.fromEntries(model.groups.flatMap(g => g.rows).map(r => {
    const v = r.display(null).value;
    return [r.label, { headway: v.headway, label: v.headwayLabel ?? null }];
  }));
}

describe('CIV-4201 (#2191): CARTA XP1 rows read their stretch to their own buses, XP1 only', () => {
  it('the set holds CARTA XP1 only', () => {
    expect([...OWN_BUSES_RANGE_ROUTES]).toEqual(['carta::XP1']);
  });

  it('XP1 to James Island, weekday AM peak, reads every 28–32 min; its number (and colour) stay the stretch’s 28', () => {
    expect(rows(under('carta'), 'amPeak')['to James Island']).toEqual({ headway: 28, label: 'every 28–32 min' });
  });

  it('the same row in the PM peak reads every 30–32 min (the route-level rule; not asked for, listed on the item)', () => {
    expect(rows(under('carta'), 'pmPeak')['to James Island']).toEqual({ headway: 30, label: 'every 30–32 min' });
  });

  it('a row whose own buses are no slower than its stretch keeps its one number', () => {
    expect(rows(under('carta'), 'amPeak')['to North Charleston']).toEqual({ headway: 31, label: null });
  });

  // CIV-4190: XP1's rows are one-off patterns (tier 'span'); outside the XP1 exception such a row reads no number.
  it('the same features under another agency read no number: one-off rows (CIV-4190)', () => {
    expect(rows(under('other-agency'), 'amPeak')['to James Island']).toEqual({ headway: undefined, label: null });
  });
});

// Guard (#1909 and its CIV-4201 exception). The map colours a direction by its filter value; no card row may read a faster
// grade than that, and the only row that reads a range of its stretch and its own buses is on a route in OWN_BUSES_RANGE_ROUTES.
describe('guard: no card row reads faster than the map (#1909), and the XP1 range stays XP1 only (CIV-4201)', () => {
  const grade = (v: number) => PUBLIC_TIER_MAXES.findIndex(m => v <= m);
  const asRows = (f: unknown) => f as ShapeProperties[];
  const cases: Array<[string, ShapeProperties[], TimePeriod]> = [
    ['GO 40', asRows(go40), 'amPeak'], ['GO 40', asRows(go40), 'pmPeak'], ['IT 9X', asRows(it9x), 'pmPeak'],
    ['RTD 15', asRows(rtd15), 'midday'], ['Broome 35', asRows(broome35), 'midday'],
    ['CARTA XP1', under('carta'), 'amPeak'], ['CARTA XP1', under('carta'), 'pmPeak'],
    ['XP1 elsewhere', under('other-agency'), 'amPeak'], ['XP1 elsewhere', under('other-agency'), 'pmPeak'],
  ];

  // A direction's only row speaks for the whole direction, so it is held to the direction's map colour (a branch among
  // several, such as RTD 15's Union Station, may run faster than the direction's slowest branch).
  it('a direction\'s only row grades no faster than its direction on the map', () => {
    for (const [, directions, period] of cases) {
      const name = directions[0].routeShortName ?? '';
      const model = buildRouteCardModel({
        directions, routeShortName: name, routeLongName: directions[0].routeLongName ?? '',
        directionGroups: buildDirectionGroups({ directions }, period),
        agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
      });
      for (const r of model.groups.filter(g => g.rows.length === 1).flatMap(g => g.rows)) {
        const shown = r.display(null).value.shownHeadway;
        const map = r.feature.directionFilterHeadwayByPeriod?.[period as keyof NonNullable<ShapeProperties['directionFilterHeadwayByPeriod']>];
        if (typeof shown === 'number' && typeof map === 'number') expect(grade(shown), `${r.label} ${period}`).toBeGreaterThanOrEqual(grade(map));
      }
    }
  });

  it('a range reads the shared wording, with the map’s number at its fast end, on XP1 only', () => {
    const am = rows(under('carta'), 'amPeak')['to James Island'];
    const own = xp1.find(d => d.directionFilterHeadwayByPeriod?.amPeak === am.headway)?.headwayByPeriod?.amPeak;
    expect(am.label).toBe(frequencyText(am.headway, own, 'about', { settledRule: OWN_BUSES_RANGE_RULE }));
    for (const [what, directions, period] of cases.filter(([what]) => what !== 'CARTA XP1')) {
      const labels = Object.values(rows(directions, period)).map(v => v.label);
      expect(labels.filter(l => l != null && /\d\D+\d/.test(l)), `${what} ${period}`).toEqual([]);
    }
  });
});
