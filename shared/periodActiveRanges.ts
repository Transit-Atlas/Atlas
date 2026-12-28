import type { ShapeProperties } from './cardTypes';
import { headwayAboutMinutes } from './headwayText';
import { directionStretch } from './measuringStop';
import { headwayInHour, type WithHours } from './routeReadingFields';
import { TIME_PERIODS } from './rules/periods';

type HourFields = Pick<ShapeProperties, 'maxGapByHour' | 'departuresByHour'> & WithHours;

/**
 * #1236: overnight (2-6 AM, hours 26-29) also holds the next morning's trips at clock hours 2-5, as the pipeline counts
 * them (forCrossMidnightWindow): TTC 100's 5:34 AM first trip runs in the period, so the card never says "no scheduled
 * trips from 2-6 AM" for it. Rule 5 (D8) still keeps such first trips from counting as service through the period.
 */
const OVERNIGHT_START_HOUR = TIME_PERIODS.find(p => p.key === 'overnight')!.startHour;
const morningHour = (hour: number): number | null => (hour >= OVERNIGHT_START_HOUR ? hour - 24 : null);
const departuresAt = (d: Partial<HourFields>, hour: number): number => {
  const morning = morningHour(hour);
  return (d.departuresByHour?.[hour] ?? 0) + (morning != null ? d.departuresByHour?.[morning] ?? 0 : 0);
};
const headwayAt = (d: Partial<HourFields>, hour: number) => {
  const morning = morningHour(hour);
  return headwayInHour(d, hour) ?? (morning != null ? headwayInHour(d, morning) : undefined);
};
const gapAt = (d: Partial<HourFields>, hour: number) => {
  const morning = morningHour(hour);
  return d.maxGapByHour?.[hour] ?? (morning != null ? d.maxGapByHour?.[morning] : undefined);
};

function hourRuns(hourActive: (hour: number) => boolean, scanStart: number, endHour: number): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let runStart: number | null = null;
  for (let hour = scanStart; hour <= endHour; hour++) {
    const active = hour < endHour && hourActive(hour);
    if (active && runStart === null) runStart = hour;
    if ((!active || hour === endHour) && runStart !== null) {
      ranges.push([runStart, hour]);
      runStart = null;
    }
  }
  return ranges;
}

/**
 * The hour runs, [start, end), in which any of the given directions has service, scanned from `scanStart` up to the
 * period's end. Where the hours with a headway name some run, the published departure counts (CIV-1010) name the
 * runs instead: every hour with a departure, the day's last one included (OC Transpo 162 evening: "6-11 PM", not
 * "6-10 PM"). Where no hour has a headway the answer stays empty, so the counts never add a notice or name hours
 * that the card did not name before; data built before the counts keeps the headway hours.
 */
export function activeHourRanges(
  directions: Partial<HourFields>[],
  scanStart: number,
  endHour: number,
): Array<[number, number]> {
  const byHeadway = hourRuns(hour => directions.some(direction => headwayAt(direction, hour) != null), scanStart, endHour);
  if (byHeadway.length === 0 || !directions.some(direction => direction.departuresByHour)) return byHeadway;
  return hourRuns(hour => directions.some(direction => departuresAt(direction, hour) > 0), scanStart, endHour);
}

/**
 * Whether a direction has service in the hour (#1137). `headwayByHour` needs three departures in a 60-90 minute
 * window, so an hourly route has none there; `maxGapByHour` is set for every hour with a departure except the day's
 * last one; the published departure counts (CIV-1010) cover that last hour. Any of the three counts, so the counts
 * only ever drop a part-period notice, never add one.
 */
export function hourHasService(direction: Partial<HourFields>, hour: number): boolean {
  return departuresAt(direction, hour) > 0 || headwayAt(direction, hour) != null || gapAt(direction, hour) != null;
}

/**
 * The hours inside the period with trips, for "This route runs only from …" (#1186): the same window the period's trips
 * are counted in. The headway hours name them where they can; a period with only a few trips has no headway hour, so its
 * departure hours name them instead of the whole period.
 */
export function periodTripRanges(directions: Partial<HourFields>[], startHour: number, endHour: number): Array<[number, number]> {
  const ranges = activeHourRanges(directions, startHour, endHour);
  return ranges.length > 0 ? ranges : hourRuns(hour => directions.some(direction => hourHasService(direction, hour)), startHour, endHour);
}

