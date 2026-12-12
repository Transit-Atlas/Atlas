import { describe, expect, it } from 'vitest';
import { collapseBunched, departureMerge, STEADY_STREAM_MAX_MINUTES } from '../shared/combinedService';
import { combinedReading } from './tripData';

/**
 * CIV-3512 (Ryan, 2026-11-30, "1"): where a window's trips, spread over the whole window, already come every
 * STEADY_STREAM_MAX_MINUTES or more often, every departure in a different minute counts; elsewhere two a minute apart are one.
 */

// Yonge, Finch Station → Steeles, TTC + YRT together, Wednesday 2026-12-02, 7–9 AM (GTFS, CIV-3497): 96 trips.
const YONGE_7_9 = [421, 421, 421, 422, 423, 426, 426, 427, 429, 432, 433, 434, 435, 435, 437, 438, 438, 442, 443, 443, 445, 447, 447, 448, 449,
  450, 451, 452, 454, 454, 455, 457, 458, 458, 459, 459, 461, 464, 464, 465, 466, 470, 471, 471, 472, 474, 475, 476, 477, 479, 481, 482, 483, 484,
  484, 485, 487, 489, 489, 490, 490, 492, 495, 497, 498, 498, 501, 503, 503, 503, 506, 506, 506, 507, 509, 510, 514, 514, 516, 517, 518, 519, 519,
  520, 522, 523, 523, 523, 525, 527, 529, 531, 531, 531, 536, 536];

describe('steady stream (CIV-3512)', () => {
  it('Yonge Finch → Steeles 7–9 AM reads every 2, with every distinct minute a departure (was every 3 from 45)', () => {
    const r = combinedReading(YONGE_7_9, 420, 540);
    expect(r.trips).toBe(96);
    expect(r.departures).toBe(69);
    expect(r.every).toBe('every 2 min');
  });

  it('pairs on a sparser street keep the one-minute merge (King St 504: :04, :08 :09, :14, :18 :19 ...)', () => {
    const king: number[] = [];
    for (let t = 600; t < 900; t += 10) king.push(t + 4, t + 8, t + 9);
    expect(departureMerge(king, 600, 900).departures).toBe(60);
    expect(combinedReading(king, 600, 900).every).toBe('every 5 min');
  });

  it('three trips a minute apart in an otherwise empty period are still pairs, never "every 1"', () => {
    const r = combinedReading([1000, 1001, 1002], 900, 1140);
    expect(r.departures).toBe(2);
    expect(r.every).not.toBe('every 1 min');
    expect(collapseBunched([1000, 1001, 1002], 240)).toEqual([1000, 1002]);
  });

  it('the test is measured over the whole window, at the shared threshold', () => {
    const stream = Array.from({ length: 60 }, (_, i) => 600 + i * STEADY_STREAM_MAX_MINUTES / 2);
    expect(collapseBunched(stream, 60 * STEADY_STREAM_MAX_MINUTES / 2)).toHaveLength(60);
    expect(collapseBunched(stream)).toHaveLength(30);
    expect(collapseBunched([600, 600, 601], 2)).toEqual([600, 601]);
  });
});
