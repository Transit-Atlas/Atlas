import { snapshotsNewestFirst, usableSnapshots } from '../../../shared/snapshotOrder';
import { historyDayPeriodValue, historyDayTrunk } from '../../../shared/historyYearMap';
import type { DayType } from '../../../shared/dayTypes';
import type { TimePeriod } from '../../hooks/useIntervalStats';
import { headwayExactAmount, runTimeAmount } from '../../utils/headwayText';
import { frequencyWithLowText } from '../../../shared/frequencyDisplay';
import { FREQUENCY_LABEL, HISTORY_FREQUENCY_CHANGE_NOTE, HISTORY_NO_TRIPS_LABEL, historyWeekendFrequencyChangeNote, LIMITED_SERVICE_LABEL, noTripsInPeriodText } from '../../../shared/noticeCopy';
import { TRIP_TIME_LABEL } from '../../../shared/liveWording';
import { effectiveMode } from '../../../shared/modes';
import { frequencyChange } from '../../../shared/frequencyChange';
import { withScheduleChanges } from '../../../shared/historyScheduleChanges';
import { readSameWay } from '../../../shared/historyV2Reader';
import type { AgencyHistory, RouteHistoryEntry, RouteSnapshot } from './types';

/** A snapshot's minutes on the day in the chosen period, or null when it has no value there (never guessed). */
export function periodMinutes(snapshot: RouteSnapshot, period: TimePeriod, day: DayType = 'Weekday'): number | null {
  const value = historyDayPeriodValue(snapshot, day, period);
  return value.kind === 'value' ? value.min : null;
}

/**
 * The badge a row shows in place of a figure, or null when it has one (or nothing to say): the no-trips words
 * where the build recorded no trip in the period (CIV-471 weekday, CIV-1425 weekend), else the shared "limited"
 * where the year's reading on that day is limited (CIV-5952). `routeMode` is the route's mode for the weekday
 * no-trips words ("No midday buses"); null leaves that badge blank, as before.
 */
export function historyRowBadgeLabel(snapshot: RouteSnapshot, period: TimePeriod, day: DayType, routeMode: number | null): string | null {
  const kind = historyDayPeriodValue(snapshot, day, period).kind;
  if (kind === 'none') return day === 'Weekday' ? noTripsInPeriodText(period, routeMode) : HISTORY_NO_TRIPS_LABEL;
  return kind === 'limited' ? LIMITED_SERVICE_LABEL : null;
}

/**
 * The minutes History prints for a snapshot: its exact value everywhere (#1085), in the rows, the chart's
 * labels, the summary and the line's colour, so they never disagree. The map cards print exact minutes too
 * since #1239.
 */
export const shownMinutes = (minutes: number): number => minutes;

/** The route card's chart shows only with this many snapshots valued in the period (CIV-471, Ryan's call); with fewer, the rows alone. */
export const MIN_CHART_VALUES = 3;

/** The route's mode for "No midday buses" (CIV-471): its effective mode, none when it has no current route type. */
export function historyRouteMode(route: RouteHistoryEntry, agencySlug: string): number | null {
  if (route.currentRouteType == null || route.currentRouteType === '') return null;
  return effectiveMode({ routeType: route.currentRouteType, routeShortName: route.routeShortName, routeLongName: route.routeName, agencySlug });
}

/**
 * A row's words (CIV-555): "every 15–52 min" where a slow branch sets the period's value and the shared stretch runs
 * more often, by the one range rule (frequencyWithLowText, CIV-3751); else "every 52 min".
 * The number that colours and filters stays the period's value. A Saturday or Sunday row reads that day's own
 * shared-stretch values (CIV-1431); a day without them is the plain "every 52 min".
 */
export function snapshotHeadwayLabel(snapshot: RouteSnapshot, period: TimePeriod, minutes: number, day: DayType = 'Weekday'): string {
  const trunk = day === 'Saturday' || day === 'Sunday'
    ? historyDayTrunk(snapshot, day, period)
    : period === 'all' ? snapshot.trunkHeadwayMin : snapshot.trunkHeadwayByPeriod?.[period] ?? undefined;
  return frequencyWithLowText(shownMinutes(minutes), trunk);
}

