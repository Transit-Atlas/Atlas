/**
 * CIV-3694 (Strategy, 2026-12-01): a card row says when its service stops (or starts) whenever the wait after its last bus
 * (or before its first) fails the grade the row shows, as the filter's CIV-238 edge-wait mask reads it, not only when that
 * wait is the row's value. The words are the existing ones ("until", "from", "until …, then every …").
 */
import { describe, expect, it } from 'vitest';
import { type Stretch } from '../tripSets';
import { periodEdgeWithEdgeWaits, stretchMetaPeriods } from '../stretchPeriods';
import { edgeWaitFailMask } from '../../shared/edgeWaits';

const hm = (h: number, m: number) => h * 60 + m;
const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let t = from; t <= to; t += step) out.push(t); return out; };
const stretch = (times: number[]) => ({ kind: 'main', stops: ['a'], refStop: 'a', lengthKm: 8, times, nightTimes: [], tripCount: times.length }) as Stretch;
const LATE = [hm(23, 0), hm(26, 0)] as const;
const AM = [hm(6, 0), hm(9, 0)] as const;

describe('card edge words follow the edge-wait rule (CIV-3694)', () => {
  it('OC Transpo 1 to Blair, weekday late: every 8 to 12:11 AM, every 15 to 1:11 AM, then nothing', () => {
    // The departures at its reference stop (local feed, 2026-12-01 trace).
    const times = [...every(hm(6, 0), hm(22, 52), 8), hm(23, 1), hm(23, 11), hm(23, 18), hm(23, 26), hm(23, 33), hm(23, 41), hm(23, 48), hm(23, 56), hm(24, 3), hm(24, 11), hm(24, 26), hm(24, 41), hm(24, 56), hm(25, 11)];
    expect(edgeWaitFailMask(times, ...LATE) & 0b10).not.toBe(0); // fails every 15 once the 49-minute end wait counts
    const late = stretchMetaPeriods(stretch(times)).edge?.late;
    expect(late).toMatchObject({ until: hm(24, 11), every: 10, then: 15 });
  });

  it('steady service that stops early in the period says until when (value 15, end wait fails 15)', () => {
    const times = every(hm(6, 0), hm(24, 30), 15);
    expect(periodEdgeWithEdgeWaits(times, ...LATE, 15)).toMatchObject({ until: hm(24, 30), every: 15 });
  });

  it('a late first bus with nothing before it says from when (value 15, start wait fails 15)', () => {
    const times = every(hm(6, 50), hm(23, 0), 15);
    expect(periodEdgeWithEdgeWaits(times, ...AM, 15)).toMatchObject({ from: hm(6, 50), every: 15 });
  });

  it('steady service that runs on through the period keeps the plain reading', () => {
    const times = every(hm(6, 0), hm(27, 0), 15);
    expect(stretchMetaPeriods(stretch(times)).edge?.late).toBeUndefined();
  });

  it('an end wait inside the true-edge allowance keeps the plain reading', () => {
    // Every 15 to 1:52 AM: the last wait (8 min) is under the grade, so nothing fails and the card adds no words.
    const times = [...every(hm(6, 0), hm(23, 45), 15), ...every(hm(24, 0), hm(25, 52), 15)];
    expect(edgeWaitFailMask(times, ...LATE)).toBe(0);
    expect(stretchMetaPeriods(stretch(times)).edge?.late).toBeUndefined();
  });
});
