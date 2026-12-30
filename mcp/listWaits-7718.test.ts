import { describe, expect, it } from 'vitest';
import { PERIOD_LABELS } from '../shared/rules/periods';
import type { PeriodKey } from '../shared/rules/periods';
import type { RouteSummary } from '../shared/mcpStore';
import { figureMeets, partMeets } from './atlasData/listWaits';
import { meetingFromRoutes } from './atlasData/routes';

/** Minutes of the service day from clock times, "19:23". */
const at = (times: string) => times.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
const every = (from: number, to: number, waits: number[]) => { const out = [from]; for (let i = 0; out.at(-1)! + waits[i % waits.length] < to; i++) out.push(out.at(-1)! + waits[i % waits.length]); return out; };
const figure = (period: PeriodKey, waitMinutes: number | null, shown: string, ...ways: number[][]) => ({ period: PERIOD_LABELS[period], hours: '', waitMinutes, shown, ...(waitMinutes == null ? {} : { filter: { wait: waitMinutes, breaks: 0 } }), leaves: ways.map(w => ({ at: w })) });
const groupsOf = (period: PeriodKey, f: ReturnType<typeof figure>, minutes: number) => {
  const m = meetingFromRoutes([{ name: 'R', longName: null, mode: 'Bus', figures: { [period]: f } } as unknown as RouteSummary], period, minutes);
  return { meets: m.meeting.filter(x => figureMeets(x, minutes)).length, part: m.partOfPeriod.length, slower: m.slower.length + m.meeting.filter(x => !figureMeets(x, minutes)).length, some: m.someTripsOnly.length };
};
const none = { meets: 0, part: 0, slower: 0, some: 0 };

