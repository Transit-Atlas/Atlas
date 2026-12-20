import { describe, expect, it } from 'vitest';
import { clockTime, clockTimeMatcher, hourRange, timeRange } from '../timeText';
import { stopTimesEstimated, type AgencyStopEdges } from '../stopEdges';

// CIV-6221: a stop's times are marked "about" only when every one of them was worked out by Atlas.
const file = (estimated: AgencyStopEdges['estimated']): AgencyStopEdges => ({ version: 1, edges: {}, ...(estimated ? { estimated } : {}) });

describe('stopTimesEstimated (CIV-6221)', () => {
  it('is true only when every time at the stop is estimated', () => {
    const f = file({ all: [12, 12], some: [5, 12], none: [0, 12], empty: [0, 0] });
    expect(stopTimesEstimated(f, 'all')).toBe(true);
    expect(stopTimesEstimated(f, 'some')).toBe(false);
    expect(stopTimesEstimated(f, 'none')).toBe(false);
    expect(stopTimesEstimated(f, 'empty')).toBe(false);
    expect(stopTimesEstimated(f, 'missing')).toBe(false);
  });
  it('is false with no file, or a file with no estimates', () => {
    expect(stopTimesEstimated(null, 'all')).toBe(false);
    expect(stopTimesEstimated(undefined, 'all')).toBe(false);
    expect(stopTimesEstimated(file(undefined), 'all')).toBe(false);
  });
});

describe('clockTimeMatcher (CIV-6221)', () => {
  it('matches what clockTime writes, on the hour and off it, in a longer text', () => {
    for (const minutes of [0, 60, 7 * 60 + 42, 12 * 60, 13 * 60 + 5, 23 * 60 + 59, 26 * 60]) {
      expect([...clockTime(minutes).matchAll(clockTimeMatcher())].map(m => m[0])).toEqual([clockTime(minutes)]);
    }
    const text = `every 29 min until ${clockTime(20 * 60 + 4)}, from ${clockTime(6 * 60 + 12)}`;
    expect([...text.matchAll(clockTimeMatcher())].map(m => m[0])).toEqual(['8:04 PM', '6:12 AM']);
  });

  it("never matches a part of the day's hours (timeRange, hourRange)", () => {
    for (const range of [timeRange(15 * 60, 19 * 60), timeRange(9 * 60, 13 * 60), hourRange(6, 9), hourRange(23, 26), '16 trips from 3\u2060–\u20607 PM']) {
      expect([...`every 15, ${range}`.matchAll(clockTimeMatcher())]).toEqual([]);
    }
  });
  it('matches a time with a no-break space, and not a plain number', () => {
    expect([...'until 8:04\u00a0PM'.matchAll(clockTimeMatcher())]).toHaveLength(1);
    expect([...'every 29 min'.matchAll(clockTimeMatcher())]).toHaveLength(0);
  });
});
