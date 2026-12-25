import { PERIOD_LABELS, periodKeyForHour, SPARKLINE_HOURS, SPARKLINE_START_HOUR, TIME_PERIODS } from './config';

/**
 * The hour-to-period map and the hover bands of the route card's schedule sparkline, shared with every other hour
 * chart (the Live route page) so hovering an hour highlights its period the same way everywhere.
 */
export const HOUR_TO_PERIOD: Record<number, string> = Object.fromEntries(
  SPARKLINE_HOURS.map(h => [h, periodKeyForHour(h)]).filter(([, p]) => p != null),
) as Record<number, string>;

/** CIV-6532: the chart's own hour for a clock hour (0 to 23): 3 AM is the chart's 27, after the service day's 2 AM. */
export const sparklineHourOf = (clockHour: number): number => {
  const h = ((Math.floor(clockHour) % 24) + 24) % 24;
  return SPARKLINE_HOURS.find(x => x % 24 === h) ?? h;
};

/**
 * CIV-2973: one figure per time of day spread over the chart's hours, each hour taking its time of day's figure (Studio
 * Fleet's charts: its files carry one figure per time of day). Hours outside every time of day, or with no figure, are null.
 */
export function periodValuesByHour(byPeriod: Readonly<Record<string, number | null | undefined>>, hours: readonly number[] = SPARKLINE_HOURS): Record<number, number | null> {
  return Object.fromEntries(hours.map(h => [h, byPeriod[HOUR_TO_PERIOD[h]] ?? null]));
}

/** Contiguous hover bands per period, as fractions of the chart width (overnight tail: 2 AM, 3 AM, 4 AM, 5 AM). */
export const PERIOD_BANDS: Record<string, { left: number; width: number }[]> = periodBandsFor(SPARKLINE_HOURS);

/** One band per period from its first to its last hour, for the expanded chart's period labels. */
export const PERIOD_OVERVIEW_BANDS = periodOverviewBandsFor(SPARKLINE_HOURS);

/** One band per period from its first to its last hour on a given hour axis. */
export function periodOverviewBandsFor(hours: readonly number[]) {
  const bandsByPeriod = periodBandsFor(hours);
  return TIME_PERIODS.map(period => {
    const bands = bandsByPeriod[period.key] ?? [];
    const first = bands[0];
    const last = bands[bands.length - 1];
    return first && last
      ? { ...period, left: first.left, width: last.left + last.width - first.left }
      : null;
  }).filter((band): band is (typeof TIME_PERIODS)[number] & { left: number; width: number } => band != null);
}

/**
 * The Live hour charts' axis: 5 AM to 4 AM next day (GTFS hours 5-28) in one unbroken run, trimmed at both ends to the
 * hours that have enough trips. Never an overnight tail after 12a: late-night hours follow on from midnight, and an
 * axis ends at its last well-measured hour. Charts shown side by side pass the same hours so they line up.
 */
export const LIVE_DAY_HOURS: readonly number[] = Array.from({ length: 24 }, (_, i) => i + SPARKLINE_START_HOUR);

export function liveChartHours(enough: (hour24: number) => boolean): number[] {
  const first = LIVE_DAY_HOURS.findIndex(h => enough(h % 24));
  if (first < 0) return [];
  let last = LIVE_DAY_HOURS.length - 1;
  while (last > first && !enough(LIVE_DAY_HOURS[last] % 24)) last--;
  return LIVE_DAY_HOURS.slice(first, last + 1);
}

/**
 * Contiguous hover bands per period for a given hour axis, as fractions of the chart width: the one band rule every
 * hour chart reads, the route card's (SPARKLINE_HOURS) and Live's (liveChartHours) alike (CIV-1118).
 */
export function periodBandsFor(hours: readonly number[]): Record<string, { left: number; width: number }[]> {
  const result: Record<string, { left: number; width: number }[]> = {};
  let i = 0;
  while (i < hours.length) {
    const p = HOUR_TO_PERIOD[hours[i]];
    if (!p) { i++; continue; }
    const start = i;
    while (i < hours.length && HOUR_TO_PERIOD[hours[i]] === p) i++;
    (result[p] ??= []).push({ left: start / hours.length, width: (i - start) / hours.length });
  }
  return result;
}


/** The period names the hour charts' period band shows: the shared period names, overnight left unnamed as before (CIV-1065). */
export const PERIOD_BAND_LABELS: Record<string, string> = (({ overnight: _overnight, ...daytime }) => daytime)(PERIOD_LABELS);

/** What the pointer is on across a row of hour charts: an hour (with its period), or a whole period named on the band. Shared so every chart highlights the same thing. */
export interface HourHover { hour: number | null; period: string | null }
export const hoverOfHour = (hour: number): HourHover => ({ hour, period: HOUR_TO_PERIOD[hour % 24] ?? HOUR_TO_PERIOD[hour] ?? null });
