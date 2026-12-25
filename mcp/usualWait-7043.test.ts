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
  // Metro Transit, Cedar & 5th, Saturday overnight: buses at 2:03, 4:52, 5:30 and 5:56 AM, and the next at 6 AM, after the part of the day ends.
  it('takes the shortest wait from the trips it counts, not from the first bus after them', () => {
    const three = [360, 1563, 1732, 1796], sixtyTwo = [1770];
    expect(combinedReading([...three, ...sixtyTwo].sort((x, y) => x - y), PERIOD_MINUTES.overnight.start, PERIOD_MINUTES.overnight.end, new Map([['3', three], ['62', sixtyTwo]])).every).toBe('4 trips, with waits from 26 to 169 min');
  });
  it('keeps "usually" where most waits are close to it', () => {
    const quick = Array.from({ length: 11 }, (_, i) => PM.start + 1 + i * 11);
    expect(read({ A: quick, B: [PM.start + 7, PM.start + 112, PM.start + 222] }).every).toMatch(/^usually every \d+ min, with waits up to 110 min$/);
  });
});
