import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { namesTilesMiss } from '../../src/components/Interval/map/useNamesTilesMiss';
import { publishedRouteNumber } from '../publishedRouteNumber';
import { ROUTE_TEXT_MATCH_MAX, routeMatchTexts, routeTextMatchRank } from '../routeMatch';
import { routeTextTileFilter } from '../routeMatchTiles';

type Route = { agencySlug: string; routeId: string; routeShortName: string | null; routeLongName: string | null };
const route = (agencySlug: string, routeId: string, routeShortName: string | null, routeLongName: string | null): Route => ({ agencySlug, routeId, routeShortName, routeLongName });
const EDMOND_2 = route('citylink-edmond', '6048', '', 'Route 2'), EDMOND_100X = route('citylink-edmond', '6053', '', 'Route 100X Expresslink');
const ROUTES = [
  EDMOND_2, EDMOND_100X, route('citylink-edmond', '6049', null, 'Route 1'), route('embark', 'rt-002', '002', 'N COLTRANE'), route('uta', '34504', '240', null),
  route('guelph', '9', '50 U', 'Scottsdale'), route('sfmta', '38', '38', 'Geary'), route('bowling-green', '4', '', 'Route 2/Blue'), route('small', 'LOOP7', '', ''),
  route('stm', '55', '55', 'Saint-Laurent'), route('town', 'x', '', 'Route Verte'), route('whitehorse', '7', '', 'Route 302'),
  route('coast-rta', 'c4', '', 'Rt 4X Conway'), route('waco', 'w1', '', '#1 MCC/Valley Mills Dr.'), route('met-transit', 'm7', '', '7'), route('sarnia', 's10', '', '10 VIDAL'), route('ez-rider', 'e5', '', 'Midland 5'),
];
const visibleId = (r: Route) => (r.routeShortName || r.routeLongName ? '' : r.routeId);
const rank = (r: Route, typed: string) => routeTextMatchRank({ shortName: r.routeShortName, longName: r.routeLongName, visibleId: visibleId(r) }, typed);
const drawn = (r: Route, typed: string) => featureFilter(routeTextTileFilter(typed) as never, {} as never).filter({ zoom: 12 } as never, { type: 2, properties: r } as never);

describe('CIV-7896: a route whose number is only in its name', () => {
  it('is found by the number alone, exactly before the ones that only start with it', () => {
    expect(['2', 'Route 2', '02'].map(typed => rank(EDMOND_2, typed))).toEqual([0, 6, 0]);
    expect(['100X', '100', '1', '00'].map(typed => rank(EDMOND_100X, typed))).toEqual([0, 1, 1, 4]);
    expect(rank(route('town', 'x', '', 'Route Verte'), 'v')).toBe(8);
    expect(rank(route('town', 'x', '', 'Route Verte'), '0')).toBe(8);
  });
  it('is read from the start of the name, with "Route", "Rt", "#" or nothing before it', () => {
    expect(['Route 100X Expresslink', 'ROUTE 2/Blue', 'Rt 4X Conway', '#1 MCC', '10 VIDAL', '7', 'Route Verte', 'Midland 5', ''].map(route_long_name => publishedRouteNumber({ route_long_name })))
      .toEqual(['100X', '2/Blue', '4X', '1', '10', '7', '', '', '']);
    expect(publishedRouteNumber({ route_short_name: 'A', route_long_name: 'Route 7' })).toBe('A');
  });
  it('is filed in the search index under its number', () => {
    expect(routeMatchTexts({ shortName: '', longName: 'Route 2' })).toEqual({ number: ['2', '2', '2'], name: ['route 2'] });
  });
  it('stays on the map when its name or number is typed', () => {
    for (const typed of ['2', 'Route 2', 'route 2']) expect(drawn(EDMOND_2, typed), typed).toBe(true);
    for (const typed of ['100X', '100', 'Expresslink']) expect(drawn(EDMOND_100X, typed), typed).toBe(true);
    expect(drawn(EDMOND_2, '100X')).toBe(false);
  });
});

describe('CIV-7896: the map keeps the lines of the routes the search lists', () => {
  it.each(['2', '02', '002', 'Route 2', '100X', '100x', '504', '240', '50U', '50 U', '50-U', '38 ge', 'geary', 'g', 'v', 'loop', 'LOOP7', '7', '302', 'saint laurent', 'Saint-Laurent', 'blue', 'expresslink', '55 saint', '9', '6048', '1', '10', '4', '5', '#1', 'rt 4x', 'midland 5'])('for "%s"', typed => {
    const listed = ROUTES.filter(r => rank(r, typed) <= ROUTE_TEXT_MATCH_MAX || r.agencySlug.startsWith(typed.toLowerCase()));
    expect(ROUTES.filter(r => drawn(r, typed)).map(r => `${r.agencySlug} ${r.routeId}`)).toEqual(listed.map(r => `${r.agencySlug} ${r.routeId}`));
  });
});

describe('CIV-7896: a name typed without its accents', () => {
  const accented = route('exo', '9', '9', 'Sacré-Cœur - Montée du Sourire');
  const layers = { exo: { type: 'FeatureCollection' as const, features: [accented, EDMOND_2].map(properties => ({ type: 'Feature' as const, properties, geometry: { type: 'Point' as const, coordinates: [0, 0] } })) } };
  it.each(['Sacre-Coeur', 'sacre coeur', 'montee', '9 sacre'])('keeps its line for "%s"', typed => {
    const also = namesTilesMiss(layers, typed);
    expect(also).toEqual(['exo::9']);
    const keep = featureFilter(routeTextTileFilter(typed, also) as never, {} as never);
    expect([accented, EDMOND_2].map(r => keep.filter({ zoom: 12 } as never, { type: 2, properties: r } as never))).toEqual([true, false]);
  });
  it('adds nothing for a text that finds none of them', () => {
    expect(['Route 2', '', ' ', '-'].map(typed => namesTilesMiss(layers, typed))).toEqual([[], [], [], []]);
  });
});
