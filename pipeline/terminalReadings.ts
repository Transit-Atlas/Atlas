/**
 * Terminal readings: the terminal-stop departure pools, night-service endpoint checks and per-route stop/day helpers
 * that process-core.ts reads (CIV-4120, moved out of it unchanged).
 */
import type { GtfsData } from '../types/gtfs.js';
import { BURST_MAX_SPAN_MINUTES } from './scheduleShapeRules.js';
import { determineTierWithEdgeGapAllowance } from '../shared/tierDeterminer.js';
import { DEFAULT_CRITERIA } from './defaults.js';
import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';
import { routeGroupKey } from '../shared/routeGroupKey.js';
import { PERIOD_MINUTES as PERIODS } from '../shared/config.js';
import { tallyDepartures } from '../shared/combinedService.js';
import { WEEKDAYS, type DayName, type DayType } from '../types/gtfs.js';
import { t2m } from './transit-utils.js';
import { departureBoundsInHour, type DepartureSpan, HEADLINE_MIN_DEPARTURES, HEADLINE_WINDOWS, headlineWindowValue, MIN_ALL_DAY_TERMINAL_DEPARTURES, nightServiceDepartureTimes, sustainedMedianHeadwayInWindow } from './headway-utils.js';
import { type NightHandover, type NextMorning } from './tripSets.js';
import { nightServicePasses } from './stretchNight.js';
import { NIGHT_GRADES, type NightServiceFrequency } from '../shared/nightService.js';
import { WEEKDAY_CALENDAR_FIELDS } from '../shared/rules/days.js';

/**
 * Use all departures for the feature's destination at its terminal stop.
 * Different shapes can add or omit an intermediate stop while still providing
 * the same terminal service; using only one shape creates false gaps there.
 */
export function selectTerminalDepartureTimes(
  shapeTimes: number[] | undefined,
  headsignTimes: number[] | undefined,
): number[] | undefined {
  return headsignTimes ?? shapeTimes;
}

/**
 * Headline and tier read from a branch-scoped terminal sample (the headsign's departures at the
 * terminal) for a feature drawn on a thin shape that won feature dedupe. Null unless the sample
 * has daytime service of its own (midday or PM peak), so a night route's early-morning trips never
 * become its headline (ttc 329 and 334 Sunday). The headline is the sustained 6-22h median; the
 * tier runs phase 2's own tier rule on the sample's day window. Phase 2 graded only the thin
 * shape's trips (capmetro 2: four trips per shape, an 80-minute hole, "infrequent" under a
 * 16-minute headline).
 */
/** The Step 1 headline window (midday, then PM peak, then a sustained 6-22h value) read as the
 * typical wait on the headsign's pooled departures at the terminal, or null (#772). */
export function pooledTerminalHeadway(times: readonly number[] | undefined): number | null {
  if (!times || times.length === 0) return null;
  const sorted = [...times].sort((a, b) => a - b);
  return headlineWindowValue(sorted, { typical: true });
}

export function scopedTerminalHeadline(
  times: readonly number[] | undefined,
  day: DayType,
  routeType: string,
): { headway: number; tier: string | null } | null {
  // Unique times: phase 1 drops duplicate departures, and a zero-minute gap would loosen the
  // every-gap allowance (wsf 73 Bainbridge: 161 trips, 23 distinct times).
  const sorted = [...new Set(times ?? [])].sort((a, b) => a - b);
  const hasDaytime = headlineWindowValue(sorted, { allDay: false }) != null;
  if (!hasDaytime) return null;
  // The sample must be all-day service, not a burst of its own (cta 82 Homan & Congress: three
  // PM short turns minutes apart would read 8): at least four departures over 6-22h, spread
  // over more than phase 2's burst span.
  const daytime = sorted.filter(t => t >= HEADLINE_WINDOWS.allDay.start && t <= HEADLINE_WINDOWS.allDay.end);
  if (new Set(daytime).size < MIN_ALL_DAY_TERMINAL_DEPARTURES
    || daytime[daytime.length - 1] - daytime[0] <= BURST_MAX_SPAN_MINUTES) return null;
  const headway = sustainedMedianHeadwayInWindow(sorted, HEADLINE_WINDOWS.allDay.start, HEADLINE_WINDOWS.allDay.end, HEADLINE_MIN_DEPARTURES, undefined, true);
  if (headway == null) return null;
  const dayConfig = DEFAULT_CRITERIA.dayTypes[day];
  if (!dayConfig) return { headway, tier: null };
  const { start, end } = dayConfig.timeWindow;
  const windowed = sorted.filter(t => t >= start && t <= end);
  if (windowed.length < MIN_SCHEDULE_DEPARTURES) return { headway, tier: null };
  const gaps = windowed.slice(1).map((t, i) => t - windowed[i]);
  const determined = determineTierWithEdgeGapAllowance(
    gaps,
    windowed.length,
    windowed[windowed.length - 1] - windowed[0],
    dayConfig.tiers,
    DEFAULT_CRITERIA.graceMinutes,
    DEFAULT_CRITERIA.maxGraceViolations,
    DEFAULT_CRITERIA.gracePercent,
    DEFAULT_CRITERIA.violationPercent,
    {
      rawDepartureTimes: sorted,
      analysisTimes: windowed,
      day: (day === 'Weekday' ? 'Wednesday' : day) as DayName,
      routeType,
    },
    DEFAULT_CRITERIA.violationPercentByTier,
  );
  return { headway, tier: determined === 'span' ? 'infrequent' : determined };
}

