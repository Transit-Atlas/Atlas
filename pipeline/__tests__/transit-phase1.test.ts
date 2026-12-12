import { describe, expect, it } from 'vitest';
import { computeRawDepartures } from '../transit-phase1';
import type { GtfsData, RawRouteDepartures } from '../../types/gtfs';

function gtfsTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
}

describe('computeRawDepartures', () => {
  it('keeps same-headsign physical branches separate', () => {
    const trips = [
      ...Array.from({ length: 6 }, (_, i) => ({ route_id: '14', service_id: 'weekday', trip_id: `a${i}`, trip_headsign: 'Appleby GO', direction_id: '0', shape_id: 'branch-a' })),
      ...Array.from({ length: 6 }, (_, i) => ({ route_id: '14', service_id: 'weekday', trip_id: `b${i}`, trip_headsign: 'Appleby GO', direction_id: '0', shape_id: 'branch-b' })),
    ];
    const stopTimes = trips.map((trip, i) => ({
      trip_id: trip.trip_id,
      arrival_time: gtfsTime(i < 6 ? 540 + i * 60 : 570 + (i - 6) * 60),
      departure_time: gtfsTime(i < 6 ? 540 + i * 60 : 570 + (i - 6) * 60),
      stop_id: 'origin', stop_sequence: '1',
    }));
    const gtfs = {
      agencies: [], routes: [{ route_id: '14', route_short_name: '14', route_type: '3' }], trips,
      stops: [{ stop_id: 'origin', stop_name: 'Origin', stop_lat: '43', stop_lon: '-79' }], stopTimes,
      calendar: [{ service_id: 'weekday', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20261231' }],
      calendarDates: [], shapes: [],
    } as GtfsData;

    const results = computeRawDepartures(gtfs, '20260105').filter(r => r.day === 'Monday');
    expect(results).toHaveLength(2);
    expect(results.map(r => r.shapeId).sort()).toEqual(['branch-a', 'branch-b']);
    expect(results.every(r => r.departureTimes.length === 6)).toBe(true);
    expect(results.every(r => r.gaps.every(gap => gap === 60))).toBe(true);
  });

  describe('patterns kept only by a day\'s own shape pick (CIV-1720, #1547)', () => {
    const feed = (other: number) => {
      const trips = [
        ...Array.from({ length: other }, (_, i) => ({ route_id: '18', service_id: 'wd', trip_id: `o${i}`, trip_headsign: 'Schuylkill Ave.', direction_id: '1', shape_id: 'main' })),
        ...Array.from({ length: 6 }, (_, i) => ({ route_id: '18', service_id: 'wd', trip_id: `p${i}`, trip_headsign: 'BTC', direction_id: '1', shape_id: 'picked' })),
      ];
      const stopTimes = trips.map((trip, i) => ({
        trip_id: trip.trip_id, arrival_time: gtfsTime(540 + i * 30), departure_time: gtfsTime(540 + i * 30), stop_id: 'origin', stop_sequence: '1',
      }));
      return {
        agencies: [], routes: [{ route_id: '18', route_short_name: '18', route_type: '3' }], trips,
        stops: [{ stop_id: 'origin', stop_name: 'Origin', stop_lat: '43', stop_lon: '-79' }], stopTimes,
        calendar: [{ service_id: 'wd', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20261231' }],
        calendarDates: [], shapes: [],
      } as GtfsData;
    };
    const filter = new Map([['18::1::Schuylkill Ave.', new Set(['main'])], ['18::1::BTC', new Set(['picked'])]]);
    const dayPickShapes = new Map([['18::1::BTC', new Set(['picked'])]]);
    const monday = (gtfs: GtfsData) => computeRawDepartures(gtfs, '20260105', filter, undefined, { dayPickShapes })
      .filter(r => r.day === 'Monday').map(r => r.headsign).sort();

    it('drops them beside another pattern of the direction with a timetable', () => {
      expect(monday(feed(4))).toEqual(['Schuylkill Ave.']);
    });

    it('keeps them in a period the timetabled pattern does not run (OC Transpo 24 Sunday, CIV-1722)', () => {
      const gtfs = feed(0);
      gtfs.trips.push(...[0, 1, 2].map(i => ({ route_id: '18', service_id: 'wd', trip_id: `e${i}`, trip_headsign: 'Schuylkill Ave.', direction_id: '1', shape_id: 'main' })));
      gtfs.stopTimes.push(...[0, 1, 2].map(i => ({ trip_id: `e${i}`, arrival_time: gtfsTime(1270 + i * 60), departure_time: gtfsTime(1270 + i * 60), stop_id: 'origin', stop_sequence: '1' })));
      expect(monday(gtfs)).toEqual(['BTC', 'Schuylkill Ave.']);
    });

    it('keeps them when the direction\'s other pattern is one stray trip (BARTA 18 Sunday)', () => {
      expect(monday(feed(1))).toEqual(['BTC']);
    });
  });

  describe('a trip alone on its pattern beside a timetabled pattern (#720, CIV-4537)', () => {
    const feed = () => {
      const trips = [
        ...[0, 1, 2, 3].map(i => ({ route_id: '2', service_id: 'wd', trip_id: `m${i}`, trip_headsign: 'Bus Terminal', direction_id: '0', shape_id: 'main' })),
        { route_id: '2', service_id: 'wd', trip_id: 'early', trip_headsign: 'B - Bus Terminal', direction_id: '0', shape_id: 'early-shape' },
      ];
      const times: Record<string, number> = { m0: 480, m1: 540, m2: 600, m3: 660, early: 282 };
      const stopTimes = trips.map(trip => ({
        trip_id: trip.trip_id, arrival_time: gtfsTime(times[trip.trip_id]), departure_time: gtfsTime(times[trip.trip_id]), stop_id: 'origin', stop_sequence: '1',
      }));
      return {
        agencies: [], routes: [{ route_id: '2', route_short_name: '2', route_type: '3' }], trips,
        stops: [{ stop_id: 'origin', stop_name: 'Origin', stop_lat: '43', stop_lon: '-79' }], stopTimes,
        calendar: [{ service_id: 'wd', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20261231' }],
        calendarDates: [], shapes: [],
      } as GtfsData;
    };

    it('stays out of the result and goes flagged lone, with its trip, to the stop display', () => {
      const loneGroups: RawRouteDepartures[] = [];
      const monday = computeRawDepartures(feed(), '20260105', undefined, undefined, { loneGroups }).filter(r => r.day === 'Monday');
      expect(monday.map(r => r.shapeId)).toEqual(['main']);
      const lone = loneGroups.filter(r => r.day === 'Monday');
      expect(lone.map(r => [r.lone, r.shapeId, r.departureTimes, r.loneTripIds])).toEqual([[true, 'early-shape', [282], ['early']]]);
    });
  });

  describe('the same-stops fold, behind its switch (CIV-4537, Strategy 2026-12-09)', () => {
    // Kingston 2 toward Division Street, weekday: the 6:02 AM from VIA Rail runs its own shape over the main pattern's exact
    // stops; the 4:42 AM from St. Lawrence College starts partway along. Main trips every 30 from 6:30.
    const feed = () => {
      const main = ['via', 'a', 'b', 'c'];
      const trips = [
        ...[0, 1, 2, 3].map(i => ({ route_id: '2', service_id: 'wd', trip_id: `m${i}`, trip_headsign: 'Division Street', direction_id: '0', shape_id: 'main' })),
        { route_id: '2', service_id: 'wd', trip_id: 'via602', trip_headsign: 'Division Street', direction_id: '0', shape_id: 'via-shape' },
        { route_id: '2', service_id: 'wd', trip_id: 'slc442', trip_headsign: 'Division Street', direction_id: '0', shape_id: 'slc-shape' },
      ];
      const starts: Record<string, number> = { m0: 390, m1: 420, m2: 450, m3: 480, via602: 362, slc442: 282 };
      const stopsOf: Record<string, string[]> = { via602: main, slc442: ['b', 'c'] };
      const stopTimes = trips.flatMap(trip => (stopsOf[trip.trip_id] ?? main).map((stop_id, i) => ({
        trip_id: trip.trip_id, arrival_time: gtfsTime(starts[trip.trip_id] + 5 * i), departure_time: gtfsTime(starts[trip.trip_id] + 5 * i), stop_id, stop_sequence: String(i + 1),
      })));
      return {
        agencies: [], routes: [{ route_id: '2', route_short_name: '2', route_type: '3' }], trips,
        stops: main.map((stop_id, i) => ({ stop_id, stop_name: stop_id, stop_lat: String(44 + i * 0.01), stop_lon: '-76.5' })), stopTimes,
        calendar: [{ service_id: 'wd', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20261231' }],
        calendarDates: [], shapes: [],
      } as GtfsData;
    };
    const monday = (fold: boolean) => {
      const loneGroups: RawRouteDepartures[] = [];
      const result = computeRawDepartures(feed(), '20260105', undefined, undefined, { loneGroups, foldSameStopLoneTrips: fold }).filter(r => r.day === 'Monday');
      return { result: result.map(r => [r.shapeId, r.departureTimes]), lone: loneGroups.filter(r => r.day === 'Monday').map(r => r.loneTripIds) };
    };

    it('off (the default): both trips stay lone', () => {
      expect(monday(false)).toEqual({ result: [['main', [390, 420, 450, 480]]], lone: [['via602'], ['slc442']] });
    });

    it('on: the trip over exactly the main stops joins the main pattern; the partial one stays lone', () => {
      expect(monday(true)).toEqual({ result: [['main', [362, 390, 420, 450, 480]]], lone: [['slc442']] });
    });
  });

  describe('lone trips: a fold never opens a gap longer than the group already has (CIV-4537, NYC A toward Euclid Av)', () => {
    // A night pattern every 20 from 12:39 to 5:04 AM, and a lone 24:20 over the same stops at the other end of the service day.
    const nightStarts = [39, 59, 79, 99, 119, 139, 159, 179, 199, 219, 239, 259, 279, 304];
    const feed = () => {
      const stops = ['a65', 'a60', 'a55'];
      const trip = (trip_id: string, shape_id: string) => ({ route_id: 'A', service_id: 'wd', trip_id, trip_headsign: 'Euclid Av', direction_id: '0', shape_id });
      const starts: Record<string, number> = Object.fromEntries(nightStarts.map((m, i) => [`n${i}`, m]));
      starts.late = 24 * 60 + 20;
      const trips = [...nightStarts.map((_, i) => trip(`n${i}`, 'night')), trip('late', 'late-shape')];
      const stopTimes = trips.flatMap(t => stops.map((stop_id, i) => ({
        trip_id: t.trip_id, arrival_time: gtfsTime(starts[t.trip_id] + 3 * i), departure_time: gtfsTime(starts[t.trip_id] + 3 * i), stop_id, stop_sequence: String(i + 1),
      })));
      return {
        agencies: [], routes: [{ route_id: 'A', route_short_name: 'A', route_type: '1' }], trips,
        stops: stops.map((stop_id, i) => ({ stop_id, stop_name: stop_id, stop_lat: String(40.67 + i * 0.01), stop_lon: '-73.87' })), stopTimes,
        calendar: [{ service_id: 'wd', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20261231' }],
        calendarDates: [], shapes: [],
      } as GtfsData;
    };

    it('leaves the far-end trip lone, so the night pattern keeps its every-20 rhythm', () => {
      const loneGroups: RawRouteDepartures[] = [];
      const monday = computeRawDepartures(feed(), '20260105', undefined, undefined, { loneGroups, foldSameStopLoneTrips: true }).filter(r => r.day === 'Monday');
      expect(monday.map(r => [r.shapeId, r.departureTimes])).toEqual([['night', nightStarts]]);
      expect(loneGroups.filter(r => r.day === 'Monday').map(r => r.loneTripIds)).toEqual([['late']]);
    });
  });

  describe('lone trips: a fold never changes which departures phase 2 reads (CIV-4537, Metro Transit 64)', () => {
    // One group of 64 toward Downtown St Paul: 4:29 and 4:59 AM, then 10:00 AM. One trip is in the weekday window, so phase 2
    // reads all three. A lone 11:40 AM trip over the same stops would make two in the window and drop the early trips.
    const feed = () => {
      const stops = ['a', 'b', 'c'];
      const trip = (trip_id: string, shape_id: string) => ({ route_id: '64', service_id: 'wd', trip_id, trip_headsign: 'Downtown St Paul', direction_id: '0', shape_id });
      const trips = [trip('e1', 'main'), trip('e2', 'main'), trip('d1', 'main'), trip('lone', 'lone-shape')];
      const starts: Record<string, number> = { e1: 269, e2: 299, d1: 600, lone: 700 };
      const stopTimes = trips.flatMap(t => stops.map((stop_id, i) => ({
        trip_id: t.trip_id, arrival_time: gtfsTime(starts[t.trip_id] + 5 * i), departure_time: gtfsTime(starts[t.trip_id] + 5 * i), stop_id, stop_sequence: String(i + 1),
      })));
      return {
        agencies: [], routes: [{ route_id: '64', route_short_name: '64', route_type: '3' }], trips,
        stops: stops.map((stop_id, i) => ({ stop_id, stop_name: stop_id, stop_lat: String(44.9 + i * 0.01), stop_lon: '-93.1' })), stopTimes,
        calendar: [{ service_id: 'wd', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20261231' }],
        calendarDates: [], shapes: [],
      } as GtfsData;
    };

    it('leaves the trip lone where folding it would end the all-times reading', () => {
      const loneGroups: RawRouteDepartures[] = [];
      const monday = computeRawDepartures(feed(), '20260105', undefined, undefined, { loneGroups, foldSameStopLoneTrips: true }).filter(r => r.day === 'Monday');
      expect(monday.map(r => [r.shapeId, r.departureTimes])).toEqual([['main', [269, 299, 600]]]);
      expect(loneGroups.filter(r => r.day === 'Monday').map(r => r.loneTripIds)).toEqual([['lone']]);
    });
  });

  describe('lone trips: a fold never swaps the pattern a row draws (CIV-4537)', () => {
    // Groups of one headsign: 'big' (3 trips from x), 'small' (2 trips over the main stops), a lone trip over the main stops,
    //.
    const main = ['a', 'b', 'c'];
    const feed = () => {
      const trip = (trip_id: string, shape_id: string, service_id = 'wd') => ({ route_id: '7', service_id, trip_id, trip_headsign: 'Kalihi', direction_id: '0', shape_id });
      const trips = [trip('b0', 'big'), trip('b1', 'big'), trip('b2', 'big'), trip('s0', 'small'), trip('s1', 'small'), trip('lone', 'lone-shape'), trip('sun', 'sun-shape', 'su')];
      const starts: Record<string, number> = { b0: 420, b1: 480, b2: 540, s0: 600, s1: 660, lone: 430, sun: 600 };
      const stopsOf: Record<string, string[]> = { b0: ['x', ...main], b1: ['x', ...main], b2: ['x', ...main] };
      const stopTimes = trips.flatMap(t => (stopsOf[t.trip_id] ?? main).map((stop_id, i) => ({
        trip_id: t.trip_id, arrival_time: gtfsTime(starts[t.trip_id] + 5 * i), departure_time: gtfsTime(starts[t.trip_id] + 5 * i), stop_id, stop_sequence: String(i + 1),
      })));
      const days = (on: string[]) => Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => [d, on.includes(d) ? '1' : '0']));
      return {
        agencies: [], routes: [{ route_id: '7', route_short_name: '7', route_type: '3' }], trips,
        stops: ['x', ...main].map((stop_id, i) => ({ stop_id, stop_name: stop_id, stop_lat: String(21 + i * 0.01), stop_lon: '-157.8' })), stopTimes,
        calendar: [{ service_id: 'wd', ...days(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']), start_date: '20260101', end_date: '20261231' },
          { service_id: 'su', ...days(['sunday']), start_date: '20260101', end_date: '20261231' }],
        calendarDates: [], shapes: [],
      } as GtfsData;
    };
    const run = (day: string) => {
      const loneGroups: RawRouteDepartures[] = [];
      const result = computeRawDepartures(feed(), '20260105', undefined, undefined, { loneGroups, foldSameStopLoneTrips: true }).filter(r => r.day === day);
      return { result: result.map(r => [r.shapeId, r.departureTimes]), lone: loneGroups.filter(r => r.day === day).map(r => r.loneTripIds) };
    };

    it('does not fold a lone trip where it would tie the busiest group and swap the row (TheBus 7)', () => {
      const monday = run('Monday');
      expect(monday.result).toEqual(expect.arrayContaining([['big', [420, 480, 540]], ['small', [600, 660]]]));
      expect(monday.lone).toEqual([['lone']]);
    });

  });

  describe('a day type of single trips only keeps its row (CIV-4762, Ontario Northland 501)', () => {
    // Weekday timetable of 3 trips on one pattern, a lone weekday trip on another, and one Sunday trip, Sunday's only service.
    const feed = () => {
      const trip = (trip_id: string, shape_id: string, service_id: string) => ({ route_id: '501', service_id, trip_id, trip_headsign: 'Sudbury', direction_id: '0', shape_id });
      const trips = [trip('w0', 'wd', 'wd'), trip('w1', 'wd', 'wd'), trip('w2', 'wd', 'wd'), trip('wl', 'wl', 'wd'), trip('sun', 'sun', 'su')];
      const starts: Record<string, number> = { w0: 420, w1: 480, w2: 540, wl: 600, sun: 960 };
      const stopsOf = (id: string) => id === 'wl' ? ['a', 'c'] : ['a', 'b'];
      const stopTimes = trips.flatMap(t => stopsOf(t.trip_id).map((stop_id, i) => ({
        trip_id: t.trip_id, arrival_time: gtfsTime(starts[t.trip_id] + 5 * i), departure_time: gtfsTime(starts[t.trip_id] + 5 * i), stop_id, stop_sequence: String(i + 1),
      })));
      const days = (on: string[]) => Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => [d, on.includes(d) ? '1' : '0']));
      return {
        agencies: [], routes: [{ route_id: '501', route_short_name: '501', route_type: '3' }], trips, stopTimes,
        stops: ['a', 'b', 'c'].map((stop_id, i) => ({ stop_id, stop_name: stop_id, stop_lat: String(46 + i * 0.01), stop_lon: '-81' })),
        calendar: [{ service_id: 'wd', ...days(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']), start_date: '20260101', end_date: '20261231' },
          { service_id: 'su', ...days(['sunday']), start_date: '20260101', end_date: '20261231' }],
        calendarDates: [], shapes: [],
      } as GtfsData;
    };
    const run = (day: string) => {
      const loneGroups: RawRouteDepartures[] = [];
      const result = computeRawDepartures(feed(), '20260105', undefined, undefined, { loneGroups }).filter(r => r.day === day);
      return { result: result.map(r => [r.shapeId, r.departureTimes]), lone: loneGroups.filter(r => r.day === day).map(r => r.loneTripIds) };
    };

    it('keeps a Sunday-only single trip as its own row, not lone', () => {
      expect(run('Sunday')).toEqual({ result: [['sun', [960]]], lone: [] });
    });

    it('still treats a stray weekday trip beside the weekday timetable as lone', () => {
      expect(run('Monday')).toEqual({ result: [['wd', [420, 480, 540]]], lone: [['wl']] });
    });
  });
});
