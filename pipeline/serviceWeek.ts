/**
 * The service week and phases 1-2 of processGtfsBuffer (CIV-4148, moved out of process-core.ts):
 * picks the week the map reads, writes it back as the feed's calendar, builds the shape selection
 * and runs phase 1 and phase 2. Returns the (re-bound) gtfs for the caller to carry on with.
 */
import type { GtfsData, RawRouteDepartures } from '../types/gtfs.js';
import { DAY_TYPES, WEEKDAYS, type DayName, type DayType } from '../types/gtfs.js';
import { ALL_DAYS } from '../shared/dayTypes.js';
import { runNow } from '../shared/runClock.js';
import { dateToYmd } from '../shared/ymdDates.js';
import type { ProcessOptions } from './process-core.js';
import { detectReferenceDate } from './transit-calendar.js';
import { getActiveServiceIds } from './activeServiceIds.js';
import { calendarFromNextServiceDates, withoutWeekendEvents } from './serviceDates.js';
import { readWeekOf } from './readWeek.js';
import { DAY_NAMES, serviceAnchor } from './serviceDays.js';
import { ordinaryServiceByLine } from './ordinaryService.js';
import { stackedTimetables } from './stackedTimetables.js';
import { temporaryServiceByLine } from './temporaryService.js';
import { stoppedRoutes } from './stoppedRoutes.js';
import { endedServiceByRoute, holidayGapRoutes, laterServiceByRoute, lastServiceByRoute } from './seasonalPause.js';
import { nearDuplicateTripIds } from './nearDuplicateTrips.js';
import { labelOriginRowVariants } from './originRows.js';
import { weekdayNoTripPeriods } from './noTripPeriods.js';
import { buildShapeSelectionContext } from './shape-selection.js';
import { convergingOriginShapeKeys } from './convergingOrigins.js';
import { computeRawDepartures } from './transit-phase1.js';
import { applyAnalysisCriteria } from './transit-phase2.js';
import { previousNightTailDays } from './previousNightTail.js';
import { isPartWeekDirection, markLeavingPeriods, type RowTrips } from './tripsLeavingPeriods.js';
import { makeShapeCoverChecker } from './shapeCoverage.js';
import { weekdayServiceDaysByRouteDir } from './terminalReadings.js';
import { weekdayRunDaysByRouteDir } from './weekdayRunDays.js';
import { fullRouteShapeKeys } from './fullRouteShapes.js';

/** Local run date as YYYYMMDD. */
function runDateYmd(): string {
  return dateToYmd(runNow()); // #1523: ATLAS_RUN_AT pins it
}

