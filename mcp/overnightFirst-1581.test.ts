/**
 * Transit-Atlas/Atlas-Internal#1581 (CIV-5140): OC Transpo 7 weekday Overnight said "All 3 start the morning, in the 5 AM
 * hour" while service.first (the timetable) was 4:30 AM: the words counted the route rows, which start at 5 AM. They now
 * name the timetable's first trip, the one service.first gives (routeServiceSpan), where it comes before those hours.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exactFirstMinutes, startsOfDay, periodFigure } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';

const base = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
const dep: Record<string, number> = { '5': 3 };
for (let h = 6; h < 25; h++) dep[String(h)] = 4;
dep['25'] = 1;
const route = { key: '7', name: '7', shortName: '7', longName: null, mode: 'bus', rows: [{ ...base[0], departuresByHour: dep }] } as unknown as RouteRows;

describe("Overnight's words name the timetable's first trip (#1581)", () => {
  it('a first trip before the hour the morning trips are counted from is named', () => {
    expect(periodFigure(route, 'overnight').meaning).toMatch(/^None run through the night: the last trip leaves at .*, and these 3 are morning trips, in the 5 AM hour$/);
    expect(periodFigure(route, 'overnight', 270).meaning).toMatch(/these 3 are morning trips; the first of the morning, from the timetable, leaves at 4:30 AM$/);
    // #1581 (CIV-5140): no "5 AM hour" beside an earlier first trip (TTC 504 weekday Overnight, 4:03 AM).
    expect(periodFigure(route, 'overnight', 243).meaning).not.toMatch(/AM hour/);
  });

  it('a first trip inside those hours, or none, leaves the words as they were', () => {
    const plain = periodFigure(route, 'overnight').meaning;
    expect(periodFigure(route, 'overnight', 309).meaning).toBe(plain);
    expect(periodFigure(route, 'overnight', null).meaning).toBe(plain);
  });

  it("reads service.first's exact time only, never an hour", () => {
    expect(exactFirstMinutes({ first: '4:30 AM' })).toBe(270);
    expect(exactFirstMinutes({ first: 'during the 5 AM hour' })).toBeNull();
    expect(exactFirstMinutes(null)).toBeNull();
  });

  it('leaves out the night before\'s buses, which service.first leaves out (NJ Transit 139 on Sunday: 2:07 AM, and the day\'s first at 3:39; CIV-7752)', () => {
    expect(startsOfDay([65, 127, 219.5, 240, 1545], { first: '3:39 AM' })).toEqual([65, 219.5, 240, 1545]);
    // A shorter trip the answer lists before its first is the morning's (Fresno 26).
    expect(startsOfDay([355, 370], { first: '6:10 AM', shorterTripsFirst: [{ leaves: '5:55 AM', stops: 9 }] })).toEqual([355, 370]);
    expect(startsOfDay([127, 219], { first: 'during the 3 AM hour' })).toEqual([127, 219]);
    expect(startsOfDay([127, 219], null)).toEqual([127, 219]);
  });

  it('route_frequency passes service.first to the Overnight figure', () => {
    const src = ['tools.ts', 'routePeriods.ts'].map(f => readFileSync(join(import.meta.dirname, f), 'utf8')).join('\n');
    expect(src).toMatch(/p === 'overnight' \? data\.periodFigure\(r, p, serviceFirst(, cardContext)?(, tripStarts)?(, firstStops)?(, serviceLast)?\)/);
    expect(src).toMatch(/const serviceFirst = allNight \? null : data\.exactFirstMinutes\(/);
  });
});
