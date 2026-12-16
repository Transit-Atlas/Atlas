/**
 * CIV-6186: the one-pass window reads give exactly what the step-by-step ones gave (copy the next night's times, keep one
 * departure per clock minute, then cut to the window), on a thousand made-up departure lists: in order and not, with
 * repeats, seconds, times past midnight and empty lists, and with clock minutes on and off.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { asNextNight, MINUTES_PER_DAY } from '../../shared/config';
import {
  clockMinute, computePeriodMaxGaps, departuresAcrossMidnight, departuresAsWritten, departuresInWindow, forCrossMidnightWindow,
  medianHeadwayAcrossMidnight, medianHeadwayInWindow, oncePerClockMinute, setClockMinutes, withoutStartUpTrips,
} from '../headway-utils';
import { t2m } from '../transit-utils';

const before = process.env.ATLAS_T2M_SECONDS === '1';
afterEach(() => setClockMinutes(before));

/** The steps as they were written before CIV-6186. */
const stepByStep = (times: readonly number[], start: number, end: number, includeEnd: boolean, fold: boolean): number[] =>
  withoutStartUpTrips(oncePerClockMinute(fold && end > MINUTES_PER_DAY ? [...times, ...asNextNight(times)] : times)
    .filter(t => clockMinute(t) >= start && (includeEnd ? clockMinute(t) <= end : clockMinute(t) < end)), start, end);

function randomNumbers(seed: number): () => number {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}

const WINDOWS: Array<[number, number]> = [[360, 540], [540, 900], [900, 1140], [1140, 1380], [1380, 1560], [1560, 1800], [360, 1320], [1320, 1440], [1380, 1440], [1440, 1500], [1500, 1590], [0, 60]];

describe('one-pass window reads', () => {
  it.each([false, true])('match the step-by-step reads on 500 departure lists (clock minutes %s)', on => {
    setClockMinutes(on);
    const rnd = randomNumbers(on ? 6186 : 1069);
    let inOrder = 0, acrossMidnight = 0;
    for (let n = 0; n < 500; n++) {
      const size = Math.floor(rnd() * 40), seconds = rnd() < 0.4, spread = rnd() < 0.5 ? 1800 : 300, from = rnd() < 0.5 ? 0 : 1350;
      const list = Array.from({ length: size }, () => Math.floor(from + rnd() * spread) + (seconds ? Math.floor(rnd() * 60) / 60 : 0));
      if (rnd() < 0.3 && size) list.push(list[0], list[0]);
      if (rnd() < 0.7) { list.sort((a, b) => a - b); inOrder++; }
      const given = [...list];
      // Compared as text, and asserted once per list: an assertion per read took most of this file's time.
      const got: unknown[] = [], expected: unknown[] = [];
      for (const [start, end] of WINDOWS) {
        for (const includeEnd of [false, true]) { got.push(departuresInWindow(list, start, end, includeEnd)); expected.push(stepByStep(list, start, end, includeEnd, true)); }
        got.push(departuresAsWritten(list, start, end)); expected.push(stepByStep(list, start, end, true, false));
        got.push(departuresAcrossMidnight(list, end)); expected.push(oncePerClockMinute([...new Set(forCrossMidnightWindow(list, end))].sort((a, b) => a - b)));
        for (const typical of [false, true]) { got.push(medianHeadwayAcrossMidnight(list, start, end, 3, typical)); expected.push(medianHeadwayInWindow(forCrossMidnightWindow(list, end), start, end, 3, typical)); }
        if (end > MINUTES_PER_DAY && departuresInWindow(list, start, end, true).length > departuresAsWritten(list, start, end).length) acrossMidnight++;
      }
      expect(JSON.stringify(got)).toBe(JSON.stringify(expected));
      expect(list).toEqual(given);
    }
    expect(inOrder).toBeGreaterThan(250);
    expect(acrossMidnight).toBeGreaterThan(125);
  });

  it('a list with a time that is not a number reads as before', () => {
    for (const list of [[NaN], [NaN, 600, 620], [600, NaN, 620, 640]]) {
      expect(departuresInWindow(list, 540, 900, true)).toEqual(stepByStep(list, 540, 900, true, true));
    }
  });

  it('the longest gap still runs from the last evening trip to the next morning copy', () => {
    expect(computePeriodMaxGaps([60, 1300, 1420]).late).toBe(80);
  });
});

describe('t2m', () => {
  it('reads a plain HH:MM:SS exactly as the split text did, and leaves every other form to it', () => {
    const split = (s: string) => { const p = s.split(':'); return (+p[0]) * 60 + (+p[1]) + (+p[2]) / 60; };
    for (let h = 0; h < 100; h += 7) for (let m = 0; m < 60; m += 11) for (const s of [0, 1, 29, 30, 59]) {
      const text = [h, m, s].map(x => String(x).padStart(2, '0')).join(':');
      expect(t2m(text)).toBe(split(text));
    }
    expect([t2m(' 6:05:00'), t2m('6:05:00'), t2m('-1:00:00'), t2m('ab:cd:ef'), t2m('12:34'), t2m('')]).toEqual([365, 365, null, null, 754, null]);
  });
});
