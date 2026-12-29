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

// CIV-7896: the same where the agency leaves the number blank and puts it in the name.
describe('a number that starts a route\'s name follows the same rule', () => {
  const r = (longName: string) => ({ key: longName, name: longName, shortName: '', longName, mode: 'Bus', rows: [] });
  const routes = [r('Route 101'), r('Route 7-1'), r('Route 2'), r('Route 100X Expresslink')];
  it('finds the number itself, or the one with a letter after it', () => {
    expect(['2', 'Route 2', '100'].map(q => findRoute(routes, q)?.name)).toEqual(['Route 2', 'Route 2', 'Route 100X Expresslink']);
  });
  it('finds no route for a number none of them has', () => {
    expect(['1', '10', '0', '3'].map(q => findRoute(routes, q))).toEqual([null, null, null, null]);
  });
  it('comes after a name that gives the number whole (Tri-Valley 89)', () => {
    expect(findRoute([r('89er South'), r('80/89 City Route Mid-Day/City Commuter')], '89')?.name).toBe('80/89 City Route Mid-Day/City Commuter');
  });
});
