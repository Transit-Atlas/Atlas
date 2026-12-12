import './pipelineTimeZone.js';
import { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs';
import { runNow } from '../shared/runClock';
import { addDaysYmd } from '../shared/ymdDates';
import { ALL_DAYS, CALENDAR_DAY_FIELDS_SUNDAY_FIRST } from '../shared/rules/days';
import { totalDepartures } from '../shared/combinedService.js';
import { CALENDAR_PROXIMITY_DAYS, getActiveServiceIds } from './activeServiceIds';
import { calendarYmdToDate } from './representativeWeek';

/**
 * Auto-detect a reference date from the feed's calendar data.
 * Returns the midpoint of the dominant service period, formatted as YYYYMMDD.
 *
 * When the synthesized calendar is empty (all services below threshold),
 * falls back to the midpoint of the calendar_dates date range so the 90-day
 * window in getActiveServiceIds doesn't silently drop everything.
 * Final fallback: today's date.
 *
 * When trips are provided, the dominant-period calculation is restricted to
 * service_ids that are actually referenced by trips. This prevents long-running
 * placeholder calendar entries (e.g. year-long scaffolding blocks with no trips)
 * from pulling the reference date into a future "dead zone" where real short-period
 * trip blocks have already ended (Prague PID Czech pattern).
 */
export function detectReferenceDate(
    calendar: GtfsCalendar[],
    calendarDates?: GtfsCalendarDate[],
    trips?: Array<{ service_id: string; route_id?: string }>,
    /** CIV-5219: the run's clock, unless a caller reads another day's reference (a live zip as of its refresh). */
    now: Date = runNow(),
): string {
    if (!calendar || calendar.length === 0) {
        if (calendarDates && calendarDates.length > 0) {
            const added = calendarDates
                .filter(cd => cd.exception_type === '1')
                .map(cd => cd.date)
                .sort();
            if (added.length > 0) {
                const first = added[0];
                const last = added[added.length - 1];
                const sy = parseInt(first.substring(0, 4)), sm = parseInt(first.substring(4, 6)) - 1, sd = parseInt(first.substring(6, 8));
                const ey = parseInt(last.substring(0, 4)), em = parseInt(last.substring(4, 6)) - 1, ed = parseInt(last.substring(6, 8));
                const mid = new Date((new Date(sy, sm, sd).getTime() + new Date(ey, em, ed).getTime()) / 2);
                return `${mid.getFullYear()}${String(mid.getMonth() + 1).padStart(2, '0')}${String(mid.getDate()).padStart(2, '0')}`;
            }
        }
        return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    }

    // Pick the most recently started period that has multiple service entries.
    // Transit agencies always publish the current schedule last, so the latest
    // start_date is the most representative period. Single-entry groups are
    // excluded to prevent a small holiday or special-event block from winning.
    // Special case: if every group is a singleton (e.g. WSF-style feeds where
    // each service covers a single calendar day), fall back to the median
    // start_date — the latest date may be a weekend or outlier.
    //
    // If trips are provided, restrict to service_ids with actual trips so that
    // year-long placeholder entries (no trips attached) don't skew the result.
    const tripServiceIds = trips && trips.length > 0
        ? new Set(trips.map(t => t.service_id))
        : null;
    const calendarForRef = tripServiceIds
        ? calendar.filter(c => tripServiceIds.has(c.service_id))
        : calendar;
    const effectiveCalendar = calendarForRef.length > 0 ? calendarForRef : calendar;

    const groups = new Map<string, GtfsCalendar[]>();
    for (const cal of effectiveCalendar) {
        const grp = groups.get(cal.start_date) ?? [];
        grp.push(cal);
        groups.set(cal.start_date, grp);
    }
    const sortedStarts = Array.from(groups.keys()).sort();
    const rawMultiStarts = sortedStarts.filter(s => groups.get(s)!.length > 1);

    // Trip-volume floor: a multi-entry group can still be pure noise if its total
    // trip count is negligible (e.g. a 2-trip placeholder block), the same class
    // of noise a singleton entry already gets excluded for above. Without this,
    // Dutchess County's near-empty placeholder (2 services x 2 trips, open-ended
    // "no expiry" end_date) beat its real 585-trip dominant weekday service
    // purely on having a later start_date, computing a reference date past the
    // placeholder's own service window entirely.
    const MIN_GROUP_TRIPS = 5;
    const tripCountByServiceId = tripServiceIds
        ? trips!.reduce((m, t) => m.set(t.service_id, (m.get(t.service_id) ?? 0) + 1), new Map<string, number>())
        : null;
    const substantialMultiStarts = tripCountByServiceId
        ? rawMultiStarts.filter(s => totalDepartures(groups.get(s)!.map(c => tripCountByServiceId.get(c.service_id))) >= MIN_GROUP_TRIPS)
        : rawMultiStarts;
    // Only apply the floor if it doesn't eliminate every candidate — preserves
    // existing behavior for feeds where every period is genuinely small.
    const multiStarts = substantialMultiStarts.length > 0 ? substantialMultiStarts : rawMultiStarts;

    // Prefer the most recently started multi-entry period that has already begun
    // (start_date ≤ today). This prevents future schedule blocks published months
    // in advance from pulling the reference date into a window where current trips
    // are excluded (Prague PID Czech rolling-schedule pattern: latest multi-entry
    // group starts October 2026, but current service is in March 2026).
    // Falls back to the overall latest if all multi-entry periods are in the future
    // (handles feeds that only contain upcoming schedule data).
    // A run on a holiday must give the same reference as the next day (#742). Agencies
    // publish a holiday as a one-day period: several services that all start and end on
    // that date (CDTA and MBTA on Oct 12, 2026). On that day it is the newest period
    // running, so it became the reference and the regular weekend timetables, which are
    // not in range on that date, dropped. When today is the date of such a one-day
    // period, the reference is chosen as of the next day that isn't one.
    const oneDayPeriodStarts = new Set(multiStarts.filter(s => groups.get(s)!.every(c => c.start_date === c.end_date)));
    // Published data is in use from the next morning, so the reference is chosen as of the
    // day after the run: a period that ends on the run date is already over (PART's summer
    // period ended Oct 12; a run that day published a timetable that was wrong from Oct 13),
    // and one that starts the next day is already in force (#743).
    const todayStr = (() => {
        const d = now; // #1523
        const runDate = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        const nextDay = addDaysYmd(runDate, 1);
        let today = nextDay;
        for (let k = 0; k < 7 && oneDayPeriodStarts.has(today); k++) today = addDaysYmd(today, 1);
        // Every date a one-day period (a whole week of them): nothing to step over, so keep
        // the next day rather than land a week out (#743 review).
        return oneDayPeriodStarts.has(today) ? nextDay : today;
    })();
    const pastOrPresentMultiStarts = multiStarts.filter(s => s <= todayStr);
    const groupEnd = (start: string): string => {
        const grp = groups.get(start)!;
        return grp.reduce((max, c) => c.end_date > max ? c.end_date : max, grp[0].end_date);
    };
    const daysBetween = (a: string, b: string): number =>
        (new Date(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6, 8)).getTime()
            - new Date(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6, 8)).getTime()) / 86400000;
    // Prefer the newest period that is still running today (start <= today <= end). The
    // newest started period can already be over: RCT's 2026 summer period (Jun 12-Aug 23)
    // started after the regular period (Dec 2025-Dec 2026), which is the one running in
    // October. Taking the ended period put the reference inside it, where both timetables
    // are active, and hourly loops 1-3 minutes apart pooled into a 4-minute headway (#734).
    // Only an ended newest period is replaced; a newest period still running today is kept
    // as before. The replacement skips short running periods (under 28 days, e.g. a
    // one-week holiday block) when a longer one is also running.
    const MIN_RUNNING_PERIOD_DAYS = 28;
    /** The running period must keep at least this share of the routes (see below). */
    const MIN_RUNNING_ROUTE_SHARE = 0.5;
    const newestStarted = pastOrPresentMultiStarts.length > 0 ? pastOrPresentMultiStarts[pastOrPresentMultiStarts.length - 1] : undefined;
    const runningStarts = pastOrPresentMultiStarts.filter(s => groupEnd(s) >= todayStr);
    const longRunningStarts = runningStarts.filter(s => daysBetween(s, groupEnd(s)) >= MIN_RUNNING_PERIOD_DAYS);
    // All-singleton calendars (every service starts on its own date, so there are no
    // multi-entry periods) fall back to the median start below, which the running-period
    // choice above never sees. Avon's two services are a year-long main calendar
    // (Mar 31-Nov 25) and a summer-only one nested in it (May 23-Sep 13); the median is
    // the summer start, so the reference landed in July and the ended BC Express showed
    // every day in October (#767). Only when that median service spans several days and
    // has ended, take the newest multi-day service of 28+ days still running instead.
    // A one-day median (WSF-style feeds, holiday entries) keeps the fallback. The
    // route-share guard below still applies: a running service carrying under half the
    // routes in range on the old reference keeps the old reference.
    const singletonMultiDayStarts = rawMultiStarts.length === 0
        ? sortedStarts.filter(s => groupEnd(s) > s)
        : [];
    // A one-day median (Mont-Tremblant's Thanksgiving Saturday, Oct 10, between periods that end
    // Oct 3-9 and start Oct 16-17) is a holiday, not a timetable: when a multi-day service is
    // running today, the newest running one (28+ days preferred, as below) stands in for it
    // (#764). Running, not the median of all multi-day starts, which can be a future service
    // (a winter calendar from Nov 1). This holds before, on and after the holiday, so the result
    // does not depend on the build date. WSF-style feeds (every service one day) and stale feeds
    // with no multi-day service running keep the plain median.
    const overallMedianStart = sortedStarts[Math.floor(sortedStarts.length / 2)];
    const runningMultiDayStarts = singletonMultiDayStarts.filter(s => s <= todayStr && groupEnd(s) >= todayStr);
    const longRunningMultiDayStarts = runningMultiDayStarts.filter(s => daysBetween(s, groupEnd(s)) >= MIN_RUNNING_PERIOD_DAYS);
    const medianStart = rawMultiStarts.length === 0 && overallMedianStart != null
        && groupEnd(overallMedianStart) === overallMedianStart && runningMultiDayStarts.length > 0
        ? (longRunningMultiDayStarts.at(-1) ?? runningMultiDayStarts.at(-1)!)
        : overallMedianStart;
    const singletonRunningStart = rawMultiStarts.length === 0 && medianStart != null
        && groupEnd(medianStart) > medianStart && groupEnd(medianStart) < todayStr
        ? singletonMultiDayStarts
            .filter(s => s <= todayStr && groupEnd(s) >= todayStr && daysBetween(s, groupEnd(s)) >= MIN_RUNNING_PERIOD_DAYS)
            .pop()
        : undefined;
    // The newest started period still running today is kept unless it is a replacement block:
    // short (under MIN_RUNNING_PERIOD_DAYS), with a long period also running, and under
    // MIN_RUNNING_ROUTE_SHARE of its routes run by the long periods' services. Sound Transit's
    // Oct 17-18 Link bus bridge (2 services, only its Shuttle routes) replaced weekend rail; as
    // the reference it dropped the 1 Line and 2 Line (#921). A short period of the current
    // timetable's own routes is kept: Embark's Oct 7-21 group is its regular Wednesday service.
    // Without route ids the period is kept, as before.
    const routesOfStarts = (starts: readonly string[]): Set<string> => {
        const services = new Set(starts.flatMap(s => groups.get(s)!.map(c => c.service_id)));
        return new Set((trips ?? []).filter(t => t.route_id != null && services.has(t.service_id)).map(t => t.route_id!));
    };
    const newestRunningIsReplacement = (() => {
        if (newestStarted == null || longRunningStarts.length === 0 || longRunningStarts.includes(newestStarted)) return false;
        if (daysBetween(newestStarted, groupEnd(newestStarted)) >= MIN_RUNNING_PERIOD_DAYS) return false;
        const own = routesOfStarts([newestStarted]);
        if (own.size === 0) return false;
        const long = routesOfStarts(longRunningStarts);
        return [...own].filter(r => long.has(r)).length < own.size * MIN_RUNNING_ROUTE_SHARE;
    })();
    const runningStart = newestStarted != null && groupEnd(newestStarted) >= todayStr && !newestRunningIsReplacement
        ? newestStarted
        : longRunningStarts.length > 0
        ? longRunningStarts[longRunningStarts.length - 1]
        : runningStarts.length > 0 ? runningStarts[runningStarts.length - 1]
        : singletonRunningStart;
    // The period chosen before #734: the newest started, else the newest, else the median.
    const previousStart = newestStarted != null
        ? newestStarted
        : multiStarts.length > 0
            ? multiStarts[multiStarts.length - 1]
            : medianStart;
    const removalsByDate = new Map<string, Set<string>>();
    for (const cd of (calendarDates ?? [])) {
        if (cd.exception_type !== '2') continue;
        const set = removalsByDate.get(cd.date) ?? new Set<string>();
        set.add(cd.service_id);
        removalsByDate.set(cd.date, set);
    }
    const additionDates = new Set((calendarDates ?? []).filter(cd => cd.exception_type === '1').map(cd => cd.date));

    const referenceFor = (bestStartDate: string, switched: boolean): string => {
        const bestGroup = groups.get(bestStartDate)!;
        const bestEndDate = groupEnd(bestStartDate);
        // A reference date inside an ended period nested in the running one (RCT: a July
        // midpoint of the Dec-Dec regular period lands in the ended Jun-Aug summer period)
        // still activates both timetables. Move it to the day after that period ends, kept
        // inside the running period.
        const outsideEndedOverlay = (ref: string): string => {
            let result = ref;
            for (const s of singletonRunningStart != null ? singletonMultiDayStarts : multiStarts) {
                const end = groupEnd(s);
                if (s > bestStartDate && end < todayStr && s <= result && result <= end) {
                    const next = addDaysYmd(end, 1);
                    result = next > bestEndDate ? bestEndDate : next;
                }
            }
            return result;
        };
        // The reference week (the 3 days on each side, see nearestDateForDayName) must not
        // hold a day whose running-period services are all removed in calendar_dates. A
        // partial removal (GCRTA's weekly rotating service ids) is left to the holiday
        // check in getActiveServiceIds (#678). The day after an
        // ended summer period is often still inside the regular period's summer removals:
        // Clallam Transit's and RABA's regular Sat/Sun services are removed through Sep 5/6
        // (and weekdays through Labor Day, Sep 7), so a reference of Sep 7/8 read the last
        // summer weekend, where the regular weekend service is removed and the summer one is
        // out of range. The ±4-week holiday check (#678) then saw more removed weekends
        // than running ones, took the empty set as typical, and dropped every weekend
        // route. The reference moves forward to the first such clear week, inside the
        // period; if none is found within 8 weeks it stays.
        const weekClear = (ref: string): boolean => {
            for (let k = -3; k <= 3; k++) {
                const date = addDaysYmd(ref, k);
                const removed = removalsByDate.get(date);
                if (!removed) continue;
                const field = CALENDAR_DAY_FIELDS_SUNDAY_FIRST[calendarYmdToDate(date).getDay()];
                const running = bestGroup.filter(c => c[field] === '1');
                if (running.length > 0 && running.every(c => removed.has(c.service_id))) return false;
            }
            return true;
        };
        const clearReferenceWeek = (ref: string): string => {
            for (let k = 0; k <= 56; k++) {
                const date = addDaysYmd(ref, k);
                // The whole reference week stays inside the period.
                if (addDaysYmd(date, 3) > bestEndDate) break;
                if (weekClear(date)) return date;
            }
            return ref;
        };
        const finish = (ref: string): string => switched ? clearReferenceWeek(outsideEndedOverlay(ref)) : ref;

        const sy = parseInt(bestStartDate.substring(0, 4));
        const sm = parseInt(bestStartDate.substring(4, 6)) - 1;
        const sd = parseInt(bestStartDate.substring(6, 8));
        const ey = parseInt(bestEndDate.substring(0, 4));
        const em = parseInt(bestEndDate.substring(4, 6)) - 1;
        const ed = parseInt(bestEndDate.substring(6, 8));

        const midpoint = new Date((new Date(sy, sm, sd).getTime() + new Date(ey, em, ed).getTime()) / 2);
        const midpointRef = `${midpoint.getFullYear()}${String(midpoint.getMonth() + 1).padStart(2, '0')}${String(midpoint.getDate()).padStart(2, '0')}`;
        // A typical week around a date (3 days each side, the window getActiveServiceIds reads):
        // no one-day service in it, and no day where calendar_dates removes most of the running
        // multi-day service.
        const multiDay = effectiveCalendar.filter(c => c.start_date < c.end_date);
        const oneDayDates = new Set(effectiveCalendar.filter(c => c.start_date === c.end_date).map(c => c.start_date));
        const typicalWeek = (ref: string): boolean => {
            for (let k = -3; k <= 3; k++) {
                const date = addDaysYmd(ref, k);
                if (oneDayDates.has(date)) return false;
                const field = CALENDAR_DAY_FIELDS_SUNDAY_FIRST[calendarYmdToDate(date).getDay()];
                const running = multiDay.filter(c => c[field] === '1' && c.start_date <= date && date <= c.end_date);
                // getActiveServiceIds reads calendar.txt ranges at the reference itself, so a day
                // with a running service whose block does not cover the reference (Calgary's
                // Saturday and LRT Sunday blocks starting after it) makes the week atypical.
                if (running.some(c => !(c.start_date <= ref && ref <= c.end_date))) return false;
                const removed = removalsByDate.get(date);
                if (running.length === 0 || !removed) continue;
                // Atypical when the removals take out most of the day's service: all of the
                // running services, or (with trip counts) at least half of their trips (RTS:
                // the 40-trip term service is removed over the break, a 15-trip reduced one runs).
                if (running.every(c => removed.has(c.service_id))) return false;
                // A day that removes running services and adds others is a holiday swap (VTA's
                // Oct 12 Indigenous Peoples' Day: 16 school-day services out, 11 in).
                if (additionDates.has(date) && running.some(c => removed.has(c.service_id))) return false;
                if (tripCountByServiceId) {
                    const total = totalDepartures(running.map(c => tripCountByServiceId.get(c.service_id)));
                    const gone = totalDepartures(running.filter(c => removed.has(c.service_id)).map(c => tripCountByServiceId.get(c.service_id)));
                    if (total > 0 && gone * 2 >= total) return false;
                }
            }
            return true;
        };
        // When the midpoint lands in a holiday or removed week and the period is running, read
        // the first typical week from the day after the run instead. RTS Gainesville's
        // academic-year period (Aug 20-Apr 30) has its midpoint on Dec 24, Christmas break, when
        // the term service is removed (#686). Otherwise the midpoint stays as before.
        const periodRunning = bestStartDate <= todayStr && todayStr <= bestEndDate;
        const nearRunRef = (): string => {
            for (let k = 0; k <= 56; k++) {
                const d = addDaysYmd(todayStr, k);
                if (d > bestEndDate) break;
                if (typicalWeek(d)) return d;
            }
            return midpointRef;
        };
        // Not for feeds that also run trips on all-zero calendar.txt rows (services defined only
        // by calendar_dates additions): getActiveServiceIds admits those by a ±90-day occurrence
        // count, so near the run date a school-holiday block later in the window pools with the
        // term timetable (Auch, cal2-43). They keep the midpoint.
        const hasPlaceholderServices = effectiveCalendar.some(c => CALENDAR_DAY_FIELDS_SUNDAY_FIRST.every(f => c[f] !== '1'));
        const calendarRef = periodRunning && !hasPlaceholderServices && !typicalWeek(midpointRef) ? nearRunRef() : midpointRef;
        const mid = calendarYmdToDate(calendarRef);

        // Sanity-check: if calendarDates type-1 entries exist and their midpoint is
        // more than 90 days from the calendar-derived reference, the calendar may have
        // placeholder entries that don't reflect the actual service window. Override
        // with the calendarDates midpoint — but ONLY when the calendarDates midpoint
        // is EARLIER than the calendar reference. This handles the Foothill Transit
        // pattern: a year-long calendar.txt pulls the reference late (e.g. September)
        // while the actual calendarDates entries are all in April → use April.
        //
        // When the calendarDates midpoint is LATER than the calendar reference (e.g.
        // Kingston Transit: a phantom year-long calendar_dates service skews the
        // calendarDates midpoint to September while the real services run March–May),
        // the calendar-derived reference is already anchored in the correct early
        // window — do not override it.
        //
        // Require the added dates themselves to span less than a year: the Foothill
        // pattern is a tight cluster of dates (e.g. all in April) whose midpoint is
        // meaningful. A feed with recurring annual holiday exceptions (e.g. Dec 24/31
        // recorded across 2023, 2024, and 2026) has no such cluster — its "midpoint"
        // is an arbitrary date roughly halfway between the earliest and latest year,
        // not a real service window, and trusting it pulled Emery Go-Round's
        // reference date back a full year, excluding every currently-active trip.
        if (calendarDates && calendarDates.length > 0) {
            const added = calendarDates
                .filter(cd => cd.exception_type === '1')
                .map(cd => cd.date)
                .sort();
            if (added.length > 0) {
                const first = added[0];
                const last = added[added.length - 1];
                const fsy = parseInt(first.substring(0, 4)), fsm = parseInt(first.substring(4, 6)) - 1, fsd = parseInt(first.substring(6, 8));
                const fey = parseInt(last.substring(0, 4)), fem = parseInt(last.substring(4, 6)) - 1, fed = parseInt(last.substring(6, 8));
                const addedSpanDays = (new Date(fey, fem, fed).getTime() - new Date(fsy, fsm, fsd).getTime()) / 86400000;
                const datesMid = new Date((new Date(fsy, fsm, fsd).getTime() + new Date(fey, fem, fed).getTime()) / 2);
                const calendarRefMs = mid.getTime();
                const datesMidMs = datesMid.getTime();
                const diffDays = Math.abs(calendarRefMs - datesMidMs) / 86400000;
                if (diffDays > CALENDAR_PROXIMITY_DAYS && datesMidMs < calendarRefMs && addedSpanDays < 365) {
                    const datesRef = `${datesMid.getFullYear()}${String(datesMid.getMonth() + 1).padStart(2, '0')}${String(datesMid.getDate()).padStart(2, '0')}`;
                    // Never land before the period this reference date stands for. SCT's
                    // calendar runs to the open-ended 20991231, so the calendar midpoint is
                    // decades out and holiday exceptions (May-Dec) win, but their midpoint
                    // (Sep 9) is before the newest period starts (Oct 1), which dropped all
                    // 15 routes that only run in that period (#658).
                    //
                    // The clamp target is the newest period still running today, not simply the
                    // newest period that has started: RCT's 2026 summer period (Jun 12-Aug 23,
                    // over by October) is the newest, but the regular period (Dec 2025-Dec 2026)
                    // is still running. Clamping to the summer start put the reference inside
                    // summer, where both timetables are active, and hourly loops 2-3 minutes apart
                    // were pooled into a 4-minute headway. When no period is running (a stale
                    // feed), the newest started period is still the target.
                    // The date is clamped into that period's whole start-end window.
                    // The end clamp only applies to the running period chosen for #734.
                    const clamped = datesRef < bestStartDate ? bestStartDate : switched && datesRef > bestEndDate ? bestEndDate : datesRef;
                    return finish(clamped);
                }
            }
        }
        return finish(calendarRef);
    };

    const previousRef = referenceFor(previousStart, false);
    if (runningStart == null || runningStart === previousStart) return outsideHolidayWeek(previousRef, calendar, calendarDates, trips);
    const runningRef = referenceFor(runningStart, true);
    // Never switch to a running period that carries far fewer routes than the ended one:
    // in a stale feed the ended period is usually the main timetable and the one still
    // running is a small side service. CARTA's main period ended Aug 15 and only the
    // TriCounty Link period still runs (8 of 32 routes). Miami-Dade's bus periods ended
    // Jul 19; the running periods (Nov 2023-Dec 2026 and 2021-2027) put the reference at
    // their midpoint, Jun 7 2025, before the bus periods start (47 of 122 routes, and
    // commuter rail lost). Routes are counted from the calendar.txt services in range on
    // each reference date. Without route ids the switch is kept.
    if (trips && trips.length > 0 && trips[0].route_id != null) {
        const routesByService = new Map<string, Set<string>>();
        for (const t of trips) {
            if (t.route_id == null) continue;
            const set = routesByService.get(t.service_id) ?? new Set<string>();
            set.add(t.route_id);
            routesByService.set(t.service_id, set);
        }
        // When the ended period is a one-day holiday group (CDTA, MBTA on Oct 12, #742), its
        // services are not a timetable: with the weekend rows no longer counted they alone
        // outweighed the weekday timetable and kept the reference on the holiday.
        const skipOneDay = oneDayPeriodStarts.has(previousStart);
        const routesOn = (date: string): number => {
            const routes = new Set<string>();
            for (const c of effectiveCalendar) {
                if (date < c.start_date || date > c.end_date) continue;
                if (skipOneDay && c.start_date === c.end_date) continue;
                // A weekend-only row is not weekday service: VTA's Saturday and Sunday blocks run a
                // day or two past the weekday block (Oct 24-25 vs Oct 23), carried 37 of 70 routes
                // and let a switch to a period with no weekday service through (CIV-791).
                if (c.monday !== '1' && c.tuesday !== '1' && c.wednesday !== '1' && c.thursday !== '1' && c.friday !== '1') continue;
                for (const r of routesByService.get(c.service_id) ?? []) routes.add(r);
            }
            return routes.size;
        };
        const before = routesOn(previousRef);
        if (before > 0 && routesOn(runningRef) < before * MIN_RUNNING_ROUTE_SHARE) return outsideHolidayWeek(previousRef, calendar, calendarDates, trips);
    }
    return outsideHolidayWeek(runningRef, calendar, calendarDates, trips);
}

