import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../../shared/rules/periods';
import { secondCallTest } from '../secondCalls';

const test = (ids: string[], opts: { parents?: [string, string][]; coords?: Record<string, [number, number]> } = {}) => secondCallTest(
  ids.map(stop_id => ({ stop_id })), new Map(opts.parents),
  new Map(Object.entries(opts.coords ?? {}).map(([id, [lat, lon]]) => [id, { lat, lon }])),
);
const once = (first: number, period: PeriodKey = 'midday') => ({ first, periods: new Set([period]) });

describe('secondCallTest: a trip calling again at a stop counts again only on its way back, or in a new part of the day (CIV-6721)', () => {
  it('CTA Brown Line at Damen: out to the Loop and back leaves the station twice', () => {
    const t = test(['w1', 'd1', 'loop', 'd2', 'w2'], { parents: [['w1', 'W'], ['w2', 'W'], ['d1', 'D'], ['d2', 'D']] });
    expect(t(once(1), 3, 'midday')).toBe(true);
  });
  it('a bus that goes round a block and carries on is one trip', () => {
    expect(test(['a', 'x', 'b', 'x', 'c'])(once(1), 3, 'midday')).toBe(false);
  });
  it('a nearby next stop is the way back only on the side the bus came from (LauderGO BCT743 at NW 31st Ave)', () => {
    const at = (after: [number, number]) => test(['before', 'x', 'far', 'x', 'after'], { coords: { x: [26.1221, -80.19], before: [26.1221, -80.1887], after } })(once(1), 3, 'midday');
    expect(at([26.1223, -80.1866])).toBe(true);
    expect(at([26.1221, -80.1913])).toBe(false);
  });
  it('a second lap goes on as the first did, so it is one trip (exo 20 at 78002)', () => {
    const coords: Record<string, [number, number]> = { brown: [45.3, -73.9], x: [45.301, -73.9], beauce: [45.3005, -73.9] };
    expect(test(['brown', 'x', 'beauce', 'x', 'beauce'], { coords })(once(1), 3, 'midday')).toBe(false);
  });
  it('Miami-Dade 23888 at 11470: a loop back in the next part of the day counts there too', () => {
    const t = test(['a', 'x', 'b', 'x', 'c']);
    expect(t(once(1, 'pmPeak'), 3, 'evening')).toBe(true);
    expect(t(once(1, 'pmPeak'), 3, 'pmPeak')).toBe(false);
  });
  it('one trip where the timetable can\'t show the way back', () => {
    expect(test(['x', 'b', 'x', 'c'])(once(0), 2, 'midday')).toBe(false);
  });
});