/**
 * CIV-1331 review: rows without stretch data are graded one by one (hasNightServiceAtShapeEndpoints); a route runs
 * through the night only when every direction does (the settled rule: never one direction alone). A row keeps a
 * night grade only when every direction of its route that day has a row passing it. Runs before any surface reads the
 * row flags (the map overlay, the Night Service index and list, nightRoutesInView); stretch rows are graded again
 * later from the route's own every-direction verdict.
 */
export function combineRowNightDirections(rows: ReadonlyArray<{ routeDay: string; dirId: number | string; props: Record<string, unknown> }>): void {
  type Grade = `${NightServiceFrequency}`;
  const grades = NIGHT_GRADES.map(String) as Grade[];
  const byRouteDay = new Map<string, Map<number | string, Record<Grade, boolean>>>();
  for (const { routeDay, dirId, props } of rows) {
    let dirs = byRouteDay.get(routeDay);
    if (!dirs) { dirs = new Map(); byRouteDay.set(routeDay, dirs); }
    const prev = dirs.get(dirId) ?? (Object.fromEntries(grades.map(g => [g, false])) as Record<Grade, boolean>);
    dirs.set(dirId, Object.fromEntries(grades.map(g => [g, prev[g] || props[`nightService${g}`] === true])) as Record<Grade, boolean>);
  }
  for (const { routeDay, props } of rows) {
    const dirs = [...byRouteDay.get(routeDay)!.values()];
    for (const g of grades) if (props[`nightService${g}`] === true && !dirs.every(d => d[g])) props[`nightService${g}`] = false;
    props.nightService = props.nightService60;
  }
}

/**
 * Evaluate route-level Night Service from either end of a shape, for rows without stretch data. CIV-1331: it reads
 * the stretches' own decider (tripSets nightServicePasses), so both paths apply the same rules: 2-5 AM, gaps at most
 * the grade (30, 60, or 90 for the Night Service page only), an hour's edge for day service, and the night-only start exemption.
 */
export function hasNightServiceAtShapeEndpoints(
  endpointStopIds: readonly (string | undefined)[],
  routeDepartures: ReadonlyMap<string, number[]>,
  overnightOnlyDepartures: ReadonlyMap<string, number[]> = new Map(),
  maxGapMinutes: number = 60,
  /** CIV-1332: the handover check at a stop (tripSets NightHandover); without it a night-only route's end wait counts. */
  handoverAt?: (stopId: string) => NightHandover | undefined,
  /** CIV-1384: the mornings after the day's evening at the stop (tripSets nightServicePasses nextDays). */
  nextAt?: (stopId: string) => ReadonlyArray<NextMorning>,
): boolean {
  return [...new Set(endpointStopIds.filter((id): id is string => id != null))].some(stopId => {
    const departures = routeDepartures.get(stopId);
    if (!departures) return false;
    return nightServicePasses(departures, nightServiceDepartureTimes(departures, overnightOnlyDepartures.get(stopId) ?? []), maxGapMinutes, handoverAt?.(stopId), nextAt?.(stopId)) === true;
  });
}

/**
 * Stop order for a route with no usable shape: the stop_sequence order of the candidate trip that
 * serves the most known stops. Rows are sorted by numeric stop_sequence (file order is not
 * meaningful), unknown stops are dropped, and a stop revisited by a loop is kept at its first visit.
 */
