import { describe, expect, it } from 'vitest';
import { directionDayKey, leavesBeyondFlag, markLeavingPeriods, periodOfMinute } from '../tripsLeavingPeriods';
import type { GtfsData, RawRouteDepartures } from '../../types/gtfs';

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
const trip = (id: string, times: number[], closed: number[] = []) => times.map((m, i) => ({
  trip_id: id, stop_id: `s${i}`, stop_sequence: String(i + 1), arrival_time: clock(m), departure_time: clock(m), ...(closed.includes(i) ? { pickup_type: '1', drop_off_type: '1' } : {}),
}));
const row = (day: string) => ({ route: '1367', dir: '1', day } as unknown as RawRouteDepartures);
const mark = (rows: RawRouteDepartures[], own: string[][], all: string[], stopTimes: ReturnType<typeof trip>, starts: Record<string, number> = {}, partWeek = true) => {
  markLeavingPeriods(rows, { tripIdsOf: new Map(rows.map((r, i) => [r, own[i]])), directionTrips: new Map(rows.map(r => [directionDayKey('1367', '1', r.day), all])), departureOf: id => starts[id] }, () => partWeek, stopTimes as unknown as GtfsData['stopTimes']);
  return rows.map(r => r.leavesInPeriods);
};

describe('the periods a row\'s trips leave stops in (CIV-6822)', () => {
  it("counts the direction's trip that no row holds: Kern Transit 1367's 7:40 PM to Mojave runs another path", () => {
    const times = [...trip('am', [400, 445, 490]), ...trip('noon', [750, 795, 840]), ...trip('pm', [1180, 1250])];
    expect(mark([row('Monday')], [['am', 'noon']], ['am', 'noon', 'pm'], times)).toEqual([['amPeak', 'midday', 'evening']]);
  });
  it('counts one that runs alone on the weekdays the direction has no row: Clemson TL-8 leaves at 7 AM Monday to Thursday, 7 to 10 PM on Friday', () => {
    const friday = row('Friday'), own = ['f1', 'f2'];
    markLeavingPeriods([friday], {
      tripIdsOf: new Map([[friday, own]]), departureOf: () => undefined,
      directionTrips: new Map([[directionDayKey('1367', '1', 'Friday'), own], ...['Monday', 'Tuesday', 'Wednesday', 'Thursday'].map(day => [directionDayKey('1367', '1', day), ['early']] as [string, string[]])]),
    }, () => true, [...trip('f1', [1140, 1165]), ...trip('f2', [1320, 1345]), ...trip('early', [420, 445])] as unknown as GtfsData['stopTimes']);
    expect(friday.leavesInPeriods?.sort()).toEqual(['amPeak', 'evening']);
  });
  it("leaves out a trip another row holds, so each destination's row reads its own", () => {
    const times = [...trip('a', [400, 420]), ...trip('b', [1000, 1020])];
    expect(mark([row('Monday'), row('Monday')], [['a'], ['b']], ['a', 'b'], times)).toEqual([['amPeak'], ['pmPeak']]);
  });
  it('counts no arrival at the last stop, or at the last one riders can use', () => {
    expect(mark([row('Monday')], [['t']], ['t'], trip('t', [880, 895, 905]))).toEqual([['midday']]);
    expect(mark([row('Monday')], [['t']], ['t'], trip('t', [880, 905, 910], [2]))).toEqual([['midday']]);
  });
  it('counts no stop that only lets riders off: the last RTC 550 to Sainte-Foy takes no one after 8:38 AM and calls until 9:06 (CIV-7013)', () => {
    const lastBus = (offOnly: number[]) => trip('t', [487, 518, 540, 544, 546]).map((st, i) => ({ ...st, ...(offOnly.includes(i) ? { pickup_type: '1', drop_off_type: '0' } : {}) }));
    expect(mark([row('Monday')], [['t']], ['t'], lastBus([2, 3, 4]))).toEqual([['amPeak']]);
    expect(mark([row('Monday')], [['t']], ['t'], lastBus([2, 4]))).toEqual([['amPeak', 'midday']]); // boards at 9:04, the stop before the last
  });
  it('moves a frequency-based trip to each of its starts', () => {
    expect(mark([row('Monday')], [['t__freq_0', 't__freq_1']], ['t__freq_0', 't__freq_1'], trip('t', [0, 10, 20]), { t__freq_0: 895, t__freq_1: 1200 })).toEqual([['midday', 'pmPeak', 'evening']]);
  });
  it('reads nothing for a direction that is not part-week', () => {
    expect(mark([row('Monday')], [['t']], ['t'], trip('t', [400, 420]), {}, false)).toEqual([undefined]);
  });
  it('keeps only what the flag leaves out, and reads past midnight', () => {
    expect(leavesBeyondFlag({ midday: true, pmPeak: false }, new Set(['midday', 'pmPeak'] as const))).toEqual(['pmPeak']);
    expect(leavesBeyondFlag(undefined, new Set(['pmPeak'] as const))).toBeUndefined();
    expect([periodOfMinute(30), periodOfMinute(1470), periodOfMinute(150)]).toEqual(['late', 'late', 'overnight']);
  });
});
