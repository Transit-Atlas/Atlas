/** CIV-7335 (Transit-Atlas/Atlas-Internal#2307): a wait between two stops is given only for the hours it holds, with the first and last trip. */
import { describe, expect, it } from 'vitest';
import { runHours, withRunHours } from './windowEdges';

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
    expect(read([...from(1080, 10, 19), 1290, 1320, 1350, 1380, 1410])).not.toHaveProperty('until', '9 PM');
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
