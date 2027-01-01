import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pairedStudioFile, type StudioBeforeAfterFile, type StudioRouteChange } from '../../../../shared/studioBeforeAfter';
import { STUDIO_REDESIGN_TEXT } from '../../../../shared/studioWording';
import { changeGroups, impactGroups } from '../fleetModel';

/**
 * CIV-3175 (Ryan, 2026-11-28, said twice): "group them into how they were impacted - improved, reduced, etc - then in the
 * actual route row, say what periods are impacted - ie midday, PM peak, etc". Schedules groups over the whole day, one list
 * per impact, never one list per time of day.
 */
const day = (headway: Record<string, number | null>) => ({ headway }) as unknown as NonNullable<StudioRouteChange['before']>;
const change = (route: string, before: Record<string, number | null> | null, after: Record<string, number | null> | null) =>
  ({ route, name: null, before: before && day(before), after: after && day(after) }) as unknown as StudioRouteChange;
const file = (changes: StudioRouteChange[]) => ({ changes, unchanged: [] }) as unknown as StudioBeforeAfterFile;

describe('impactGroups: grouped by impact across the day (CIV-3175)', () => {
  const g = impactGroups(file([
    change('985', { amPeak: null, midday: null, pmPeak: 30 }, { amPeak: null, midday: 30, pmPeak: 10 }),
    change('7', { amPeak: 10, midday: 10 }, { amPeak: 30, midday: 10 }),
    change('mixed', { midday: 30, evening: 10 }, { midday: 10, evening: 30 }),
    change('new', null, { midday: 20, pmPeak: 20 }),
    change('gone', { amPeak: 15 }, null),
  ]));

  it('each route once in its group, with every impacted time of day in the day\'s order', () => {
    expect(g.improved).toEqual([
      { change: expect.objectContaining({ route: '985' }), periods: ['midday', 'pmPeak'] },
      { change: expect.objectContaining({ route: 'mixed' }), periods: ['midday'] },
    ]);
    expect(g.reduced.map(r => [r.change.route, r.periods])).toEqual([['7', ['amPeak']], ['mixed', ['evening']]]);
    expect(g.added.map(r => [r.change.route, r.periods])).toEqual([['new', ['midday', 'pmPeak']]]);
    expect(g.removed.map(r => [r.change.route, r.periods])).toEqual([['gone', ['amPeak']]]);
  });

  it('a removed route that ran only part of its periods still names them, from its old schedule (TTC 508)', () => {
    const part = { headway: {}, edge: { amPeak: { from: 471, every: 10 }, pmPeak: { until: 1027, every: 10 } } } as unknown as NonNullable<StudioRouteChange['before']>;
    const r = impactGroups(file([{ route: '508', name: null, before: part, after: null } as unknown as StudioRouteChange]));
    expect(r.removed.map(x => x.periods)).toEqual([['amPeak', 'pmPeak']]);
  });


  it('the group names are Ryan\'s A1 pick', () => {
    const S = STUDIO_REDESIGN_TEXT.summary;
    expect([S.improved(7), S.reduced(4), S.added(1), S.removed(3)]).toEqual(['7 improved', '4 reduced', '1 added', '3 removed']);
  });
});

describe('no per-period lists on Schedules (guard, CIV-3175)', () => {
  const src = readFileSync('src/apps/studio/Fleet.tsx', 'utf8');
  const summary = src.slice(src.indexOf('function SummaryChanges'), src.indexOf('\n}\n', src.indexOf('function SummaryChanges')));

  it('the summary groups with impactGroups and takes no time of day', () => {
    expect(summary).toMatch(/impactGroups\(file\)/);
    expect(summary).not.toMatch(/\bperiod\b/);
    expect(summary).not.toMatch(/periodChange|PERIOD_LABELS\[period\]/);
  });

  it('the old per-period grouping is gone', () => {
    expect(src).not.toMatch(/function summaryGroups|function periodRow/);
    expect(src).not.toMatch(/more often|less often/);
  });
});

describe('part-week routes on the page (CIV-6866)', () => {
  const side = (trips: number, days: object = {}) => ({ headway: { midday: 30 }, trips, first: 600, last: 900, runMinutes: [40], ...days });
  const friday = { countedOn: 'Friday', runsOn: ['Friday'] }, line = [[[0, 0], [1, 1]]];
  const page = pairedStudioFile({
    slug: 'yrt', before: { file: 'a', date: '20261007' }, after: { file: 'b', date: '20261111' }, day: 'Weekday', leftOut: [], unchanged: ['1', '7'],
    changes: [
      { route: '360', name: null, before: side(30, friday), after: null, size: 'frequency' },
      { route: '361', name: null, before: null, after: side(30, friday), size: 'frequency' },
      { route: '9', name: null, before: side(40), after: null, size: 'frequency' },
    ],
    otherWeekdays: [{ route: '7', name: null, before: side(30, friday), after: side(10, { countedOn: 'Monday', runsOn: ['Monday'] }) }],
    lines: { before: { 1: line, 7: line, 9: line, 360: line }, after: { 1: line, 7: line, 361: line } },
  } as unknown as StudioBeforeAfterFile);
  it('one in a single week is neither removed nor added, in the groups, the list or the map', () => {
    const groups = impactGroups(page);
    expect([groups.removed.map(r => r.change.route), groups.added]).toEqual([['9'], []]);
    expect(changeGroups(page).flatMap(g => g.routes.map(r => r.route))).toEqual(['9']);
    expect([Object.keys(page.lines!.before), Object.keys(page.lines!.after)]).toEqual([['1', '7', '9'], ['1', '7']]);
  });
  it('one with no weekday in common is not counted as unchanged', () => expect(page.unchanged).toEqual(['1']));
});
