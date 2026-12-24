import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardBandData, LiveV3 } from '../../../../../shared/liveDashboard';
import { healthyCounts, healthyLateByHour } from '../../../../../shared/liveDashboard';
import { excludingText, excludingWeeksText, leftOutReason, runTimeDiffText, shareRiseText } from '../../../../../shared/liveWording';
import { PanelSectionsProvider } from '../panelSections';
import LateByHourSection, { isThin, leftOutOf, rowMax, lateByHourModel, routeLateDays, routeLateHours, routeLateOverall } from '../sections/LateByHourSection';

// 2026-10-10 and 2026-10-11 are a Saturday and a Sunday. 2026-10-11 has gaps in the recordings (not a good day).
// The file is one from before CIV-6367 (one weekend block, no Saturday or Sunday block), so the single days are read
// from the all-days per-date counts.
const counts = (n: number, late: number) => ({ n, early: 0, onTime: n - late, late, earlyShare: 0, onTimeShare: (n - late) / n, lateShare: late / n, notLateShare: 1 - late / n });
const days = { '2026-10-09': [100, 10], '2026-10-10': [100, 30], '2026-10-11': [100, 90] } as const;
const block = (kind: 'all' | 'weekday' | 'weekend') => {
  const dates = Object.keys(days).filter(d => kind === 'all' || (kind === 'weekend') === ['2026-10-10', '2026-10-11'].includes(d));
  const n = dates.reduce((a, d) => a + days[d as keyof typeof days][0], 0), late = dates.reduce((a, d) => a + days[d as keyof typeof days][1], 0);
  return { overall: counts(n, late), byHour: [{ hour: 8, ...counts(n, late) }], byDate: dates.map(d => ({ date: d, ...counts(...(days[d as keyof typeof days] as [number, number])) })), byDirection: {} };
};
const daily = Object.fromEntries(Object.entries(days).map(([d, [n, late]]) => [d, { healthy: d !== '2026-10-11', late: null, tripTime: null, extraWait: null, bunching: null, delivered: null, lateByHour: [{ hour: 8, n, lateShare: late / n }] }]));
const v3 = {
  window: { days: 3, dates: Object.keys(days), requestedDays: 3 },
  weekly: { minHealthyDays: 1, health: [], comparable: true, thisWeek: { days: 3, dates: Object.keys(days), healthyDates: ['2026-10-09', '2026-10-10'] }, lastWeek: {} },
  daily,
  bands: { all: { adherence: { timepoints: { all: block('all'), weekday: block('weekday'), weekend: block('weekend') } } } },
} as unknown as LiveV3;

/** A day measured hour by hour, 6 AM to 11 PM: enough hours for the chart to draw (MIN_CHART_HOURS). */
const DAY = Array.from({ length: 18 }, (_, i) => ({ hour: 6 + i, value: 0.05, n: 200 }));

describe('one good-days basis for late figures', () => {
  it('counts only good days by kind of day, so every surface gets the same figure', () => {
    expect(healthyCounts(block('all').byDate, ['2026-10-09', '2026-10-10'], 'all')).toMatchObject({ n: 200, late: 40, lateShare: 0.2, days: 2 });
    expect(healthyCounts(block('all').byDate, ['2026-10-09', '2026-10-10'], 'Saturday')).toMatchObject({ n: 100, lateShare: 0.3, days: 1 });
    expect(healthyCounts(block('all').byDate, ['2026-10-09', '2026-10-10'], 'Sunday')).toBeNull();
    expect(healthyCounts(block('all').byDate, ['2026-10-09'], 'Saturday')).toBeNull();
  });
  it('rebuilds the hours from the per-day figures, leaving the bad day out', () => {
    expect(healthyLateByHour(v3, 'all')).toEqual([{ hour: 8, n: 200, lateShare: 0.2 }]);
    expect(healthyLateByHour(v3, 'Saturday')).toEqual([{ hour: 8, n: 100, lateShare: 0.3 }]);
    expect(healthyLateByHour(v3, 'Sunday')).toEqual([]);
    expect(healthyLateByHour({ ...v3, daily: undefined } as LiveV3, 'all')).toBeNull();
  });
  it('gives Full analysis, Explore and the tool the same share, hours and overall figure', () => {
    const data = v3.bands.all as unknown as DashboardBandData;
    const m = lateByHourModel(v3, data, null);
    expect(m.countsFor('all')).toMatchObject({ n: 200, lateShare: 0.2 });
    expect(m.sparkHours('all', 'all')).toEqual([{ hour: 8, value: 0.2, n: 200 }]);
    expect(routeLateOverall(v3)).toBe(0.2);
    expect(routeLateHours(v3)).toEqual([{ hour: 8, value: 0.2, n: 200 }]);
  });
  it('keeps the all-days counts for one direction (stored only as totals) and for a file without per-day figures', () => {
    const data = { adherence: { timepoints: { all: { ...block('all'), byDirection: { '0': counts(50, 5) } } } } } as unknown as DashboardBandData;
    expect(lateByHourModel(v3, data, 0).countsFor('all')).toMatchObject({ n: 50, lateShare: 0.1 });
    expect(lateByHourModel({ ...v3, daily: undefined } as LiveV3, v3.bands.all as unknown as DashboardBandData, null).sparkHours('all', 'all')).toEqual([{ hour: 8, value: 130 / 300, n: 300 }]);
  });
});