export function representativeStopSequence(
  candidateTrips: ReadonlyArray<{ trip_id: string }>,
  stopTimesByTripId: ReadonlyMap<string, ReadonlyArray<{ stop_id: string; stop_sequence: string | number }> | undefined>,
  hasStop: (stopId: string) => boolean,
): string[] {
  let best: string[] = [];
  for (const trip of candidateTrips) {
    const tripStops = stopTimesByTripId.get(trip.trip_id) ?? [];
    if (tripStops.length <= best.length) continue;
    const sequence: string[] = [];
    const seen = new Set<string>();
    for (const stopTime of [...tripStops].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence))) {
      if (!hasStop(stopTime.stop_id) || seen.has(stopTime.stop_id)) continue;
      seen.add(stopTime.stop_id);
      sequence.push(stopTime.stop_id);
    }
    if (sequence.length > best.length) best = sequence;
  }
  return best;
}

/**
 * Grouping key for a GTFS route (shared routeGroupKey): its short name, or `id:<route_id>` when
 * the short name is missing, empty or whitespace-only (#717). Keys only -- displayed names keep
 * the raw short name, so a feed with no short names (clemson-cat, coast-rta) never shows ids.
 */
export function routeGroupName(route: { route_short_name?: string | null } | undefined, routeId: string): string {
  return routeGroupKey(route?.route_short_name, routeId);
}

/**
 * Number of weekdays (Mon-Fri) on which each route_id::direction has scheduled service, counted
 * across ALL of its trips, shapes and patterns (#710). A weekday counts when the direction has
 * at least two departures that day (phase 1 drops a day with fewer), from services active that
 * weekday at the reference date, or from a service whose calendar.txt row omits the weekday but
 * which calendar_dates.txt adds on that weekday at least three times within 6 weeks of the
 * reference date (and inside its calendar.txt range) (Seattle Streetcar 128666: calendar Tue+Wed, added every Mon/Thu/Fri), or
 * from a calendar.txt service whose regular weekly pattern includes the weekday (see below).
 * getActiveServiceIds does not read those additions for calendar.txt services, so without this
 * a route that runs every weekday looked like a Tue+Wed route.
 */
