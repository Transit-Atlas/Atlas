import { describe, expect, it } from 'vitest';
import type { Agency } from '../../../../App';
import { searchedAgencies, searchedPieces } from '../searchedLines';

const agencies = [{ slug: 'kingston', name: 'Kingston Transit' }, { slug: 'yrt', name: 'York Region Transit' }, { slug: 'ttc', name: 'TTC' }] as Agency[];
const feature = (properties: Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } });
const layer = (...routes: Array<[string, string, string]>) => ({ type: 'FeatureCollection' as const, features: routes.map(([routeId, routeShortName, routeLongName]) => feature({ routeId, routeShortName, routeLongName })) });

describe('CIV-7896: the agencies a search names', () => {
  it('are all of them, by slug start or by name from three letters', () => {
    expect(['king', 'transit', 'y', 'yo', 'York', ' '].map(typed => searchedAgencies(typed, agencies))).toEqual([['kingston'], ['kingston', 'yrt'], ['yrt'], [], ['yrt'], []]);
  });
});

describe('CIV-7896: the frequency pieces a search keeps', () => {
  const layers = { ttc: layer(['504', '504', 'King'], ['95', '95', 'York Mills']), yrt: layer(['1', '1', 'Highway 7']) };
  const pieces = [['ttc', '504'], ['ttc', '95'], ['yrt', '1']].map(([agencySlug, routeId]) => feature({ agencySlug, routeId, color: '#000' }));
  const kept = (typed: string) => searchedPieces(pieces, typed, agencies, layers, ['ttc', 'yrt']).map(f => f.properties?.routeId);
  it('are those of the routes it finds and of the agencies it names', () => {
    expect(kept('504')).toEqual(['504']);
    expect(kept('King')).toEqual(['504']);
    expect(kept('York')).toEqual(['95', '1']);
  });
  it('are all of them where the text finds no route on the map', () => {
    expect(kept('King St')).toEqual(['504', '95', '1']);
    expect(searchedPieces(pieces, 'Highway 7', agencies, layers, ['ttc']).length).toBe(3);
  });
  it('are the very same list with nothing typed, so the map is not redrawn', () => {
    expect(searchedPieces(pieces, ' ', agencies, layers, ['ttc', 'yrt'])).toBe(pieces);
  });
});
