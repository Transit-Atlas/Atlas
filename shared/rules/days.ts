/**
 * Every day list Atlas uses, in one place (rules audit 4.1, move 5): the three day types, the seven day names in
 * Monday-first and Sunday-first order, the GTFS calendar.txt day columns, short day labels, and a day type inside a
 * sentence. Imports nothing, so any bundle, the pipeline and the scripts can read it.
 */
export type DayName = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';
export type DayType = 'Weekday' | 'Saturday' | 'Sunday';

export const DAY_TYPES = ['Weekday', 'Saturday', 'Sunday'] as const satisfies readonly DayType[];

/** The day type of a day of the week numbered as Date.getDay() numbers it (0 Sunday to 6 Saturday). */
export function dayTypeOfDow(dow: number): DayType {
  if (dow === 0) return 'Sunday';
  if (dow === 6) return 'Saturday';
  return 'Weekday';
}

export const ALL_DAYS: DayName[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAYS: DayName[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
/** The seven days Sunday first, so Date.getDay() indexes it. */
export const DAYS_SUNDAY_FIRST: DayName[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Short day labels, Monday first ("Mon–Fri"). */
export const SHORT_DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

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

/**
 * Short day runs in words, Monday first: consecutive days read as one run ("Mon–Thu"), single
 * days stand alone, runs join with ", " ("Mon, Wed–Fri"), from SHORT_DAY_LABELS. Empty input
 * reads ''. The form the on-demand hours already used (shared/onDemandAvailability weekDaysLabel).
 */
export function dayRunLabel(days: readonly DayName[]): string {
  const indexes = [...new Set(days.map(day => ALL_DAYS.indexOf(day)))].filter(index => index >= 0).sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const index of indexes) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === index - 1) run.push(index); else runs.push([index]);
  }
  return runs.map(run => run.length === 1 ? SHORT_DAY_LABELS[run[0]] : `${SHORT_DAY_LABELS[run[0]]}–${SHORT_DAY_LABELS[run[run.length - 1]]}`).join(', ');
}

/** The weekdays a part-week route runs on, in the words a card or page shows it: "Thu–Fri only". */
export function weekdayOnlyLabel(days: readonly DayName[]): string {
  return `${dayRunLabel(days)} only`;
}

/**
 * The weekdays a route runs on, from its rows' published weekdayDays (#710): the union over its
 * directions and patterns, Monday first. Undefined when no row carries the field (older data, or
 * a full-week route, which publishes none) or when the union is the whole week.
 */
export function routeWeekdayDays(rows: readonly { weekdayDays?: readonly DayName[] }[]): DayName[] | undefined {
  const union = new Set<DayName>();
  for (const row of rows) for (const day of row.weekdayDays ?? []) union.add(day);
  if (union.size === 0 || union.size >= WEEKDAYS.length) return undefined;
  return WEEKDAYS.filter(day => union.has(day));
}
