import { describe, expect, it } from 'vitest';
import { mergeRouteFiles, queryRouteKeys, type SearchRoutesFile } from '../../shared/searchIndex';
import { searchIndexRouteResults } from '../../src/utils/searchResults';
import { buildSearchRouteSplits } from '../searchIndex';

const NAMES: Array<[string, string, string]> = [
  ['1', '504', 'King'], ['2', '04', 'Main St'], ['3', '4', 'Côte-Vertu'], ['4', '50 U', 'University'], ['5', '50-U', ''], ['6', '1-2', 'Cœur-de-Ville'],
  ['7', '', 'Société Express'], ['VIS9', '', ''], ['34504', '240', '5400 South'], ['10', '007', "L’Anse O'Hara"], ['11', 'R2', 'Park Royal / Phibbs'],
  ['12', '38', 'Geary'], ['13', '38R', 'Geary Rapid'], ['14', '5 A', 'Saint-Jérôme'], ['15', '0', 'Loop'], ['16', '100', '00 Night'], ['17', 'Ø1', 'Łódź – Straße'],
];
const agencies = ['alpha', 'beta', 'gamma'];
const all: SearchRoutesFile = {
  v: 1, agencies,
  routes: agencies.flatMap((_, a) => NAMES.filter((_n, i) => a === 0 || i % (a + 1) === 0).map(([id, short, long]): SearchRoutesFile['routes'][number] => [a, id, short, long, 3, 43 + a, -79])),
};
const splits = buildSearchRouteSplits(all);
const readBy = (query: string): SearchRoutesFile | null => {
  const files = queryRouteKeys(query).map(key => splits.get(key)).filter(f => f !== undefined);
  return files.length ? mergeRouteFiles(files) : null;
};

describe('route splits (CIV-6264)', () => {
  it('finds exactly what the whole file finds, for every piece of every number, name and ID', () => {
    const queries = new Set(['04', '004', '00', '0', '- 5', '/', 'a b', 'zz', '5 a', '05', '38 geary', '3 g', '50u', 'societe', 'saint jerome', 'coeur', 'straße', 'strasse']);
    for (const [id, short, long] of NAMES) {
      for (const text of [id, short, long, `${short} ${long}`]) {
        for (let from = 0; from < text.length; from++) {
          for (let to = from + 1; to <= Math.min(text.length, from + 6); to++) {
            const piece = text.slice(from, to);
            for (const q of [piece, piece.toUpperCase(), `0${piece}`, piece.normalize('NFD').replace(/[̀-ͯ]/g, ''), piece.replace(/[ /-]/g, '')]) queries.add(q);
          }
        }
      }
    }
    expect(queries.size).toBeGreaterThan(500);
    const toronto = { west: -80, south: 42.5, east: -78, north: 43.5 };
    for (const q of queries) {
      const split = readBy(q);
      for (const bounds of [null, toronto]) {
        expect(split ? searchIndexRouteResults(split, q, bounds, s => s) : [], JSON.stringify(q)).toEqual(searchIndexRouteResults(all, q, bounds, s => s));
      }
    }
  });

  it('reads the same split while a number is typed on, and only one for most searches', () => {
    expect(queryRouteKeys('50')).toEqual(['50']);
    expect(queryRouteKeys('504')).toEqual(['50']);
    expect(queryRouteKeys('King')).toEqual(['ki']);
    expect(queryRouteKeys('04')).toEqual(['04', '4']);
    expect(queryRouteKeys(' - ')).toEqual([]);
  });

  it('leaves a split unchanged when an agency with none of its routes is added', () => {
    const more: SearchRoutesFile = { v: 1, agencies: ['aaa', ...agencies], routes: [[0, '1', '77', 'Xyz', 3, 40, -70], ...all.routes.map(([a, ...rest]): SearchRoutesFile['routes'][number] => [a + 1, ...rest])] };
    expect(buildSearchRouteSplits(more).get('ki')).toEqual(splits.get('ki'));
  });
});
