import { describe, expect, it } from 'vitest';
import { clockTime, clockTimeMatcher, hasEstimatedClockTime, hourRange, timeRange } from '../timeText';
import { copyPeriodEdge, edgeClockMinutes } from '../periodEdge';
import { periodEdgeText } from '../periodEdgeWords';
import { estimatedMinutesOfWords, rowOwnEdgeAtStop, rowOwnEdgeTextAtStop } from '../stopEdgeWords';
import type { ShapeProperties } from '../cardTypes';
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

// CIV-6221 (the exact flag): the card marks the clock times an edge's `est` names, and only those.
describe('which clock times are estimated (CIV-6221)', () => {
  const at = (h: number, m: number) => h * 60 + m;
  it('hasEstimatedClockTime reads the named minutes, true for every time, false for none', () => {
    const text = `every 30 min from ${clockTime(at(6, 12))} until ${clockTime(at(20, 4))}`;
    expect(hasEstimatedClockTime(text, [at(20, 4)])).toBe(true);
    expect(hasEstimatedClockTime(text, [at(7, 0)])).toBe(false);
    expect(hasEstimatedClockTime(text, true)).toBe(true);
    expect(hasEstimatedClockTime(text, false)).toBe(false);
    expect(hasEstimatedClockTime(text, [])).toBe(false);
    expect(hasEstimatedClockTime('every 30 min', true)).toBe(false);
  });

  it('an edge carries its estimated times through copyPeriodEdge, and the words are unchanged by them', () => {
    const plain = { from: at(6, 12), every: 30 };
    const flagged = { ...plain, est: [at(6, 12)] };
    expect(copyPeriodEdge(flagged).est).toEqual([at(6, 12)]);
    expect('est' in copyPeriodEdge(plain)).toBe(false);
    expect(periodEdgeText(flagged)).toBe(periodEdgeText(plain));
  });

  it('edgeClockMinutes lists every time the words can name', () => {
    expect(edgeClockMinutes({ from: at(14, 10), before: 30, early: [at(9, 5)], until: at(20, 0) }).sort((a, b) => a - b)).toEqual([at(9, 5), at(13, 40), at(14, 10), at(20, 0)]);
  });

  const measuring = { evening: { until: at(21, 0), every: 30, est: [at(21, 0)] } };
  // The stop's own last bus (S2: 9:06 PM) is the estimated one; the measuring stop's own last (9:00 PM) is not named by this row's flags.
  const row = (stopEst?: number[]) => ({
    rowMeasuringStopEdge: { evening: { until: at(21, 0), every: 30 } },
    stopPeriodEdges: { S2: { evening: [at(19, 6), at(21, 6), 5], ...(stopEst ? { est: { evening: stopEst } } : {}) } },
  }) as unknown as ShapeProperties;

  it('a time moved to this stop is estimated where the stop-edges entry says so, and not where it does not', () => {
    const shown = periodEdgeText(measuring.evening);
    const yes = rowOwnEdgeAtStop(row([at(21, 6)]), 'evening', 'S2', shown)!;
    expect(periodEdgeText(yes)).toBe('every 30 min until 9:06 PM');
    expect(yes.est).toEqual([at(21, 6)]);
    expect(estimatedMinutesOfWords(row([at(21, 6)]), 'evening', 'S2', periodEdgeText(yes), yes)).toEqual([at(21, 6)]);
    const no = rowOwnEdgeAtStop(row(), 'evening', 'S2', shown)!;
    expect(no.est).toBeUndefined();
    expect(rowOwnEdgeTextAtStop(row(), 'evening', 'S2', shown)).toBe('every 30 min until 9:06 PM');
  });

  it('words read at the measuring stop take that edge\'s flags, and only words that edge wrote', () => {
    const p = { rowMeasuringStopEdge: measuring } as unknown as ShapeProperties;
    expect(estimatedMinutesOfWords(p, 'evening', 'S1', 'every 30 min until 9 PM')).toEqual([at(21, 0)]);
    expect(estimatedMinutesOfWords(p, 'evening', 'S1', 'every 30 min until 9:30 PM')).toBeUndefined();
    expect(estimatedMinutesOfWords({ rowMeasuringStopEdge: { evening: { until: at(21, 0), every: 30 } } } as unknown as ShapeProperties, 'evening', 'S1', 'every 30 min until 9 PM')).toBeUndefined();
  });
});
