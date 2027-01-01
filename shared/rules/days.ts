/**
 * Every day list Atlas uses, in one place (rules audit 4.1, move 5): the three day types, the seven day names in
 * Monday-first and Sunday-first order, the GTFS calendar.txt day columns, short day labels, and a day type inside a
 * sentence. Imports nothing, so any bundle, the pipeline and the scripts can read it.
 */
export type DayName = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';
export type DayType = 'Weekday' | 'Saturday' | 'Sunday';

export const DAY_TYPES = ['Weekday', 'Saturday', 'Sunday'] as const satisfies readonly DayType[];

/** The day whose night holds a day's own early buses (CIV-7522): Saturday's 4 AM bus is in Friday's night. */
export const NIGHT_BEFORE: Record<DayType, DayType> = { Weekday: 'Weekday', Saturday: 'Weekday', Sunday: 'Saturday' };
/** The day after it, whose own early buses run in its night: Sunday's 4 AM bus is in Saturday's night. */
export const NIGHT_AFTER: Record<DayType, DayType> = { Weekday: 'Weekday', Saturday: 'Sunday', Sunday: 'Weekday' };

/** The day type of a day of the week numbered as Date.getDay() numbers it (0 Sunday to 6 Saturday). */
export function dayTypeOfDow(dow: number): DayType {
  if (dow === 0) return 'Sunday';
  if (dow === 6) return 'Saturday';
  return 'Weekday';
}
/** The day type of a service date (YYYY-MM-DD), read at noon UTC so no time zone moves it to another day. */
export const dayTypeOfDate = (ymd: string): DayType => dayTypeOfDow(new Date(`${ymd}T12:00:00Z`).getUTCDay());

/** The Monday of the calendar week a date is in (Monday to Sunday), both YYYY-MM-DD (YYYYMMDD: mondayOf, pipeline/ordinaryService.ts). */
export const weekMonday = (ymd: string): string => {
  const noon = Date.parse(`${ymd}T12:00:00Z`);
  return new Date(noon - ((new Date(noon).getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
};

export const ALL_DAYS: DayName[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAYS: DayName[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
/** The seven days Sunday first, so Date.getDay() indexes it. */
export const DAYS_SUNDAY_FIRST: DayName[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Short day labels, Monday first ("Mon–Fri"). */
export const SHORT_DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** "Mon–Thu", "Fri–Sat", "Mon–Thu, Sat": runs of consecutive days (0 = Monday), joined. */
export function weekDaysLabel(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const day of sorted) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === day - 1) run.push(day); else runs.push([day]);
  }
  if (sorted.length === 7) return 'Daily';
  return runs.map(run => run.length === 1 ? SHORT_DAY_LABELS[run[0]] : `${SHORT_DAY_LABELS[run[0]]}–${SHORT_DAY_LABELS[run[run.length - 1]]}`).join(', ');
}

/** GTFS calendar.txt day columns, Monday first as the file lists them. */
export const CALENDAR_DAY_FIELDS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
/** The same columns Sunday first, so Date.getDay() indexes it. */
export const CALENDAR_DAY_FIELDS_SUNDAY_FIRST = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
/** The five weekday columns. */
export const WEEKDAY_CALENDAR_FIELDS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const;

export const DAY_TO_TYPE: Record<DayName, DayType> = {
  Monday: 'Weekday', Tuesday: 'Weekday', Wednesday: 'Weekday',
  Thursday: 'Weekday', Friday: 'Weekday', Saturday: 'Saturday', Sunday: 'Sunday',
};

/**
 * A day type inside a sentence, from one place (CIV-1569). The rule: "weekday" is a common word and is lower case
 * mid-sentence; Saturday and Sunday are names and keep their capital.
 * - `dayPlural` for "on …": "on weekdays", "on Saturdays", "on Sundays" ("This route has no trips on Saturdays.",
 *   "Running on weekdays").
 * - `dayInSentence` for one day before a noun: "weekday midday", "Saturday schedules".
 * Labels that stand alone (pickers, "Weekday" as a heading, the export's "Saturday midday") keep the DayType as is.
 */
const DAY_PLURALS: Record<DayType, string> = { Weekday: 'weekdays', Saturday: 'Saturdays', Sunday: 'Sundays' };
const DAYS_IN_SENTENCE: Record<DayType, string> = { Weekday: 'weekday', Saturday: 'Saturday', Sunday: 'Sunday' };

export function dayPlural(day: DayType): string {
  return DAY_PLURALS[day];
}

export function dayInSentence(day: DayType): string {
  return DAYS_IN_SENTENCE[day];
}

export function isDayType(value: string): value is DayType {
  return value in DAY_PLURALS;
}

/** The days a part-week route runs on, in the words a card or page shows it: "Thu–Fri only", "Fri–Sat only". */
export function weekdayOnlyLabel(days: readonly DayName[]): string {
  return `${weekDaysLabel(days.map(day => ALL_DAYS.indexOf(day)))} only`;
}

/**
 * The weekdays a route runs on, from its Weekday rows' published weekdayDays (#710): the union over its directions and
 * patterns, Monday first. Undefined when any row carries none (older data, a full-week direction, or one with no steady
 * days), so one direction never speaks for the other (CIV-6757: Ontario Northland Hearst – Sudbury), or when the union is
 * the whole week.
 */
export function routeWeekdayDays(rows: readonly { weekdayDays?: readonly DayName[] }[]): DayName[] | undefined {
  if (rows.length === 0 || rows.some(row => !row.weekdayDays?.length)) return undefined;
  const union = new Set<DayName>(rows.flatMap(row => row.weekdayDays ?? []));
  return union.size >= WEEKDAYS.length ? undefined : WEEKDAYS.filter(day => union.has(day));
}

/** CIV-6757: every day a part-week route runs, for its label: the weekdays above, then the weekend days its rows name. */
export function routeRunDays(rows: readonly { weekdayDays?: readonly DayName[]; weekendDays?: readonly DayName[] }[]): DayName[] | undefined {
  const weekdays = routeWeekdayDays(rows);
  if (!weekdays) return undefined;
  const weekend = new Set<DayName>(rows.flatMap(row => row.weekendDays ?? []));
  return [...weekdays, ...ALL_DAYS.filter(day => weekend.has(day))];
}
