import { describe, expect, it } from 'vitest';
import { wholeNameFirst } from './atlasData/stopsNear';

// #1637 (CIV-5226 T44, CIV-5336 T44): "Finch Station" read Jane and Finch Station's platforms, about 8 km west, at 0 m.
const stops = [
  'Jane and Finch Station - Eastbound Platform',
  'Finch Station - Southbound Platform',
  'Finch Station at Bus Bay 10',
  'Yonge St at Finch Ave West - Finch Station',
].map(name => ({ name }));

describe('wholeNameFirst (#1637)', () => {
  it('keeps the stops whose name has a part starting with the place', () => {
    expect(wholeNameFirst(stops, 'Finch Station').map(s => s.name)).toEqual(stops.slice(1).map(s => s.name));
  });
  it('a stop named exactly the place still wins alone', () => {
    expect(wholeNameFirst([...stops, { name: 'Finch Station' }], 'Finch Station').map(s => s.name)).toEqual(['Finch Station']);
  });
  it('keeps every match where no part starts with the place', () => {
    expect(wholeNameFirst(stops.slice(0, 1), 'Finch Station')).toHaveLength(1);
  });
  it('a place that is the start of a longer name part is not cut', () => {
    expect(wholeNameFirst([{ name: 'Finch Ave West at Yonge St' }, { name: 'Keele St at Finch Ave West' }], 'Finch').map(s => s.name)).toEqual(['Finch Ave West at Yonge St', 'Keele St at Finch Ave West']);
  });
});
