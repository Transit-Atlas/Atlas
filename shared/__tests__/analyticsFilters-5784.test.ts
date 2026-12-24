import { describe, expect, it } from 'vitest';
import { ANALYTICS_FILTER_MIN_CHANGES, ANALYTICS_FILTER_TOP_CHOICES, filterLabel, filterRows, filterValueLabel, FILTER_SOME_AGENCIES, FILTER_SWITCH_ON } from '../analyticsFilters';
import { ANALYTICS_COPY } from '../analyticsReport';
import { DAY_LABEL, MODE_LABEL, TIME_LABEL } from '../noticeCopy/audiencePages';
import { AGENCIES_FILTER_LABEL, SELECT_ALL_LABEL } from '../noticeCopy/learnMore';
import { FREQUENCY_LABEL, HIDE_ONE_OFF_SETTING } from '../noticeCopy/routeLabels';
import { PERIOD_LABELS } from '../rules/periods';
import { headwayFilterLabel } from '../headwayText';
import { MODE_DEFINITIONS, ON_DEMAND_MODE, VIRTUAL_LRT_MODE } from '../modes';

// CIV-5784: the usage page's filter breakdown names each filter and value with the map's own labels, never a raw key.
const modeLabel = (id: number) => MODE_DEFINITIONS.find(m => m.id === id)!.label;

describe('filter breakdown (CIV-5784)', () => {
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

  it('lists filters most changed first, every count kept, defaults left out, and the seldom changed apart (CIV-6119)', () => {
    const { shown, few } = filterRows([
      { filter: 'period', value: 'midday', count: 62 }, { filter: 'period', value: 'amPeak', count: 48 },
      { filter: 'agencies', value: 'all', count: 512 }, { filter: 'agencies', value: 'custom', count: 68 },
      { filter: 'mode', value: 'all', count: 21 }, { filter: 'irregular_routes', value: 'false', count: 5 },
      { filter: 'frequency', value: '10', count: ANALYTICS_FILTER_MIN_CHANGES - 1 },
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ filter: 'day', value: `d${n}`, count: n })),
    ]);
    // Mode and Hide occasional routes were only put back to All / Off, so they drop out; Agencies counts only Some.
    expect(shown.map(f => [f.name, f.count])).toEqual([[TIME_LABEL, 110], [AGENCIES_FILTER_LABEL, 68], [DAY_LABEL, 45]]);
    expect(shown[0].top).toEqual([{ name: PERIOD_LABELS.midday, value: 62 }, { name: PERIOD_LABELS.amPeak, value: 48 }]);
    expect(shown[2].top.map(c => c.value)).toEqual([9, 8, 7]);
    expect(shown[2].top).toHaveLength(ANALYTICS_FILTER_TOP_CHOICES);
    expect(shown[2].rest.map(c => c.value)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(ANALYTICS_COPY.fewChanges(ANALYTICS_FILTER_MIN_CHANGES, few)).toBe(`Changed fewer than five times: ${FREQUENCY_LABEL} (4)`);
    expect([1, 6].map(ANALYTICS_COPY.moreChoices)).toEqual(['1 more choice', '6 more choices']);
  });
});
