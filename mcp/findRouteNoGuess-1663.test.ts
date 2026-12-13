import { describe, expect, it } from 'vitest';
import { findRoute } from './atlasData/routes';

const route = (shortName: string, longName: string) => ({ shortName, name: shortName, longName, mode: 'Bus' });

// #1663 (CIV-5318): Pittsburgh "MI" (the Monongahela Incline, not in the feed) answered for 19L Emsworth Limited.
describe('findRoute never guesses from letters inside another word (#1663)', () => {
  const routes = [route('19L', 'Emsworth Limited'), route('G2', 'West Busway'), route('P1', 'East Busway - All Stops')];
  it('finds no route for letters found only inside a name', () => {
    expect(findRoute(routes, 'MI')).toBeNull();
    expect(findRoute(routes, 'way')).toBeNull();
  });
  it('still finds a name holding the words typed, and a number that starts with what was typed', () => {
    expect(findRoute(routes, 'West Busway')?.shortName).toBe('G2');
    expect(findRoute(routes, 'busway')?.shortName).toBe('G2');
    expect(findRoute(routes, '19')?.shortName).toBe('19L');
  });
});
