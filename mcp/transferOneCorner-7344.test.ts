import { describe, expect, it } from 'vitest';
import { sameCornerStops } from './transferTools';

// CIV-7344 (Atlas-Internal#2314): the TTC's 504 and 47 meet at Queen and Lansdowne, at stops 38 m apart named the other way round.
const at = [{ name: 'Queen St West at Lansdowne Ave', lat: 43.6393, lon: -79.4395 }];
const near = (name: string, metres = 38) => ({ name, lat: 43.6393 + metres / 111_320, lon: -79.4395 });
const found = (...stops: ReturnType<typeof near>[]) => sameCornerStops([...at, ...stops], at[0].name, at).map(s => s.name);

describe('sameCornerStops', () => {
  it('finds the stop named with the same two streets the other way round', () => {
    expect(found(near('Lansdowne Ave at Queen St West'))).toEqual(['Lansdowne Ave at Queen St West']);
  });
  it('leaves out a nearby stop on a third street, and the same two streets far away', () => {
    expect(found(near('Macdonell Ave at Queen St West'), near('Lansdowne Ave at Seaforth Ave'), near('Lansdowne Ave at Queen St West', 900))).toEqual([]);
  });
  it('finds nothing for a stop that names no corner', () => {
    expect(sameCornerStops([near('Queen St West at Lansdowne Ave')], 'Lansdowne Station', at)).toEqual([]);
  });
});
