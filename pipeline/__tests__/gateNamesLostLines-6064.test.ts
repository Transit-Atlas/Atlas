// CIV-6064 (Atlas-Internal#1874): the release gate never lets a line leave the map unmentioned, and a line out for a public-holiday
// week only is held (MiWay 126 and 135, refreshed on Monday December 21).
import { describe, expect, it } from 'vitest';
import { evaluateAgency, lostLines, type ArtifactSummary } from '../releaseDiff.js';
import { holidayGapRoutes } from '../seasonalPause.js';

const TODAY = '20261221';
const summary = (lines: string[], extra: Partial<ArtifactSummary> = {}): ArtifactSummary => ({
  counts: { stops: 1000, stopPoints: 1000, routes: lines.length, lines: lines.length },
  modes: ['Bus'], contentHash: lines.join(), routeSignatures: lines.map(l => `${l}|0,0|1,1`),
  lineRouteIds: Object.fromEntries(lines.map(l => [l, [`r${l}`]])),
  weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
  ...extra,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
const lineLost = (live: ArtifactSummary, next: ArtifactSummary) =>
  evaluateAgency({ slug: 'miway', live, next, allowMissingLive: false }, [], TODAY).filter(f => f.flag === 'line-lost');

describe('every line that leaves the map is listed (CIV-6064)', () => {
  it('a paused line under the 20% drop is named in yellow with the date it returns', () => {
    const flags = lineLost(summary(many(60)), summary(many(60).filter(l => l !== '2'), { resumingRoutes: { r2: '20270104' } }));
    expect(flags.map(f => f.level)).toEqual(['yellow']);
    expect(flags[0].message).toContain('2 has no trips in the week read; runs again later in this feed, first on 20270104');
  });
  it('a seasonal pause big enough to trip the drop still passes, and still names each line', () => {
    const live = summary(many(4)), next = summary(['1'], { resumingRoutes: { r2: '20270401', r3: '20270401', r4: '20270401' } });
    const flags = evaluateAgency({ slug: 'telluride', live, next, allowMissingLive: false }, [], TODAY);
    expect(flags.some(f => f.level === 'red')).toBe(false);
    expect(flags.find(f => f.flag === 'line-lost')?.message).toContain('3 lines live has are missing from the new output but pass');
  });
  it('more lines than the report details are all named', () => {
    const gone = many(40).slice(10);
    const [flag] = lineLost(summary(many(40)), summary(many(10), { resumingRoutes: Object.fromEntries(gone.map(l => [`r${l}`, '20270401'])) }));
    for (const line of gone) expect(flag.message).toMatch(new RegExp(`(^|[ (])${line}([ ,)]|$)`));
  });
  it('a line out for the holiday week only is held', () => {
    const next = summary(many(60).filter(l => l !== '2'), { resumingRoutes: { r2: '20270104' }, anchorWeekRoutes: ['r2'] });
    expect(lineLost(summary(many(60)), next).map(f => f.level)).toEqual(['red']);
    expect(lostLines(summary(many(60)), next)[0].pass).toBeUndefined();
  });
});

describe('holidayGapRoutes: compares with an ordinary week, not the holiday week (CIV-6064)', () => {
  const cal = (service_id: string, start_date: string, end_date: string) =>
    ({ service_id, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date, end_date });
  const calendar = [
    cal('all', '20261101', '20270430'), cal('fall', '20261101', '20261218'), cal('winter', '20270104', '20270430'),
    cal('term-fall', '20261101', '20261211'), cal('term-spring', '20270118', '20270430'), cal('summer', '20270601', '20270831'),
  ];
  const trips = [['main', 'all'], ['126', 'fall'], ['126', 'winter'], ['18', 'fall'], ['campus', 'term-fall'], ['campus', 'term-spring'], ['shuttle', 'summer']]
    .map(([route_id, service_id]) => ({ route_id, service_id }));
  const holidays = new Set(['20261225', '20270101']);
  const week = (runDate: string, from: number) => ({ calendar, calendarDates: [], trips, runDate, isHoliday: (d: string) => holidays.has(d), weekDates: Array.from({ length: 7 }, (_, i) => String(from + i)) });

  it('finds the route out only for the holidays; a term break, a season and a real end are not it', () => {
    expect(holidayGapRoutes(week('20261221', 20261221))).toEqual(['126']);
  });
  it('a week with no holiday is left to the anchor-week check', () => {
    expect(holidayGapRoutes(week('20261214', 20261221))).toEqual([]);
  });
  it('a feed that starts in the holidays is judged on the week after alone', () => {
    const c = calendar.filter(x => x.start_date >= '20270101').concat(cal('all', '20261221', '20270430'));
    expect(holidayGapRoutes({ ...week('20261221', 20261221), calendar: c })).toEqual(['126']);
  });
});
