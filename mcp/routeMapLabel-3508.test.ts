import { describe, expect, it } from 'vitest';
import { mapLabel } from './tools';

// CIV-3508: route_frequency's name is the route as the map labels it, not the feed's raw name.
describe('route_frequency names a route as the map does (CIV-3508)', () => {
  const yrt = { slug: 'yrt', name: 'York Region Transit' };
  it('reads "Viva Blue" for the feed\'s "blue" / "VIVA BLUE"', () => {
    expect(mapLabel(yrt, 'blue', 'VIVA BLUE')).toBe('Viva Blue');
  });
  it('keeps the number with the name for a numbered route', () => {
    expect(mapLabel(yrt, '098', 'YONGE')).toMatch(/Yonge/);
    expect(mapLabel(yrt, '098', 'YONGE')).not.toMatch(/YONGE/);
  });
});