/** A day is thin when it has under this share of its busiest same-weekday trips nearby. */
const HOLIDAY_WEEK_TRIP_SHARE = 0.5;
/** Weeks looked at on each side of the reference week. */
const HOLIDAY_WEEK_WINDOW = 4;

/**
 * True when the calendar is the one synthesizeCalendarFromDates built from a
 * calendar_dates-only feed: every entry spans exactly its service's first to last added date.
 */
export function isSynthesizedCalendar(calendar: GtfsCalendar[], calendarDates: GtfsCalendarDate[] | undefined): boolean {
    if (calendar.length === 0 || !calendarDates || calendarDates.length === 0) return false;
    const range = new Map<string, [string, string]>();
    for (const cd of calendarDates) {
        if (cd.exception_type !== '1') continue;
        const r = range.get(cd.service_id);
        if (!r) range.set(cd.service_id, [cd.date, cd.date]);
        else { if (cd.date < r[0]) r[0] = cd.date; if (cd.date > r[1]) r[1] = cd.date; }
    }
    return calendar.every(c => {
        const r = range.get(c.service_id);
        return r != null && r[0] === c.start_date && r[1] === c.end_date;
    });
}

/**
 * Moves the reference out of a holiday week in a calendar_dates-only feed (#742). Such a
 * feed lists every service by date, so its synthesized periods start almost daily and
 * the reference follows the run date. Metro-North's run on Oct 12, 2026 put it on Nov 26,
 * Thanksgiving week, where the weekday timetables are out of range: 15 weekday trips
 * instead of about 729, and 3 of 6 lines lost.
 *
 * A week is thin when any day has under half the trips of that weekday's busiest week
 * within 4 weeks of the reference, as getActiveServiceIds selects them. A thin reference
 * week moves to the nearest week, later first on ties, with no thin day against the
 * same busiest weeks; if there is none it stays. Feeds with a calendar.txt never move:
 * their holidays are calendar_dates removals, which the #678 check already handles.
 */