describe('a list tests the waits between buses, whether a line gives a wait or trips (CIV-7718)', () => {
  // Miami's MIA Mover, 2–6 AM: every 3 or 4 min, with one 19-minute gap at 4:41.
  const mover = [...every(1560, 1722, [3, 4]), ...every(1740, 1800, [3, 4])];
  const mia = figure('overnight', 4, 'to the station: 65 trips from 2 AM to 5:59 AM; to Concourse E: 64 trips from 2 AM to 5:56 AM', mover, mover);
  it('the MIA Mover meets 20, 30 and 60, and 10 and 15 for part of the period', () => {
    for (const n of [20, 30, 60]) expect(groupsOf('overnight', mia, n)).toEqual({ ...none, meets: 1 });
    for (const n of [10, 15]) expect(groupsOf('overnight', mia, n)).toEqual({ ...none, part: 1 });
  });
  it('Pace 855, whose last bus leaves at 7:15 AM, meets 60 for part of 6–9 AM', () => {
    expect(groupsOf('amPeak', figure('amPeak', 53, '4 trips from 6:12 AM to 7:15 AM', at('6:12 6:23 6:44 7:15')), 60)).toEqual({ ...none, part: 1 });
  });
  it('Huntsville 9 and the Hingham ferry cover their part of the day, so they still meet 60', () => {
    expect(groupsOf('amPeak', figure('amPeak', 60, '4 trips from 6 AM to 8:30 AM', at('6:00 7:00 7:30 8:30')), 60)).toEqual({ ...none, meets: 1 });
    expect(groupsOf('pmPeak', figure('pmPeak', 48, '5 trips from 3 PM to 6:15 PM', at('15:00 16:00 16:45 17:30 18:15')), 60)).toEqual({ ...none, meets: 1 });
  });
  it('Maryland 30 on weekday evenings stays "less often" than 30: its waits include 57 and 47 min', () => {
    const f = figure('evening', 57, 'to Rogers Ave Metro: every 28 min from 7 PM to 11 PM, with one 57 min gap; to Hollander Ridge: 8 trips from 7:04 PM to 10:54 PM', at('19:00 19:22 19:50 19:55 20:52 21:22 21:50 22:05 22:52'), at('19:04 19:55 20:18 20:46 21:01 21:48 22:18 22:54'));
    expect(groupsOf('evening', f, 30)).toEqual({ ...none, slower: 1 });
  });
  it('NJ Transit 159 on Saturday evening joins at 30, and not at 15 or 20', () => {
    const f = figure('evening', 60, 'Shared stretch: every 15 min from 7 PM to 11 PM; Shared stretch: 10 trips from 7:23 PM to 10:43 PM', at('19:23 19:26 19:53 20:23 20:26 20:55 21:31 21:38 22:13 22:43'), at('19:00 19:11 19:22 19:44 19:56 20:08 20:20 20:47 21:02 21:17 21:47 22:01 22:14 22:42 22:57'));
    for (const n of [15, 20]) expect(groupsOf('evening', f, n)).toEqual({ ...none, slower: 1 });
    expect(groupsOf('evening', f, 30)).toEqual({ ...none, part: 1 });
  });
  it('Missoula 1, every 15 min each way after waits of 30, joins at 15 and not at 10', () => {
    const f = figure('amPeak', 30, 'to Southgate Mall: every 15 min from 6 AM to 9 AM, with two 30 min gaps; to Downtown: 8 trips from 6:20 AM to 8:50 AM', at('6:15 6:45 7:15 7:30 7:45 8:00 8:15 8:30 8:45'), at('6:20 6:50 7:20 7:50 8:05 8:20 8:35 8:50'));
    expect(groupsOf('amPeak', f, 10)).toEqual({ ...none, slower: 1 });
    expect(groupsOf('amPeak', f, 15)).toEqual({ ...none, part: 1 });
  });
  it('STO 55 on weekday mornings joins nothing: every 13 min one way, 4 buses up to 64 min apart the other', () => {
    const f = figure('amPeak', 59, 'to Centre Rideau: every 13 min from 6 AM to 9 AM, with one 23 min gap; to Pob Allum: 4 trips from 6:15 AM to 8:44 AM', at('6:20 6:26 6:36 6:53 7:07 7:21 7:31 7:43 7:53 8:01 8:16 8:44 8:54'), at('6:15 7:11 7:40 8:44'));
    for (const n of [15, 20, 30]) expect(groupsOf('amPeak', f, n)).toEqual({ ...none, slower: 1 });
  });
  it('near misses all along are no stretch: DART 883W every 12 min for 10, Clemson\'s Gold Route in pairs every 20 for 15, Riverside 10 with waits of 68 and 69 for 60', () => {
    const joins = (period: PeriodKey, minutes: number, ...ways: number[][]) => groupsOf(period, figure(period, 90, 'trips', ...ways), minutes).part;
    expect(joins('amPeak', 10, every(429, 540, [12]), every(424, 540, [12]))).toBe(0);
    expect(joins('amPeak', 15, every(429, 540, [12]), every(424, 540, [12]))).toBe(1);
    expect(joins('pmPeak', 15, every(905, 1030, [1, 19]))).toBe(0);
    expect(joins('amPeak', 60, at('6:28 7:36 8:07'), at('6:32 7:41 8:28'))).toBe(0);
  });
  it('a way with no buses in that part of the day is not counted', () => {
    expect(groupsOf('amPeak', figure('amPeak', 53, '4 trips from 6:12 AM to 7:15 AM', at('6:12 6:23 6:44 7:15'), []), 60)).toEqual({ ...none, part: 1 });
  });
  it('one trip, or two, is no frequency, and trips with no wait of their own still count for their part', () => {
    expect(groupsOf('evening', figure('evening', null, '1 trip at 7:05 PM', at('19:05')), 60)).toEqual({ ...none, some: 1 });
    expect(groupsOf('amPeak', figure('amPeak', null, '3 trips from 7:24 AM to 8:24 AM', at('7:24 7:51 8:21')), 30)).toEqual({ ...none, part: 1 });
  });
  it('a list whose words are its own is read by them, as before', () => {
    const { leaves: _leaves, ...f } = figure('midday', 15, 'every 15 min');
    expect([figureMeets(f, 15), figureMeets(f, 10), partMeets(f, 15)]).toEqual([true, false, null]);
  });
});