/** A part of the selected period outside the route's one run of service (N13): whether trips run there at all. */
export interface OutsidePart {
  at: 'start' | 'end';
  /** [start, end) hours of the part, inside the period. */
  hours: [number, number];
  /** 'none': no trips; 'less': trips, less often; 'unknown': the data can't tell the two apart. */
  service: 'none' | 'less' | 'unknown';
}

/**
 * The selected period split around the route's run of service, for the part-period notice (N13, Ryan: "every 12 min
 * from 7-9 AM, with no service from 6-7 AM"). Null when the route has more than one run in the period (the notice then
 * keeps its general wording) or none. A part has trips when any direction has service in one of its hours
 * (hourHasService). Without the departure counts (CIV-1010) a part at the end can't be told apart: the day's last
 * departure has no maxGapByHour, so a lone late trip would read as no service; that part is 'unknown'. A part at the
 * start always has later service after it, so its trips carry a maxGapByHour and the answer holds.
 */
export function partPeriodOutside(
  directions: Partial<HourFields>[],
  startHour: number,
  endHour: number,
): { active: [number, number]; parts: OutsidePart[] } | null {
  const runs = activeHourRanges(directions, Math.max(0, startHour - 1), endHour)
    .map(([a, b]) => [Math.max(a, startHour), Math.min(b, endHour)] as [number, number])
    .filter(([a, b]) => b > a);
  if (runs.length !== 1) return null;
  const [active] = runs;
  const counted = directions.some(direction => direction.departuresByHour);
  // #1236: overnight reads the counts alone: an hour's headway there can be the next morning's trips seen through its
  // 90-minute window (TTC 99: a 4 AM headway from 5 AM trips), which would read as "less often from 2-5 AM".
  const service = (from: number, to: number, at: OutsidePart['at']): OutsidePart['service'] => {
    for (let hour = from; hour < to; hour++) if (directions.some(direction => (counted && morningHour(hour) != null ? departuresAt(direction, hour) > 0 : hourHasService(direction, hour)))) return 'less';
    return counted || at === 'start' ? 'none' : 'unknown';
  };
  const parts: OutsidePart[] = [];
  if (active[0] > startHour) parts.push({ at: 'start', hours: [startHour, active[0]], service: service(startHour, active[0], 'start') });
  if (active[1] < endHour) parts.push({ at: 'end', hours: [active[1], endHour], service: service(active[1], endHour, 'end') });
  return { active, parts };
}

/**
 * Whether a selected route outside the filter gets the part-period notice for this
 * period (#995). It needs trips inside the period (#1186) and a headway near it (that
 * scan starts an hour early) and, under a frequency filter, a service
 * window that stops short of the period: some hour of it with no departure. Without a
 * frequency filter, or when the route's filter value meets it, the earlier behaviour stands.
 */
export function partPeriodNoticeApplies(
  directions: Partial<HourFields>[],
  startHour: number,
  endHour: number,
  maxHeadway: number,
  /** The route's filter value for the period; the swap applies only when it misses the frequency filter. */
  filterValue: number | null | undefined,
): boolean {
  // #1186: trips inside the period, not only in the hour before it. The scan an hour early stays as well, so the
  // departure counts never add a notice.
  if (periodTripRanges(directions, startHour, endHour).length === 0) return false;
  if (activeHourRanges(directions, Math.max(0, startHour - 1), endHour).length === 0) return false;
  // No frequency filter, or the route meets it (hidden by span, limited, mode or agency filters
  // instead): the frequency notice would be false, so the earlier behaviour stands.
  if (maxHeadway === Infinity || (filterValue != null && filterValue <= maxHeadway)) return true;
  // A departure in every hour is service throughout (#1137), even when an hourly route has no
  // hourly headway. With the departure counts (CIV-1010) the hours the notice names come from the
  // same counts; on older data they still come from headways (the last hour has no maxGapByHour).
  for (let hour = startHour; hour < endHour; hour++) {
    if (!directions.some(direction => hourHasService(direction, hour))) return true;
  }
  return false;
}

/**
 * The frequency the part-period notice names, or null to name none (#1123). The route's filter
 * value is measured across the whole period, including the wait before the first or after the
 * last trip, so it can read slower than every row on the card (RFTA HC AM Peak: "every 60 min"
 * above rows of every 20). When the number the notice would print is slower than every row's,
 * the notice names no frequency; when a row runs that slowly or slower, the number stays. With no row
 * showing a number there is nothing to confirm it against, and on a peak-only route it is the wait
 * between its rush-hour trips (TTC 10 weekday Midday: "every 330 min" over rows of "no regular
 * service", #1043), so the notice names none.
 */
