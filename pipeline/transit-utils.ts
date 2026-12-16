import { GtfsCalendar, DayName } from '../types/gtfs';
import { getGtfsModeName } from '../shared/modes.js';

/**
 * Converts HH:MM:SS string to minutes from beginning of day, seconds kept as a fraction of a minute.
 * Feed times reach it with their seconds already dropped except on the routes an agency config lists in
 * `secondsRoutes` (#1824, parseGtfs.ts dropFeedSeconds), so every other time reads whole minutes as before.
 * Returns null for invalid, empty, or negative times.
 * Supports GTFS extended times > 24:00 (e.g. 25:30 = 1:30am next day).
 */
export const t2m = (s: string): number | null => {
    // CIV-6186: nearly every feed time is HH:MM:SS in plain digits; read those without splitting the text.
    if (s && s.length === 8 && s.charCodeAt(2) === 58 && s.charCodeAt(5) === 58) {
        const h1 = s.charCodeAt(0) - 48, h2 = s.charCodeAt(1) - 48, m1 = s.charCodeAt(3) - 48, m2 = s.charCodeAt(4) - 48, s1 = s.charCodeAt(6) - 48, s2 = s.charCodeAt(7) - 48;
        if (h1 >= 0 && h1 <= 9 && h2 >= 0 && h2 <= 9 && m1 >= 0 && m1 <= 9 && m2 >= 0 && m2 <= 9 && s1 >= 0 && s1 <= 9 && s2 >= 0 && s2 <= 9) {
            return (h1 * 10 + h2) * 60 + (m1 * 10 + m2) + (s1 * 10 + s2) / 60;
        }
    }
    if ((s || '').trimStart().startsWith('-')) return null;
    const p = (s || '').split(':');
    if (p.length < 2) return null;
    const secs = p.length > 2 && p[2].trim() !== '' ? +p[2] : 0;
    const mins = (+p[0]) * 60 + (+p[1]) + secs / 60;
    if (Number.isNaN(mins) || mins < 0) return null;
    return mins;
};

/**
 * Computes the median of an array of numbers.
 */
