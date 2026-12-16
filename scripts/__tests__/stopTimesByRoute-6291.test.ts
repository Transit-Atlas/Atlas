// CIV-6291: the Live analysis read a timetable's whole stop_times.txt for every route. A route's own cut must give it the same rows.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readCsvByLine } from '../live/live-agency-summary';
import { cutStopTimesByRoute, stopTimesFileFor } from '../live/stopTimesByRoute';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'stop-times-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const feed = (trips: string, stopTimes: string) => { writeFileSync(join(dir, 'trips.txt'), trips); writeFileSync(join(dir, 'stop_times.txt'), stopTimes); };
const own = () => readdirSync(dir).filter(f => f.endsWith('-stop_times.txt')).sort();
/** What the analysis keeps for a route: its trips' rows, from the file it would read or from the whole one. */
const rows = (route: string, file: string) => {
  const ids = new Set(readCsvByLine(readFileSync(join(dir, 'trips.txt'), 'utf8'), t => t.route_id === route).map(t => t.trip_id));
  return readCsvByLine(readFileSync(file, 'utf8'), r => ids.has(r.trip_id));
};
const TRIPS = 'route_id,trip_id,trip_headsign\n43,a,"East - 43, Kennedy"\n7,b,North\n43,c,West\n8,d,none\n';

describe('cutStopTimesByRoute', () => {
  it('gives each route the same rows, in the same order, as the whole file', () => {
    feed(TRIPS, 'trip_id,departure_time,stop_id,stop_headsign\na,07:00:00,1,"43 KENNEDY, STN"\nb,07:01:00,5,""\nc,07:02:00,2,x\na,07:03:00,3,"43 KENNEDY, STN"\nzz,07:04:00,9,x\n');
    expect(cutStopTimesByRoute(dir)).toBe(3);
    for (const route of ['43', '7']) {
      expect(stopTimesFileFor(dir, route)).toBe(join(dir, `${route}-stop_times.txt`));
      expect(rows(route, stopTimesFileFor(dir, route))).toEqual(rows(route, join(dir, 'stop_times.txt')));
    }
    expect(rows('43', stopTimesFileFor(dir, '43')).map(r => r.stop_id)).toEqual(['1', '2', '3']);
    expect(rows('8', stopTimesFileFor(dir, '8'))).toEqual([]);
  });
  it('reads a trip id that is quoted, in a later column, with Windows line ends and a byte order mark', () => {
    feed(TRIPS, '﻿stop_id,"trip_id",note\r\n1,"a",x\r\n2,b,"y, z"\r\n3,"c",x');
    expect(cutStopTimesByRoute(dir)).toBe(3);
    for (const route of ['43', '7']) expect(rows(route, stopTimesFileFor(dir, route))).toEqual(rows(route, join(dir, 'stop_times.txt')));
    expect(rows('43', stopTimesFileFor(dir, '43')).map(r => r.stop_id)).toEqual(['1', '3']);
  });
  it('gives a trip listed under two routes to both', () => {
    feed('route_id,trip_id\n1,a\n2,a\n', 'trip_id,stop_id\na,9\n');
    cutStopTimesByRoute(dir);
    for (const route of ['1', '2']) expect(rows(route, stopTimesFileFor(dir, route))).toHaveLength(1);
  });
  it.each([
    ['a quoted field over two lines', 'trip_id,stop_headsign\na,"two\nlines"\n'],
    ['a quoted field before the trip id', 'stop_headsign,trip_id\n"x, y",a\n'],
    ['no trip_id column', 'trip,stop_id\na,1\n'],
  ])('leaves a timetable with %s whole', (_, stopTimes) => {
    feed(TRIPS, stopTimes);
    expect(cutStopTimesByRoute(dir)).toBe(0);
    expect(own()).toEqual([]);
    expect(stopTimesFileFor(dir, '43')).toBe(join(dir, 'stop_times.txt'));
  });
  it('leaves a route that cannot name a file of its own to the whole one, and clears an earlier cut', () => {
    writeFileSync(join(dir, 'old-stop_times.txt'), 'from another timetable');
    feed('route_id,trip_id\nA/B,a\nb,b\nB,c\n9,d\n', 'trip_id,stop_id\na,1\nb,2\nc,3\nd,4\n');
    expect(cutStopTimesByRoute(dir)).toBe(1);
    expect(own()).toEqual(['9-stop_times.txt']);
    expect(existsSync(stopTimesFileFor(dir, 'A/B'))).toBe(true);
    expect(rows('b', stopTimesFileFor(dir, 'b'))).toHaveLength(1);
  });
});
