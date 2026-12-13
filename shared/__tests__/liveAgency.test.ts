import { describe, expect, it } from 'vitest';
import { agencySummary, combineWeeks, liveRouteNumber, runTimeOver } from '../liveAgency';
import type { LiveV3, WeekMetrics } from '../liveDashboard';

const week = (over: Partial<WeekMetrics>): WeekMetrics => ({
  days: 7, dates: ['2026-10-08', '2026-10-09'], healthyDates: ['2026-10-08', '2026-10-09'],
  late: null, tripTime: null, extraWait: null, bunching: null, delivered: null, ...over,
});

describe('combineWeeks', () => {
  it('weights by departures, trips and gaps, never averaging route figures', () => {
    const busy = week({ late: { share: 0.1, n: 900 }, bunching: { share: 0.2, gaps: 300 }, delivered: { share: 0.99, seen: 990, notSeen: 10, unknown: 0 } });
    const quiet = week({ late: { share: 0.5, n: 100 }, bunching: { share: 0.6, gaps: 100 }, delivered: { share: 0.5, seen: 5, notSeen: 5, unknown: 1 } });
    const w = combineWeeks([busy, quiet]);
    expect(w.late!.share).toBeCloseTo(0.14); // (90 + 50) / 1000, not (0.1 + 0.5) / 2
    expect(w.late!.n).toBe(1000);
    expect(w.bunching!.share).toBeCloseTo(0.3); // (60 + 60) / 400
    expect(w.delivered!.share).toBeCloseTo(995 / 1010);
    expect(w.delivered!.unknown).toBe(1);
  });
  it('averages trip minutes over trips and reads running time as a share over the timetable', () => {
    const w = combineWeeks([
      week({ tripTime: { n: 300, scheduledMin: 40, typicalMin: 44, overMin: 4 } }),
      week({ tripTime: { n: 100, scheduledMin: 20, typicalMin: 20, overMin: 0 } }),
    ]);
    expect(w.tripTime!.scheduledMin).toBeCloseTo(35);
    expect(w.tripTime!.typicalMin).toBeCloseTo(38);
    expect(runTimeOver(w.tripTime)).toBeCloseTo(3 / 35);
  });
  it('counts a day for the network only when every route recorded it well', () => {
    const a = week({ healthyDates: ['2026-10-08', '2026-10-09'] });
    const b = week({ healthyDates: ['2026-10-09'] });
    expect(combineWeeks([a, b]).healthyDates).toEqual(['2026-10-09']);
  });
  it('leaves a figure out when no route measured it', () => {
    expect(combineWeeks([week({}), week({})]).late).toBeNull();
  });
});


describe('agencySummary on the good-days basis', () => {
  const c = (n: number, late: number) => ({ n, early: 0, onTime: n - late, late, earlyShare: 0, onTimeShare: 1 - late / n, lateShare: late / n, notLateShare: 1 - late / n });
  const day = (healthy: boolean, n: number, late: number, hour: number, tripMin: number) => ({ healthy, late: { share: late / n, n }, tripTime: { n: 10, scheduledMin: 30, typicalMin: tripMin, overMin: 0 }, extraWait: null, bunching: null, delivered: null, lateByHour: [{ hour, n, lateShare: late / n }] });
  const v3 = {
    directionLabels: {}, stops: [], buildup: [], bunching: [],
    weekly: { minHealthyDays: 1, health: [], comparable: true, thisWeek: week({ dates: ['2026-10-08', '2026-10-09', '2026-10-10'], healthyDates: ['2026-10-08', '2026-10-09'] }), lastWeek: week({}) },
    daily: { '2026-10-08': day(true, 100, 10, 8, 30), '2026-10-09': day(true, 100, 30, 8, 32), '2026-10-10': day(false, 100, 90, 8, 40) },
    bands: { all: { adherence: { timepoints: { all: { overall: c(300, 130), byHour: [{ hour: 8, ...c(300, 130) }], byDate: [], byDirection: {} } } } } },
  } as unknown as LiveV3;
  it('draws a route\'s late-by-hour from its good days only, and gives the network a spread for every measure', () => {
    const s = agencySummary({ agency: 'ttc', totalRoutes: 1, routes: [{ route: '1', label: '1', v3 }] });
    expect(s.routes[0].lateByHour).toEqual([{ hour: 8, value: 0.2, n: 200 }]);
    expect(s.daily.tripTime).toEqual([30, 32]);
  });
  // CIV-910 Q2 (Ryan): the footer names only days every route left out; a day one route counted is not named.
  it('lists only the days every route left out', () => {
    const other = { ...v3, weekly: { ...v3.weekly!, thisWeek: week({ dates: ['2026-10-08', '2026-10-09', '2026-10-10'], healthyDates: ['2026-10-08', '2026-10-10'] }) } } as unknown as LiveV3;
    const both = agencySummary({ agency: 'ttc', totalRoutes: 2, routes: [{ route: '1', label: '1', v3 }, { route: '2', label: '2', v3: other }] });
    expect(both.weekly?.leftOutEverywhere?.thisWeek).toEqual([]);
    const same = agencySummary({ agency: 'ttc', totalRoutes: 2, routes: [{ route: '1', label: '1', v3 }, { route: '2', label: '2', v3 }] });
    expect(same.weekly?.leftOutEverywhere?.thisWeek).toEqual(['2026-10-10']);
  });
  // CIV-1896: Hamilton's analysis files are keyed by the feed's route_id (5687); the rows show its number (01).
  it('keeps a route\'s own number where its key is another id, and shows the key otherwise', () => {
    const s = agencySummary({ agency: 'hamilton', totalRoutes: 2, routes: [{ route: '5687', shortName: '01', label: '01 King', v3 }, { route: '12', shortName: '12', label: '12', v3 }] });
    const by = (k: string) => s.routes.find(r => r.route === k)!;
    expect([by('5687').shortName, by('12').shortName]).toEqual(['01', undefined]);
    expect([liveRouteNumber(by('5687')), liveRouteNumber(by('12'))]).toEqual(['01', '12']);
  });
  // CIV-2000: each route's swap rate is in the summary, and a held route is listed with its name and swap rate, never counted.
  it('writes each route\'s swap rate and lists held routes with theirs', () => {
    const s = agencySummary({ agency: 'ttc', totalRoutes: 2, routes: [{ route: '1', label: '1', v3: { ...v3, swaps: { rate: 0.04, reassigned: 4, dropped: 0 } } as LiveV3 }], held: [{ route: '512', mode: 0, longName: 'St Clair', swapRate: 0.15 }] });
    expect(s.routes[0].swapRate).toBe(0.04);
    expect(s.held).toEqual([{ route: '512', mode: 0, longName: 'St Clair', swapRate: 0.15 }]);
    expect(s.covered).toEqual(['1']);
  });
});
