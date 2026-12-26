import { describe, it, expect } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { TIME_PERIODS } from '../../../shared/config';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, directionReadings, stampedHeadline } from '../../../shared/routeCardRows';

// CIV-3886 (refactor P4-c): the route card's headline reads the stamped directionReading (CIV-3885) where the release has
// it for the card's default view, and works it out itself (directionReading) otherwise. Fixture: OC Transpo 40 southbound,
// two branches on one main stretch (as hourChartSharedStretch.test.ts).
const meta = {
  main: { stops: 20, refStop: 's', trips: 40, period: { amPeak: 10, midday: 15, pmPeak: 30, evening: 30, late: 109 }, noRegular: [], edge: { late: { until: 1451, every: 30 } } },
  tails: [],
};
const pieceReadings = {
  pieces: [
    { kind: 'trunk', index: 0, stopCount: 4, refStop: 'm', periods: { amPeak: { t: 'reading', v: 10 }, midday: { t: 'reading', v: 15 }, pmPeak: { t: 'reading', v: 30 }, evening: { t: 'reading', v: 30 }, late: { t: 'tail', v: 109, until: 1451, every: 30 } } },
    { kind: 'branch', index: 0, stopCount: 2, refStop: 'd', periods: { amPeak: { t: 'reading', v: 20 }, midday: { t: 'reading', v: 30 }, pmPeak: { t: 'reading', v: 30 }, evening: { t: 'reading', v: 30 }, late: { t: 'tail', v: 94, until: 1466, every: 30 } } },
  ],
};
const branch = (headsign: string, stretchRole: 'main' | 'tail', byPeriod: Partial<Record<string, number>>): ShapeProperties => ({
  routeId: '40', directionId: 1, tier: '30', headway: 30, routeShortName: '40', routeLongName: 'Elmvale',
  headsign, headwayByPeriod: byPeriod, stretchRole, stretchIndex: 0, stretchMeta: meta, pieceReadings,
  stopOrder: stretchRole === 'main' ? ['a', 'm', 'b', 'c'] : ['a', 'm', 'b', 'd'],
} as ShapeProperties);
const fresh = () => [
  branch('Elmvale', 'main', { amPeak: 20, midday: 30, pmPeak: 30, evening: 30, late: 30 }),
  branch('Greenboro', 'tail', { amPeak: 20, midday: 30, pmPeak: 30, evening: 30, late: 30 }),
];
const asFeatures = (ds: ShapeProperties[]) => ds.map(properties => ({ type: 'Feature', properties, geometry: null }) as unknown as GeoJSON.Feature);
const periods = TIME_PERIODS.map(p => p.key as TimePeriod);

function card(directions: ShapeProperties[], period: TimePeriod, view: { maxHeadway?: number; nightView?: boolean; agency?: boolean } = {}) {
  const route = { routeShortName: '40', routeLongName: 'Elmvale', directions };
  return buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period), period, stableColors: false, hideSpan: false,
    maxHeadway: view.maxHeadway ?? Infinity, nightView: view.nightView ?? false,
    agencyFeatures: view.agency === false ? undefined : asFeatures(directions),
  }).groups.find(g => g.dirId === 1);
}
/** The period's headline as the card works it out, and a copy of the directions stamped with `value` for it. */
function stampedWith(period: TimePeriod, value: (own: { headway: number } | null) => { headway: number } | null, firstOnly = false) {
  const directions = fresh();
  const route = { routeShortName: '40', routeLongName: 'Elmvale', directions };
  const own = directionReadings({ directions, agencyFeatures: asFeatures(directions), maxHeadway: Infinity, nightView: false, groupsFor: p => buildDirectionGroups(route, p) }).headlineIn(1, period as never);
  directions.forEach((d, i) => { if (!firstOnly || i === 0) d.directionReading = { [period]: value(own) }; });
  return { own, directions };
}
// A period whose card shows a Shared stretch line.
const shownPeriod = periods.find(p => card(fresh(), p)?.shared != null)!;

