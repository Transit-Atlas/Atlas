import { describe, expect, it } from 'vitest';
import { ANALYTICS_FILTER_TOP_VALUES, filterBreakdown, filterLabel, filterValueLabel, FILTER_OTHER_VALUES, FILTER_SOME_AGENCIES, FILTER_SWITCH_ON } from '../analyticsFilters';
import { BRANCH_STACK_COLORS } from '../rules/colours';
import { DAY_LABEL, MODE_LABEL, TIME_LABEL } from '../noticeCopy/audiencePages';
import { AGENCIES_FILTER_LABEL, SELECT_ALL_LABEL } from '../noticeCopy/learnMore';
import { FREQUENCY_LABEL, HIDE_ONE_OFF_SETTING } from '../noticeCopy/routeLabels';
import { PERIOD_LABELS } from '../rules/periods';
import { headwayFilterLabel } from '../headwayText';
import { MODE_DEFINITIONS, ON_DEMAND_MODE, VIRTUAL_LRT_MODE } from '../modes';

// CIV-5784: the usage page's filter breakdown names each filter and value with the map's own labels, never a raw key.
const modeLabel = (id: number) => MODE_DEFINITIONS.find(m => m.id === id)!.label;

describe('filter breakdown (CIV-5784)', () => {
  it('fits the named values and Other in the stacked palette (CIV-5808)', () => {
    expect(ANALYTICS_FILTER_TOP_VALUES + 1).toBeLessThanOrEqual(BRANCH_STACK_COLORS.length);
  });

  it('names each filter the map sends with its shared label', () => {
    expect(['frequency', 'day', 'period', 'mode', 'agencies', 'irregular_routes'].map(filterLabel))
      .toEqual([FREQUENCY_LABEL, DAY_LABEL, TIME_LABEL, MODE_LABEL, AGENCIES_FILTER_LABEL, HIDE_ONE_OFF_SETTING.label]);
    expect(filterLabel('new_filter')).toBe('New filter');
  });

  it('reads values as the map shows them', () => {
    expect(filterValueLabel('period', 'amPeak')).toBe(PERIOD_LABELS.amPeak);
    expect(filterValueLabel('frequency', '10')).toBe(headwayFilterLabel(10));
    expect(filterValueLabel('frequency', 'all')).toBe(headwayFilterLabel(Infinity));
    expect(filterValueLabel('mode', 'all')).toBe(SELECT_ALL_LABEL);
    expect(filterValueLabel('mode', `${ON_DEMAND_MODE},${VIRTUAL_LRT_MODE}`)).toBe(`${modeLabel(ON_DEMAND_MODE)}, ${modeLabel(VIRTUAL_LRT_MODE)}`);
    expect(filterValueLabel('agencies', 'custom')).toBe(FILTER_SOME_AGENCIES);
    expect(filterValueLabel('irregular_routes', 'true')).toBe(FILTER_SWITCH_ON);
    expect(filterValueLabel('day', 'Saturday')).toBe('Saturday');
  });

  it('totals each filter, most used first, with its top values (CIV-5808: defaults left out, the rest as Other)', () => {
    const rows = [
      { filter: 'period', value: 'midday', count: 62 }, { filter: 'period', value: 'amPeak', count: 48 },
      { filter: 'agencies', value: 'all', count: 512 }, { filter: 'agencies', value: 'custom', count: 68 },
      { filter: 'mode', value: 'all', count: 21 }, { filter: 'irregular_routes', value: 'false', count: 5 },
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ filter: 'day', value: `d${n}`, count: n })),
    ];
    const out = filterBreakdown(rows);
    // Mode and Hide occasional routes were only put back to All / Off, so they drop out; Agencies counts only Some.
    expect(out.map(f => [f.name, f.count])).toEqual([[TIME_LABEL, 110], [AGENCIES_FILTER_LABEL, 68], [DAY_LABEL, 45]]);
    expect(out[0].values).toEqual([{ name: PERIOD_LABELS.midday, value: 62 }, { name: PERIOD_LABELS.amPeak, value: 48 }]);
    expect(out[2].values).toHaveLength(ANALYTICS_FILTER_TOP_VALUES + 1);
    expect(out[2].values.at(-1)).toEqual({ name: FILTER_OTHER_VALUES, value: 1 + 2, other: true });
  });
});
