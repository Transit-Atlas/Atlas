import { describe, expect, it } from 'vitest';
import { dropFeedSeconds } from '../parseGtfs';
import { t2m } from '../transit-utils';
import type { GtfsData } from '../../types/gtfs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { departureMerge } from '../../shared/combinedService';

// #1824 (CIV-2959): TTC Line 4 runs every 5:30 and read "every 5" in whole minutes. Only the routes an agency config
// lists in `secondsRoutes` keep their seconds; every other time reads whole minutes, as before.
const feed = (): Partial<GtfsData> => ({
  routes: [{ route_id: 'r4', route_short_name: '4' }, { route_id: 'r504', route_short_name: '504' }] as GtfsData['routes'],
  trips: [{ trip_id: 'a', route_id: 'r4' }, { trip_id: 'b', route_id: 'r504' }] as GtfsData['trips'],
  stopTimes: [
    { trip_id: 'a', stop_id: 's', stop_sequence: '1', arrival_time: '20:05:30', departure_time: '20:05:30' },
    { trip_id: 'b', stop_id: 's', stop_sequence: '1', arrival_time: '20:05:45', departure_time: '20:05:45' },
  ] as GtfsData['stopTimes'],
  frequencies: [{ trip_id: 'b', start_time: '06:00:30', end_time: '09:00:30', headway_secs: '600' }] as GtfsData['frequencies'],
});

describe('secondsRoutes (#1824)', () => {
  it('keeps seconds only on listed routes', () => {
    const g = feed();
    dropFeedSeconds(g, ['4']);
    expect(g.stopTimes!.map(s => s.departure_time)).toEqual(['20:05:30', '20:05:00']);
    expect(g.frequencies![0]).toMatchObject({ start_time: '06:00:00', end_time: '09:00:00' });
    expect(t2m(g.stopTimes![0].departure_time!)).toBe(20 * 60 + 5.5);
  });

  it('leaves times with fewer than two colons untouched, and reads the first two fields of the rest', () => {
    const g: Partial<GtfsData> = {
      routes: [{ route_id: 'r', route_short_name: '9' }] as GtfsData['routes'],
      trips: [{ trip_id: 'a', route_id: 'r' }] as GtfsData['trips'],
      stopTimes: [
        { trip_id: 'a', stop_id: 's', stop_sequence: '1', arrival_time: '08:00:00', departure_time: '08:00' },
        { trip_id: 'a', stop_id: 's', stop_sequence: '1', arrival_time: '08:00:00', departure_time: ' 08:00:30 ' },
        { trip_id: 'a', stop_id: 's', stop_sequence: '1', arrival_time: '08:00:00', departure_time: '' },
        { trip_id: 'a', stop_id: 's', stop_sequence: '1', arrival_time: '08:00:00', departure_time: '0800' },
        { trip_id: 'a', stop_id: 's', stop_sequence: '1', arrival_time: '08:00:00', departure_time: '08:00:30:99' },
        { trip_id: 'a', stop_id: 's', stop_sequence: '1', arrival_time: '08:00:00', departure_time: '8:5:3' },
      ] as GtfsData['stopTimes'],
      frequencies: [],
    };
    dropFeedSeconds(g, undefined);
    expect(g.stopTimes!.map(s => s.departure_time)).toEqual(['08:00', '08:00:00', '', '0800', '08:00:00', '8:5:00']);
  });

  it('reads every time in whole minutes without a list, as main always has', () => {
    const g = feed();
    dropFeedSeconds(g, undefined);
    expect(g.stopTimes!.map(s => t2m(s.departure_time!))).toEqual([1205, 1205]);
    expect(t2m('8:05')).toBe(485);
  });

  // Transit-Atlas/Atlas-Internal#1569: at Dufferin Station the 29 and 929 leave close together. Since CIV-5146 only trips in the
  // same minute merge, but whole minutes still put two buses 50 s apart in one minute: weekday evening at stop 2013 read 37
  // departures of 47 (median wait 7 min against 2.5 with seconds).
  it('keeps two buses 50 s apart as two departures on routes listed, where whole minutes merged them', () => {
    const times = ['19:00:05', '19:00:55', '19:03:05', '19:03:55'].map(t => t2m(t)!);
    const floored = ['19:00:00', '19:00:00', '19:03:00', '19:03:00'].map(t => t2m(t)!);
    expect(departureMerge(floored, 1140, 1200).departures).toBe(2);
    expect(departureMerge(times, 1140, 1200).departures).toBe(4);
    const ttc = JSON.parse(readFileSync(join(import.meta.dirname, '../../config/agencies/ttc.json'), 'utf8')) as { secondsRoutes: string[] };
    expect(ttc.secondsRoutes).toEqual(expect.arrayContaining(['1', '4', '29', '929']));
  });
});
