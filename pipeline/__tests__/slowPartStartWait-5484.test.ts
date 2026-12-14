import { describe, expect, it } from 'vitest';
import { periodEdge, slowStartEdge, slowerPartGap } from '../periodEdges';
import { headwayPeriodShape } from '../../shared/headwayText';

// CIV-5484 (Atlas-Internal#1376), under CIV-4372 (Ryan, 2026-12-11: "The wait before the first bus or after the last bus is
// never counted as a gap"): TransLink 99 eastbound weekday AM peak read "every 23 min, then every 6 from 7:12 AM", where
// 23 was the 6:00 to 6:23 wait for the first bus; its buses before 7:12 came about every 11.
describe('a slow start names its slower part by the gaps between buses (CIV-5484)', () => {
  it('leaves the wait to the first bus out', () => {
    expect(slowerPartGap([23, 11, 11, 10])).toBe(11);
    expect(slowerPartGap([23])).toBe(0);
  });

  it('a 99-like shape: the first bus 40 min in, then every 15, then every 6', () => {
    const start = 360, end = 540;
    const t = [400, 415, 430, 445];
    for (let x = 451; x <= 540; x += 6) t.push(x);
    const value = 40; // the map's wait for the period, the wait to the first bus included (CIV-238)
    // The slow-start reading itself (periodEdge tries a plain late start first, which this steady shape would meet).
    const edge = slowStartEdge(t, start, end, value);
    expect(edge?.before).toBeDefined();
    expect(edge!.before!).toBeLessThan(value);
    expect(edge!.before!).toBeLessThanOrEqual(Math.max(...t.slice(1).map((x, i) => x - t[i])));
    const words = headwayPeriodShape({ from: '7:12 AM', every: edge!.every, before: edge!.before });
    expect(words).not.toMatch(/every 40 min/);
    expect(edge!.before).toBe(15);
  });

  it('where only the wait to the first bus was slow, it reads as a late start at the first bus', () => {
    const start = 360, end = 540;
    const t: number[] = [];
    for (let x = 400; x <= 540; x += 10) t.push(x);
    t.splice(1, 0, 405); // a ragged early pair keeps the plain late-start test from settling it
    const edge = slowStartEdge(t.sort((a, b) => a - b), start, end, 40);
    if (edge) { expect(edge.before).toBeUndefined(); expect(edge.from).toBe(400); }
  });

  it('a slower part is never read slower than its own longest gap between buses', () => {
    const start = 0, end = 180;
    const t = [40, 70, 100];
    for (let x = 110; x <= 180; x += 10) t.push(x);
    const edge = periodEdge(t, start, end, 40);
    if (edge?.before != null) expect(edge.before).toBeLessThanOrEqual(30);
  });
});
