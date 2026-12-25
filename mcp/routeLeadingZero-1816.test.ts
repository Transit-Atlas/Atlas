/**
 * Atlas-Internal#1816 (round b3 T7): Hamilton's 2 Barton is stored as "02" / "BARTON", so "2 Barton" matched no route in
 * route_frequency, and schedule_changes (whose unchanged routes carry only their number) said it was in neither schedule.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findRoute, routesHoldingWords } from './atlasData/routes';

const route = (shortName: string, longName: string) => ({ shortName, name: shortName, longName, mode: 'Bus' });
const routes = [route('01', 'KING'), route('02', 'BARTON'), route('20', 'A LINE EXPRESS'), route('22', 'UPPER OTTAWA')];

describe('a number stored with leading zeros is found as typed without them (#1816)', () => {
  it('"2 Barton" and "Barton 2" are route 02', () => {
    expect(findRoute(routes, '2 Barton')?.shortName).toBe('02');
    expect(findRoute(routes, 'Barton 2')?.shortName).toBe('02');
    expect(routesHoldingWords(routes, '2 barton').map(r => r.shortName)).toEqual(['02']);
  });
  it('a different number is still no match ("20 Barton" is not 02)', () => {
    expect(findRoute(routes, '20 Barton')?.shortName).not.toBe('02');
  });
  it('schedule_changes reads the name as route_frequency does before saying a route is in neither schedule', () => {
    const src = readFileSync(new URL('./scheduleChangesTools.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const list = await data\.routeList\(a, file\.day \?\? DAY_TYPES\[0\]\)[\s\S]+const current = data\.findRoute\(list, String\(routeQuery\)\);\n\s+if \(current\) matches = data\.comparisonRoutes\(file, current\.shortName\);/);
  });
});
