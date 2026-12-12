import { describe, expect, it } from 'vitest';
import { dropNoLocationStopTimes, isNoLocationStop } from '../noLocationStops';
import type { GtfsData } from '../../types/gtfs';
import { applyStopTimeFixes } from '../preprocess/run';

// CIV-3558 (#2042, #2043; Ryan 2026-11-30 picked "1"): stop times at a stop placed at 0,0 are left out, for every agency.
const st = (trip_id: string, t: string, stop_id: string, seq: number) => ({ trip_id, arrival_time: t, departure_time: t, stop_id, stop_sequence: String(seq) });

describe('stops placed at 0,0 (CIV-3558)', () => {
  it('reads 0,0 in any written form as no location, and blank or real coordinates as a place', () => {
    expect(isNoLocationStop({ stop_lat: '0.0000000000', stop_lon: '0.0000000000' })).toBe(true);
    expect(isNoLocationStop({ stop_lat: '0', stop_lon: '-0' })).toBe(true);
    expect(isNoLocationStop({ stop_lat: '', stop_lon: '' })).toBe(false);
    expect(isNoLocationStop({ stop_lat: '0', stop_lon: '-97.5' })).toBe(false);
    expect(isNoLocationStop({ stop_lat: '25.9', stop_lon: '-97.5' })).toBe(false);
  });

  it("leaves out Brownsville's buffer stop times, so the template trip's real stops stay in order", () => {
    // TL-5516 (Route 5): the 0,0 buffer stop holds the frequency window's 07:30 end and 06:00 start.
    const gtfs = {
      stops: [
        { stop_id: 'TL-780', stop_name: 'buffer (not a stop)', stop_lat: '0.0000000000', stop_lon: '0.0000000000' },
        { stop_id: 'TL-155', stop_name: '13th St & Monroe', stop_lat: '25.90', stop_lon: '-97.49' },
        { stop_id: 'TL-661', stop_name: 'Alton Gloor', stop_lat: '25.95', stop_lon: '-97.52' },
      ],
      stopTimes: [st('TL-5516', '07:30:00', 'TL-780', 1), st('TL-5516', '06:03:00', 'TL-155', 20), st('TL-5516', '06:12:00', 'TL-661', 120), st('TL-5516', '06:00:00', 'TL-780', 1000)],
    } as unknown as Pick<GtfsData, 'stops' | 'stopTimes'>;
    const out = dropNoLocationStopTimes(gtfs);
    expect(out.dropped).toBe(2);
    expect(out.stopIds).toEqual(['TL-780']);
    expect(out.gtfs.stopTimes.map(r => r.departure_time)).toEqual(['06:03:00', '06:12:00']);
  });

  it('keeps a frequency window at one trip where the left-out times had made it one (manager, 2026-12-01, option 1)', () => {
    // TL-5449 (Route 2): the buffer stop marks the 06:00–07:20 window; every 4215 s would read as two trips without it.
    const gtfs = {
      stops: [
        { stop_id: 'TL-780', stop_name: 'buffer (not a stop)', stop_lat: '0.0000000000', stop_lon: '0.0000000000' },
        { stop_id: 'a', stop_lat: '25.90', stop_lon: '-97.49' },
        { stop_id: 'b', stop_lat: '25.95', stop_lon: '-97.52' },
      ],
      stopTimes: [st('TL-5449', '06:00:00', 'TL-780', 0), st('TL-5449', '06:05:00', 'a', 10), st('TL-5449', '07:14:00', 'b', 740), st('TL-5449', '07:20:00', 'TL-780', 1000)],
      frequencies: [{ trip_id: 'TL-5449', start_time: '06:00:00', end_time: '07:20:00', headway_secs: '4215' }, { trip_id: 'other', start_time: '06:00:00', end_time: '07:20:00', headway_secs: '600' }],
    } as unknown as Pick<GtfsData, 'stops' | 'stopTimes' | 'frequencies'>;
    const out = dropNoLocationStopTimes(gtfs);
    expect(out.oneTripWindows).toBe(1);
    expect(out.gtfs.frequencies).toEqual([
      // #2140: and moved with its first real stop time, 06:05, so the generated trip keeps the feed's times.
      { trip_id: 'TL-5449', start_time: '06:05:00', end_time: '07:25:00', headway_secs: '4800' },
      { trip_id: 'other', start_time: '06:00:00', end_time: '07:20:00', headway_secs: '600' },
    ]);
  });

  it("moves a template's window with its first real stop, so its buses keep the feed's times (#2140, CIV-3922)", () => {
    // TL-5472 (Route 2 evening): 19:00 at the buffer and the out-of-service stop, 19:03 at Washington & 9th, 20:20 at TL-501.
    // Timed from 19:03 against a 19:00 start, every stop read 3 min early: "every 30 min until 8:17 PM".
    const gtfs = {
      stops: [
        { stop_id: 'TL-840', stop_name: 'Out of service', stop_lat: '0.0000000000', stop_lon: '0.0000000000' },
        { stop_id: 'TL-780', stop_name: 'buffer (not a stop)', stop_lat: '0.0000000000', stop_lon: '0.0000000000' },
        { stop_id: 'TL-792', stop_lat: '25.90', stop_lon: '-97.50' },
        { stop_id: 'TL-501', stop_lat: '25.91', stop_lon: '-97.49' },
      ],
      stopTimes: [st('TL-5472', '19:00:00', 'TL-840', 0), st('TL-5472', '19:00:00', 'TL-780', 1), st('TL-5472', '19:03:00', 'TL-792', 20), st('TL-5472', '20:20:00', 'TL-501', 290), st('TL-5472', '20:30:00', 'TL-780', 300)],
      frequencies: [{ trip_id: 'TL-5472', start_time: '19:00:00', end_time: '20:30:00', headway_secs: '2376' }],
    } as unknown as Pick<GtfsData, 'stops' | 'stopTimes' | 'frequencies'>;
    const out = dropNoLocationStopTimes(gtfs);
    expect(out.movedWindows).toBe(1);
    const [row] = out.gtfs.frequencies!;
    expect([row.start_time, row.end_time]).toEqual(['19:03:00', '20:33:00']);
  });

  it("reads the windows on the agency's own stop time fixes, so a 12-hour typo doesn't set one template's window apart from its twin's (#2140)", () => {
    // TL-5509 (Route 60): 12:30-14:00 every 1349 s, its real stops written 00:40 and 00:49 for 12:40 and 12:49 (CIV-3544 fixes).
    const gtfs = {
      stops: [
        { stop_id: 'TL-780', stop_name: 'buffer (not a stop)', stop_lat: '0.0000000000', stop_lon: '0.0000000000' },
        { stop_id: 'a', stop_lat: '25.90', stop_lon: '-97.49' },
        { stop_id: 'b', stop_lat: '25.95', stop_lon: '-97.52' },
      ],
      stopTimes: [st('TL-5509', '12:30:00', 'TL-780', 0), st('TL-5509', '00:40:00', 'a', 35), st('TL-5509', '00:49:00', 'b', 80), st('TL-5509', '14:00:00', 'TL-780', 1000)],
      frequencies: [{ trip_id: 'TL-5509', start_time: '12:30:00', end_time: '14:00:00', headway_secs: '1349' }],
    } as unknown as Pick<GtfsData, 'stops' | 'stopTimes' | 'frequencies'>;
    const fixes = [{ tripId: 'TL-5509', stopSequence: '35', from: '00:40:00', to: '12:40:00' }, { tripId: 'TL-5509', stopSequence: '80', from: '00:49:00', to: '12:49:00' }];
    // CIV-4521: processGtfs applies the fixes once, before this step, and the windows read the fixed times.
    const out = dropNoLocationStopTimes(applyStopTimeFixes(gtfs as unknown as GtfsData, fixes) as typeof gtfs);
    expect(out.gtfs.frequencies).toEqual([{ trip_id: 'TL-5509', start_time: '12:40:00', end_time: '14:10:00', headway_secs: '1349' }]);
    expect(out.gtfs.stopTimes.map(r => r.departure_time)).toEqual(['12:40:00', '12:49:00']);
  });

  it('leaves a window alone when the left-out stop times were not the first', () => {
    const gtfs = {
      stops: [{ stop_id: 'z', stop_lat: '0', stop_lon: '0' }, { stop_id: 'a', stop_lat: '25.9', stop_lon: '-97.5' }, { stop_id: 'b', stop_lat: '25.95', stop_lon: '-97.5' }],
      stopTimes: [st('t', '08:00:00', 'a', 1), st('t', '08:20:00', 'b', 2), st('t', '08:25:00', 'z', 3)],
      frequencies: [{ trip_id: 't', start_time: '08:00:00', end_time: '12:00:00', headway_secs: '1800' }],
    } as unknown as Pick<GtfsData, 'stops' | 'stopTimes' | 'frequencies'>;
    const out = dropNoLocationStopTimes(gtfs);
    expect(out.movedWindows).toBe(0);
    expect(out.gtfs.frequencies).toBe(gtfs.frequencies);
  });

  it('changes nothing in a feed with no stop at 0,0', () => {
    const gtfs = { stops: [{ stop_id: 'a', stop_lat: '43.6', stop_lon: '-79.4' }], stopTimes: [st('t', '08:00:00', 'a', 1)] } as unknown as Pick<GtfsData, 'stops' | 'stopTimes'>;
    expect(dropNoLocationStopTimes(gtfs).gtfs).toBe(gtfs);
  });
});
