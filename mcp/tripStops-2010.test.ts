import { describe, expect, it } from 'vitest';
import { named, namedByWords } from './tripData';
import type { McpStop } from '../shared/mcpStore';

// #2010: a typed place matches whole words of a stop's name, never part of a word.
const stop = (id: string, name: string): McpStop => ({ id, name, lat: 0, lon: 0, routeIds: [] });
const stops = [
  stop('1', 'FINCH GO BUS TERMINAL PLATFORM 2'),
  stop('2', 'MARTIN GROVE RD / GOLDFINCH PL'),
  stop('3', 'FINCHAM AV / NOEL ST'),
  stop('4', 'Finch Station'),
  stop('5', 'Dufferin Stn'),
];

describe('trip stops by name (#2010)', () => {
  it('matches whole words, not part of a word', () => {
    expect(named(stops, 'Finch').map(s => s.id)).toEqual(['1', '4']);
  });
  it('still matches several words and the station shorthand', () => {
    expect(named(stops, 'Finch Station').map(s => s.id)).toEqual(['4']);
    expect(named(stops, 'Dufferin Station').map(s => s.id)).toEqual(['5']);
    expect(named(stops, 'finch go bus terminal').map(s => s.id)).toEqual(['1']);
  });
});

// #2241 (CIV-4379): CTA "O'Hare" matched Damen-O'Hare too, which trips reach first, so trip_time said 8 minutes.
describe('a stop named exactly the query comes first (#2241)', () => {
  const cta = [stop('1', "Damen-O'Hare"), stop('2', "O'Hare"), stop('3', "Harlem-O'Hare"), stop('4', 'Clark/Lake')];
  it('reads only the stops named exactly the query, else every whole-word match', () => {
    expect(named(cta, "O'Hare").map(s => s.id)).toEqual(['2']);
    expect(named(cta, 'Damen').map(s => s.id)).toEqual(['1']);
    expect(named(stops, 'Finch').map(s => s.id)).toEqual(['1', '4']);
  });
});

// CIV-4379: Calgary "Brentwood Station" reads "Brentwood LRT Station" by its words, in any order.
describe('stops by every word of the query (CIV-4379)', () => {
  const calgary = [stop('1', 'SB 31 ST NW @ S. of Brentwood Station'), stop('2', 'Brentwood LRT Station'), stop('3', 'Brentwood Village Mall')];
  it('matches each word as a whole word, in any order', () => {
    expect(named(calgary, 'Brentwood Station').map(s => s.id)).toEqual(['1']);
    expect(namedByWords(calgary, 'Brentwood Station').map(s => s.id)).toEqual(['1', '2']);
    expect(namedByWords(calgary, 'Station Brent').map(s => s.id)).toEqual([]);
    expect(namedByWords(calgary, '').map(s => s.id)).toEqual([]);
  });
});

// #2245 (CIV-4383): a platform's "towards" clause names where its trains go, so it never matches the destination.
describe('a platform named towards a place is not at that place (#2245)', () => {
  const ttc = [
    stop('13815', 'Union Station - Northbound Platform Towards Vaughan Metropolitan Centre'),
    stop('15662', 'Vaughan Metropolitan Centre Station - Subway Platform'),
    stop('15663', 'Vaughan Metropolitan Centre Station - Southbound Platform'),
  ];
  it('matches the place before "towards", never the destination after it', () => {
    expect(named(ttc, 'Vaughan Metropolitan Centre').map(s => s.id)).toEqual(['15662', '15663']);
    expect(namedByWords(ttc, 'Vaughan Metropolitan Centre').map(s => s.id)).toEqual(['15662', '15663']);
    expect(named(ttc, 'Union Station').map(s => s.id)).toEqual(['13815']);
  });
});
