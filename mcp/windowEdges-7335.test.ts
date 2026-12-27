/** CIV-7335 (Transit-Atlas/Atlas-Internal#2307): a wait between two stops is given only for the hours it holds, with the first and last trip. */
import { describe, expect, it } from 'vitest';
import { combinedReading } from './tripData';
import { isNightBreak, runHours, withRunHours } from './windowEdges';

const NIGHT = { start: 18 * 60, end: 24 * 60 };
const from = (first: number, every: number, count: number) => Array.from({ length: count }, (_, i) => first + every * i);
const read = (starts: number[], { start, end } = NIGHT) => runHours(starts.filter(t => t >= start && t < end), starts, start, end);

describe('the hours a combined wait holds (#2307)', () => {
  it("CTA's X9, 12 buses from 6:02 to 8:14 PM: until 8:14 PM", () => {
    const x9 = [...from(900, 12, 15), ...from(1082, 12, 12)];
    expect(read(x9)).toEqual({ first: '6:02 PM', last: '8:14 PM', until: '8:14 PM' });
    expect(withRunHours({ every: 'every 12 min', departures: 12 }, read(x9))).toEqual({ every: 'every 12 min until 8:14 PM', departures: 12, first: '6:02 PM', last: '8:14 PM' });
  });
  it('gives the first and last trip, and no edge, where service runs through the hours or on past them', () => {
    expect(read(from(1000, 10, 60))).toEqual({ first: '6 PM', last: '11:50 PM' });
    // Every 30 min, with the next at 12:20 AM: the last one in the window isn't the end of service.
    expect(read(from(1100, 30, 20))).toEqual({ first: '6:20 PM', last: '11:50 PM' });
  });
  it('gives no end where buses stop and come back later that evening', () => {
    expect(read([...from(1082, 10, 9), ...from(1330, 10, 11)])).toEqual({ first: '6:02 PM', last: '11:50 PM' });
  });
  it('gives no end where service only slows and runs on: every 10 min to 9 PM, then every 30', () => {
    expect(read([...from(1080, 10, 19), ...from(1290, 30, 8)])).toEqual({ first: '6 PM', last: '11:30 PM' });
    expect(read([...from(1080, 10, 19), 1290, 1320, 1350, 1380, 1410])).not.toHaveProperty('until');
    // Asked only to 9:25 PM, the wait does end at 9 PM, and the next bus says service goes on.
    const slower = read([...from(1080, 10, 19), ...from(1290, 30, 5)], { start: 1080, end: 1285 });
    expect(slower).toEqual({ first: '6 PM', last: '9 PM', until: '9 PM', next: '9:30 PM' });
    expect(withRunHours({ every: 'every 10 min' }, slower)).toEqual({ every: 'every 10 min until 9 PM', first: '6 PM', last: '9 PM', nextTrip: '9:30 PM' });
  });
  it('says so where the next trip is after midnight, however it is written, and where one runs before a start', () => {
    // SFMTA 38, asked from 8 PM to 12:45 AM: buses to 12:23, then 12:53.
    for (const after of [1493, 53]) expect(read([...from(1208, 15, 18), after], { start: 1200, end: 1485 })).toMatchObject({ until: '12:23 AM', next: '12:53 AM' });
    expect(read([1140, ...from(1230, 10, 21)], { start: 1200, end: 1440 })).toMatchObject({ from: '8:30 PM', before: '7 PM' });
  });
  it("never gives the morning's first bus as the next one, nor last night's as the one before", () => {
    const x9 = [...from(300, 12, 20), ...from(1082, 12, 12)];
    expect(read(x9)).not.toHaveProperty('next');
    expect(read([20, ...from(500, 10, 60)], { start: 360, end: 1080 })).toMatchObject({ from: '8:20 AM' });
    expect(read([20, ...from(500, 10, 60)], { start: 360, end: 1080 })).not.toHaveProperty('before');
  });
  it('a night break is both longer than the limit and in the night: either alone still gives the next trip', () => {
    // Every 10 min to 11 AM, then nothing until 1:30 PM: long, but by day.
    expect(read([...from(480, 10, 19), 810, 840, 870], { start: 480, end: 720 })).toMatchObject({ until: '11 AM', next: '1:30 PM' });
    // To 1:20 AM, then 2:30: in the night, but 70 minutes.
    expect(read([...from(1380, 10, 15), 1590], { start: 1380, end: 1560 })).toMatchObject({ until: '1:20 AM', next: '2:30 AM' });
    // OC Transpo 105, midnight to 6 AM, 1:47 to 4:38: the trip before is yesterday's own 4:38, a whole day back.
    expect(read([107, 136, 165, 194, 223, 252, 278], { start: 0, end: 360 })).not.toHaveProperty('before');
    expect(withRunHours({ every: '10 trips, with waits from 1 to 56 min' }, { first: '7 PM', last: '8:14 PM', until: '8:14 PM' }).every).toBe('10 trips until 8:14 PM, with waits from 1 to 56 min');
    expect([isNightBreak(660, 810), isNightBreak(1520, 1590), isNightBreak(1520, 1620)]).toEqual([false, false, true]);
  });
  it('names no edge where there are too few trips for a wait', () => {
    // The words are the reading's own, so a rewording there can't slip past.
    const two = [1187, 1247], few = combinedReading(two, 1140, 1305);
    expect(withRunHours(few, { first: '7:47 PM', last: '8:47 PM', from: '7:47 PM', until: '8:47 PM', next: '9:47 PM' })).toEqual({ ...few, first: '7:47 PM', last: '8:47 PM' });
    expect(withRunHours({ every: 'too few trips for a regular frequency' }, { first: '5:28 AM', last: '5:55 AM', from: '5:28 AM' })).toEqual({ every: 'too few trips for a regular frequency', first: '5:28 AM', last: '5:55 AM' });
  });
  it('Overnight takes in the buses from 5 AM, written as 5:00 and not 29:00', () => {
    const night = [1570, 1600, 310, 340];
    expect(runHours(night, night, 26 * 60, 30 * 60)).toMatchObject({ first: '2:10 AM', last: '5:40 AM' });
  });
  it('from 1 to 3 AM takes in the night\'s buses written as 25:00', () => {
    expect(runHours([75, 135], [1455, 1515, 1575, 1635], 60, 180)).toMatchObject({ first: '1:15 AM', last: '2:15 AM' });
  });
  it('says when service starts partway, and both where it also stops', () => {
    expect(read(from(1200, 15, 20))).toEqual({ first: '8 PM', last: '11:45 PM', from: '8 PM' });
    expect(withRunHours({ every: 'uneven: waits up to 20 min' }, read(from(1200, 15, 8))).every).toBe('uneven: waits up to 20 min, from 8 PM until 9:45 PM');
  });
  it('reads times after midnight as clock times', () => {
    expect(read(from(1322, 10, 18), { start: 22 * 60, end: 26 * 60 })).toEqual({ first: '10:02 PM', last: '12:52 AM', until: '12:52 AM' });
  });
  it('leaves a window with no trip alone', () => {
    expect(read([600])).toBeNull();
    expect(withRunHours({ every: 'no trips' }, null)).toEqual({ every: 'no trips' });
  });
});
