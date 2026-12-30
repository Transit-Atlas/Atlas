import { describe, expect, it } from 'vitest';
import { keepRowsThatWouldGo } from '../routeCardKeptRows';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildRouteCardModel } from '../routeCardModel';
import { buildCurrentRoute } from '../routeCardRoute';
import { cardGroupLines } from '../routeCardRowHelpers';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { ownTripsWords } from '../routeCardRowValue';
import { splitPathsHaveMore } from '../splitPaths';
import { rowLongestWait } from '../rowLongestWait';
import { cardIrregularLines } from '../routeListRange';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import fixtures from './fixtures/split-paths-weekday-6520.json';

/**
 * CIV-6520 (Strategy, 2026-12-25): a line kept on its own path, because the paths don't take turns, gives no trip count where more buses under
 * its sign go to the same place. Dry run 51697222444's card data; the pipeline's stamp (splitPathStop) is added here.
 */
type Key = keyof typeof fixtures;
const PERIODS: PeriodKey[] = ['amPeak', 'midday', 'pmPeak', 'evening', 'late'];
function stampedFeatures(key: Key, stamped: boolean, change?: (p: ShapeProperties) => void): GeoJSON.Feature[] {
  const features = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
  for (const f of features) {
    const p = f.properties as unknown as ShapeProperties;
    const stop = (p.stretchMeta as { main?: { refStop?: string } } | undefined)?.main?.refStop;
    if (stamped && p.stretchRole === 'tail' && stop) p.splitPathStop = stop;
    change?.(p);
  }
  normalizeRouteFilterFeatures(features);
  return features;
}
function lines(key: Key, period: PeriodKey, stamped: boolean, change?: (p: ShapeProperties) => void): Record<string, string> {
  const features = stampedFeatures(key, stamped, change);
  const layers = { a: { type: 'FeatureCollection', features } } as unknown as Parameters<typeof buildCurrentRoute>[1];
  const route = buildCurrentRoute(`a::${(features[0].properties as { routeId: string }).routeId}`, layers, 'Weekday' as never, period)!;
  const at = (directions: typeof route.directions) => buildRouteCardModel({
    directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName,
    directionGroups: buildDirectionGroups({ ...route, directions }, period), agencyFeatures: features, period, maxHeadway: Infinity,
    nightView: false, stableColors: false, hideSpan: false,
  } as unknown as Parameters<typeof buildRouteCardModel>[0]);
  const model = keepRowsThatWouldGo(at(route.directions), at(route.lastStopDirections), period);
  return Object.fromEntries(model.groups.flatMap((g, i) => cardGroupLines(g, i, model.limitedWord).map(l => [`${g.dirId} ${l.label}`, String(l.value).replace(/\u2060/g, '')])));
}

