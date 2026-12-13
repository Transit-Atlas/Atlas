import { describe, expect, it } from 'vitest';
import { collapseBunched, departureMerge } from '../shared/combinedService';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { combinedReading } from './tripData';

/**
 * CIV-5146 (Ryan, 2026-12-11, "1 and next?"): two trips a minute apart are two chances to board; only trips in the same
 * minute are one. This replaced the one-minute merge (#851) and its steady-stream exception (CIV-3512).
 */

// Yonge, Finch Station → Steeles, TTC + YRT together, Wednesday 2026-12-02, 7–9 AM (GTFS, CIV-3497): 96 trips.
const YONGE_7_9 = [421, 421, 421, 422, 423, 426, 426, 427, 429, 432, 433, 434, 435, 435, 437, 438, 438, 442, 443, 443, 445, 447, 447, 448, 449,
  450, 451, 452, 454, 454, 455, 457, 458, 458, 459, 459, 461, 464, 464, 465, 466, 470, 471, 471, 472, 474, 475, 476, 477, 479, 481, 482, 483, 484,
  484, 485, 487, 489, 489, 490, 490, 492, 495, 497, 498, 498, 501, 503, 503, 503, 506, 506, 506, 507, 509, 510, 514, 514, 516, 517, 518, 519, 519,
  520, 522, 523, 523, 523, 525, 527, 529, 531, 531, 531, 536, 536];

describe('every trip in a different minute counts (CIV-5146)', () => {
  it('Yonge Finch → Steeles 7–9 AM: every distinct minute is a departure, every 2 (unchanged from CIV-3512)', () => {
    const r = combinedReading(YONGE_7_9, 420, 540);
    expect(r.trips).toBe(96);
    expect(r.departures).toBe(69);
    expect(r.every).toBe('every 2 min');
  });

  it('pairs on a sparser street count both trips (King St 504: :04, :08 :09, :14, :18 :19 ...): every 4, was every 5', () => {
    const king: number[] = [];
    for (let t = 600; t < 900; t += 10) king.push(t + 4, t + 8, t + 9);
    expect(departureMerge(king, 600, 900)).toEqual({ trips: 90, sameMinute: 0, departures: 90 });
    const r = combinedReading(king, 600, 900);
    expect(r.every).toBe('every 4 min');
    expect(r.note).toBe(MCP_ANSWER_NOTES.closePairs);
  });

  it('two every-10 services a minute apart read every 5, both trips counted', () => {
    const even = Array.from({ length: 36 }, (_, i) => 540 + i * 10);
    expect(combinedReading(even.flatMap(t => [t, t + 1]), 540, 900)).toMatchObject({ trips: 72, departures: 72, every: 'every 5 min' });
  });

  it('only trips in the same minute are one', () => {
    expect(collapseBunched([600, 600, 601, 602])).toEqual([600, 601, 602]);
    expect(departureMerge([600, 600, 601], 600, 610)).toEqual({ trips: 3, sameMinute: 1, departures: 2 });
  });
});