export function weekdayServiceDaysByRouteDir(
  gtfs: Pick<GtfsData, 'trips' | 'frequencies' | 'calendar' | 'calendarDates' | 'synthesizedDirectionRouteIds'>,
  referenceDate: string,
  activeServiceIdsByDay: ReadonlyMap<DayName, ReadonlySet<string>>,
  // Additions count only within 6 weeks of the reference date and, for a calendar.txt service,
  // inside its own date range: an addition from another season, or a few special-event dates,
  // must not make a part-week route look like full-week service (it would then show the days
  // it does run as "Weekday").
  additionRule: { windowDays: number; withinCalendarRange: boolean } = { windowDays: 42, withinCalendarRange: true },
  // route_id::dir::DayName days whose only service is the previous night's after-midnight tail
  // (previousNightTailDays, #718). They are another night's service, not that weekday's: a
  // Mon+Tue night route with 00:00-form tails must not count Wednesday as a service day.
  previousNightTails: ReadonlySet<string> = new Set(),
): Map<string, number> {
  const ymd = (date: string) => new Date(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)));
  const reference = ymd(referenceDate).getTime();
  const DAY = 86400000;
  /** CIV-3680: how far each side of the reference date calendar_dates removals are counted. */
  const CALENDAR_REMOVAL_WINDOW_DAYS = 90;
  // Regular weekly pattern: a calendar.txt service whose range covers the reference date
  // runs on its flagged weekdays unless calendar_dates removes most of those dates (within
  // 90 days). A short suspension in the reference week (GCRTA Blue Line, Oct 2026: the
  // regular Mon-Fri service removed for two weeks) does not make the route a part-week route.
  const removed = new Set<string>();
  for (const cd of gtfs.calendarDates ?? []) if (cd.exception_type === '2') removed.add(`${cd.service_id}|${cd.date}`);
  const regular = new Map<string, boolean[]>();
  for (const cal of gtfs.calendar ?? []) {
    if (cal.start_date > referenceDate || cal.end_date < referenceDate) continue;
    const from = Math.max(ymd(cal.start_date).getTime(), reference - CALENDAR_REMOVAL_WINDOW_DAYS * DAY);
    const to = Math.min(ymd(cal.end_date).getTime(), reference + CALENDAR_REMOVAL_WINDOW_DAYS * DAY);
    const flags = WEEKDAY_CALENDAR_FIELDS.map((field, index) => {
      if (cal[field] !== '1') return false;
      let total = 0;
      let kept = 0;
      for (let t = from; t <= to; t += DAY) {
        const date = new Date(t);
        if (date.getDay() !== index + 1) continue;
        total += 1;
        const key = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
        if (!removed.has(`${cal.service_id}|${key}`)) kept += 1;
      }
      return total > 0 && kept * 2 > total;
    });
    regular.set(cal.service_id, flags);
  }
  const additions = new Map<string, number[]>();
  const calendarRange = new Map((gtfs.calendar ?? []).map(cal => [cal.service_id, [cal.start_date, cal.end_date] as const]));
  for (const cd of gtfs.calendarDates ?? []) {
    if (cd.exception_type !== '1') continue;
    const date = ymd(cd.date);
    if (Math.abs(date.getTime() - reference) / DAY > additionRule.windowDays) continue;
    const range = additionRule.withinCalendarRange ? calendarRange.get(cd.service_id) : undefined;
    if (range && (cd.date < range[0] || cd.date > range[1])) continue;
    const dow = date.getDay();
    if (dow === 0 || dow === 6) continue;
    const counts = additions.get(cd.service_id) ?? [0, 0, 0, 0, 0];
    counts[dow - 1] += 1;
    additions.set(cd.service_id, counts);
  }
  const departuresByTrip = new Map<string, number>();
  for (const frequency of gtfs.frequencies ?? []) {
    const start = t2m(frequency.start_time);
    const end = t2m(frequency.end_time);
    const headway = Number(frequency.headway_secs) / 60;
    if (start === null || end === null || !Number.isFinite(headway) || headway < 1 || end <= start) continue;
    departuresByTrip.set(frequency.trip_id, (departuresByTrip.get(frequency.trip_id) ?? 0) + Math.ceil((end - start) / headway));
  }
  const departures = new Map<string, number[]>();
  for (const trip of gtfs.trips ?? []) {
    const added = additions.get(trip.service_id);
    const key = `${trip.route_id}::${trip.direction_id?.trim() || '0'}`;
    WEEKDAYS.forEach((day, index) => {
      if (!activeServiceIdsByDay.get(day)?.has(trip.service_id)
        && !((added?.[index] ?? 0) >= 3)
        && !regular.get(trip.service_id)?.[index]) return;
      if (previousNightTails.has(`${key}::${day}`)) return;
      const counts = departures.get(key) ?? [0, 0, 0, 0, 0];
      tallyDepartures(counts, index, departuresByTrip.get(trip.trip_id) ?? 1);
      departures.set(key, counts);
    });
  }
  const days = new Map([...departures].map(([key, counts]) => [key, counts.filter(count => count >= 2).length]));
  // A synthesized direction is a guess from shapes, not the feed's direction: Kalamazoo gives
  // Mon-Thu and Friday trips their own shapes, and the guess put a Friday-only shape in
  // "direction 1" of a route that runs both ways every weekday. Decide those routes as a whole.
  const synthesized = gtfs.synthesizedDirectionRouteIds;
  if (synthesized && synthesized.size > 0) {
    const routeCounts = new Map<string, number[]>();
    for (const [key, counts] of departures) {
      const routeId = key.slice(0, key.lastIndexOf('::'));
      if (!synthesized.has(routeId)) continue;
      const sum = routeCounts.get(routeId) ?? [0, 0, 0, 0, 0];
      counts.forEach((count, index) => { sum[index] += count; });
      routeCounts.set(routeId, sum);
    }
    for (const key of days.keys()) {
      const routeId = key.slice(0, key.lastIndexOf('::'));
      const sum = routeCounts.get(routeId);
      if (sum) days.set(key, sum.filter(count => count >= 2).length);
    }
  }
  return days;
}

/** #1877: a trip's last stop id, the stop with its highest stop_sequence; undefined for a trip with no stop times. */
export function tripLastStopId(stopTimes: ReadonlyArray<{ stop_id: string; stop_sequence: string | number }> | undefined): string | undefined {
  let last: { stop_id: string; stop_sequence: string | number } | undefined;
  for (const st of stopTimes ?? []) if (!last || Number(st.stop_sequence) > Number(last.stop_sequence)) last = st;
  return last?.stop_id || undefined;
}

