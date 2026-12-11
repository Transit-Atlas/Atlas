import { describe, expect, it } from 'vitest';
import { findRoute, routesHoldingWords } from './atlasData/routes';
import { stopsNamed } from './atlasData/stopsNear';
import { closestByName } from '../../shared/agencyNameMatch';
import { placeParts } from '../../shared/stopNameText';

// CIV-4980/4981/4982/4987 (#1535-#1537, #1542, CIV-4974 round): route and stop names find_route, route_frequency and
// routes_near missed or matched too loosely.
const route = (shortName: string, longName: string | null, mode = 'Bus') => ({ shortName, name: shortName, longName, mode });

describe('find_route and route search, CIV-4974 round', () => {
  it('#1535: a word five routes share finds all five, not the first three', () => {
    const brampton = [route('1', 'Queen'), route('501', 'Zum Queen'), route('502', 'Zum Main'), route('505', 'Zum Bovaird'), route('511', 'Zum Steeles'), route('561', 'Zum Queen West')];
    expect(routesHoldingWords(brampton, 'Zum').map(r => r.shortName)).toEqual(['501', '502', '505', '511', '561']);
    expect(routesHoldingWords(brampton, 'Zum Queen').map(r => r.shortName)).toEqual(['501', '561']);
  });

  it('#1536: "Line 4 Sheppard" is TTC 4, "Sheppard Line", as "4" is', () => {
    const ttc = [route('1', 'Yonge-University Line', 'Subway/Metro'), route('2', 'Bloor-Danforth Line', 'Subway/Metro'), route('4', 'Sheppard Line', 'Subway/Metro'), route('85', 'Sheppard East'), route('984', 'Sheppard West Express')];
    for (const q of ['Line 4 Sheppard', 'Line 4 (Sheppard)', 'Sheppard Line 4', '4']) expect(findRoute(ttc, q)?.shortName).toBe('4');
  });

  it('#1537: "Kipling Station" finds MiWay\'s "Kipling Terminal" stops, and no stop that is not a station', () => {
    const stops = [{ name: 'Kipling Terminal Platform A' }, { name: 'Kipling Terminal Platform B' }, { name: 'Kipling Ave at Dundas St' }, { name: 'Islington Station' }];
    expect(stopsNamed(stops, placeParts('Kipling Station')).map(s => s.name)).toEqual(['Kipling Terminal Platform A', 'Kipling Terminal Platform B']);
    expect(stopsNamed(stops, placeParts('Kipling Terminal')).map(s => s.name)).toEqual(['Kipling Terminal Platform A', 'Kipling Terminal Platform B']);
    expect(stopsNamed(stops, placeParts('Bloor Station'))).toEqual([]);
  });

  it('#1542: "E Line" as an agency suggests no agency for its "Line" alone', () => {
    const agencies = ['Texarkana T-Line', 'Mountain Line (Missoula)', 'Mountain Line (Flagstaff)', 'Metro Transit'];
    expect(closestByName(agencies, a => [a], a => a, 'E Line')).toEqual([]);
    expect(closestByName(agencies, a => [a], a => a, 'Mountain Line')).toEqual(['Mountain Line (Missoula)', 'Mountain Line (Flagstaff)']);
  });
});
