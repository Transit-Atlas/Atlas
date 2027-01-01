/**
 * CIV-4433: transfer_waits gives, for each trip of the first route arriving at a stop, the wait until the second route's
 * next departure there, by part of the day; it never reads a trip that starts at the stop as an arrival, or one that ends
 * there as a departure, and it names what it can't answer (a route not at the stop, the same route twice).
 */
import { describe, expect, it } from 'vitest';
import { transferWaits, waitsByPeriod } from './transferTools';
import { PERIOD_KEYS, PERIOD_MINUTES, periodWithHours } from '../shared/config';
import { arrivalsAt, splitTimetable, type Timetable } from '../shared/timetable';

const amPeak = PERIOD_KEYS.find(k => PERIOD_MINUTES[k].start <= 480 && PERIOD_MINUTES[k].end > 480)!;

describe('transferWaits', () => {
  it('waits for the next departure at or after each arrival, and none after the last', () => {
    expect(transferWaits([480, 470, 500], [475, 490, 485])).toEqual([
      { arrive: 470, wait: 5 }, { arrive: 480, wait: 5 }, { arrive: 500, wait: null },
    ]);
  });
  it('a departure in the same minute is a 0-minute wait', () => {
    expect(transferWaits([480], [480])).toEqual([{ arrive: 480, wait: 0 }]);
  });
});

describe('waitsByPeriod', () => {
  it('groups by the part of the day each trip arrives in, with the shortest, middle and longest wait', () => {
    const out = waitsByPeriod([{ arrive: 480, wait: 2 }, { arrive: 485, wait: 9 }, { arrive: 490, wait: 4 }, { arrive: 495, wait: null }]);
    expect(out).toEqual([{ period: periodWithHours(amPeak), arrivals: 4, shortestWait: 2, typicalWait: 4, longestWait: 9, noLaterDeparture: 1 }]);
  });
});

describe('arrivalsAt (shared/timetable)', () => {
  // Route 0 runs A→B→C; route 1 starts at B. A trip that starts at B brings no one there.
  const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A', 'B', 'C'], routes: [['r0', '10'], ['r1', '20']], headsigns: ['C'],
    trips: [[0, 0, 1, [0, 470, 470, 1, 480, 479, 2, 490, 490]], [1, -1, 1, [1, 485, 485, 2, 495, 495]], [0, 0, 2, [0, 500, 500, 1, 510, 510, 2, 520, 520]]] };
  const { index, shards } = splitTimetable(t);
  const visitsAt = (p: string) => shards.flatMap(s => s.places[p] ?? []);
  it('reads each trip\'s arrival time at a place it reaches from an earlier stop, on the day asked', () => {
    expect(arrivalsAt(index, visitsAt, ['B'], 'Weekday')).toEqual([{ arrive: 479, headsign: 'C' }]);
    expect(arrivalsAt(index, visitsAt, ['B'], 'Weekday', new Set(['r1']))).toEqual([]);
    expect(arrivalsAt(index, visitsAt, ['B'], 'Saturday')).toEqual([{ arrive: 510, headsign: 'C' }]);
    // CIV-7481: nobody can get off trip 0 at B, so it brings no one there.
    expect(arrivalsAt({ ...index, noDropOff: [0, 1] }, visitsAt, ['B'], 'Weekday')).toEqual([]);
  });
});
