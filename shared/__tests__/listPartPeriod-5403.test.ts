import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { markedByAll, partPeriodWords } from '../routeListRange';
import { namedEarlyWait } from '../headwayText';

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
  it('early buses before the steady service: the rest, then the steady part, never "then At" (CIV-6957, OC Transpo 10, LIRR 12)', () => {
    expect(partPeriodWords([{ h: 30 }, { h: 16, timed: 'At 6:08 AM, then every 16 min from 6:39 AM' }, { h: 33 }])).toBe('every 30–33 min, then every 16 min from 6:39 AM');
    expect(partPeriodWords([{ h: 17, timed: 'At 3:07 PM, 3:19 PM and 3:39 PM, then every 17 min from 4:21 PM' }, { h: 31 }])).toBe('every 31 min, then every 17 min from 4:21 PM');
  });
  it('a slow start joins the rest, and the steady part keeps its time (CIV-6957, TTC 165, STM 129)', () => {
    expect(partPeriodWords([{ h: 9, timed: 'every 24 min, then every 9 from 7:23 AM' }, { h: 24 }])).toBe('every 24 min, then every 9 min from 7:23 AM');
    expect(partPeriodWords([{ h: 9, timed: 'every 33 min, then every 9 from 8:08 AM' }, { h: 31 }])).toBe('every 31–33 min, then every 9 min from 8:08 AM');
    expect(partPeriodWords([{ h: 30, timed: 'every 41 min, then every 30 from 4:53 PM on part of the route' }, { h: 60 }])).toBe('every 41–60 min, then every 30 min from 4:53 PM on part of the route');
  });
  it('the longest wait among named early buses (CIV-6957, RTC 82, Victoria 2)', () => {
    expect(namedEarlyWait('At 3:22 PM, then every 30 min from 5:14 PM')).toBe(112);
    expect(namedEarlyWait('At 9:08 AM and 10:43 AM, then every 41 min from 11:43 AM')).toBe(95);
    expect(namedEarlyWait('At 11:50 PM, then every 20 min from 12:20 AM')).toBe(30);
    expect(namedEarlyWait('every 24 min, then every 9 from 7:23 AM')).toBe(0);
    expect(namedEarlyWait('every 9 min from 7:12 AM')).toBe(0);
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