describe('route card reads the stamped headline (CIV-3886)', () => {
  it('has a period with a Shared stretch line to test on', () => {
    expect(shownPeriod).toBeDefined();
  });

  it('a stamp equal to the card\'s own headline leaves every period exactly as it was', () => {
    for (const p of periods) {
      const { directions } = stampedWith(p, own => own);
      expect(JSON.stringify(card(directions, p)?.shared ?? null)).toBe(JSON.stringify(card(fresh(), p)?.shared ?? null));
    }
  });

  it('the Shared stretch line shows the stamped number', () => {
    const { directions } = stampedWith(shownPeriod, own => ({ headway: own!.headway + 7 }));
    const own = card(fresh(), shownPeriod)!.shared!.headway;
    expect(card(directions, shownPeriod)!.shared!.headway).toBe(own + 7);
  });

  it('reads the stamp from the direction\'s first feature alone too', () => {
    const { directions } = stampedWith(shownPeriod, own => ({ headway: own!.headway + 7 }), true);
    expect(card(directions, shownPeriod)!.shared!.headway).toBe(card(fresh(), shownPeriod)!.shared!.headway + 7);
  });

  it('falls back to its own headline with a frequency filter on, in the night view, or with no agency file', () => {
    const { directions } = stampedWith(shownPeriod, own => ({ headway: own!.headway + 7 }));
    const route = { routeShortName: '40', routeLongName: 'Elmvale', directions };
    const group = buildDirectionGroups(route, shownPeriod).find(g => g.dirId === 1)!;
    const agencyFeatures = asFeatures(directions);
    expect(stampedHeadline(group, shownPeriod, { maxHeadway: Infinity, nightView: false, agencyFeatures })).not.toBeUndefined();
    expect(stampedHeadline(group, shownPeriod, { maxHeadway: 15, nightView: false, agencyFeatures })).toBeUndefined();
    expect(stampedHeadline(group, shownPeriod, { maxHeadway: Infinity, nightView: true, agencyFeatures })).toBeUndefined();
    expect(stampedHeadline(group, shownPeriod, { maxHeadway: Infinity, nightView: false })).toBeUndefined();
    expect(card(directions, shownPeriod, { agency: false })!.shared!.headway).toBe(card(fresh(), shownPeriod)!.shared!.headway);
  });

  it('falls back on a release without the stamp, or without that period', () => {
    const route = { routeShortName: '40', routeLongName: 'Elmvale', directions: fresh() };
    const group = buildDirectionGroups(route, shownPeriod).find(g => g.dirId === 1)!;
    expect(stampedHeadline(group, shownPeriod, { maxHeadway: Infinity, nightView: false, agencyFeatures: asFeatures(route.directions) })).toBeUndefined();
    const other = periods.find(p => p !== shownPeriod)!;
    const { directions } = stampedWith(other, own => own);
    const g2 = buildDirectionGroups({ ...route, directions }, shownPeriod).find(g => g.dirId === 1)!;
    expect(stampedHeadline(g2, shownPeriod, { maxHeadway: Infinity, nightView: false, agencyFeatures: asFeatures(directions) })).toBeUndefined();
  });

  it('a stamped null reads the direction itself, as the hour chart does, so a release stamped before a rule keeps no line off (CIV-6775)', () => {
    const route = { routeShortName: '40', routeLongName: 'Elmvale', directions: fresh() };
    const { directions } = stampedWith(shownPeriod, () => null);
    const group = buildDirectionGroups({ ...route, directions }, shownPeriod).find(g => g.dirId === 1)!;
    expect(stampedHeadline(group, shownPeriod, { maxHeadway: Infinity, nightView: false, agencyFeatures: asFeatures(directions) })).toBeNull();
    expect(card(directions, shownPeriod)!.shared!.headway).toBe(card(fresh(), shownPeriod)!.shared!.headway);
  });
});

// CIV-3887 (refactor P4-d): the hour chart reads every hour's period through directionReadings, which reads the stamp too.
describe('hour chart reads the stamped headline (CIV-3887)', () => {
  const readingsFor = (directions: ShapeProperties[], view: { maxHeadway?: number; agency?: boolean } = {}) => {
    const route = { routeShortName: '40', routeLongName: 'Elmvale', directions };
    return directionReadings({
      directions, agencyFeatures: view.agency === false ? undefined : asFeatures(directions),
      maxHeadway: view.maxHeadway ?? Infinity, nightView: false, groupsFor: p => buildDirectionGroups(route, p),
    });
  };
  const chart = (directions: ShapeProperties[], period: TimePeriod, view: { maxHeadway?: number; agency?: boolean } = {}) => {
    const route = { routeShortName: '40', routeLongName: 'Elmvale', directions };
    const group = buildDirectionGroups(route, period).find(g => g.dirId === 1)!;
    return readingsFor(directions, view).of(group, period).byHour;
  };

  it('a stamp equal to the reading leaves every hour of every period exactly as it was', () => {
    for (const p of periods) {
      const { directions } = stampedWith(p, own => own);
      expect(chart(directions, p)).toEqual(chart(fresh(), p));
    }
  });

  it('the hours of a stamped period read the stamped number, and fall back without the agency file or with a filter', () => {
    const { own, directions } = stampedWith(shownPeriod, o => ({ headway: o!.headway + 7 }));
    expect(readingsFor(directions).headlineIn(1, shownPeriod as never)!.headway).toBe(own!.headway + 7);
    const before = chart(fresh(), shownPeriod);
    const after = chart(directions, shownPeriod);
    const changed = Object.keys(after).filter(h => after[Number(h)] !== before[Number(h)]);
    expect(changed.length).toBeGreaterThan(0);
    expect(chart(directions, shownPeriod, { agency: false })).toEqual(chart(fresh(), shownPeriod, { agency: false }));
    expect(readingsFor(directions, { maxHeadway: 15 }).headlineIn(1, shownPeriod as never)).toEqual(readingsFor(fresh(), { maxHeadway: 15 }).headlineIn(1, shownPeriod as never));
  });
});
