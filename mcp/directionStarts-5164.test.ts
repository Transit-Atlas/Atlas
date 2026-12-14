/**
 * Transit-Atlas/Atlas-Internal#1595 (CIV-5164) and #1605 (CIV-5173): each direction's first and last read the timetable's
 * trips by their direction, the id the route's rows are grouped by, not by headsign. YRT 85 Sunday's westbound trips are
 * "Napa Valley Drive - WB", a headsign no row carries, so its 8:51 PM last trip was dropped and the direction read 7:31 PM
 * beside a lastAtLineStop of 9:13 PM; a timetable without directions now reads a headsign as its row's (resolveDisplayHeadsign). Kingston 2's 4:42 AM "B - Bus Terminal" trip runs the Division Street way (St. Lawrence
 * College to the Bus Terminal along that pattern), so "to Bus Terminal" read a break from 4:42 AM to 7:30 PM. The rows are
 * the published release's (release-mxmlccrp); the starts are its timetable's, split by the trips' direction.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { directionSpansFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';
import { buildTimetable } from '../pipeline/timetable';
import { dayStartsByDirectionOf, mergeTimetables, splitTimetable } from '../shared/timetable';
import type { GtfsData } from '../types/gtfs';

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', name), 'utf8')) as RouteRows['rows'];
const clock = (s: string) => s.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });

describe('YRT 85 Sunday: westbound last trip (#1595)', () => {
  const rows = fixture('yrt-85-sunday-5164.json');
  const context = { directionLabels: { '0': 'Eastbound', '1': 'Westbound' } };
  const names = new Map([['1689', 'RUTHERFORD RD / PETER RUPERT AV']]);
  const nameOf = (s: string) => names.get(s) ?? null;
  const east = clock('8:27 9:05 9:19 9:59 10:39 11:19 12:10 12:53 13:36 14:19 15:01 15:44 16:27 17:01 17:42 18:27 19:04 19:45 20:26');
  const west = clock('8:22 9:02 9:42 10:22 11:05 11:48 12:31 13:14 13:57 14:40 15:23 16:05 16:47 17:31 18:07 18:48 19:31 20:10 20:51');
  const byHeadsign = new Map([['Leslie Street - EB', east], ['Napa Valley Drive - WB', west]]);

  it('reads 8:51 PM, not 7:31 PM, on a timetable without directions: its headsign is read as the row\'s', () => {
    const before = directionSpansFor({ rows }, context, nameOf).find(s => s.direction === 'Westbound')!;
    expect(before.last).toBe('7:31 PM');
    const wb = directionSpansFor({ rows }, context, nameOf, byHeadsign).find(s => s.direction === 'Westbound')!;
    expect([wb.last, wb.lastAtLineStop?.time]).toEqual(['8:51 PM', '9:13 PM']);
  });

  it('reads 8:51 PM from the trips of its direction', () => {
    const spans = directionSpansFor({ rows }, context, nameOf, byHeadsign, new Map([[0, east], [1, west]]));
    const wb = spans.find(s => s.direction === 'Westbound')!;
    expect(wb.last).toBe('8:51 PM');
    expect(wb.lastAtLineStop?.time).toBe('9:13 PM');
    expect(spans.find(s => s.direction === 'Eastbound')!.first).toBe('8:27 AM');
  });
});

describe('Kingston 2 weekday: no false break (#1605)', () => {
  const rows = fixture('kingston-2-weekday-5164.json');
  const division = clock('6:02 6:30 6:58 7:28 7:58 8:28 9:00 9:30 10:00 10:30 11:00 11:30 12:00 12:30 13:00 13:30 14:00 14:30 15:00 15:30 16:00 16:30 17:00 17:30 18:00 18:30 19:00 20:00 21:00 22:00 23:00');
  const busTerminal = clock('4:42 19:30 22:57 23:54');
  const byHeadsign = new Map([['Division Street', division], ['B - Bus Terminal', busTerminal]]);

  // The directions processing gives these trips (a local run of the current feed): the 4:42 AM and the 11:54 PM trips are
  // direction 0's, as the rows count them (the Division Street row's last start is 11:54 PM); 7:30 and 10:57 PM direction 1's.
  const byDirection = new Map([[0, [282, ...division, 1434]], [1, [1170, 1377]]]);

  it('puts the 4:42 AM trip in the direction it runs, so "to Bus Terminal" has no 4:42 AM–7:30 PM break', () => {
    const before = directionSpansFor({ rows }, undefined, () => null, byHeadsign).find(s => s.direction === 'to Bus Terminal')!;
    expect(before.breaks).toEqual(['4:42 AM–7:30 PM', '7:30 PM–10:57 PM']);
    const spans = directionSpansFor({ rows }, undefined, () => null, byHeadsign, byDirection);
    const toTerminal = spans.find(s => s.direction === 'to Bus Terminal')!;
    expect([toTerminal.first, toTerminal.last]).toEqual(['7:30 PM', '10:57 PM']);
    expect(toTerminal.breaks.some(b => b.startsWith('4:42 AM'))).toBe(false);
    expect(spans.find(s => s.direction === 'to Division Street')!.first).toBe('4:42 AM');
  });

  it('keeps reading headsigns on a timetable built before trips carried their direction', () => {
    expect(directionSpansFor({ rows }, undefined, () => null, byHeadsign, null)).toEqual(directionSpansFor({ rows }, undefined, () => null, byHeadsign));
  });
});

describe('the timetable records each trip\'s direction (#1595)', () => {
  const all = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
  const st = (trip: string, stop: string, seq: number, time: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time });
  const gtfs = (dirs: Array<string | undefined>) => ({
    routes: [{ route_id: 'r', route_short_name: '2' }],
    trips: dirs.map((d, i) => ({ trip_id: `t${i}`, route_id: 'r', service_id: 's', trip_headsign: 'B - Bus Terminal', ...(d == null ? {} : { direction_id: d }) })),
    stops: [{ stop_id: 'A', stop_name: 'A' }, { stop_id: 'B', stop_name: 'B' }],
    stopTimes: dirs.flatMap((_, i) => [st(`t${i}`, 'A', 1, `0${4 + i}:42:00`), st(`t${i}`, 'B', 2, `0${5 + i}:10:00`)]),
    calendar: [{ service_id: 's', ...all, start_date: '20260101', end_date: '20271231' }],
    calendarDates: [],
  }) as unknown as GtfsData;

  it('splits one headsign\'s starts by direction, a trip without one in direction 0', () => {
    const { index } = splitTimetable(buildTimetable(gtfs(['0', '1', undefined])));
    expect(Object.fromEntries(dayStartsByDirectionOf(index, ['r'], 'Weekday')!)).toEqual({ 0: [282, 402], 1: [342] });
  });

  it('is null on a timetable without them, and a merge keeps them only where both feeds have them', () => {
    const t = buildTimetable(gtfs(['1']));
    const { tripDirections: _, ...old } = t;
    expect(dayStartsByDirectionOf(splitTimetable(old).index, ['r'], 'Weekday')).toBeNull();
    expect(mergeTimetables(t, t).tripDirections).toEqual([1, 1]);
    expect(mergeTimetables(t, old).tripDirections).toBeUndefined();
  });
});
