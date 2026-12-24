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
/** CIV-6119: the choices named under each filter's bar, most used first; the rest show when the row is opened. */
export const ANALYTICS_FILTER_TOP_CHOICES = 3;
/** CIV-6119: a filter changed fewer times than this has no row; those filters share one last line. */
export const ANALYTICS_FILTER_MIN_CHANGES = 5;

/** One filter and value pair and how many times it was picked. */
export interface AnalyticsFilterRow { filter: string; value: string; count: number }
/** A filter's row: how often it was changed, and its choices in words, most used first, the named ones apart from the rest. */
export interface FilterRow { name: string; count: number; top: AnalyticsFilterChoice[]; rest: AnalyticsFilterChoice[] }
export interface AnalyticsFilterChoice { name: string; value: number }

/**
 * Not asked for: the wording of these four (no shared label exists; the map's switches show no On/Off word, the agency
 * picker has no word for "some", and the Live-only switch is gone from the map). Wording from the in-session marketing panel
 * (2026-12-14, _review/civ-5808/marketing-panel.md): "Turned on"/"Turned off", "Show only Live routes" (to match "Hide occasional
 * routes"); "Some" kept.
 */
export const FILTER_SWITCH_ON = 'Turned on';
export const FILTER_SWITCH_OFF = 'Turned off';
export const FILTER_SOME_AGENCIES = 'Some';
export const FILTER_LIVE_ONLY = 'Show only Live routes';

const switchValue = (v: string) => (v === 'true' ? FILTER_SWITCH_ON : v === 'false' ? FILTER_SWITCH_OFF : v);
const modeName = (id: string) => MODE_DEFINITIONS.find(m => String(m.id) === id)?.label ?? getGtfsModeName(id);

/**
 * Each filter_name the map sends: its label, how its values read, and (CIV-5808, Ryan picked 1: "each filter's default
 * value ("All", "Off") left out since it only shows nobody changed it") the value that puts it back to its default. Day
 * and Time have none: they start on today and the current period.
 */
const FILTERS: Record<string, { label: string; value: (v: string) => string; reset?: string }> = {
  frequency: { label: FREQUENCY_LABEL, value: v => headwayFilterLabel(v === 'all' ? Infinity : Number(v)), reset: 'all' },
  day: { label: DAY_LABEL, value: v => v },
  period: { label: TIME_LABEL, value: v => PERIOD_LABELS[v as PeriodKey] ?? v },
  mode: { label: MODE_LABEL, value: v => (v === 'all' ? SELECT_ALL_LABEL : v.split(',').map(modeName).join(', ')), reset: 'all' },
  irregular_routes: { label: HIDE_ONE_OFF_SETTING.label, value: switchValue, reset: 'false' },
  live_only: { label: FILTER_LIVE_ONLY, value: switchValue, reset: 'false' },
  agencies: { label: AGENCIES_FILTER_LABEL, value: v => ({ all: SELECT_ALL_LABEL, none: SELECT_NONE_LABEL, custom: FILTER_SOME_AGENCIES })[v] ?? v, reset: 'all' },
};

/** A filter_name in words; one the page doesn't know reads as words from its key ("new_filter" as "New filter"). */
export function filterLabel(name: string): string {
  return FILTERS[name]?.label ?? actionName(name);
}
export function filterValueLabel(name: string, value: string): string {
  return FILTERS[name]?.value(value) ?? value;
}

/**
 * CIV-6119: filters by how often they were set to something other than their default, most changed first (values that read
 * the same added together). `few` holds the filters changed too seldom for a row. A filter only ever put back to its
 * default is in neither.
 */
export function filterRows(rows: readonly AnalyticsFilterRow[]): { shown: FilterRow[]; few: FilterRow[] } {
  const byFilter = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (FILTERS[r.filter]?.reset === r.value) continue;
    const values = byFilter.get(r.filter) ?? new Map<string, number>();
    const name = filterValueLabel(r.filter, r.value);
    values.set(name, (values.get(name) ?? 0) + r.count);
    byFilter.set(r.filter, values);
  }
  const all = [...byFilter].map(([filter, counts]): FilterRow => {
    const sorted = [...counts].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    return {
      name: filterLabel(filter), count: sorted.reduce((s, v) => s + v.value, 0),
      top: sorted.slice(0, ANALYTICS_FILTER_TOP_CHOICES), rest: sorted.slice(ANALYTICS_FILTER_TOP_CHOICES),
    };
  }).sort((a, b) => b.count - a.count);
  return { shown: all.filter(f => f.count >= ANALYTICS_FILTER_MIN_CHANGES), few: all.filter(f => f.count < ANALYTICS_FILTER_MIN_CHANGES) };
}
