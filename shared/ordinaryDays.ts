/**
 * CIV-7293: the day types a line runs on in its agency file's ordinary weeks, from the file's own ordinaryService (pipeline/ordinaryService.ts),
 * for the MCP. Packed as one number a line (1 weekdays, 2 Saturdays, 4 Sundays), since every agency's lines sit in one file.
 */
import { DAY_TYPES, type DayType } from './rules/days';

/** An agency file's ordinaryService as this reads it: each line's trips on a weekday, a Saturday and a Sunday. */
export type OrdinaryService = Record<string, { ordinary: readonly [weekday: number, saturday: number, sunday: number] }>;
/** The release's file: agency, line, day types. */
export type OrdinaryDaysFile = Record<string, Record<string, number>>;

/** A line with no ordinary trips on any day is left out: its file doesn't show what its ordinary service is. */
export const ordinaryDaysOf = (service: OrdinaryService): Record<string, DayType[]> =>
  Object.fromEntries(Object.entries(service).map(([line, { ordinary }]) => [line, DAY_TYPES.filter((_, i) => ordinary[i] > 0)] as const).filter(([, days]) => days.length));

export const packOrdinaryDays = (lines: Readonly<Record<string, readonly DayType[]>>): Record<string, number> =>
  Object.fromEntries(Object.entries(lines).map(([line, days]) => [line, DAY_TYPES.reduce((bits, day, i) => bits | (days.includes(day) ? 1 << i : 0), 0)]));

export const unpackOrdinaryDays = (lines: Readonly<Record<string, number>>): Record<string, DayType[]> =>
  Object.fromEntries(Object.entries(lines).map(([line, bits]) => [line, DAY_TYPES.filter((_, i) => bits & (1 << i))]));
