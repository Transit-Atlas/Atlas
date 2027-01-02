import { describe, expect, it } from 'vitest';
import { metresBetween, withinMetres, withinMetresOfAny, type LatLon } from './geoDistance';

/** The same spread of points each run (a small linear congruential generator). */
function spread(n: number, seed: number, centre: LatLon, degrees: number): LatLon[] {
  let x = seed;
  const next = () => (x = (x * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648 - 0.5;
  return Array.from({ length: n }, () => ({ lat: centre.lat + next() * degrees, lon: centre.lon + next() * degrees }));
}

describe('withinMetresOfAny (CIV-8201)', () => {
  it.each([['Toronto', 43.7, -79.4], ['Miami', 25.8, -80.2], ['Anchorage', 61.2, -149.9]])('gives what measuring every distance gives, around %s', (_name, lat, lon) => {
    const stops = spread(40, 7, { lat, lon }, 0.2), places = spread(1_500, 11, { lat, lon }, 0.8);
    const near = withinMetresOfAny(stops);
    for (const metres of [400, 8_000]) {
      const measured = places.map(p => stops.some(s => metresBetween(s, p) <= metres));
      expect(places.map(p => near(p, metres))).toEqual(measured);
      expect(places.map(p => stops.some(s => withinMetres(s, p, metres)))).toEqual(measured);
      expect(new Set(measured).size).toBe(2); // some in, some out, so the comparison says something
    }
  });

  it('is never near no points', () => {
    expect(withinMetresOfAny([])({ lat: 43.7, lon: -79.4 }, 8_000)).toBe(false);
  });
});
