/** CIV-7530 (Strategy, 2026-12-27): a line read where nobody can board gives when its buses leave, in every time it names, or none. */
import { describe, expect, it } from 'vitest';
import { leavingFor, leavingWords, withoutTimes, type Leaving } from './atlasData/departureTimes';

const every = (first: number, last: number, by: number, ride = 12, from = 'Dock'): Leaving['trips'] => Array.from({ length: Math.floor((last - first) / by) + 1 }, (_, i) => ({ there: first + i * by, leaves: first + i * by - ride, from }));
const pm = { start: 900, end: 1140 };
const whole = { there: [900, 1140] as [number, number], leaves: [900, 1140] as [number, number] };

describe('a line\'s times where nobody can board at its stop', () => {
  it('moves a change earlier in the day, not only the last bus (Halifax\'s Woodside ferry: 6:22 PM, not 6:34)', () => {
    const trips = [...every(904, 1114, 15), ...every(1144, 1264, 30)];
    expect(leavingWords('every 15 min until 6:34 PM', pm, { trips }, whole)).toEqual({ value: 'every 15 min until 6:22 PM', stops: ['Dock'] });
  });
  it('moves the start too, so no line mixes an arrival with a departure', () => {
    const said = leavingWords('every 20 min from 3:40 PM until 5:40 PM', pm, { trips: every(940, 1060, 20) }, whole);
    expect(said?.value).toBe('every 20 min from 3:28 PM until 5:28 PM');
  });
  it('drops a start that is before the part of the day once the bus has left', () => {
    expect(leavingWords('every 20 min from 3:10 PM', pm, { trips: every(910, 1130, 20) }, whole)?.value).toBe('every 20 min');
  });
  it('names both stops where the first and last trips start at different ones', () => {
    const trips = [...every(940, 1000, 20, 12, 'A'), ...every(1020, 1060, 20, 12, 'B')];
    expect(leavingWords('every 20 min from 3:40 PM until 5:40 PM', pm, { trips }, whole)?.stops).toEqual(['A', 'B']);
  });
  it('gives no times where the wait doesn\'t fit them (Staten Island\'s SIM25: every 16 min at the drop-off stop, every 30 as they leave)', () => {
    const trips = Array.from({ length: 8 }, (_, i) => ({ there: 940 + i * 16, leaves: 900 + i * 30 - 60, from: 'Dock' }));
    expect(leavingWords('every 16 min until 5:32 PM', pm, { trips }, whole)).toBeNull();
  });
  it('nor where they no longer run in order, or where a time is no trip\'s', () => {
    const trips = [{ there: 960, leaves: 950, from: 'A' }, { there: 1020, leaves: 940, from: 'B' }, ...every(1040, 1120, 20)];
    expect(leavingWords('every 20 min from 4 PM, then every 30 min from 5 PM', pm, { trips }, whole)).toBeNull();
    // The later arrival left first, and the waits after it are as said: only the order is wrong.
    const passed = [{ there: 950, leaves: 945, from: 'B' }, ...every(960, 1120, 20, 20, 'A')];
    expect(leavingWords('At 3:50 PM, then every 20 min from 4 PM', pm, { trips: passed }, whole)).toBeNull();
    expect(leavingWords('every 20 min from 4 PM', pm, { trips: passed }, whole)?.value).toBe('every 20 min from 3:40 PM');
    expect(leavingWords('every 20 min until 5:47 PM', pm, { trips: every(940, 1060, 20) }, whole)).toBeNull();
  });
  it('finds a trip past midnight whichever way the file writes it', () => {
    expect(leavingFor({ trips: [{ there: 72, leaves: 60, from: 'Dock' }] }, 1512)).toEqual({ at: 1500, stop: 'Dock' });
  });
  it('takes every time out of a line\'s words', () => {
    expect(withoutTimes('At 9:10 AM, then every 35 min from 10:17 AM')).toBe('every 35 min');
    expect(withoutTimes('every 30 min until 9:21 PM, then every 60 min')).toBe('every 30 min, then every 60 min');
    expect(withoutTimes('every 16 min from 7:10 PM until 8:56 PM')).toBe('every 16 min');
  });
});
