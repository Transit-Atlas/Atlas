import { describe, expect, it } from 'vitest';
import { hourReadingWithNextMorning } from '../headway-utils';
import { type Stretch } from '../tripSets';
import { featureStretchMeta } from '../stretchPeriods';
import { periodTripRanges } from '../../shared/periodActiveRanges';
import { TIME_PERIODS } from '../../shared/config';

// CIV-4514 (#2316): a stretch counts the night trips after midnight and the next morning's early trips the way its rows do (one
// shared reader). CTA Brown, weekday: first trips 4:00, 4:15, 4:30, 4:45 and one at 2:xx on the next service day, evening trips to 24:xx.
const m = (h: number, min = 0) => h * 60 + min;
const every = (start: number, end: number, step: number) => Array.from({ length: Math.floor((end - start) / step) + 1 }, (_, i) => start + i * step);
const own = [...every(m(5), m(8), 15), ...every(m(8), m(23, 55), 8), m(24, 10), m(24, 40)];
const stretch = (times: number[]): Stretch => ({ kind: 'main', stops: ['x'], refStop: 'x', lengthKm: 0, times, nightTimes: [], tripCount: times.length });
const nextMorning = [m(2, 20), m(4), m(4, 15), m(4, 30), m(4, 45), m(5, 5)];
const overnight = TIME_PERIODS.find(p => p.key === 'overnight')!;

describe('the stretch counts after-midnight and next-morning trips like its row (CIV-4514)', () => {
  const withNight = featureStretchMeta({ main: stretch(own), tails: [] }, 'main', 0, undefined, () => nextMorning).main!;

  it('Brown: the stretch gets the 2 AM trip and the four 4 AM trips', () => {
    expect(withNight.departuresByHour[26]).toBe(1);
    expect(withNight.departuresByHour[28]).toBe(4);
    expect(withNight.departuresByHour[29]).toBeUndefined();
    expect(withNight.span?.last).toBe(m(28, 45));
  });

  it('Overnight reads from 4 AM: 2-3 AM and 4-6 AM (the 5 AM hour is the day\'s own morning)', () => {
    expect(periodTripRanges([{ departuresByHour: withNight.departuresByHour }], overnight.startHour, overnight.endHour)).toEqual([[26, 27], [28, 30]]);
  });

  it('without the next morning the stretch counts only its own times, as before', () => {
    const plain = featureStretchMeta({ main: stretch(own), tails: [] }, 'main', 0).main!;
    expect(Object.keys(plain.departuresByHour).map(Number).filter(h => h >= 25 && h !== 24)).toEqual([]);
    expect(plain.departuresByHour[24]).toBe(2);
  });

  it('a next morning with no trip before 3:30 stays out, as for a row (CIV-3934)', () => {
    const late = featureStretchMeta({ main: stretch(own), tails: [] }, 'main', 0, undefined, () => [m(4), m(4, 15)]).main!;
    expect(late.departuresByHour[28]).toBeUndefined();
  });

  it('guard: the row and the stretch read the same trips to the same counts and span', () => {
    const row = hourReadingWithNextMorning(own, nextMorning);
    expect(withNight.departuresByHour).toEqual(row.byHour);
    expect(withNight.span).toEqual(row.span);
  });
});
