import { FREQUENCY_LABEL, HIDE_ONE_OFF_SETTING } from './noticeCopy/routeLabels.js';
import { DAY_LABEL, MODE_LABEL, TIME_LABEL } from './noticeCopy/audiencePages.js';
import { AGENCIES_FILTER_LABEL, SELECT_ALL_LABEL, SELECT_NONE_LABEL } from './noticeCopy/learnMore.js';
import { headwayFilterLabel } from './headwayText.js';
import { PERIOD_LABELS, type PeriodKey } from './rules/periods.js';
import { MODE_DEFINITIONS, getGtfsModeName } from './modes.js';
import { actionName } from './analyticsReport.js';

/**
 * CIV-5784 (Ryan, 2026-12-14, on the Actions list's "Filter changed 1,090": "do we keep track of which filters they use ie
 * mode time etc etc"): the map sends filter_changed with filter_name and filter_value (src/apps/intervalView/
 * useIntervalAnalytics.ts); the usage page counts them per filter and value, named with the map's own filter labels.
 */
export const FILTER_CHANGED_EVENT = 'filter_changed';
/** The event's two properties, as Google Analytics names its custom dimensions for them. */
export const FILTER_NAME_DIMENSION = 'customEvent:filter_name';
export const FILTER_VALUE_DIMENSION = 'customEvent:filter_value';
/** Rows asked for: every filter and value pair (about 70 over 28 days, most of them mode combinations). */
export const ANALYTICS_FILTER_ROWS = 250;
/** Values listed under each filter, most used first. */
export const ANALYTICS_FILTER_TOP_VALUES = 5;

/** One filter and value pair and how many times it was picked. */
export interface AnalyticsFilterRow { filter: string; value: string; count: number }
/** A filter with its total and its most used values, in words. */
export interface FilterBreakdown { name: string; count: number; values: Array<{ name: string; value: number }> }

/**
 * Not asked for: the wording of these three (no shared label exists; the map's switches show no On/Off word, the agency
 * picker has no word for "some", and the Live-only switch is gone from the map). Kept for the marketing department's round.
 */
export const FILTER_SWITCH_ON = 'On';
export const FILTER_SWITCH_OFF = 'Off';
export const FILTER_SOME_AGENCIES = 'Some';
export const FILTER_LIVE_ONLY = 'Live routes only';

const switchValue = (v: string) => (v === 'true' ? FILTER_SWITCH_ON : v === 'false' ? FILTER_SWITCH_OFF : v);
const modeName = (id: string) => MODE_DEFINITIONS.find(m => String(m.id) === id)?.label ?? getGtfsModeName(id);

/** Each filter_name the map sends: its label and how its values read. */
const FILTERS: Record<string, { label: string; value: (v: string) => string }> = {
  frequency: { label: FREQUENCY_LABEL, value: v => headwayFilterLabel(v === 'all' ? Infinity : Number(v)) },
  day: { label: DAY_LABEL, value: v => v },
  period: { label: TIME_LABEL, value: v => PERIOD_LABELS[v as PeriodKey] ?? v },
  mode: { label: MODE_LABEL, value: v => (v === 'all' ? SELECT_ALL_LABEL : v.split(',').map(modeName).join(', ')) },
  irregular_routes: { label: HIDE_ONE_OFF_SETTING.label, value: switchValue },
  live_only: { label: FILTER_LIVE_ONLY, value: switchValue },
  agencies: { label: AGENCIES_FILTER_LABEL, value: v => ({ all: SELECT_ALL_LABEL, none: SELECT_NONE_LABEL, custom: FILTER_SOME_AGENCIES })[v] ?? v },
};

/** A filter_name in words; one the page doesn't know reads as words from its key ("new_filter" as "New filter"). */
export function filterLabel(name: string): string {
  return FILTERS[name]?.label ?? actionName(name);
}
export function filterValueLabel(name: string, value: string): string {
  return FILTERS[name]?.value(value) ?? value;
}

/** Filters by how often they were changed, each with its top values (values that read the same added together). */
export function filterBreakdown(rows: readonly AnalyticsFilterRow[], topValues = ANALYTICS_FILTER_TOP_VALUES): FilterBreakdown[] {
  const byFilter = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const values = byFilter.get(r.filter) ?? new Map<string, number>();
    const name = filterValueLabel(r.filter, r.value);
    values.set(name, (values.get(name) ?? 0) + r.count);
    byFilter.set(r.filter, values);
  }
  return [...byFilter].map(([filter, values]) => {
    const sorted = [...values].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    return { name: filterLabel(filter), count: sorted.reduce((s, v) => s + v.value, 0), values: sorted.slice(0, topValues) };
  }).sort((a, b) => b.count - a.count);
}