describe('a figure on fewer than 3 good days is dimmed', () => {
  beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
  it('counts good days', () => {
    expect([isThin(0), isThin(1), isThin(2), isThin(3), isThin(undefined)]).toEqual([false, true, true, false, false]);
    expect(routeLateDays(v3)).toBe(2);
  });
  it('dims the Full analysis day tiles that rest on 1 or 2 days, with the tile hover text', () => {
    render(<LateByHourSection chart="bars" v3={v3} data={v3.bands.all as unknown as DashboardBandData} band="all" dir={null} />);
    const tile = (label: string) => screen.getAllByText(label).map(e => e.closest('[class*="opacity-60"]')).find(Boolean);
    expect(tile('All days')?.getAttribute('title')).toBe('Few measurements. Treat with care.'); // 2 good days
    expect(tile('Saturday')?.getAttribute('title')).toBe('Few measurements. Treat with care.'); // 1 good day
    expect(tile('Weekday')?.getAttribute('title')).toBe('Few measurements. Treat with care.'); // 2026-10-09 only
    expect(screen.queryByText('Weekends')).toBeNull();
  });
  it('hides the planner chart on fewer than 3 days and shows it on 3 (Ryan, 2026-11-27: "1")', () => {
    const { container, rerender } = render(<LateByHourSection chart="mini" hours={DAY} band="all" overall={0.2} days={2} />);
    expect(within(container).queryByRole('region', { name: 'Late departures by hour' })).toBeNull();
    rerender(<LateByHourSection chart="mini" hours={DAY} band="all" overall={0.2} days={3} />);
    expect(within(container).getByRole('region', { name: 'Late departures by hour' }).className).not.toMatch(/opacity-60/);
  });
});

describe('visible days, peak label and run time wording', () => {
  beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
  it('names the days left out, and says nothing when every day counts', () => {
    const hours = DAY;
    const { container, rerender } = render(<LateByHourSection chart="mini" hours={hours} band="all" overall={0.07} days={4} leftOut={['2026-10-11']} />);
    // CIV-5473: the wording says "the recordings", not "our".
    expect(screen.getByText('Excluding Oct 11').getAttribute('title')).toBe('Oct 11 left out because of gaps in the recordings that day');
    rerender(<LateByHourSection chart="mini" hours={hours} band="all" overall={0.07} days={7} leftOut={[]} />);
    expect(container.textContent).not.toMatch(/Excluding|of 7|counted/);
  });
  it("draws the route card's own chart (HeadwaySparkline), the picked time of day lit, with no chart of its own (CIV-3159)", () => {
    const { container } = render(<LateByHourSection chart="mini" hours={[...DAY.filter(h => h.hour !== 20), { hour: 20, value: 0.2, n: 5 }]} band="evening" overall={0.07} days={6} />);
    expect(container.querySelectorAll('[data-peak]')).toHaveLength(0);
    expect(container.querySelector('[data-testid="sparkline-hover-band"]')).not.toBeNull();
  });
  it("puts the time of day at the right end of the title's line in Studio's panel, named once (CIV-3159)", () => {
    const { container } = render(<PanelSectionsProvider><LateByHourSection chart="mini" hours={DAY} band="evening" overall={0.05} days={6} period="Evening" leftOut={['2026-10-11']} /></PanelSectionsProvider>);
    expect(within(container).getByTestId('section-header-end').textContent).toBe('Evening');
    // The chart names only a hovered period, so the picked one isn't said twice.
    expect(container.querySelector('[data-testid="hovered-period-name"]')).toBeNull();
    expect(within(container).getByTestId('section-notes').textContent).toBe('Excluding Oct 11');
  });
  it('draws the hours after midnight at the end of the chart, as the route card does (CIV-3159)', () => {
    const { container } = render(<LateByHourSection chart="mini" hours={[...DAY, { hour: 1, value: 0.2, n: 200 }]} band="all" overall={0.1} days={6} />);
    const titles = [...container.querySelectorAll('[title]')].map(e => e.getAttribute('title') ?? '');
    expect(titles.filter(t => /late/i.test(t))).toHaveLength(DAY.length + 1);
  });
  it('writes a share before and after with the arrow, and nothing without both shares (CIV-1814 item 41)', () => {
    expect(shareRiseText({ value: 0.31, fromShare: 0.1, toShare: 0.41 })).toBe('10% → 41%');
    expect(shareRiseText({ value: 0.31 })).toBe('');
  });
  it('writes run time against the timetable in minutes', () => {
    expect(runTimeDiffText(-2)).toBe('2 min faster than the schedule');
    expect(runTimeDiffText(7, false)).toBe('7 min slower');
    expect(runTimeDiffText(0, false)).toBe('same as the schedule');
  });
});

