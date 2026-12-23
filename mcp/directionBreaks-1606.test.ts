/**
 * Transit-Atlas/Atlas-Internal#1606 (CIV-5174): Kingston 2 "to Bus Terminal" read first 4:42 AM and last 11:54 PM from the
 * timetable but kept its row's one break (7:42-10:57 PM): the row saw only two of its four trips. Where the timetable sets a
 * direction's first or last, its breaks are read from the same starts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { directionSpansFor } from './atlasData/cardLines';
import { timetableBreaks } from './atlasData/serviceBreaks';
import type { RouteRows } from './atlasData/routes';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json'), 'utf8')) as RouteRows['rows'];
const context = { directionLabels: { '0': 'Westbound', '1': 'Eastbound' } };

describe("a direction's breaks match its timetable first and last (#1606)", () => {
  it('a break is a run of empty clock hours between two starts', () => {
    expect(timetableBreaks([[282, 1170, 1377, 1434]], 282)).toEqual(['4:42 AM–7:30 PM']);
    expect(timetableBreaks([[360, 400, 450, 500]], 360)).toEqual([]);
    expect(timetableBreaks([[]], null)).toBeNull();
  });

  it('reads them from the starts only where the timetable moved the first or last', () => {
    const before = directionSpansFor({ rows }, context, () => null);
    const moved = directionSpansFor({ rows }, context, () => null, new Map([['Union Station GO', [250, 1170, 1434]]]));
    expect(moved.find(s => s.direction === 'Eastbound')!.breaks).toEqual(['4:10 AM–7:30 PM', '7:30 PM–11:54 PM']);
    expect(moved.find(s => s.direction === 'Westbound')).toEqual(before.find(s => s.direction === 'Westbound'));
  });

  // Atlas-Internal#1890: Roam 8X westbound's timetable starts. Its rows are read at a later stop, so the breaks read
  // "5:22 PM–7:32 PM" and "7:42 PM–9:40 PM", when no bus leaves, though its first and last matched the timetable's.
  const row = (directionId: number, headsign: string) => ({ routeId: '8X', directionId, headsign, departuresByHour: { 6: 1, 8: 1, 16: 1, 17: 1, 19: 1, 22: 1 }, departureSpan: { first: 417, last: 1342, gaps: [[1042, 1172], [1182, 1342]] }, tripStartFirst: 375, tripStartLast: 1300 });
  const roam = [row(0, 'Lake Louise'), row(1, 'Banff')] as unknown as RouteRows['rows'];
  const starts = [375, 465, 930, 990, 1130, 1300];
  const roamBreaks = ['7:45 AM–3:30 PM']; // The evening's waits are close to its usual one that day (CIV-7012).
  const westbound = (own: number[]) => directionSpansFor({ rows: roam }, undefined, () => null, null, new Map([[0, own], [1, starts]]))[0];

  it('reads them from starts that carry their direction, though the first and last are the same', () => {
    expect(westbound(starts)).toMatchObject({ first: '6:15 AM', last: '9:40 PM', breaks: roamBreaks });
  });

  it("leaves out the night before's after-midnight trips", () => {
    // Starts at 12:20 and 12:50 AM, half an hour after an 11:50 PM last trip, are the night before's.
    expect(westbound([20, 50, ...starts, 1430]).breaks).toEqual(roamBreaks);
  });

  it('a night route keeps its break through the day (TTC 320 Sunday: 3:42 AM to 8 AM, then from 1:12 AM)', () => {
    const night = [{ ...row(0, 'Queens Quay'), tripStartFirst: 222, tripStartLast: 1647 }, row(1, 'Steeles')] as unknown as RouteRows['rows'];
    const spans = directionSpansFor({ rows: night }, undefined, () => null, null, new Map([[0, [222, 252, 282, 312, 360, 420, 480, 1512, 1560, 1647]], [1, starts]]));
    expect(spans[0]).toMatchObject({ first: '3:42 AM', breaks: ['8 AM–1:12 AM (after midnight)'] });
  });

  it("keeps the rows' breaks where only headsigns match and they moved neither end", () => {
    const eastbound = (h: Map<string, number[]> | null) => directionSpansFor({ rows }, context, () => null, h).find(s => s.direction === 'Eastbound')!.breaks;
    expect(eastbound(new Map([['Union Station GO', [900, 910]]]))).toEqual(eastbound(null));
  });
});