function outsideHolidayWeek(
    ref: string,
    calendar: GtfsCalendar[],
    calendarDates: GtfsCalendarDate[] | undefined,
    trips?: Array<{ service_id: string }>,
): string {
    if (!trips || trips.length === 0 || !isSynthesizedCalendar(calendar, calendarDates)) return ref;
    const tripsByService = new Map<string, number>();
    for (const t of trips) tripsByService.set(t.service_id, (tripsByService.get(t.service_id) ?? 0) + 1);
    const tripsByDay = (date: string): number[] => ALL_DAYS.map(day => {
        let n = 0;
        for (const id of getActiveServiceIds(calendar, calendarDates ?? [], day, date)) n += tripsByService.get(id) ?? 0;
        return n;
    });
    const weeks = new Map<number, number[]>();
    for (let k = -HOLIDAY_WEEK_WINDOW; k <= HOLIDAY_WEEK_WINDOW; k++) weeks.set(k, tripsByDay(addDaysYmd(ref, 7 * k)));
    const busiest = ALL_DAYS.map((_, i) => Math.max(...[...weeks.values()].map(w => w[i])));
    const thin = (k: number) => weeks.get(k)!.some((n, i) => busiest[i] > 0 && n < busiest[i] * HOLIDAY_WEEK_TRIP_SHARE);
    if (!thin(0)) return ref;
    for (let k = 1; k <= HOLIDAY_WEEK_WINDOW; k++) {
        for (const shift of [k, -k]) if (!thin(shift)) return addDaysYmd(ref, 7 * shift);
    }
    return ref;
}