export function partPeriodNoticeHeadway(
  filterValue: number | null | undefined,
  rowHeadways: ReadonlyArray<number | null | undefined>,
): number | null {
  if (filterValue == null) return null;
  const rows = rowHeadways.filter((h): h is number => typeof h === 'number' && Number.isFinite(h) && h > 0);
  const shown = headwayAboutMinutes(filterValue);
  if (rows.length === 0) return null;
  return rows.every(h => shown > headwayAboutMinutes(h)) ? null : filterValue;
}

/**
 * #1343: each direction's hours at the stop the period decision reads (its main stretch's reference stop, published as
 * stretchMeta.main.departuresByHour), for naming when a route runs in part of a period ("runs only from 7–9 PM"). The
 * row's own counts are at the end of the line, so a long route's last bus mid-route at 8:45 PM read as running until
 * 11 PM there (Bustang South). Null when any direction lacks them (data from before #1343): the caller keeps the row's.
 */
export function refStopHourDirections(directions: readonly ShapeProperties[]): Partial<HourFields>[] | null {
  if (directions.length === 0) return null;
  const out: Partial<HourFields>[] = [];
  for (const direction of directions) {
    const hours = directionStretch(direction)?.departuresByHour;
    if (!hours) return null;
    out.push({ departuresByHour: hours });
  }
  return out;
}

/** The buses counted in the hours from `startHour` up to `endHour` (hours past midnight are 24 and up). */
const busesBetween = (byHour: Record<string, number>, startHour: number, endHour: number): number =>
  Object.entries(byHour).reduce((sum, [hour, n]) => sum + (periodTripRanges([{ departuresByHour: { [hour]: n } }], startHour, endHour).length > 0 ? n : 0), 0);

/**
 * CIV-7057 (Strategy): the hours a note names are read from the buses. An hour outside them is added where a direction counts a bus in it
 * and has trips setting off then or later, so a bus only still under way (CIV-6892: "only from" means setting off) adds none
 * (RTC 106 Sunday evening read "only from 7–8 PM" with buses setting off after midnight). Data without first and last starts adds none.
 */
export function withSetOffHours(ranges: Array<[number, number]>, directions: readonly ShapeProperties[], startHour: number, endHour: number): Array<[number, number]> {
  if (ranges.length === 0) return ranges;
  const named = (hour: number) => ranges.some(([from, to]) => hour >= from && hour < to);
  // The row's own hours are the same buses read at another stop, so they add an hour only where they count more of them than the card's
  // stop does (exo 383 weekday midday: its 12:42 PM bus is still under way at 1 PM).
  const readings = new Map(directions.map(d => {
    const at = (byHour: Record<string, number> | null | undefined) => (byHour ? busesBetween(byHour, startHour, endHour) : 0);
    return [d, at(d.ownDeparturesByHour) > at(d.departuresByHour) ? [d.departuresByHour, d.ownDeparturesByHour] : [d.departuresByHour]] as const;
  }));
  // The published trip starts say it outright, where the file has them (NYC SIM2 weekday midday: buses at 9 AM, 2 PM and 2:30 PM read "only from 9–10 AM").
  const clockHours = (hour: number) => [hour, ...(hour >= 24 ? [hour - 24] : [])];
  const startsIn = (d: ShapeProperties, hour: number) => (d.tripStarts?.patterns ?? []).reduce((sum, p) => sum + clockHours(hour).reduce((n, h) => n + (p.n?.[h] ?? 0), 0), 0);
  const startsAt = (d: ShapeProperties, hour: number) => startsIn(d, hour) > 0 || clockHours(hour).some(h => d.tripStarts?.hours?.includes(h));
  // Buses counted partway in an hour are only still under way where as many set off the hour before (NJ Transit 871 weekday midday: off at 10:30, counted after 11).
  const setsOff = (hour: number) => directions.some(d => startsAt(d, hour)) || directions.some(d => d.tripStarts?.patterns != null && d.tripStartLast != null && d.tripStartLast >= hour * 60
    && (d.tripStartFirst == null || d.tripStartFirst < (hour + 1) * 60)
    && readings.get(d)!.some(byHour => byHour != null && busesBetween(byHour, hour, hour + 1) > startsIn(d, hour - 1)));
  const added = new Set<number>();
  for (let hour = startHour; hour < endHour; hour++) if (!named(hour) && setsOff(hour)) added.add(hour);
  return added.size === 0 ? ranges : hourRuns(hour => named(hour) || added.has(hour), startHour, endHour);
}