export function readServiceWeek(
  gtfs: GtfsData,
  options: ProcessOptions | undefined,
  onStatus: ((msg: string) => void) | undefined,
  routeById: Parameters<typeof buildShapeSelectionContext>[1],
) {
  // The feed's own calendar, kept for the expiry below when the week replaces the calendar.
  const feedCalendar = gtfs.calendar;
  const feedCalendarDates = gtfs.calendarDates;
  // CIV-1101: the live map reads one model, the week riders face (readWeekOf, pickRiderWeek), for
  // every agency. The run-date and next-service-dates opt-ins below are read only by the old
  // picker: History backfills and direct callers.
  const useRiderWeek = !!options?.riderWeek && !options.referenceDate;
  // CIV-445, CIV-6050: the voted week leaves a game-day Sunday out by itself; the running week needs the agency's opt-in.
  if (useRiderWeek && options?.runningWeek && options.nextServiceDatesSkipWeekendEvents) {
    gtfs = { ...gtfs, ...withoutWeekendEvents(gtfs.calendar ?? [], gtfs.calendarDates ?? [], gtfs.trips ?? []) };
  }
  // Old picker, feed opt-in (an agency's nextServiceDatesFeedUrls): rolling per-day service_ids, read
  // from one typical real weekday, Saturday and Sunday after the run date. See serviceDates.ts.
  const nextServiceDates = !useRiderWeek && options?.dayTypesFromNextServiceDates
    ? calendarFromNextServiceDates(gtfs.calendar ?? [], gtfs.calendarDates ?? [], gtfs.trips ?? [], runDateYmd(), {
      skipWeekendEvents: options?.nextServiceDatesSkipWeekendEvents,
    })
    : null;
  if (nextServiceDates) {
    gtfs = { ...gtfs, calendar: nextServiceDates.calendar, calendarDates: [] };
    const { Weekday, Saturday, Sunday } = nextServiceDates.dates;
    onStatus?.(`Next service dates: Weekday ${Weekday}, Saturday ${Saturday}, Sunday ${Sunday}`);
  }
  // Stage 4 (CIV-1011): the week riders face, written back as that week's calendar so every reader
  // below (phase 1, corridors, converging origins, part-week counts) reads it.
  const riderWeek = useRiderWeek
    ? readWeekOf(gtfs, { anchor: options!.serviceAnchor, fileDate: options!.fileDate, anchorWeekWhenRoutesDrop: options!.anchorWeekWhenRoutesDrop, runningWeek: options!.runningWeek, region: options!.region }).riderWeek
    : null;
  // CIV-1076: routes with trips in the file but none in the read week, and the date each runs again.
  const resumingRoutes = riderWeek
    ? laterServiceByRoute({
      calendar: gtfs.calendarSynthesized ? [] : gtfs.calendar ?? [],
      calendarDates: gtfs.calendarDates ?? [],
      trips: gtfs.trips ?? [],
      // A week with no service at all has no dates; its reference date stands in.
      weekDates: (d => d.length ? d : [riderWeek.referenceDate])(Object.values(riderWeek.week.dates).filter((d): d is string => !!d)),
    })
    : {};
  // CIV-3974: routes with trips in the file but none this week or later, and the calendar that served each last.
  const endedRoutes = riderWeek
    ? endedServiceByRoute({
      calendar: gtfs.calendarSynthesized ? [] : gtfs.calendar ?? [],
      calendarDates: gtfs.calendarDates ?? [],
      trips: gtfs.trips ?? [],
      weekDates: (d => d.length ? d : [riderWeek.referenceDate])(Object.values(riderWeek.week.dates).filter((d): d is string => !!d)),
      resuming: resumingRoutes,
    })
    : {};
  // CIV-5563, CIV-6064: with the voted week, the routes it lacks that run now: in the anchor week, or, where that week holds
  // a public holiday, in the ordinary weeks around it. The release gate never passes one as paused or ended. The running
  // week is the anchor's own, so there are none.
  const anchorWeekRoutes = riderWeek && !options!.runningWeek
    ? [...new Set([...riderWeek.anchorWeekLeftOut ?? [], ...holidayGapRoutes({
      calendar: gtfs.calendarSynthesized ? [] : gtfs.calendar ?? [],
      calendarDates: gtfs.calendarDates ?? [],
      trips: gtfs.trips ?? [],
      weekDates: Object.values(riderWeek.week.dates).filter((d): d is string => !!d),
      runDate: options!.serviceAnchor ?? serviceAnchor(),
    })])].sort()
    : [];
  // CIV-6050: each line's trips this week and in the file's ordinary weeks, so the gate can tell a holiday or a break from a loss.
  const weekInput = riderWeek && options!.runningWeek
    ? {
      calendar: gtfs.calendarSynthesized ? [] : gtfs.calendar ?? [],
      calendarDates: gtfs.calendarDates ?? [],
      trips: gtfs.trips ?? [],
      routes: gtfs.routes ?? [],
      weekDates: DAY_NAMES.map(day => riderWeek.week.dates[day]),
      region: options!.region,
    }
    : null;
  const ordinaryService = weekInput ? ordinaryServiceByLine(weekInput) : null;
  // CIV-6069: the lines on a temporary schedule this week, and its last day, for the card's note.
  const temporaryService = weekInput ? temporaryServiceByLine(weekInput) : {};
  // CIV-6292: the routes out for a break and the day each is back, for search.
  const stopped = weekInput ? stoppedRoutes(temporaryService, weekInput, gtfs.stopTimes ?? [], gtfs.stops ?? []) : [];
  // CIV-6325: timetables that normally replace each other all running on the dates read, for the release gate to hold.
  const stacked = riderWeek
    ? stackedTimetables({
      calendar: gtfs.calendarSynthesized ? [] : gtfs.calendar ?? [],
      calendarDates: gtfs.calendarDates ?? [],
      trips: gtfs.trips ?? [],
      routes: gtfs.routes ?? [],
      weekDates: DAY_NAMES.map(day => riderWeek.week.dates[day]),
    })
    : [];
  // CIV-4398: every route's last service date in the feed, so a later release gate can tell a line whose own service
  // ended (a seasonal line) from one lost for no visible reason.
  const routeLastDates = riderWeek && !gtfs.calendarSynthesized
    ? lastServiceByRoute({ calendar: gtfs.calendar ?? [], calendarDates: gtfs.calendarDates ?? [], trips: gtfs.trips ?? [] })
    : {};
  if (riderWeek) {
    gtfs = { ...gtfs, calendar: riderWeek.calendar, calendarDates: [] };
    const { dates } = riderWeek.week;
    onStatus?.(`Service week from ${riderWeek.week.weekStart ?? dates.Monday ?? '?'} (anchor ${riderWeek.anchor})${riderWeek.listingEnd ? `; most routes stopped being listed after ${riderWeek.listingEnd.date}` : ''}`);
  }
  const refDate = riderWeek
    ? riderWeek.referenceDate
    : nextServiceDates
    ? nextServiceDates.referenceDate
    : options?.referenceDate
    ? options.referenceDate
    : options?.referenceDateFromRunDate
    ? runDateYmd()
    : detectReferenceDate(gtfs.calendar ?? [], gtfs.calendarDates, gtfs.trips);
  // Union all 7 days, not just Monday/Saturday/Sunday — an agency whose weekday
  // service runs e.g. Tuesday-Friday only (no Monday service at all) had every
  // one of its route::dir keys silently excluded from shape selection, dropping
  // otherwise-valid phase1/phase2 results with `if (!shapeId) continue` further
  // down (Fredericksburg Regional Transit pattern).
  const activeServiceIdsByCalendarDay = new Map<DayName, Set<string>>(
    ALL_DAYS.map(day => [day, getActiveServiceIds(gtfs.calendar ?? [], gtfs.calendarDates ?? [], day, refDate)]),
  );
  // #1143: a trip copied under a second service a minute apart would double every departure; drop
  // the copy before phase 1 and the stop pass count anything (nearDuplicateTrips.ts has the rule).
  const nearDuplicates = nearDuplicateTripIds(gtfs, activeServiceIdsByCalendarDay);
  if (nearDuplicates.size > 0) {
    onStatus?.(`Dropped ${nearDuplicates.size} near-duplicate trip(s) listed under a second service (#1143).`);
    gtfs = { ...gtfs, trips: gtfs.trips.filter(t => !nearDuplicates.has(t.trip_id)), stopTimes: gtfs.stopTimes.filter(st => !nearDuplicates.has(st.trip_id)) };
  }
  // CIV-4511: the shape filter is built first (it reads no origin label) so an origin is labelled only where its row is drawn.
  const activeServiceIdsByDay = new Map<DayType, Set<string>>();
  const calendarDaysForType = (dayType: DayType): DayName[] =>
    dayType === 'Weekday' ? [...WEEKDAYS] : [dayType as DayName];
  for (const dayType of DAY_TYPES) {
    activeServiceIdsByDay.set(
      dayType,
      // Spread each Set: flatMap only flattens arrays, so returning the Set itself
      // stored Set objects instead of service ids and emptied all stop data.
      new Set(calendarDaysForType(dayType).flatMap(day => [...activeServiceIdsByCalendarDay.get(day)!])),
    );
  }
  const activeForShapes = new Set<string>(ALL_DAYS.flatMap(day => [...activeServiceIdsByCalendarDay.get(day)!]));
  const shapes = buildShapeSelectionContext(gtfs, routeById, activeForShapes, activeServiceIdsByDay, options?.slug, convergingOriginShapeKeys(gtfs.routes, options?.convergingOriginRows), fullRouteShapeKeys(gtfs.routes, options?.fullRouteShapes));
  // Converging origins (TTC 29 northbound) get a route variant so each origin draws its own
  // row, judged on the same active service sets the rest of the pipeline draws.
  labelOriginRowVariants(gtfs, activeServiceIdsByCalendarDay, options?.convergingOriginRows, shapes.shapeFilterForPhase1, options?.originOwnTripRows);
  options?.onServiceDays?.({ gtfs, referenceDate: refDate, activeServiceIdsByCalendarDay, feedCalendar, feedCalendarDates });
  // CIV-471: the weekday periods each route runs no trip at all, for History's "No midday buses" (noTripPeriods.ts).
  const noTripPeriodsByRoute = weekdayNoTripPeriods(gtfs, activeServiceIdsByCalendarDay);
  const { shapeById, shapeFilterForPhase1, dayPickShapes } = shapes;

  onStatus?.('Running phase 1...');
  // CIV-4537: a trip alone on its pattern that day never reaches raw (tail days, weekday service, phase 2); only the stop
  // display reads it (loneTripStops.ts).
  const loneGroups: RawRouteDepartures[] = [];
  let rowTrips: RowTrips | undefined;
  const raw = computeRawDepartures(gtfs, refDate, shapeFilterForPhase1, options?.slug, { skipBlockTripHeadways: options?.skipBlockTripHeadways, dayPickShapes, loneGroups, onRowTrips: trips => { rowTrips = trips; } });
  onStatus?.('Running phase 2...');
  // Same tail days phase 2 uses (#718), so the part-week decision (phase 2) and the stop-level
  // full-week check below both skip a weekday that only carries the previous night's tail.
  const weekdayServiceDays = weekdayServiceDaysByRouteDir(gtfs, refDate, activeServiceIdsByCalendarDay, undefined, previousNightTailDays(raw));
  if (rowTrips) markLeavingPeriods(raw, rowTrips, (route, dir) => isPartWeekDirection(weekdayServiceDays.get(`${route}::${dir}`) ?? 0), gtfs.stopTimes);
  rowTrips = undefined;
  // A burst or stray-trip pattern is demoted to irregular only when other regular shapes already
  // draw its road (#732). Unknown geometry counts as not covered, so nothing is hidden blindly.
  const isShapeCovered = makeShapeCoverChecker(shapeById);
  // CIV-6368: the part-week label's weekdays, read over the coming weeks (weekdayRunDays.ts).
  // It reads the feed's own calendar files: gtfs.calendar is the one rider week by now (riderWeek above), and a
  // calendar parseGtfs synthesized from calendar_dates is left out, so the dates themselves decide.
  const weekdayRunDays = weekdayRunDaysByRouteDir({ ...gtfs, calendar: gtfs.calendarSynthesized ? [] : feedCalendar, calendarDates: feedCalendarDates }, refDate);
  const analyze = options?.analysisCriteriaFn
    ?? ((input: RawRouteDepartures[]) => applyAnalysisCriteria(input, undefined, undefined, weekdayServiceDays, isShapeCovered, weekdayRunDays));
  const analyzed = analyze(raw);
  options?.onAnalysisResults?.(analyzed);

  return { gtfs, feedCalendar, feedCalendarDates, riderWeek, resumingRoutes, endedRoutes, anchorWeekRoutes, ordinaryService, temporaryService, stopped, stacked, routeLastDates, refDate, activeServiceIdsByCalendarDay, noTripPeriodsByRoute, activeServiceIdsByDay, shapes, weekdayServiceDays, analyzed, loneGroups };
}
