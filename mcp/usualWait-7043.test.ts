/** CIV-7043: "usually every X" only where X is close to most of the waits; otherwise the trips and the shortest and longest wait. */
import { describe, expect, it } from 'vitest';
import { combinedReading } from './tripData';
import { PERIOD_MINUTES } from '../shared/config';

const PM = PERIOD_MINUTES.pmPeak;
const read = (byRoute: Record<string, number[]>) => combinedReading(Object.values(byRoute).flat().sort((x, y) => x - y), PM.start, PM.end, new Map(Object.entries(byRoute)));

describe('the usual wait is one most waits are close to (CIV-7043)', () => {
  // STO, de la Cité-des-Jeunes / du Quartz, weekday 3-7 PM, week of December 9, 2026: waits of 44, 26, 5, 25, 4, 29, 22 and 6 min.
  it('gives the trips and their waits where no wait is usual', () => {
    const r = read({ 27: [982, 1013, 1042, 1071, 1099], 35: [938, 1008, 1038, 1093] });
    expect(r.every).toBe('9 trips, with waits from 4 to 44 min');
    expect(r).not.toHaveProperty('heldToRoute');
  });
  it('counts two buses in the same minute as one departure, and adds no field other answers lack', () => {
    const r = read({ 27: [982, 1013, 1042, 1071, 1099], 35: [938, 1008, 1038, 1093, 1099] });
    expect(r).toEqual({ trips: 10, departures: 9, every: '9 departures, with waits from 4 to 44 min' });
  });
  // The first bus after the part of the day is in the list the usual wait is read from, but its wait is not one of the trips counted: at Metro Transit's
  // Cedar & 5th it was the shortest, and at STM's Gare Pine Beach the longest. Made-up times on the hours to 6 AM; 5 AM trips written 5:xx are CIV-7437's.
  const O = PERIOD_MINUTES.overnight;
  const overnight = (byRoute: Record<string, number[]>) => combinedReading([...Object.values(byRoute).flat(), O.end].sort((x, y) => x - y), O.start, O.end, new Map(Object.entries({ ...byRoute, after: [O.end] }))).every;
  it('takes the shortest wait from the trips it counts, not from the first bus after them (2 min later)', () => {
    expect(overnight({ 1: [1578, 1634, 1691, 1744, 1798], 2: [1571, 1606, 1642, 1677] })).toBe('9 trips, with waits from 7 to 54 min');
  });
  it('takes the longest wait from the trips it counts too (the first bus after them is 73 min later)', () => {
    expect(overnight({ 1: [1611, 1666, 1727], 2: [1628, 1679, 1722] })).toBe('6 trips, with waits from 5 to 43 min');
  });
  it('keeps "usually" where most waits are close to it', () => {
    const quick = Array.from({ length: 11 }, (_, i) => PM.start + 1 + i * 11);
    expect(read({ A: quick, B: [PM.start + 7, PM.start + 112, PM.start + 222] }).every).toMatch(/^usually every \d+ min, with waits up to 110 min$/);
  });
});
