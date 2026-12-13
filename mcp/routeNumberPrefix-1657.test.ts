import { describe, expect, it } from 'vitest';
import { findRoute, longerNumber } from './atlasData/routes';

// Transit-Atlas/Atlas-Internal#1657 (CIV-5384): OC Transpo "13" on Sunday answered for 138.
describe('a route number never picks a longer number (#1657)', () => {
  const r = (shortName: string, longName = '') => ({ key: shortName, name: shortName, shortName, longName, mode: 'Bus', rows: [] });
  const sunday = [r('138', "Place d'Orléans ↔ Hiawatha"), r('30', 'Millennium'), r('153', 'Lincoln Fields'), r('13A', 'Test')];
  it('finds no route for "13", "3" or "15" when only 138, 30 and 153 run', () => {
    expect(findRoute(sunday.filter(x => x.shortName !== '13A'), '13')).toBeNull();
    expect(findRoute(sunday, '3')).toBeNull();
    expect(findRoute(sunday, '15')).toBeNull();
  });
  it('still finds the same number with a letter after it, and the exact number', () => {
    expect(findRoute(sunday, '13')?.shortName).toBe('13A');
    expect(findRoute([...sunday, r('13', 'Gatineau ↔ Tunney’s Pasture')], '13')?.shortName).toBe('13');
  });
  it('tells a longer number from the same one', () => {
    expect(longerNumber('138', '13')).toBe(true);
    expect(longerNumber('013', '13')).toBe(false);
    expect(longerNumber('13A', '13')).toBe(false);
    expect(longerNumber('King', '13')).toBe(false);
  });
});
