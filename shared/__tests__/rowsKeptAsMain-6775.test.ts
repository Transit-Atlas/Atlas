import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { copyAsBefore } from '../rowsAsBefore';
import { keepNamedRows, ROWS_KEPT_AS_MAIN } from '../rowsKeptAsMain';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { keepRowsThatWouldGo } from '../routeCardKeptRows';
import { buildRouteCardModel } from '../routeCardModel';
import { buildCurrentRoute } from '../routeCardRoute';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import type { PeriodKey } from '../config';
import fixtures from './fixtures/rows-kept-as-main-6775.json';

const plain = (words: string | undefined) => words?.replace(/\u2060/g, '').replace(/\s/g, ' ');
/** Every row the route's card shows, "direction destination" to its words. */
function cardWords(live: unknown, agency: string, day: string, period: PeriodKey): Record<string, string> {
  const features = structuredClone(live) as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features); // as the site does when it loads an agency
  const layers = { [agency]: { type: 'FeatureCollection', features } } as unknown as Parameters<typeof buildCurrentRoute>[1];
  const route = buildCurrentRoute(`${agency}::${(features[0].properties as { routeId: string }).routeId}`, layers, day as never, period)!;
  const at = (directions: typeof route.directions) => buildRouteCardModel({
    directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName,
    directionGroups: buildDirectionGroups({ ...route, directions }, period), agencyFeatures: features, period, maxHeadway: Infinity,
    nightView: false, stableColors: false, hideSpan: false,
  } as unknown as Parameters<typeof buildRouteCardModel>[0]);
  return Object.fromEntries(keepRowsThatWouldGo(at(route.directions), at(route.lastStopDirections), period).groups.flatMap(g => g.rows.map(r => {
    const { value, limitedLabel } = r.display(null);
    return [`${g.dirId} ${r.feature.headsign}`, plain(limitedLabel) ?? plain(value.edgeText) ?? plain(value.headwayLabel) ?? `every ${value.shownHeadway ?? value.headway} min`];
  })));
}

const line = (key: string): ShapeProperties => {
  const [agencySlug, routeId, rest] = key.split('::');
  const [directionId, headsign, day] = rest.split('|');
  return { agencySlug, routeId, directionId: Number(directionId), headsign, day } as unknown as ShapeProperties;
};
const partOf = (key: string) => key.split('|')[3] as 'midday';
type Row = { feature: ShapeProperties; words: string };
const before = (g: { rows: Row[]; shared: string }) => ({ shared: 'old', rows: [...g.rows].reverse().map(r => ({ feature: copyAsBefore(r.feature), words: `main ${r.words}` })) });

describe('the card rows that keep main\'s words, by name (CIV-6775)', () => {
  it.each([...ROWS_KEPT_AS_MAIN])('%s keeps them; the other row and the Shared stretch line do not', key => {
    const named = line(key);
    const other = { ...named, headsign: 'Somewhere else' } as ShapeProperties;
    const kept = keepNamedRows({ shared: 'new', rows: [{ feature: other, words: 'a' }, { feature: named, words: 'b' }] }, partOf(key), before);
    expect(kept.shared).toBe('new');
    expect(kept.rows.map(r => r.words)).toEqual(['a', 'main b']);
  });

  it.each([...ROWS_KEPT_AS_MAIN])('%s reads as today in another part of the day, on another day and in the other direction', key => {
    const named = line(key);
    const group = (feature: ShapeProperties) => ({ shared: 'new', rows: [{ feature, words: 'b' }] });
    for (const [feature, period] of [[named, 'late'], [{ ...named, day: 'Holiday' }, partOf(key)], [{ ...named, directionId: 1 - Number(named.directionId) }, partOf(key)]] as const) {
      const g = group(feature as ShapeProperties);
      expect(keepNamedRows(g, period, before)).toBe(g);
    }
  });

  // Live release release-my307ee9, cut to the fields the card reads. `main` is what fdc676b492 says.
  it.each([...ROWS_KEPT_AS_MAIN])('%s: its card says what main says', key => {
    const [agency, routeId, rest] = key.split('::');
    const [direction, headsign, day, period] = rest.split('|');
    const live = fixtures[`${agency}-${routeId}-${day}-${period}` as keyof typeof fixtures];
    const words = () => cardWords(live.features, agency, day, period as PeriodKey)[`${direction} ${headsign}`];
    expect(words()).toBe(live.main);
    // Without its name the same card gives other words, so the check above can fail.
    const names = ROWS_KEPT_AS_MAIN as Set<string>;
    names.delete(key);
    try { expect(words()).toBe(live.unnamed); } finally { names.add(key); }
    expect(live.unnamed).not.toBe(live.main);
  });
  it('leaves the card\'s other rows on their trips (NJ Transit 70, Sunday midday)', () => {
    const rows = cardWords(fixtures['njt-181-Sunday-midday'].features, 'njt', 'Sunday', 'midday');
    expect(rows).toMatchObject({ '1 LIVINGSTON MALL': '2 trips from 9 AM–3 PM', '0 NEWARK PENN STATION': '3 trips from 9 AM–2 PM' });
  });
});
