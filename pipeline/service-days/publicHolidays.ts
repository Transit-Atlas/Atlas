// CIV-6050: the dates the week picker never takes as usual service. The one holiday list for Canada and the United States.
import { dayNumber, dayIndex, ymdOf } from './days.js';

const MONDAY = 0;
const THURSDAY = 3;

export type HolidayCountry = 'Canada' | 'United States';

interface Holiday {
  name: string;
  /** Left out: both countries. */
  country?: HolidayCountry;
  month: string;
  /** The day of the month, or the first and last it can fall on with its weekday (Monday 0). */
  day: number | { weekday: number; from: number; to: number };
}

const HOLIDAYS: readonly Holiday[] = [
  { name: "New Year's Day", month: '01', day: 1 },
  { name: 'Martin Luther King Jr. Day', country: 'United States', month: '01', day: { weekday: MONDAY, from: 15, to: 21 } },
  { name: "Family Day, Presidents' Day", month: '02', day: { weekday: MONDAY, from: 15, to: 21 } },
  { name: 'Victoria Day', country: 'Canada', month: '05', day: { weekday: MONDAY, from: 18, to: 24 } },
  { name: 'Memorial Day', country: 'United States', month: '05', day: { weekday: MONDAY, from: 25, to: 31 } },
  { name: 'Canada Day', country: 'Canada', month: '07', day: 1 },
  { name: 'Independence Day', country: 'United States', month: '07', day: 4 },
  { name: 'Labour Day', month: '09', day: { weekday: MONDAY, from: 1, to: 7 } },
  { name: 'Thanksgiving, Columbus Day', month: '10', day: { weekday: MONDAY, from: 8, to: 14 } },
  { name: 'Thanksgiving', country: 'United States', month: '11', day: { weekday: THURSDAY, from: 22, to: 28 } },
  { name: 'Christmas Day', month: '12', day: 25 },
  { name: 'Boxing Day', country: 'Canada', month: '12', day: 26 },
];

/** Holidays whose whole Monday-Sunday week runs school-break or reduced service: Christmas, New Year's Day, US Thanksgiving. */
const breakHoliday = (ymd: string): boolean => {
  const monthDay = ymd.slice(4);
  return monthDay === '1225' || monthDay === '0101' || (ymd.slice(4, 6) === '11' && isPublicHoliday(ymd));
};

/**
 * Whether a date (YYYYMMDD) is a public holiday in the country, or in either one when no country is given. The week
 * picker gives none: on an ordinary day the other country's holiday only leaves one date out of the vote.
 */
export function isPublicHoliday(ymd: string, country?: HolidayCountry): boolean {
  const day = Number(ymd.slice(6, 8));
  return HOLIDAYS.some(h => h.month === ymd.slice(4, 6) && (!country || !h.country || h.country === country)
    && (typeof h.day === 'number' ? h.day === day : day >= h.day.from && day <= h.day.to && dayIndex(dayNumber(ymd)) === h.day.weekday));
}

/** Whether a date is never usual service: a public holiday, or any day of a week holding Christmas, New Year's Day or US Thanksgiving. */
export function neverUsual(ymd: string): boolean {
  if (isPublicHoliday(ymd)) return true;
  const n = dayNumber(ymd);
  const monday = n - dayIndex(n);
  return [0, 1, 2, 3, 4, 5, 6].some(i => breakHoliday(ymdOf(monday + i)));
}
