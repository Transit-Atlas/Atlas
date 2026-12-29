import { describe, expect, it } from 'vitest';
import type { Agency } from '../../../../App';
import { mapSearchText, searchedAgencies, searchedPieces } from '../searchedLines';

const agencies = [{ slug: 'kingston', name: 'Kingston Transit' }, { slug: 'yrt', name: 'York Region Transit' }, { slug: 'ttc', name: 'TTC' }] as Agency[];
const feature = (properties: Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } });
const layer = (...routes: Array<[string, string, string]>) => ({ type: 'FeatureCollection' as const, features: routes.map(([routeId, routeShortName, routeLongName]) => feature({ routeId, routeShortName, routeLongName })) });

describe('CIV-7896: the agencies a search names', () => {
  it('are all of them, by slug start or by name from three letters', () => {
    expect(['king', 'transit', 'y', 'yo', 'York', ' '].map(typed => searchedAgencies(typed, agencies))).toEqual([['kingston'], ['kingston', 'yrt'], ['yrt'], [], ['yrt'], []]);
  });
});

describe('CIV-7896: the text the map narrows to', () => {
  const at = (lon: number, lat: number, routeId: string, routeLongName: string) => ({ type: 'Feature' as const, properties: { routeId, routeShortName: routeId, routeLongName }, geometry: { type: 'LineString' as const, coordinates: [[lon, lat], [lon + 0.01, lat]] } });
  const of = (...features: GeoJSON.Feature[]) => ({ type: 'FeatureCollection' as const, features });
  const layers = { ttc: of(at(-79.4, 43.65, '504', 'King')), wmata: of(at(-77.1, 38.85, 'A71', 'Ballston-King St')), yrt: of(at(-79.41, 43.66, '99', 'Yonge')) };
  const toronto = { n: 43.7, s: 43.6, e: -79.3, w: -79.5 };
  const text = (typed: string, selected?: string[], view = toronto) => mapSearchText(typed, agencies, layers, selected && new Set(selected), view);
  it('is what was typed where a route in view matches, or an agency in view is named', () => {
    expect([text('King'), text('504'), text('YRT')]).toEqual(['King', '504', 'YRT']);
  });
  it('is none where only stops, a route elsewhere or a switched-off agency match', () => {
    expect([text('King St'), text('9999'), text('99', ['ttc']), text('Ballston')]).toEqual(['', '', '', '']);
  });
  it('is what was typed until an agency in view has loaded', () => {
    expect(text('King St', undefined, { n: 50, s: 49, e: -120, w: -121 })).toBe('King St');
    expect(mapSearchText('King St', agencies, undefined, undefined, toronto)).toBe('King St');
  });
});

describe('CIV-7896: the frequency pieces a search keeps', () => {
  const layers = { ttc: layer(['504', '504', 'King'], ['95', '95', 'York Mills']), yrt: layer(['1', '1', 'Highway 7']) };
  const pieces = [['ttc', '504'], ['ttc', '95'], ['yrt', '1']].map(([agencySlug, routeId]) => feature({ agencySlug, routeId, color: '#000' }));
  const kept = (typed: string) => searchedPieces(pieces, typed, agencies, layers).map(f => f.properties?.routeId);
  it('are those of the routes it finds and of the agencies it names', () => {
    expect(kept('504')).toEqual(['504']);
    expect(kept('King')).toEqual(['504']);
    expect(kept('York')).toEqual(['95', '1']);
    expect(kept('no such route')).toEqual([]);
  });
  it('are the very same list with nothing typed, so the map is not redrawn', () => {
    expect(searchedPieces(pieces, ' ', agencies, layers)).toBe(pieces);
  });
});