export const computeMedian = (arr: number[]): number => {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * GTFS route_type → human-readable mode name.
 * Covers base types (0–7, 11, 12) and the full HVT extended spec.
 */
export const getModeName = getGtfsModeName;

/**
 * Maps DayName to the corresponding GtfsCalendar field name.
 */
export const DAY_FIELD_MAP: Record<DayName, keyof GtfsCalendar> = {
    Monday: 'monday',
    Tuesday: 'tuesday',
    Wednesday: 'wednesday',
    Thursday: 'thursday',
    Friday: 'friday',
    Saturday: 'saturday',
    Sunday: 'sunday',
};

/**
 * One frequencies.txt row, in minutes from midnight.
 */
export interface FrequencyWindow {
    start: number;
    end: number;
    headwayMinutes: number;
}

/**
 * headway_secs below one minute is not valid scheduled service; such rows are
 * ignored everywhere frequencies.txt is read.
 */
export const MIN_FREQUENCY_HEADWAY_SECS = 60;

/**
 * Parses one frequencies.txt row into a window, or null when the row is not
 * usable (bad times, or headway_secs missing or under MIN_FREQUENCY_HEADWAY_SECS).
 * Route level (transit-phase1) and stop level (process-core) both use this, so
 * they agree on which rows exist, and so on the single-row rule below.
 */
export function parseFrequencyWindow(
    frequency: { start_time: string; end_time: string; headway_secs: string | number },
): FrequencyWindow | null {
    const start = t2m(frequency.start_time);
    const end = t2m(frequency.end_time);
    const headwaySecs = Number(frequency.headway_secs);
    if (start === null || end === null || !Number.isFinite(headwaySecs) || headwaySecs < MIN_FREQUENCY_HEADWAY_SECS) return null;
    return { start, end, headwayMinutes: headwaySecs / 60 };
}

/**
 * Some exporters (TransLoc: Coast RTA, Waco, Winter Park) write one
 * frequencies.txt row per scheduled trip: the window is that trip's own run
 * time and headway_secs is a meaningless value below it, so the literal
 * expansion (departures every headway while start <= t < end_time) invents
 * extra departures inside the window (#702, #706).
 *
 * A row is that single trip when the literal expansion gives no more than
 * SINGLE_TRIP_WINDOW_MAX_DEPARTURES and either
 * - the window equals the trip's stop_times span within
 *   SINGLE_TRIP_WINDOW_SPAN_TOLERANCE_MIN (#702), or
 * - the trip has only this one frequencies.txt row and the window runs at most
 *   SINGLE_TRIP_WINDOW_LAYOVER_MIN longer than the trip (#706: Winter Park
 *   TL-42's 90-minute windows over 85-minute runs).
 * The layover allowance is limited to single-row trips because a genuine
 * template trip with several rows can end on a short block of real service
 * (uga 922721: 17:30-18:00 every 15 over a 25-minute run).
 *
 * Shared by route-level (transit-phase1) and stop-level (process-core)
 * expansion so the two always agree.
 */
export const SINGLE_TRIP_WINDOW_SPAN_TOLERANCE_MIN = 1;
export const SINGLE_TRIP_WINDOW_LAYOVER_MIN = 5;
export const SINGLE_TRIP_WINDOW_MAX_DEPARTURES = 3;

export function isSingleTripFrequencyWindow(
    windowMinutes: number,
    generatedDepartures: number,
    tripSpanMinutes: number | undefined,
    tripFrequencyRowCount?: number,
): boolean {
    if (tripSpanMinutes === undefined || !Number.isFinite(tripSpanMinutes) || !Number.isFinite(windowMinutes)) return false;
    if (generatedDepartures <= 1 || generatedDepartures > SINGLE_TRIP_WINDOW_MAX_DEPARTURES) return false;
    const excess = windowMinutes - tripSpanMinutes;
    if (Math.abs(excess) <= SINGLE_TRIP_WINDOW_SPAN_TOLERANCE_MIN) return true;
    return tripFrequencyRowCount === 1 && excess > 0 && excess <= SINGLE_TRIP_WINDOW_LAYOVER_MIN;
}

/**
 * Departure times (minutes from midnight) generated by one frequencies.txt
 * row: every headway while `generated < end`, or only the window start when
 * the row is one scheduled trip (isSingleTripFrequencyWindow).
 */
export function expandFrequencyWindow(
    window: FrequencyWindow,
    tripSpanMinutes?: number,
    tripFrequencyRowCount?: number,
): number[] {
    const { start, end, headwayMinutes } = window;
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(headwayMinutes) || headwayMinutes <= 0 || end <= start) return [];
    const departures: number[] = [];
    for (let generated = start; generated < end; generated += headwayMinutes) departures.push(generated);
    if (isSingleTripFrequencyWindow(end - start, departures.length, tripSpanMinutes, tripFrequencyRowCount)) return departures.slice(0, 1);
    return departures;
}

/**
 * Departure times for every frequencies.txt row of one trip, with overlapping
 * rows deduplicated (#711): a departure generated by a later row inside an
 * earlier row's window (file order) is dropped, so two window sets describing
 * the same hours (uga M Milledge has 07:00-18:30 twice) do not stack.
 * Back-to-back and after-midnight rows still expand in full. Rows on
 * different trips are never merged (terrebonne-parish 21's offset vehicles
 * are real combined service).
 */
export function expandTripFrequencyWindows(
    windows: readonly FrequencyWindow[],
    tripSpanMinutes?: number,
): number[] {
    const departures: number[] = [];
    // The earlier row (file order) wins wherever rows overlap: its departures are
    // kept whole, and a later row only fills hours no earlier row covers. Rows on
    // one trip describe one vehicle pattern, so overlapping rows are alternative
    // descriptions of the same hours, not extra buses.
    windows.forEach((window, index) => {
        for (const generated of expandFrequencyWindow(window, tripSpanMinutes, windows.length)) {
            if (windows.slice(0, index).some(prior => generated >= prior.start && generated < prior.end)) continue;
            if (!departures.includes(generated)) departures.push(generated);
        }
    });
    return departures;
}
