import { DAY_TYPES, type DayType } from './dayTypes';
import { hourRange } from './timeText';
import { FREQUENT_MINUTES } from './rules/frequency';
import { RESEARCH_FREQUENT_SERVICE_DAYTIME_END_MIN, RESEARCH_FREQUENT_SERVICE_EXTENDED_END_MIN, RESEARCH_FREQUENT_SERVICE_START_MIN } from './rules/periods';

/** The frequent-service mode's name: its map export title, research card and share image (CIV-1613). */
export const FREQUENT_SERVICE_TITLE = 'Frequent service';

export type FrequentServiceWindow = 'daytime' | 'extended';
/** The frequent-service mode's grades: every 15 or 30 minutes or better. */
export const FREQUENT_GRADES = [15, 30] as const;
export type FrequentServiceFrequency = (typeof FREQUENT_GRADES)[number];
/** The grade the frequent-service mode opens at, and the one a link leaves out (15). */
export const DEFAULT_FREQUENT_GRADE: FrequentServiceFrequency = FREQUENT_MINUTES;

/** Each window's hours (GTFS hours) and its label in the app's one time format (CIV-1095): "7 AM–7 PM". */
export const FREQUENT_WINDOW_HOURS: Record<FrequentServiceWindow, { start: number; end: number }> = {
  daytime: { start: RESEARCH_FREQUENT_SERVICE_START_MIN / 60, end: RESEARCH_FREQUENT_SERVICE_DAYTIME_END_MIN / 60 },
  extended: { start: RESEARCH_FREQUENT_SERVICE_START_MIN / 60, end: RESEARCH_FREQUENT_SERVICE_EXTENDED_END_MIN / 60 },
};
export const FREQUENT_WINDOW_LABELS: Record<FrequentServiceWindow, string> = {
  daytime: hourRange(FREQUENT_WINDOW_HOURS.daytime.start, FREQUENT_WINDOW_HOURS.daytime.end),
  extended: hourRange(FREQUENT_WINDOW_HOURS.extended.start, FREQUENT_WINDOW_HOURS.extended.end),
};
export type FrequentServiceBand = '15' | '30';

export const FREQUENT_SERVICE_DAY_ORDER = DAY_TYPES;

export function parseFrequentServiceDays(raw: string | null): DayType[] {
  const days = (raw ?? '').split(',').filter((d): d is DayType => (DAY_TYPES as readonly string[]).includes(d));
  return FREQUENT_SERVICE_DAY_ORDER.filter(day => days.includes(day));
}

export function frequentServiceQueryKey(frequency: FrequentServiceFrequency, window: FrequentServiceWindow): 'daytime15' | 'daytime30' | 'extended15' | 'extended30' {
  return `${window}${frequency}` as 'daytime15' | 'daytime30' | 'extended15' | 'extended30';
}

/** Classify a route for the research map's 30-minute view without changing the filter threshold. */
export function frequentServiceBand(
  properties: Record<string, any>,
  window: FrequentServiceWindow,
  frequency: FrequentServiceFrequency,
): FrequentServiceBand {
  if (frequency === FREQUENT_MINUTES) return '15';
  return properties.researchFrequentService?.[frequentServiceQueryKey(FREQUENT_MINUTES, window)] ? '15' : '30';
}

export function frequentServiceFeatureKey(properties: Record<string, unknown>): string {
  return [properties.agencySlug, properties.routeId, properties.routeBranch ?? '', properties.directionId, properties.headsign ?? ''].join('::');
}
