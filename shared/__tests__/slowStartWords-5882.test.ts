import { describe, expect, it } from 'vitest';
import { oneSlowWait, periodEdgeText } from '../periodEdgeWords';
import { headwayScheduleLine } from '../headwayText';

// CIV-5882 (Ryan, 2026-12-15, picked 1: "1 and next", "it's not every 38 minutes"): Spokane 25 weekday AM peak runs 6:00, 6:38, then
// every 15. The one shared words source names the first bus and the steady spacing from when it starts, so the card, the route
// list and Studio all read "At 6 AM, then every 15 min from 6:38 AM", never the one slow first wait as the spacing. Grade, colour and filters don't read words.
describe('one slow first wait is not the spacing (CIV-5882)', () => {
  // Ryan: "But then it doesn't say there is a first trip before 6:38": the one earlier bus is named, its time worked out.
  it('Spokane 25 weekday AM peak reads "At 6 AM, then every 15 min from 6:38 AM"', () => {
    const spokane25 = { from: 6 * 60 + 38, every: 15, before: 38 };
    expect(oneSlowWait(spokane25)).toBe(true);
    expect(periodEdgeText(spokane25)).toBe('At 6 AM, then every 15 min from 6:38 AM');
    expect(periodEdgeText(spokane25)).not.toMatch(/38 min|every 38/);
    // The 6 AM bus is the first of the AM peak only: that direction's day starts at 5:20 AM.
    expect(periodEdgeText(spokane25)).not.toMatch(/start/i);
  });
  it('a longer slow part keeps naming it (CIV-3135; TransLink 99 eastbound weekday AM, buses about every 11 before 7:12)', () => {
    const tl99 = { from: 7 * 60 + 12, every: 6, before: 11 };
    expect(oneSlowWait(tl99)).toBe(false);
    expect(periodEdgeText(tl99)).toBe('every 11 min, then every 6 from 7:12 AM');
  });
  // CIV-6272: the buses leave at 9:05 and 1:20, so 1:50 PM less the longest wait (255 min) is a 9:35 bus that doesn't run.
  it('two earlier buses with unequal waits never name a bus that does not run (RFTA BRT at Rubey Park, weekday midday)', () => {
    const rfta = { from: 830, every: 15, before: 255, early: [545, 800] };
    expect(oneSlowWait(rfta)).toBe(false);
    expect(headwayScheduleLine(periodEdgeText(rfta), '9 AM', '3 PM', true)).toBe('At 9:05 AM and 1:20 PM, then every 15 min from 1:50 PM to 3 PM');
    expect(periodEdgeText(rfta)).toBe('At 9:05 AM and 1:20 PM, then every 15 min from 1:50 PM');
  });
  it('three or more are all named, never "every 257 min" (Staten Island S59, weekday midday)', () => {
    const s59 = { from: 850, every: 17, before: 257, early: [553, 573, 593] };
    expect(periodEdgeText(s59)).toBe('At 9:13 AM, 9:33 AM and 9:53 AM, then every 17 min from 2:10 PM');
    expect(headwayScheduleLine(periodEdgeText(s59), '9 AM', '3 PM', true)).toBe('At 9:13 AM, 9:33 AM and 9:53 AM, then every 17 min from 2:10 PM to 3 PM');
  });
  it('a plain start and an end that slows down are unchanged', () => {
    expect(periodEdgeText({ from: 12 * 60 + 40, every: 24 })).toBe('every 24 min from 12:40 PM');
    expect(periodEdgeText({ until: 20 * 60 + 57, every: 15, then: 30 })).toBe('every 15 min until 8:57 PM, then every 30 min');
  });
});