/**
 * A change box's headline (CIV-1127, Ryan's wording 2026-11-12: "Frequency: 15 → 20 min", "Trip time: 73 → 76 min"):
 * label, colon, first value, arrow, second value, with the unit once at the end. Both boxes' headlines come
 * from here. The amounts are the shared formatters' ("15 min", "7.5 min"); should the two ever not share
 * the unit, each keeps its own.
 */
export function changeHeadline(label: typeof FREQUENCY_LABEL | typeof TRIP_TIME_LABEL, firstAmount: string, lastAmount: string): string {
  const unit = ' min';
  const first = firstAmount.endsWith(unit) && lastAmount.endsWith(unit) ? firstAmount.slice(0, -unit.length) : firstAmount;
  return `${label}: ${first} → ${lastAmount}`;
}

/**
 * CIV-6036: the oldest and newest snapshots with a value in the period on the day, the two ends every History change compares
 * (the change box, the chart line's colour, the agency list's order), or null when there aren't two. `comparable` is false
 * when they were read in different ways: then no change is shown, never a guess. `throughYear` ends the ends at that year
 * (the agency list's order at the chosen scrubber year); absent means the whole history, as the route card compares.
 */
export function historyEnds(entry: RouteHistoryEntry, period: TimePeriod, day: DayType = 'Weekday', throughYear?: number): { first: RouteSnapshot; last: RouteSnapshot; firstMin: number; lastMin: number; comparable: boolean } | null {
  // Only snapshots with a value on the day in the period take part (CIV-389, CIV-1425).
  const snaps = sortSnapshotsNewestFirst(withScheduleChanges(entry)).filter(s => periodMinutes(s, period, day) != null && (throughYear == null || s.year <= throughYear));
  if (snaps.length < 2) return null;
  const first = snaps[snaps.length - 1];
  const last = snaps[0];
  return { first, last, firstMin: shownMinutes(periodMinutes(first, period, day)!), lastMin: shownMinutes(periodMinutes(last, period, day)!), comparable: readSameWay(first, last) };
}

/** The minutes a snapshot moved from the one before it, beside its value; null with no value on either side, no change, or two ways of reading (CIV-6036). */
export function historyStep(snapshot: RouteSnapshot, previous: RouteSnapshot | undefined, period: TimePeriod, day: DayType = 'Weekday'): number | null {
  if (!previous || !readSameWay(snapshot, previous)) return null;
  const now = periodMinutes(snapshot, period, day), before = periodMinutes(previous, period, day);
  return now != null && before != null && now !== before ? now - before : null;
}

export function changeSummary(entry: RouteHistoryEntry, period: TimePeriod = 'all', day: DayType = 'Weekday'): { text: string; subtext: string; worse: boolean } | null {
  const ends = historyEnds(entry, period, day);
  if (!ends?.comparable) return null;
  const { first, last, firstMin: fHw, lastMin: lHw } = ends;
  // Only a change across calendar years gets the box; schedules from the same year show just the rows.
  if (first.year === last.year) return null;
  // CIV-1814 item 38 (Ryan "1", option a): the one shared rule; the box shows when the route moves to another grade on the
  // full grade list, moves inside the hidden 5 and 8 grades included, with the real minutes (never a grade).
  const change = frequencyChange(fHw, lHw);
  if (!change) return null;
  const worse = !change.better;
  return {
    text: changeHeadline(FREQUENCY_LABEL, headwayExactAmount(fHw), headwayExactAmount(lHw)),
    subtext: `${first.label} to ${last.label}`,
    worse,
  };
}

/** The frequency box's sentence for the day shown: the weekday one (HISTORY_FREQUENCY_CHANGE_NOTE), or the weekend one (CIV-1425, pending OK). */
export const frequencyChangeNote = (day: DayType): string => (day === 'Weekday' ? HISTORY_FREQUENCY_CHANGE_NOTE : historyWeekendFrequencyChangeNote(day));

export type ChangeTone = 'negative' | 'positive' | 'neutral';

/** Ryan, 2026-11-12 (CIV-1127): a trip time change shows when it is at least about 2% of the earlier trip. */
export const TRIP_TIME_MIN_CHANGE_SHARE = 0.02;

/**
 * Whether a trip time changed enough to show (CIV-1127): at least `TRIP_TIME_MIN_CHANGE_SHARE` of the earlier
 * trip, longer or shorter, and at least 1 minute as displayed. So 20 to 21 min shows, 76 to 77 does not and
 * 76 to 78 does. The minutes are the stored ones: History's trip times are whole minutes, the same as shown.
 */
