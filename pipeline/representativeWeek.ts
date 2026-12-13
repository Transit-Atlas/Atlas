import './pipelineTimeZone.js';
import { GtfsCalendar, DayName } from '../types/gtfs';
import { DAY_FIELD_MAP } from './transit-utils';
import { addDaysYmd, dateToYmd } from '../shared/ymdDates';
import { ALL_DAYS, DAYS_SUNDAY_FIRST } from '../shared/rules/days';

/**
 * Nearest date to referenceDate (in either direction, within the same week) whose
 * day-of-week matches `day`. getActiveServiceIds is called with ONE referenceDate
 * shared across all three DayNames (Weekday/Saturday/Sunday use the same detected
 * date), so referenceDate itself often isn't a `day`-matching date — e.g. a Sunday
 * referenceDate when checking Monday activity. calendar_dates.txt exceptions are
 * per-exact-date, so an exact match against referenceDate would silently miss every
 * weekday's own exceptions whenever referenceDate lands on a different day.
 */
export function nearestDateForDayName(referenceDate: string, day: DayName): string {
    const targetDow = DAYS_SUNDAY_FIRST.indexOf(day);
    const ry = parseInt(referenceDate.substring(0, 4));
    const rm = parseInt(referenceDate.substring(4, 6)) - 1;
    const rd = parseInt(referenceDate.substring(6, 8));
    const ref = new Date(ry, rm, rd);
    let diff = targetDow - ref.getDay();
    if (diff > 3) diff -= 7;
    if (diff < -3) diff += 7;
    const result = new Date(ry, rm, rd + diff);
    return dateToYmd(result);
}


export function calendarYmdToDate(ymd: string): Date {
    return new Date(parseInt(ymd.substring(0, 4)), parseInt(ymd.substring(4, 6)) - 1, parseInt(ymd.substring(6, 8)));
}


/** Same-weekday dates looked at on each side of the reference week. */
const TYPICAL_WINDOW_WEEKS = 4;

interface RepresentativeWeek {
    /** Days added to every day's nearest date to reach the representative week (multiple of 7). */
    shiftDays: number;
    /** Days whose nearest date had an untypical service set (usually a holiday). */
    atypicalDays: Set<DayName>;
    /** Days with calendar.txt service in range on the reference date. */
    analyzedDays: Set<DayName>;
    /** Days whose calendar.txt services are removed on most dates (placeholder calendars). */
    emptyIsTypical: Set<DayName>;
}

/**
 * Chooses the week whose calendar_dates removals (exception_type 2) stand for the
 * feed's typical service (#658).
 *
 * The reference date used to be the only input: each day read the removals on the
 * nearest date with that weekday. When that date is a holiday (TTC Thanksgiving
 * Monday, Labour Day), the regular service is removed, the day empties, and the
 * single-occurrence fallback picks the holiday service, which the Weekday union then
 * merged with the regular Tue-Fri service, roughly halving weekday headways.
 *
 * For each day, the calendar.txt services in range on the reference date are taken,
 * and each same-weekday date within ±4 weeks that lies inside all of their ranges
 * yields the set still running after that date's removals. A set is typical when no
 * other set occurs more often. A date is holiday-like when its set is not typical,
 * services in a typical set were removed, and anything running instead runs on no
 * other date in the window. A superseded overlapping period (TAG Grenoble), removed
 * on most dates, stays removed because its removal is part of the typical set.
 *
 * When no day of the reference week is holiday-like, nothing changes. Otherwise the
 * whole week moves by the fewest weeks (later first on ties) to a week where every
 * day is typical and keeps service. The whole week moves, not single days, so all
 * days describe the same week and the Weekday union never mixes a university-break
 * week with a term week. No hardcoded holiday list: the feed's own pattern decides.
 * If no such week exists (a short feed), the shift is 0.
 */
