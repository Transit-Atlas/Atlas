import { describe, expect, it } from 'vitest';
import { coverageLimits, liveRouteName, recordedRouteNames, type LiveCoverage } from '../liveCoverage';

// Atlas-Internal#1579: Live's limits named MBTA's Silver Line by route id (741-751) and left out Mattapan, while the ranking
// lists SL1-SLW and Mattapan. Route entries as the MCP's routeIdNames gives them: name is the short name, else the long name.
const mbtaIds = new Map<string, { name: string; longName: string | null }>([
  ['741', { name: 'SL1', longName: 'Logan Airport Terminals - South Station' }],
  ['746', { name: 'SLW', longName: 'Silver Line Way - South Station' }],
  ['751', { name: 'SL4', longName: 'Nubian Station - South Station' }],
  ['Mattapan', { name: 'Mattapan Line', longName: 'Mattapan Line' }],
  ['Green-B', { name: 'B', longName: 'Green Line B' }],
  ['23', { name: '23', longName: 'Ashmont Station - Ruggles Station via Washington Street' }],
  ['57', { name: '57', longName: 'Watertown Yard - Kenmore Station' }],
  ['57A', { name: '57A', longName: 'Oak Square - Kenmore Station' }],
  ['1', { name: '1', longName: 'Harvard Square - Nubian Station' }],
]);

describe('recorded routes by the names Live ranks them under (Atlas-Internal#1579)', () => {
  it('a route with no short name keeps its id, as the ranking names it', () => {
    expect(liveRouteName('Mattapan', { name: 'Mattapan Line', longName: 'Mattapan Line' })).toBe('Mattapan');
    expect(liveRouteName('741', { name: 'SL1', longName: 'Logan Airport Terminals - South Station' })).toBe('SL1');
    expect(liveRouteName('99', undefined)).toBe('99');
  });

  it('MBTA: the Silver Line by its SL names, Mattapan and the Green Line included, unrecorded routes left out', () => {
    expect(recordedRouteNames('mbta', mbtaIds)).toEqual(['23', '57', 'B', 'Mattapan', 'SL1', 'SL4', 'SLW']);
  });

  it('limits name the same routes, never a bare Silver Line id', () => {
    const c: LiveCoverage = { slug: 'mbta', feeds: ['vehicle positions'], routes: ['23', '57', '741', '746', '751'], firstDay: '2026-11-20', lastDay: '2026-12-11', daysRecorded: 20, recordingNow: true, archiveOnly: true };
    const [line] = coverageLimits(c, 11, '2026-12-11', recordedRouteNames('mbta', mbtaIds));
    expect(line).toBe('Live records only routes 23, 57, B, Mattapan, SL1, SL4, SLW.');
    expect(line).not.toMatch(/\b74\d\b|\b75\d\b/);
    // Without route names (none on hand), the stored list stands.
    expect(coverageLimits(c, 11, '2026-12-11', recordedRouteNames('mbta', new Map()))[0]).toBe('Live records only routes 23, 57, 741, 746, 751.');
  });

  it('a catch-all feed records every route; an agency with no position feed gives none', () => {
    const anyIds = new Map([['1', { name: '1', longName: null }]]);
    expect(recordedRouteNames('hamilton', anyIds)).toBe('every route');
    expect(recordedRouteNames('no-such-agency', anyIds)).toBeNull();
  });
});
