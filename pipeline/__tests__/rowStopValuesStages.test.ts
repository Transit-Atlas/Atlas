/**
 * CIV-5213: the stages computeRowStopValues is made of, pinned on a small even stop list (a trip every 10 minutes, 6:00 to 22:00).
 */
import { describe, expect, it } from 'vitest';
import { ownPatternStopValues, readStopValues } from '../rowStopValues';

const everyTen = () => Array.from({ length: 97 }, (_, i) => 360 + i * 10);
const maps = () => {
  const map = new Map([['A', everyTen()]]);
  return { stopMetricMap: map, metricStopMap: new Map(map) };
};

describe('readStopValues (stage 1)', () => {
  it('reads an even every-10 stop as 10 all day and in each daytime period, with a figure per hour', () => {
    const { stopMetricMap, metricStopMap } = maps();
    const v = readStopValues(stopMetricMap, metricStopMap, null);
    expect(v.allStopHw).toEqual({ A: 10 });
    expect(v.allStopHwPlain).toEqual({ A: 10 });
    expect(v.allStopPeriodHw.A?.midday).toBe(10);
    expect(v.allStopPeriodHw.A?.amPeak).toBe(10);
    expect(v.allStopPeriodHw.A?.pmPeak).toBe(10);
    expect(v.ownFallbackHw.size).toBe(0);
    expect(Object.keys(v.allStopHourHw)).toEqual(['A']);
  });

  it('reads a stop with no departures as no value', () => {
    const v = readStopValues(new Map([['B', []]]), new Map([['B', []]]), null);
    expect(v.allStopHw).toEqual({});
    expect(v.allStopPeriodHw).toEqual({});
  });
});

describe('ownPatternStopValues (stage 5)', () => {
  it('with no pooled stops the own values are copies of the read values', () => {
    const { stopMetricMap, metricStopMap } = maps();
    const v = readStopValues(stopMetricMap, metricStopMap, null);
    const own = ownPatternStopValues(v, metricStopMap, null);
    expect(own.ownStopHw).toEqual(v.allStopHw);
    expect(own.ownStopPeriodHw).toEqual(v.allStopPeriodHw);
    expect(own.ownStopHw).not.toBe(v.allStopHw);
  });
});