export function tripTimeChangedEnough(firstMinutes: number, lastMinutes: number): boolean {
  if (!(firstMinutes > 0) || !(lastMinutes > 0)) return false;
  if (Math.abs(Math.round(lastMinutes) - Math.round(firstMinutes)) < 1) return false;
  return Math.abs(lastMinutes - firstMinutes) >= firstMinutes * TRIP_TIME_MIN_CHANGE_SHARE;
}

/** The day the archived trip times describe: one typical weekday trip (HISTORY_TRIP_TIME_NOTE). */
export const TRIP_DURATION_DAY: DayType = 'Weekday';

/** The trip time box's lines, only when the trip time changed enough (`tripTimeChangedEnough`; Ryan 2026-10-29:
 *  "why are we showing trip time if it iddint change"). A longer trip is the worse colour and a shorter one
 *  the better colour, as the frequency box (Ryan 2026-11-12: "why is one red tbut not the other if both got worse"). */
export function tripTimeChange(entry: RouteHistoryEntry, day: DayType = 'Weekday'): { first: string; last: string; dates: string; tone: ChangeTone } | null {
  // A day the trip time wasn't measured on has no box, as a main-map route card piece with no data for the
  // chosen day isn't drawn (CIV-1435).
  if (day !== TRIP_DURATION_DAY) return null;
  const trip = entry.tripDuration;
  if (!trip || !tripTimeChangedEnough(trip.firstMinutes, trip.lastMinutes)) return null;
  const tone: ChangeTone = trip.lastMinutes > trip.firstMinutes ? 'negative' : 'positive';
  return { first: runTimeAmount(trip.firstMinutes), last: runTimeAmount(trip.lastMinutes), dates: `${trip.firstLabel} to ${trip.lastLabel}`, tone };
}

/** The agency with only the snapshots History shows (#1030). */
export function withUsableSnapshots(agency: AgencyHistory): AgencyHistory {
  return { ...agency, routes: agency.routes.map(r => ({ ...r, snapshots: usableSnapshots(r.snapshots), ...(r.scheduleChanges ? { scheduleChanges: usableSnapshots(r.scheduleChanges) } : {}) })) };
}

function sortSnapshotsNewestFirst(snapshots: RouteSnapshot[]): RouteSnapshot[] {
  return snapshotsNewestFirst(snapshots);
}

export function routeHistorySnapshots(entry: RouteHistoryEntry): {
  newestFirst: RouteSnapshot[];
  oldestFirst: RouteSnapshot[];
} {
  // CIV-5227 (Ryan: "thought MCP History and History on web were supposed to be essentially the same thing"): the year's
  // readings plus each schedule change, through the MCP's own reader.
  const newestFirst = sortSnapshotsNewestFirst(withScheduleChanges(entry));
  return { newestFirst, oldestFirst: [...newestFirst].reverse() };
}

/**
 * The snapshots the route card chart draws, oldest first, valued in the period on the day. A schedule-change
 * reading in a year whose main reading has no value in that period is a displaced number (CIV-5952: the year's
 * own reading is limited, so that period's figure was kept only as a dated schedule change): the rows list it
 * under its own date, but the chart line does not draw it as the year's point beside the limited reading.
 */
export function historyChartSnapshots(entry: RouteHistoryEntry, period: TimePeriod, day: DayType = 'Weekday'): RouteSnapshot[] {
  const extras = new Set(entry.scheduleChanges ?? []);
  const mainValuedByYear = new Map<number, boolean>();
  for (const s of entry.snapshots) mainValuedByYear.set(s.year, (mainValuedByYear.get(s.year) ?? false) || periodMinutes(s, period, day) != null);
  return routeHistorySnapshots(entry).oldestFirst.filter(s =>
    periodMinutes(s, period, day) != null && !(extras.has(s) && mainValuedByYear.has(s.year) && !mainValuedByYear.get(s.year)));
}

export function formatXLabel(label: string): string {
  const match = label.match(/^(?:([A-Za-z]+)\s+)?(\d{4})$/);
  if (match) {
    const month = match[1];
    const year = match[2].slice(2);
    return month ? `${month.slice(0, 3)} '${year}` : `'${year}`;
  }
  return label;
}
