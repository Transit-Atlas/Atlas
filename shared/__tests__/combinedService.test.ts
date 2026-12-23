import { describe, expect, it } from 'vitest';
import { departureMerge, collapseBunched, combinedPerMinute, pooledReading, averageRiderWait, gapFitsMean, gapFitsValue, pooledListIsEven, rangeLowEnd, type WindowReaders } from '../combinedService';

const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let t = from; t <= to; t += step) out.push(t); return out; };

describe('combinedPerMinute: adding published frequencies', () => {
  it('is the unrounded sum the hour chart stacks', () => {
    expect(combinedPerMinute([30, 60])).toBeCloseTo(0.05);
  });
});

describe('departures (CIV-5146: only trips in the same minute are one)', () => {
  it('trips in the same minute are one departure; a minute apart are two', () => {
    expect(collapseBunched([600, 600, 601, 602, 610])).toEqual([600, 601, 602, 610]);
  });
  it('departureMerge says how trips become departures inside [start, end), and the counts add up (#2026)', () => {
    // 620 twice is one; 600/601 and 640/641/642 each count; 700 is outside.
    const m = departureMerge([600, 601, 620, 620, 640, 641, 642, 700], 600, 700);
    expect(m).toEqual({ trips: 7, sameMinute: 1, departures: 6 });
    expect(m.trips - m.sameMinute).toBe(m.departures);
    expect(m.departures).toBe(collapseBunched([600, 601, 620, 620, 640, 641, 642]).length);
  });
});

describe('pooledReading', () => {
  // Plain readers: every departure in [start, end], typical gap = median gap.
  const plain: WindowReaders = {
    inWindow: (times, start, end) => [...new Set(times)].filter(t => t >= start && t <= end).sort((a, b) => a - b),
    typical: list => { const g = list.slice(1).map((t, i) => t - list[i]).sort((a, b) => a - b); return g.length ? g[g.length >> 1] : null; },
  };
  it('two every-30 patterns 15 apart read every 15', () => {
    expect(pooledReading(plain, [...every(540, 900, 30), ...every(555, 900, 30)], 540, 900).value).toBe(15);
  });
  it('two every-30 patterns 3 apart are refused and give their longest wait (#813, CIV-1072)', () => {
    const r = pooledReading(plain, [...every(540, 900, 30), ...every(543, 900, 30)], 540, 900);
    expect(r.value).toBeNull();
    expect(r.worstWait).toBe(27);
  });
  // CIV-5146: both trips count, so a minute apart reads like three minutes apart (CIV-1072): uneven, longest wait 29.
  it('two every-30 patterns a minute apart are uneven, never every 15', () => {
    const r = pooledReading(plain, [...every(540, 900, 30), ...every(541, 900, 30)], 540, 900);
    expect(r.value).toBeNull();
    expect(r.worstWait).toBe(29);
  });
});

describe('evenness test compares unrounded numbers (#1608, CIV-3057)', () => {
  it('the mean clause no longer rounds the mean up before adding the grace', () => {
    // Mean 4.5: the old Math.round(4.5) + 5 = 10 let a 10-minute gap through; unrounded, 4.5 + 5 = 9.5 does not.
    expect(gapFitsMean(10, 4.5)).toBe(false);
    expect(gapFitsMean(9.5, 4.5)).toBe(true);
  });
  it('the value clause takes its ratio from the unrounded value', () => {
    // Shown as 20 but really 19.6: 1.6 × 19.6 = 31.36, so a 32-minute gap is out; 1.6 × 20 would let it in.
    expect(gapFitsValue(32, 20, 19.6)).toBe(false);
    expect(gapFitsValue(31, 20, 19.6)).toBe(true);
  });
  it('without an unrounded value, the shown value is used', () => {
    expect(gapFitsValue(32, 20)).toBe(true);
    expect(pooledListIsEven(32, 20, 20)).toBe(true);
    expect(pooledListIsEven(32, 20, 20, 19.6)).toBe(false);
  });
});

describe('averageRiderWait: a random rider\'s average wait, as an even headway', () => {
  it('an even every-15 reads 15', () => {
    expect(averageRiderWait(every(540, 900, 15), 540, 900)).toBeCloseTo(15);
  });
  it('two every-30 patterns 3 apart read about 25, not 15', () => {
    // Gaps 3 and 27: the average wait is (3² + 27²) / (2 × 30) = 12.3 minutes, an even 24.6.
    expect(averageRiderWait([...every(540, 900, 30), ...every(543, 900, 30)], 540, 900)).toBeCloseTo(24.6, 0);
  });
  // CIV-5146: a bus a minute after another is another trip, so the pair waits a little less than every 30.
  it('a bus a minute after another counts as its own trip', () => {
    expect(averageRiderWait([...every(540, 900, 30), ...every(541, 900, 30)], 540, 900)).toBeCloseTo(28.07, 1);
  });
  it('no value under 3 departures, or where service stops long before the period ends', () => {
    expect(averageRiderWait([540, 570], 540, 900)).toBeNull();
    expect(averageRiderWait([540, 550, 560, 570], 540, 900)).toBeNull();
  });
});

describe('rangeLowEnd: a range starts at a wait that happens (CIV-6918)', () => {
  it.each([
    ['TTC Warden at Ellesmere', 57, [193, 15, 10, 10], 10],
    ['YRT Carrville at Avenue Rd', 19, [4, 34], 4],
    ['Spokane Maple at Indiana', 16, [...Array<number>(12).fill(15), 30], 15],
    ['Hamilton Gray at Roxborough', 36, [30, 32, 30, 30, 58], 30],
  ])('one long wait made the average: the middle wait stands (%s)', (_, typical, waits, low) => {
    expect(rangeLowEnd(typical, waits)).toBe(low);
  });
  it('keeps the average where more than one wait is as long', () => {
    expect(rangeLowEnd(14, [10, 18, 10, 18])).toBe(14);
  });
});
