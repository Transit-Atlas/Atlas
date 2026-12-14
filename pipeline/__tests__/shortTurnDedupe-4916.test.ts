import { describe, expect, it } from 'vitest';
import { endsPartWayAlong, explainDedupe, type DedupePattern } from '../featureDedupe';

// CIV-4916: TTC 305 weekday toward Broadview. The short turn (14 trips, ends at stop 2115) read the better median and took the
// slot from the full line (10 trips, on to Broadview Station, stop 1759), so the row drew 33 stops and left 1759 out.
const line = Array.from({ length: 40 }, (_, i) => `s${i}`);
const pattern = (over: Partial<DedupePattern>): DedupePattern => ({
  hasShape: true, dedupeHeadway: 20, headway: 20, departures: 40, hasDaytime: true, runsInDay: true, runsMidday: true, runsOnRepDay: true, carriesRepDay: true, ...over,
});
const full = pattern({ stops: line, dedupeHeadway: 30, headway: 30, departures: 10 });
const shortTurn = pattern({ stops: line.slice(0, 33), dedupeHeadway: 20, headway: 20, departures: 14 });

describe('a short turn never holds the full line\'s slot (CIV-4916)', () => {
  it('reads a pattern that ends part-way along the other\'s line as its short turn', () => {
    expect(endsPartWayAlong(shortTurn, full)).toBe(true);
    expect(endsPartWayAlong(full, shortTurn)).toBe(false);
    // Another end (a branch) is not a short turn.
    expect(endsPartWayAlong(pattern({ stops: [...line.slice(0, 30), 'b1', 'b2', 'b3', 'b4'] }), full)).toBe(false);
  });
  it('the full line keeps the slot, and takes it, though the short turn reads the better median', () => {
    expect(explainDedupe(full, shortTurn, undefined)).toEqual({ decision: 'keep', reason: 'full-route-over-short-turn' });
    expect(explainDedupe(shortTurn, full, undefined)).toEqual({ decision: 'replace', reason: 'full-route-over-short-turn' });
  });
  it('a thin or unrated full line still leaves the slot to the headway rule', () => {
    expect(explainDedupe(shortTurn, { ...full, departures: 5 }, undefined).decision).toBe('keep');
    expect(explainDedupe(shortTurn, { ...full, headway: null, dedupeHeadway: null }, undefined).decision).toBe('keep');
  });
});
