// CIV-5801 (Ryan, map near Kingston with Day and Time set: "like why do i see nothing here rn omfg"): a frequency filter that
// leaves no route in view says so (N147), naming the filter, its time and day, with a button that shows all routes.
import { describe, expect, it } from 'vitest';
import { formatPeriodRangeLong, TIME_PERIODS } from '../../../../shared/config';
import { filtersEmptyViewNotice, SHOW_ALL_ROUTES } from '../../../../shared/noticeCopy';
import { headwayOrBetter } from '../../../../shared/headwayText';
import { ON_DEMAND_MODE } from '../../../../shared/modes';
import { filtersEmptyView } from '../filtersEmptyView';

const filtersEmptyViewText = (o: Parameters<typeof filtersEmptyView>[0]) => filtersEmptyView(o)?.text ?? null;

const base = { filtersShown: true, modes: new Set<number>(), offAgencyInView: false, compareActive: false, researchView: false, countsReady: true, stats: { matching: 0, matchingAnyFrequency: 5 }, inViewRouteCount: 0, maxHeadway: 15, period: 'evening', day: 'Weekday' as const };
const evening = TIME_PERIODS.find(p => p.key === 'evening')!;

describe('the map says when its filters hide every route in view (CIV-5801)', () => {
  it('a frequency filter with no route in view names the filter, the time and the day', () => {
    expect(filtersEmptyViewText(base)).toBe(filtersEmptyViewNotice(15, formatPeriodRangeLong(evening.startHour, evening.endHour), 'Weekday'));
    const text = filtersEmptyViewText(base)!.replace(/[⁠ ]/g, m => (m === ' ' ? ' ' : ''));
    expect(text).toContain(`No routes here run ${headwayOrBetter(15)}`);
    expect(text).toMatch(/on weekdays\.$/);
  });

  it('all day: no time in the line', () => {
    expect(filtersEmptyViewText({ ...base, period: 'all' })).toBe(filtersEmptyViewNotice(15, null, 'Weekday'));
    expect(filtersEmptyViewText({ ...base, period: 'all' })).not.toContain(' from ');
  });

  it('nothing to say while a route is in view, with no frequency filter, before the counts are ready, in Compare or a research mode', () => {
    expect(filtersEmptyViewText({ ...base, inViewRouteCount: 3 })).toBeNull();
    expect(filtersEmptyViewText({ ...base, maxHeadway: Infinity })).toBeNull();
    expect(filtersEmptyViewText({ ...base, countsReady: false })).toBeNull();
    expect(filtersEmptyViewText({ ...base, stats: null })).toBeNull();
    expect(filtersEmptyViewText({ ...base, compareActive: true })).toBeNull();
    expect(filtersEmptyViewText({ ...base, researchView: true })).toBeNull();
    // Live and Bustang draw their routes whatever the filters say; History with an agency open draws that year's.
    expect(filtersEmptyViewText({ ...base, filtersShown: false })).toBeNull();
  });

  it('without an in-view count (the public map), the routes the filters keep decide', () => {
    expect(filtersEmptyViewText({ ...base, inViewRouteCount: null, stats: { matching: 5 } })).toBeNull();
    expect(filtersEmptyViewText({ ...base, inViewRouteCount: null, stats: { matching: 0, matchingAnyFrequency: 5 } })).not.toBeNull();
  });

  it('the main map shows it with the frequency filter\'s own "Show all routes", and the filter chip uses the same words', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = (...p: string[]) => readFileSync(join(import.meta.dirname, ...p), 'utf8');
    expect(src('..', '..', 'Interval.tsx')).toMatch(/label: SHOW_ALL_ROUTES, onClick: \(\) => \{[^}]*\}[^}]*setMaxHeadway\(Infinity\);/);
    const chips = src('..', '..', '..', 'components', 'Interval', 'FilterChips.tsx');
    expect(chips).toContain('SHOW_ALL_ROUTES');
    expect(chips).not.toContain(`'${SHOW_ALL_ROUTES}'`);
  });
  // CIV-5801 critic: Kingston with the rail mode picked has no route at any frequency; the frequency isn't blamed.
  it('stays quiet where another filter empties the view', () => {
    expect(filtersEmptyViewText({ ...base, stats: { matching: 0, matchingAnyFrequency: 0 } })).toBeNull();
    expect(filtersEmptyViewText({ ...base, stats: { matching: 0 } })).toBeNull();
  });

  it('a mode or agency filter that empties the view is named, and is what the button clears', () => {
    const none = { ...base, maxHeadway: Infinity };
    expect(filtersEmptyView({ ...none, modes: new Set([4]), stats: { matching: 0, matchingAnyMode: 9 } })).toEqual({ text: 'No ferry routes in view.', clears: 'modes' });
    expect(filtersEmptyView({ ...none, modes: new Set([1, 4]), stats: { matching: 0, matchingAnyMode: 9 } })).toEqual({ text: 'No routes in view.', clears: 'modes' });
    expect(filtersEmptyView({ ...none, offAgencyInView: true, stats: { matching: 0 } })).toEqual({ text: 'No routes in view.', clears: 'agencies' });
    // A frequency and a mode filter together: the mode alone empties it.
    expect(filtersEmptyView({ ...base, modes: new Set([4]), stats: { matching: 0, matchingAnyFrequency: 0, matchingAnyMode: 9 } })?.clears).toBe('modes');
  });

  it('a place with no routes at all, and a view that may be drawing on-demand zones, say nothing', () => {
    expect(filtersEmptyView({ ...base, modes: new Set([4]), stats: { matching: 0, matchingAnyFrequency: 0, matchingAnyMode: 0 } })).toBeNull();
    expect(filtersEmptyView({ ...base, modes: new Set([ON_DEMAND_MODE]), stats: { matching: 0, matchingAnyMode: 9 } })).toBeNull();
  });
});