/**
 * A midday reading, the test behind "limited" for a variant of a line with midday service
 * elsewhere (CIV-150, decision of 2026-10-14): at least MIN_ALL_DAY_TERMINAL_DEPARTURES unique
 * departures 9-15h, spread past a burst (BURST_MAX_SPAN_MINUTES). A longer minimum span was
 * tried (half the window) and limited the patterns of lines that alternate two full-length
 * variants, each of whose own midday departures sit inside two hours while riders get the pair
 * all day (SEPTA 40 eastbound Lombard / via Pine St, CTA 26 and 20, TTC 134).
 */
export function hasMiddayReading(times: readonly number[] | undefined): boolean {
  const midday = [...new Set(times ?? [])].filter(t => t >= HEADLINE_WINDOWS.midday.start && t <= HEADLINE_WINDOWS.midday.end).sort((a, b) => a - b);
  return midday.length >= MIN_ALL_DAY_TERMINAL_DEPARTURES && midday[midday.length - 1] - midday[0] > BURST_MAX_SPAN_MINUTES;
}

/**
 * CIV-3920: a line whose stops' departures are all at night: none from 9 AM to 11 PM (the overnight floor's test), and at
 * least one from the Late period's start or before the AM peak. A peak-only express (AC Transit NX3) also has none from
 * 9 AM to 11 PM, but no night departure, so it isn't one.
 */
export function runsNightOnly(stopTimes: Iterable<readonly number[]>): boolean {
  let night = false;
  for (const times of stopTimes) {
    for (const t of times) {
      if (t >= PERIODS.midday.start && t < PERIODS.late.start) return false;
      if (t >= PERIODS.late.start || t < PERIODS.amPeak.start) night = true;
    }
  }
  return night;
}

/**
 * CIV-1611: a row's first and last departure after its hours were merged from the terminal list and its own list: each end
 * reads the list its hour's count came from. An end whose hour came from the row's own list is exact only when the row's
 * own span ends in that hour; otherwise that end is left out rather than guessed. CIV-1605: each empty hour inside the day
 * is a gap; a gap end the lists can't give exactly is put at the hour's edge on the gap's side (the gap drawn wider), so
 * the hours bar never shows service that isn't there.
 */
export function mergedDepartureSpan(
  byHour: Record<number, number>,
  fromTerminal: Record<number, boolean>,
  terminalList: readonly number[] | undefined,
  ownSpan: DepartureSpan | undefined,
): DepartureSpan | undefined {
  const hours = Object.keys(byHour).map(Number).sort((a, b) => a - b);
  if (hours.length === 0) return undefined;
  const inHour = (t: number | undefined, h: number) => t != null && Math.floor(t / 60) === h ? t : undefined;
  const bound = (h: number, which: 'first' | 'last'): number | undefined => {
    if (fromTerminal[h]) return terminalList ? departureBoundsInHour(terminalList, h)?.[which] : undefined;
    const own = [ownSpan?.[which], ...(ownSpan?.gaps ?? []).map(g => which === 'first' ? g[1] : g[0])];
    return own.map(t => inHour(t, h)).find(t => t != null);
  };
  // A departure the row's own span names in an hour bounds that hour's break end on the safe side (the break drawn wider).
  const ownKnown = (h: number) => [ownSpan?.first, ownSpan?.last, ...(ownSpan?.gaps ?? []).flat()].filter((t): t is number => inHour(t, h) != null);
  const latestKnown = (h: number) => fromTerminal[h] ? undefined : ownKnown(h).sort((a, b) => b - a)[0];
  const earliestKnown = (h: number) => fromTerminal[h] ? undefined : ownKnown(h).sort((a, b) => a - b)[0];
  const firstHour = hours[0];
  const lastHour = hours[hours.length - 1];
  const first = fromTerminal[firstHour]
    ? (terminalList?.every(t => t >= firstHour * 60) ? bound(firstHour, 'first') : undefined)
    : inHour(ownSpan?.first, firstHour);
  const last = fromTerminal[lastHour]
    ? (terminalList?.every(t => t < lastHour * 60 + 60) ? bound(lastHour, 'last') : undefined)
    : inHour(ownSpan?.last, lastHour);
  const gaps: Array<[number, number]> = [];
  for (let i = 1; i < hours.length; i++) {
    const [before, after] = [hours[i - 1], hours[i]];
    if (after > before + 1) gaps.push([bound(before, 'last') ?? latestKnown(before) ?? before * 60, bound(after, 'first') ?? earliestKnown(after) ?? after * 60 + 60]);
  }
  if (first == null && last == null && gaps.length === 0) return undefined;
  return { ...(first != null ? { first } : {}), ...(last != null ? { last } : {}), ...(gaps.length ? { gaps } : {}) };
}