export function representativeWeek(
    calendar: GtfsCalendar[],
    removalsByDate: ReadonlyMap<string, ReadonlySet<string>>,
    referenceDate: string,
): RepresentativeWeek {
    const result: RepresentativeWeek = { shiftDays: 0, atypicalDays: new Set(), analyzedDays: new Set(), emptyIsTypical: new Set() };
    if (removalsByDate.size === 0) return result;

    type DayInfo = {
        nearest: string;
        ranges: Array<{ id: string; start: string; end: string }>;
        /** How many window dates had each surviving set. */
        counts: Map<string, number>;
        best: number;
        /** How many window dates each service survived on. */
        runs: Map<string, number>;
    };
    const days = new Map<DayName, DayInfo>();
    const survivingKey = (info: DayInfo, date: string) => {
        const removed = removalsByDate.get(date);
        return info.ranges.filter(r => !removed?.has(r.id)).map(r => r.id).sort().join('\u0000');
    };
    const insideAll = (info: DayInfo, date: string) => info.ranges.every(r => date >= r.start && date <= r.end);

    for (const day of ALL_DAYS) {
        const field = DAY_FIELD_MAP[day];
        const rangeById = new Map<string, { id: string; start: string; end: string }>();
        for (const c of calendar) {
            if (c[field] !== '1' || c.start_date === c.end_date) continue;
            if (referenceDate < c.start_date || referenceDate > c.end_date) continue;
            const r = rangeById.get(c.service_id);
            rangeById.set(c.service_id, r
                ? { id: c.service_id, start: c.start_date < r.start ? c.start_date : r.start, end: c.end_date > r.end ? c.end_date : r.end }
                : { id: c.service_id, start: c.start_date, end: c.end_date });
        }
        if (rangeById.size === 0) continue;
        const info: DayInfo = { nearest: nearestDateForDayName(referenceDate, day), ranges: [...rangeById.values()], counts: new Map(), best: 0, runs: new Map() };
        for (let k = -TYPICAL_WINDOW_WEEKS; k <= TYPICAL_WINDOW_WEEKS; k++) {
            const date = addDaysYmd(info.nearest, 7 * k);
            if (!insideAll(info, date)) continue;
            const key = survivingKey(info, date);
            info.counts.set(key, (info.counts.get(key) ?? 0) + 1);
            for (const id of key.split('\u0000').filter(Boolean)) info.runs.set(id, (info.runs.get(id) ?? 0) + 1);
        }
        info.best = Math.max(0, ...info.counts.values());
        days.set(day, info);
        result.analyzedDays.add(day);
        const samples = [...info.counts.values()].reduce((a, b) => a + b, 0);
        if (samples >= 2 && (info.counts.get('') ?? 0) * 2 > samples) result.emptyIsTypical.add(day);
    }

    const isTypical = (info: DayInfo, date: string) => insideAll(info, date) && (info.counts.get(survivingKey(info, date)) ?? 0) === info.best;
    // Holiday-like: the date removes services that normally run, and anything it runs
    // instead runs on no other date in the window (a one-day replacement, like OC
    // Transpo's Thanksgiving service). A set that recurs (a seasonal or term change,
    // a school-holiday fortnight in Grenoble) is not a holiday and keeps the existing
    // behavior.
    const isHolidayLike = (info: DayInfo, date: string) => {
        if (!insideAll(info, date) || isTypical(info, date)) return false;
        const ids = survivingKey(info, date).split('\u0000').filter(Boolean);
        return [...info.counts].some(([key, count]) => {
            if (count !== info.best) return false;
            const typical = new Set(key.split('\u0000').filter(Boolean));
            const missing = [...typical].some(id => !ids.includes(id));
            const extrasAreOneOff = ids.every(id => typical.has(id) || info.runs.get(id) === 1);
            return missing && extrasAreOneOff;
        });
    };
    for (const [day, info] of days) {
        if (isHolidayLike(info, info.nearest)) result.atypicalDays.add(day);
    }
    if (result.atypicalDays.size === 0) return result;

    for (let k = 1; k <= TYPICAL_WINDOW_WEEKS; k++) {
        for (const shift of [7 * k, -7 * k]) {
            const ok = [...days.values()].every(info => {
                const date = addDaysYmd(info.nearest, shift);
                // A day that has service in the reference week must keep it.
                return isTypical(info, date) && (survivingKey(info, date) !== '' || survivingKey(info, info.nearest) === '');
            });
            if (ok) { result.shiftDays = shift; return result; }
        }
    }
    return result;
}
