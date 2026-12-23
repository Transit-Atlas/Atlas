import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { markedByAll, partPeriodWords } from '../routeListRange';

// CIV-5403 (Ryan, 2026-12-13, "1 and next"): a route list whose range's fast end comes only from a line that runs part of
// the period keeps that line's "until" or "from", then the rest of the period, as the card says it.
describe('a list keeps a part-period line\'s words (CIV-5403)', () => {
  it('an early end: the line, then the rest (YRT 85 weekday evening, his example)', () => {
    expect(partPeriodWords([{ h: 16, timed: 'every 16 min until 8:17 PM' }, { h: 27 }, { h: 30 }])).toBe('every 16 min until 8:17 PM, then every 27–30 min');
  });
  it("a line's own later change joins the rest (Brampton 31 weekday evening)", () => {
    expect(partPeriodWords([{ h: 34, timed: 'every 34 min until 8:11 PM, then every 66 min', then: 66 }, { h: 70 }])).toBe('every 34 min until 8:11 PM, then every 66–70 min');
  });
  it('a late start: the rest, then the line', () => {
    expect(partPeriodWords([{ h: 9, timed: 'every 9 min from 7:12 AM' }, { h: 27 }])).toBe('every 27 min, then every 9 min from 7:12 AM');
  });
  it('no words where a whole-period line also reads the fast end, or the fast lines say different things', () => {
    expect(partPeriodWords([{ h: 14, timed: 'every 14 min until 10:34 PM' }, { h: 14 }, { h: 30 }])).toBeUndefined();
    expect(partPeriodWords([{ h: 14, timed: 'every 14 min until 10:34 PM' }, { h: 14, timed: 'every 14 min until 9 PM' }, { h: 30 }])).toBeUndefined();
    expect(partPeriodWords([{ h: 10 }, { h: 30 }])).toBeUndefined();
  });
  it('the list row says them: routeListDisplay reads the card range\'s part-period words', () => {
    const src = readFileSync('shared/routeListDisplay.ts', 'utf8');
    expect(src).toMatch(/card\.partWords\) return \{ \.\.\.display, edgeText: card\.partWords \}/);
  });
  it('its worked-out times are the ones every line that wrote the words marks (CIV-6523, OC Transpo 39 Sunday evening)', () => {
    expect(markedByAll([{ estimated: [1311] }])).toEqual([1311]);
    expect(markedByAll([{ estimated: [1311, 1265] }, { estimated: [1311] }])).toEqual([1311]);
    expect(markedByAll([{ estimated: [1311] }, {}])).toBeUndefined();
    expect(markedByAll([])).toBeUndefined();
  });
});
