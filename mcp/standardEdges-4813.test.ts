import { describe, expect, it } from 'vitest';
import { standardEdgeMisses } from './atlasData/standardEdges';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-4813 (Ryan, 2026-12-09, picked 1): route_standards counts first and last waits (CIV-238) for any stated frequency
// and at a clock span's own edges where it cuts a part of the day.
const every = (step: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const ALL_DAY = ['amPeak', 'midday', 'pmPeak', 'evening'] as const;

describe('first and last waits in route_standards (CIV-4813)', () => {
  it('fails a route whose last trip leaves a long wait to the span\'s close (TTC 925-like: last trip 10:07 PM, span to midnight)', () => {
    const times = [...every(20, 360, 1320), 1327];
    const misses = standardEdgeMisses(times, ALL_DAY, 30, { start: 360, end: 1440 });
    expect(misses).toEqual([{ window: { start: 1140, end: 1440 }, side: 'close', wait: 113, trip: 1327 }]);
    expect(MCP_ANSWER_NOTES.routeStandardsEdgeMiss(misses[0], 30, 'the span')).toBe("Last wait: 113 min from the last trip to start before 12 AM (10:07 PM, either direction) to 12 AM, the end of the span, which breaks every 30 min or better under Atlas's first- and last-wait rule");
  });
  it('passes a route that runs to the span\'s close, and reads no edge where the span cuts no period', () => {
    expect(standardEdgeMisses(every(20, 360, 1500), ALL_DAY, 30, { start: 360, end: 1440 })).toEqual([]);
    expect(standardEdgeMisses([...every(20, 360, 1320), 1327], ALL_DAY, 30, { start: 360, end: 1380 })).toEqual([]);
  });
  it('checks a period\'s own first and last waits for a value the map doesn\'t grade (every 12)', () => {
    // A true start of service at 9:25 AM: a 25 min first wait is past every 12 plus the 10 min edge allowance.
    expect(standardEdgeMisses(every(10, 565, 900), ['midday'], 12, null)).toEqual([{ window: { start: 540, end: 900 }, side: 'open', wait: 25, trip: 565 }]);
    // A first wait within the near-miss grace (15 min against every 12) is one near miss among many gaps.
    expect(standardEdgeMisses([480, 510, ...every(10, 555, 900)], ['midday'], 12, null)).toEqual([]);
    // The map's own grades already count them in the period figure: nothing added here.
    expect(standardEdgeMisses(every(10, 565, 900), ['midday'], 15, null)).toEqual([]);
  });
});