describe('thin figures say why, and one scale serves the row', () => {
  beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
  it('writes the hover text as a visible line on dimmed cards', () => {
    render(<LateByHourSection chart="bars" v3={v3} data={v3.bands.all as unknown as DashboardBandData} band="all" dir={null} />);
    // Every card of this fixture rests on 1 or 2 good days: a tile line and a chart line each.
    expect(screen.getAllByText('Few measurements. Treat with care.').length).toBeGreaterThanOrEqual(6);
  });
  it('sets one scale from the bars with enough departures, and marks a thin bar that runs past it', () => {
    expect(rowMax([{ hour: 1, value: 0.12, n: 50 }, { hour: 2, value: 0.7, n: 5 }])).toBe(0.2); // the 5-departure hour does not count
    expect(rowMax([{ hour: 1, value: 0.33, n: 50 }])).toBe(0.4);
    expect(rowMax([{ hour: 2, value: 0.7, n: 5 }])).toBe(0.1);
    const hi = { ...v3, daily: { ...v3.daily, '2026-10-10': { ...(v3.daily as Record<string, object>)['2026-10-10'], lateByHour: [{ hour: 8, n: 5, lateShare: 0.33 }] } } } as unknown as LiveV3;
    const { container } = render(<LateByHourSection chart="spark" v3={hi} data={hi.bands.all as unknown as DashboardBandData} band="all" dir={null} title="Late" />);
    const ticks = [...container.querySelectorAll('[data-tick]')].map(t => t.textContent);
    expect(ticks.some(t => t === '40%')).toBe(false); // the thin 33% hour did not set the axis
    expect(container.querySelectorAll('[data-capped]').length).toBeGreaterThan(0); // and is marked at the top of its chart
  });
});

describe('the days left out', () => {
  it('names them in the short date style, the month once', () => {
    expect(excludingText(['2026-10-11'])).toBe('Excluding Oct 11');
    expect(excludingText(['2026-10-14', '2026-10-13'])).toBe('Excluding Oct 13, 14');
    expect(excludingText(['2026-10-30', '2026-11-01'])).toBe('Excluding Oct 30, Nov 1');
    expect(excludingText(['2026-10-11', '2026-10-11'])).toBe('Excluding Oct 11');
  });
  it('is nothing when nothing is left out', () => {
    expect(excludingText([])).toBeNull();
  });
  it('gives each kind of day its own left-out days', () => {
    const dates = ['2026-10-10', '2026-10-11', '2026-10-12', '2026-10-13'];
    const v3 = { window: { dates }, weekly: { thisWeek: { dates, healthyDates: ['2026-10-10', '2026-10-12'] } } } as unknown as LiveV3;
    expect(leftOutOf(v3, 'all')).toBe('Excluding Oct 11, 13');
    expect(leftOutOf(v3, 'Saturday')).toBeNull(); // Oct 10 is a Saturday and counts
    expect(leftOutOf(v3, 'Sunday')).toBe('Excluding Oct 11');
    expect(leftOutOf(v3, 'Weekday')).toBe('Excluding Oct 13');
    expect(leftOutOf({ ...v3, weekly: { thisWeek: { dates, healthyDates: dates } } } as unknown as LiveV3, 'all')).toBeNull();
  });
});

describe('naming the days, with the reason', () => {
  it('writes the hover reason with the days, singular or plural', () => {
    // CIV-5473: "the recordings"; two days join with "and".
    expect(leftOutReason(['2026-10-11'])).toBe('Oct 11 left out because of gaps in the recordings that day');
    expect(leftOutReason(['2026-10-13', '2026-10-14'])).toBe('Oct 13 and 14 left out because of gaps in the recordings those days');
    expect(leftOutReason([])).toBeNull();
  });
  it('names the days left out where this week and last week are compared, this week first (Ryan, CIV-910)', () => {
    expect(excludingWeeksText(['2026-10-11'], ['2026-10-04'])).toBe('Excluding Oct 11 and Oct 4');
    expect(excludingWeeksText(['2026-10-12', '2026-10-11'], ['2026-10-04'])).toBe('Excluding Oct 11, Oct 12 and Oct 4');
    expect(excludingWeeksText([], ['2026-10-04'])).toBe('Excluding Oct 4');
    expect(excludingWeeksText(['2026-10-11'], [])).toBe('Excluding Oct 11');
    expect(excludingWeeksText([], [])).toBeNull();
  });
});