describe('a line on one of two paths gives no trip count that leaves out the other path\'s buses', () => {
  it.each([['laMetro236', /Sylmar Station/i], ['colts41', /Transit Center/i]] as const)('%s, weekday 6 to 9 AM: "Irregular", not "3 trips"', (key, sign) => {
    const read = (stamped: boolean) => Object.entries(lines(key, 'amPeak', stamped)).filter(([label]) => sign.test(label)).map(([, value]) => value);
    expect(read(false)).toEqual([expect.stringMatching(/^3 trips/)]);
    expect(read(true)).toEqual(['Irregular']);
  });

  it.each(Object.keys(fixtures) as Key[])('%s: a line that gave no trip count reads the same in every part of the day', key => {
    for (const period of PERIODS) {
      const before = lines(key, period, false), after = lines(key, period, true);
      expect(Object.keys(after)).toEqual(Object.keys(before));
      for (const [label, value] of Object.entries(before)) if (!/^\d+ trips?\b/.test(value)) expect([period, label, after[label]]).toEqual([period, label, value]);
    }
  });

  it('a count that holds every bus stays', () => {
    const allOnPath = (p: ShapeProperties) => {
      const own = p.stopOwnDepartures as Record<string, Partial<Record<PeriodKey, number>>> | undefined;
      for (const id of [p.splitPathStop, p.stopOrder?.at(-1)]) if (id && own?.[id]?.amPeak) own[id] = { ...own[id], amPeak: Math.min(3, own[id].amPeak!) };
    };
    const read = Object.entries(lines('colts41', 'amPeak', true, allOnPath)).filter(([label]) => /Transit Center/i.test(label)).map(([, value]) => value);
    expect(read).toEqual([expect.stringMatching(/^3 trips/)]);
  });

  it('splitPathsHaveMore: the shared stop or the last stop, whichever has more; never without the stamp', () => {
    const row = (p: Partial<ShapeProperties>) => ({ stopOrder: ['a', 'z'], stopOwnDepartures: { s: { late: 2 }, z: { late: 7 } }, splitPathStop: 's', ...p }) as unknown as ShapeProperties;
    expect(splitPathsHaveMore(row({}), 'late', 2)).toBe(true);
    expect(splitPathsHaveMore(row({}), 'late', 7)).toBe(false);
    expect(splitPathsHaveMore(row({ stopOwnDepartures: { s: { late: 4 }, z: { late: 3 } } }), 'late', 3)).toBe(true);
    expect(splitPathsHaveMore(row({ splitPathStop: undefined }), 'late', 2)).toBe(false);
  });

  it('overnight is a part of the day too', () => {
    const d = { stopOrder: ['a', 'z'], stopOwnDepartures: { s: { overnight: 2 }, z: { overnight: 1 } }, splitPathStop: 's' } as unknown as ShapeProperties;
    expect([splitPathsHaveMore(d, 'overnight', 1), splitPathsHaveMore(d, 'overnight', 2)]).toEqual([true, false]);
  });

  it.each(Object.keys(fixtures) as Key[])('%s: "Hide irregular routes" hides the same lines', key => {
    for (const period of [...PERIODS, 'overnight' as const]) {
      const hidden = (stamped: boolean) => {
        const features = stampedFeatures(key, stamped), props = features.map(f => f.properties as unknown as ShapeProperties);
        return [...cardIrregularLines(props, period)].map(p => `${p.directionId} ${p.headsign}`);
      };
      expect([period, hidden(true)]).toEqual([period, hidden(false)]);
    }
  });

  it('a row kept from the last stop\'s reading: "Irregular" on the card, its trips as before where the map picks lines to hide', () => {
    const features = stampedFeatures('colts41', true), layers = { a: { type: 'FeatureCollection', features } } as unknown as Parameters<typeof buildCurrentRoute>[1];
    const route = buildCurrentRoute(`a::${(features[0].properties as { routeId: string }).routeId}`, layers, 'Weekday' as never, 'amPeak')!;
    const directions = route.lastStopDirections.map(d => ({ ...d, withoutTripWords: true as const }));
    const today = buildRouteCardModel({
      directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName, directionGroups: buildDirectionGroups({ ...route, directions }, 'amPeak'),
      agencyFeatures: undefined, period: 'amPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    } as unknown as Parameters<typeof buildRouteCardModel>[0]);
    // Every row of today's card is one the map-stop card lacks, so each is kept.
    const word = (forMapLines: boolean) => keepRowsThatWouldGo({ ...today, groups: [] }, today, 'amPeak', forMapLines).groups
      .flatMap(g => g.rows).filter(r => r.feature.headsign === 'TRANSIT CENTER').map(r => r.display(null).limitedLabel);
    expect(word(false)).toEqual(['Irregular']);
    expect(word(true)).toEqual([expect.stringMatching(/^3 trips/)]);
  });

  it('no longest wait from one path\'s buses where more go there on another', () => {
    const d = { stopOrder: ['a', 'z'], stopOwnDepartures: { s: { late: 5 } }, splitPathStop: 's', periodGapSpread: { late: { low: 60, typical: 60, high: 70, buses: 2 } } } as unknown as ShapeProperties;
    const irregular = { shownHeadway: undefined, ownBuses: undefined, rowNoRegular: true } as never;
    expect([rowLongestWait(d, 'late', irregular), rowLongestWait({ ...d, splitPathStop: undefined }, 'late', irregular)]).toEqual([null, 70]);
    // Without the second path, a row read at its stretch still has none where its last-stop count is two or more buses short and the stretch's count can't stand in (CIV-7318).
    expect(rowLongestWait({ ...d, splitPathStop: undefined, stretchRowPeriods: ['late'], ownPeriodGapSpread: d.periodGapSpread }, 'late', irregular)).toBeNull();
    // The two-path rule holds for a row read at its stretch too (LA Metro 236 to Balboa / Moorpark, weekday 6-9 AM).
    const stretch = {
      ...d, stretchRole: 'main', stretchMeta: { main: { refStop: 's' }, tails: [] }, stretchRowPeriods: ['late'],
      periodGapSpread: { late: { low: 60, typical: 60, high: 61, buses: 5 } }, ownPeriodGapSpread: d.periodGapSpread,
    } as unknown as ShapeProperties;
    expect([rowLongestWait(stretch, 'late', irregular), rowLongestWait({ ...stretch, splitPathStop: undefined }, 'late', irregular)]).toEqual([null, 70]);
  });

  it('the hour hover\'s words follow the same rule', () => {
    const d = (fixtures.colts41 as unknown as Array<{ properties: ShapeProperties }>).find(f => f.properties.headsign === 'TRANSIT CENTER')!.properties;
    const stop = (d.stretchMeta as { main: { refStop: string } }).main.refStop;
    expect(ownTripsWords({ ...d, splitPathStop: stop }, 'amPeak')).toBe('Irregular');
  });
});
