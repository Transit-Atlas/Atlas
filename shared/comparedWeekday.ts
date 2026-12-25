/**
 * CIV-6866: which weekday each side of a schedule comparison counts a route's trips on, and whether the two counts can be compared.
 * The comparison picks the days (pipeline/comparedWeekday.ts); Studio's page and the MCP read them here. Older files carry neither
 * field and read as before.
 */
import { joinList } from './overflowText';
import { ALL_DAYS, type DayName } from './rules/days';

export interface CountedOn {
  /** The weekday the trips are counted on, only where it isn't the usual one or the days the route runs differ between the two weeks. */
  countedOn?: DayName;
  /** The weekdays the route runs in the week read: on a route in one week only, or where the two weeks' days differ. */
  runsOn?: DayName[];
}

/** Whether the two sides' trips are counted on different weekdays, so they are never compared. */
export const countedOnDifferentDays = (before: CountedOn | null, after: CountedOn | null): boolean =>
  !!before && !!after && (before.countedOn ?? null) !== (after.countedOn ?? null);

/** Weekdays in a sentence: "Friday", "Monday and Friday", "Monday to Thursday", "Monday, Wednesday and Friday". */
export function weekdaysInWords(days: readonly DayName[]): string {
  const at = days.map(day => ALL_DAYS.indexOf(day)).sort((a, b) => a - b);
  const inARow = at.length >= 3 && at[at.length - 1] - at[0] === at.length - 1;
  return inARow ? `${ALL_DAYS[at[0]]} to ${ALL_DAYS[at[at.length - 1]]}` : joinList(at.map(i => ALL_DAYS[i]));
}
