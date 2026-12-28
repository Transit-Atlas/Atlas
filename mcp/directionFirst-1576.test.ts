/**
 * Transit-Atlas/Atlas-Internal#1576 (CIV-5103): OC Transpo 7 weekday read service.first "4:30 AM" beside both directions'
 * first "during the 5 AM hour". The 4:30 AM trip (headsign "Rideau", from St-Laurent) is the westbound's first, before the
 * 5 AM start of the route figures; each direction's first now comes from the timetable as the whole line's does.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { directionSpansFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';
import { dayStartsByHeadsignOf, dayStartsOf } from '../shared/timetable';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
const context = { directionLabels: { '0': 'Westbound', '1': 'Eastbound' } };
const names = () => null;

describe("each direction's first trip agrees with the line's (#1576)", () => {
  it('splits the timetable starts by headsign, the same trips dayStartsOf reads', () => {
    const t = { routes: [['r7', '7'], ['r8', '8']] as Array<[string, string]>, headsigns: ['Rideau', 'St-Laurent'],
      trips: [[0, 0, 1, 0, 270], [0, 0, 1, 0, 300], [0, 1, 1, 0, 309], [1, 0, 1, 0, 200], [0, 1, 2, 0, 100]] as Array<[number, number, number, number, number]> };
    const by = dayStartsByHeadsignOf(t, ['r7'], 'Weekday');
    expect(Object.fromEntries(by)).toEqual({ Rideau: [270, 300], 'St-Laurent': [309] });
    expect([...by.values()].flat().sort()).toEqual(dayStartsOf(t, ['r7'], 'Weekday').sort());
  });

  it("a trip before the route figures' 5 AM start gives its own direction an exact first, never the other's", () => {
    const before = directionSpansFor({ rows }, context, names);
    const spans = directionSpansFor({ rows }, context, names, new Map([['Union Station GO', [250, 400]]]));
    const east = spans.find(s => s.direction === 'Eastbound')!, west = spans.find(s => s.direction === 'Westbound')!;
    expect(east.first).toBe('4:10 AM');
    expect(west).toEqual(before.find(s => s.direction === 'Westbound'));
  });

  it('a headsign both directions carry is left out, and no timetable leaves the spans as they were', () => {
    const shared = rows.map(p => (p && Number(p.directionId) === 1 ? { ...p, headsigns: [...((p as { headsigns?: string[] }).headsigns ?? []), 'Aldershot GO'] } : p));
    const before = directionSpansFor({ rows: shared }, context, names);
    expect(directionSpansFor({ rows: shared }, context, names, new Map([['Aldershot GO', [250]]]))).toEqual(before);
    expect(directionSpansFor({ rows }, context, names, null)).toEqual(directionSpansFor({ rows }, context, names));
  });

  it('route_frequency passes the timetable to directionSpansFor', () => {
    const src = readFileSync(join(import.meta.dirname, 'lineHours.ts'), 'utf8'); // CIV-7740
    expect(src).toMatch(/directionSpansFor\(r, by\.context, by\.nameOf, await trips\.routeStartsByHeadsign\(/);
  });
});
