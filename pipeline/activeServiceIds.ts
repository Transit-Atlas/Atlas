import './pipelineTimeZone.js';
import { GtfsCalendar, GtfsCalendarDate, DayName } from '../types/gtfs';
import { DAY_FIELD_MAP } from './transit-utils';
import { addDaysYmd } from '../shared/ymdDates';
import { CALENDAR_DAY_FIELDS, DAYS_SUNDAY_FIRST, WEEKDAY_CALENDAR_FIELDS } from '../shared/rules/days';
import { nearestDateForDayName, representativeWeek, calendarYmdToDate } from './representativeWeek';

/** How far from the reference date (days) a calendar_dates occurrence still counts as the same service. */
export const CALENDAR_PROXIMITY_DAYS = 90;

/**
 * Determines which service_ids are active on a specific day, accounting for
 * both calendar.txt and calendar_dates.txt.
 *
 * Step 1: calendar.txt entries whose date range contains the referenceDate.
 * Step 2: calendar_dates-only services (not in calendar.txt) whose exception
 *         dates fall on the target day-of-week within 90 days of referenceDate.
 *
 * The referenceDate filter prevents merging trips from non-overlapping schedule
 * periods (e.g. summer + winter service).
 */
export function getActiveServiceIds(
    calendar: GtfsCalendar[],
    calendarDates: GtfsCalendarDate[],
    day: DayName,
    referenceDate?: string
): Set<string> {
    const field = DAY_FIELD_MAP[day];
    const active = new Set<string>();
    // Only services with at least one active day-of-week block Step 2.
    // All-zero placeholder entries (Wellington Metlink pattern) are treated
    // as calendar_dates-only so their exception_type=1 dates are processed.
    const calendarServiceIds = new Set(
        calendar.filter(c => CALENDAR_DAY_FIELDS.some(f => c[f] === '1')).map(c => c.service_id)
    );

    // Step 1: calendar.txt — two passes, same logic as Step 2's holiday handling.
    //
    // Pass A: multi-day services (start_date !== end_date). These are the regular
    //   scheduled services; include them if the reference date falls in their range.
    //
    // Pass B: single-day services (start_date === end_date). These are holiday
    //   overrides (e.g. Burlington Transit Victoria Day service with all DOW=1) or
    //   WSF-style feeds where every operating day is a separate service_id. Use a
    //   ±90-day proximity window like Step 2. Only include them when Pass A found
    //   nothing — otherwise the holiday trips get merged with the regular weekday
    //   pool, halving the apparent headway (Burlington Route 1: 30m→10m).
    const singleDayCalEntries: GtfsCalendar[] = [];
    for (const cal of calendar) {
        if (cal[field] !== '1') continue;
        if (cal.start_date === cal.end_date) {
            // A one-day service only counts for the weekday its date falls on: a holiday row
            // flagged for every day of the week (Burlington's Victoria Day Monday) must not
            // answer a Saturday query (#744).
            if (DAYS_SUNDAY_FIRST[calendarYmdToDate(cal.start_date).getDay()] !== day) continue;
            if (referenceDate) {
                const sy = parseInt(cal.start_date.substring(0, 4)), sm = parseInt(cal.start_date.substring(4, 6)) - 1, sd = parseInt(cal.start_date.substring(6, 8));
                const ry = parseInt(referenceDate.substring(0, 4)), rm = parseInt(referenceDate.substring(4, 6)) - 1, rd = parseInt(referenceDate.substring(6, 8));
                const diffDays = Math.abs(new Date(sy, sm, sd).getTime() - new Date(ry, rm, rd).getTime()) / 86400000;
                if (diffDays <= CALENDAR_PROXIMITY_DAYS) singleDayCalEntries.push(cal);
            } else {
                singleDayCalEntries.push(cal);
            }
        } else {
            if (referenceDate && (referenceDate < cal.start_date || referenceDate > cal.end_date)) continue;
            active.add(cal.service_id);
        }
    }
    // Pass B: only include single-day calendar entries when no multi-day service was found.
    // With a reference date, only the services of the ONE matching date closest to it are
    // used (later on a tie), as Step 2 does for date-only feeds. WSF gives every operating
    // day its own one-day service, so taking every match within 90 days pooled 8
    // Saturdays; one weekend's extra sailings then halved Port Townsend's 90-minute
    // weekend headway to 45 (#744).
    if (active.size === 0 && singleDayCalEntries.length > 0) {
        let chosen = singleDayCalEntries;
        if (referenceDate) {
            // A date whose one-day services are all cancelled in calendar_dates.txt is not a
            // candidate; the cancellation would otherwise empty the whole day type.
            const removedOn = new Map<string, Set<string>>();
            for (const cd of (calendarDates ?? [])) {
                if (cd.exception_type !== '2') continue;
                if (!removedOn.has(cd.date)) removedOn.set(cd.date, new Set());
                removedOn.get(cd.date)!.add(cd.service_id);
            }
            const candidates = [...new Set(singleDayCalEntries.map(c => c.start_date))]
                .filter(date => singleDayCalEntries.some(c => c.start_date === date && !removedOn.get(date)?.has(c.service_id)));
            if (candidates.length > 0) {
                const distance = (date: string) => Math.abs(calendarYmdToDate(date).getTime() - calendarYmdToDate(referenceDate).getTime());
                const closest = candidates.reduce((best, date) => {
                    const d = distance(date), b = distance(best);
                    return d < b || (d === b && date > best) ? date : best;
                });
                chosen = singleDayCalEntries.filter(c => c.start_date === closest);
            } else {
                chosen = [];
            }
        }
        for (const cal of chosen) active.add(cal.service_id);
    }

    // calendar_dates.txt can override a calendar.txt service_id for a specific date
    // (exception_type '2' = removed), not just add calendar_dates-only services (Step 2
    // below). Sequential French schedule exports commonly publish several overlapping
    // calendar.txt weekday periods (e.g. two months each saying "active Mon-Fri") and
    // rely on calendar_dates.txt to cancel the superseded one for nearly every date in
    // the overlap. Without this, both periods' trips get merged on the same reference
    // date, doubling apparent departures and halving the computed headway (confirmed on
    // TAG Grenoble Tram A: real 10 min, computed 5 min from two overlapping services).
    //
    // The removals are read from a representative week, not always the literal
    // nearest date: a holiday (TTC Thanksgiving Monday, Labour Day) removes the regular
    // service on that one date only, and checking it emptied the day so the
    // single-occurrence fallback below picked the holiday service, which then merged
    // with the regular Tue-Fri service in the Weekday union and roughly halved weekday
    // headways (#658). See representativeWeek.
    let unresolvedHolidayRemoval = false;
    // Set when a holiday date was swapped for the typical week: calendar_dates-only
    // services added on the holiday but not on the typical date are holiday
    // replacements (WMATA's break-week weekday service), so Step 2 leaves them out.
    let holidaySwap: { holiday: string; typical: string } | null = null;
    if (referenceDate) {
        const removalsByDate = serviceRemovalsByDate(calendarDates);
        const nearest = nearestDateForDayName(referenceDate, day);
        const week = representativeWeek(calendar, removalsByDate, referenceDate);
        const checkDate = addDaysYmd(nearest, week.shiftDays);
        const atypical = week.atypicalDays.has(day);
        if (atypical && week.shiftDays !== 0) holidaySwap = { holiday: nearest, typical: checkDate };
        const hadActive = active.size > 0;
        let removedRunning = false;
        for (const id of removalsByDate.get(checkDate) ?? []) {
            if (active.delete(id)) removedRunning = true;
        }
        // An explicit addition on the checked date for a service that has a calendar.txt row
        // runs that day even when its own weekday flag is 0, but only as a replacement: when a
        // service that would run that day was removed, or the day is otherwise empty. Brandon
        // Transit swaps two identical weekday services (Mon/Thu/Fri and Tue/Wed): on a swapped
        // Friday the Mon/Thu/Fri service is removed and the Tue/Wed one added. Only the removal
        // was read, so the day emptied, the single-occurrence fallback picked a one-off holiday
        // service (hourly), and real 30-minute service read as 60 (#751). Additions next to
        // service that still runs (extra services on top) are left as before.
        // The added service must itself be a service of this day's kind (a weekday service on
        // a weekday, a Saturday service on Saturday, a Sunday service on Sunday). A holiday
        // that removes the weekday service and adds the Saturday or Sunday one (Bay Transit on
        // Labor Day, Douai in the school holidays) stays a holiday, as before.
        const sameKindFields: readonly (keyof GtfsCalendar)[] = day === 'Saturday' ? ['saturday']
            : day === 'Sunday' ? ['sunday']
            : WEEKDAY_CALENDAR_FIELDS;
        const calendarById = new Map(calendar.map(c => [c.service_id, c]));
        if (removedRunning || active.size === 0) {
            for (const cd of (calendarDates ?? [])) {
                if (cd.exception_type !== '1' || cd.date !== checkDate) continue;
                const row = calendarById.get(cd.service_id);
                if (row && sameKindFields.some(f => row[f] === '1')) active.add(cd.service_id);
            }
        }
        // The removals emptied a day whose calendar.txt service normally runs (a holiday
        // with no typical week to use instead, e.g. a one-week feed): skip the
        // single-occurrence fallback below rather than pick the holiday service.
        unresolvedHolidayRemoval = week.analyzedDays.has(day) && !week.emptyIsTypical.has(day)
            && hadActive && active.size === 0;
    }

    // Step 2: calendar_dates-only services (and all-zero placeholder calendar entries)
    // A service_id is included if it meets either condition:
    //   A) count >= MIN_OCCURRENCES (4) — catches high-frequency regular services
    //   B) count >= MIN_WEEKLY_OCCURRENCES (3) AND all consecutive date gaps are
    //      exactly 7 days — catches short-period services (e.g. 3-week schedule
    //      blocks) that would otherwise be excluded by the raw count threshold.
    //      This distinguishes a real weekly service (gaps: 7,7) from holiday
    //      replacements like Thanksgiving/Christmas/New Year's (gaps: 28,7).
    const MIN_OCCURRENCES = 4;
    const MIN_WEEKLY_OCCURRENCES = 3;
    const candidateDates = new Map<string, number[]>();
    const addedOnHoliday = new Set<string>();
    const addedOnTypical = new Set<string>();

    for (const cd of (calendarDates ?? [])) {
        if (calendarServiceIds.has(cd.service_id)) continue;
        if (cd.exception_type !== '1') continue;
        if (holidaySwap && cd.date === holidaySwap.holiday) addedOnHoliday.add(cd.service_id);
        if (holidaySwap && cd.date === holidaySwap.typical) addedOnTypical.add(cd.service_id);

        if (referenceDate) {
            const cy = parseInt(cd.date.substring(0, 4));
            const cm = parseInt(cd.date.substring(4, 6)) - 1;
            const cDay = parseInt(cd.date.substring(6, 8));
            const ry = parseInt(referenceDate.substring(0, 4));
            const rm = parseInt(referenceDate.substring(4, 6)) - 1;
            const rDay = parseInt(referenceDate.substring(6, 8));
            const diffDays = Math.abs(new Date(cy, cm, cDay).getTime() - new Date(ry, rm, rDay).getTime()) / 86400000;
            if (diffDays > CALENDAR_PROXIMITY_DAYS) continue;
        }

        const y = parseInt(cd.date.substring(0, 4));
        const m = parseInt(cd.date.substring(4, 6)) - 1;
        const d = parseInt(cd.date.substring(6, 8));
        if (DAYS_SUNDAY_FIRST[new Date(y, m, d).getDay()] === day) {
            const ts = new Date(y, m, d).getTime();
            const existing = candidateDates.get(cd.service_id) ?? [];
            existing.push(ts);
            candidateDates.set(cd.service_id, existing);
        }
    }

    for (const id of addedOnHoliday) {
        if (!addedOnTypical.has(id)) candidateDates.delete(id);
    }

    // First pass: add regular and weekly services.
    for (const [serviceId, dates] of candidateDates) {
        const count = dates.length;
        if (count >= MIN_OCCURRENCES) {
            active.add(serviceId);
            continue;
        }
        if (count >= MIN_WEEKLY_OCCURRENCES) {
            // Only include sub-threshold services if all consecutive gaps are exactly
            // 7 days — a regular weekly service. Distinguishes a real 3-week schedule
            // (gaps: 7,7) from irregular holiday replacements (e.g. gaps: 28,7).
            const sorted = dates.slice().sort((a, b) => a - b);
            const isWeekly = sorted.every((ts, i) => i === 0 || Math.round((ts - sorted[i - 1]) / 86400000) === 7);
            if (isWeekly) active.add(serviceId);
        }
    }

    // Second pass: single-occurrence services.
    // Only include them if no regular service was found yet — this handles WSF-style
    // feeds where every operating day is its own service_id (all counts are 1).
    // When a regular weekday service already exists, a count-1 service is almost
    // always a holiday replacement (e.g. GRT Holiday1 on Family Day / Good Friday)
    // that runs instead of the normal service, not in addition to it. Merging it in
    // adds spurious unique departure times and understates the typical headway.
    //
    // For GO-Transit-style feeds where each calendar date has its own service_id, the
    // ±90-day window can produce 20+ single-occurrence entries for the same day-of-week.
    // Merging all of them together creates thousands of near-duplicate departure times
    // (slightly different schedules each week) that collapse the median headway to ~1 min.
    // Fix: when a reference date is available, pick just the ONE service_id closest to
    // it rather than all of them. Correct representative-day behaviour is preserved; the
    // WSF/daily-service_id pattern still works because each selected service_id still
    // contains all trips for that operating day.
    //
    // Not when removals emptied a day whose calendar.txt service normally runs and no
    // typical week could be used instead (very short feeds): the closest
    // single-occurrence service is then the holiday replacement itself. Leaving the day
    // empty is safe because the other days still carry the regular service; merging
    // the holiday is not (#658).
    if (active.size === 0 && !unresolvedHolidayRemoval) {
        const singles = [...candidateDates.entries()].filter(([, dates]) => dates.length === 1);
        if (referenceDate && singles.length > 0) {
            const refMs = (() => {
                const ry = parseInt(referenceDate.substring(0, 4));
                const rm = parseInt(referenceDate.substring(4, 6)) - 1;
                const rd = parseInt(referenceDate.substring(6, 8));
                return new Date(ry, rm, rd).getTime();
            })();
            let bestId = '';
            let bestDiff = Infinity;
            for (const [serviceId, [ts]] of singles) {
                const diff = Math.abs(ts - refMs);
                if (diff < bestDiff) { bestDiff = diff; bestId = serviceId; }
            }
            if (bestId) active.add(bestId);
        } else {
            for (const [serviceId] of singles) active.add(serviceId);
        }
    }

    return active;
}

/** The services calendar_dates removes, by date (also transit-calendar.ts's reference-date choice). */
export function serviceRemovalsByDate(calendarDates: readonly GtfsCalendarDate[] | undefined): Map<string, Set<string>> {
    const removalsByDate = new Map<string, Set<string>>();
    for (const cd of (calendarDates ?? [])) {
        if (cd.exception_type !== '2') continue;
        const set = removalsByDate.get(cd.date) ?? new Set<string>();
        set.add(cd.service_id);
        removalsByDate.set(cd.date, set);
    }
    return removalsByDate;
}
