// CIV-6050: the one public-holiday list, by the agency's own province, state or region.
import { countryForRegion } from '../../shared/regionCountry.js';
import { dayNumber, dayIndex, ymdOf } from './days.js';

const MONDAY = 0;
const THURSDAY = 3;

/**
 * When a holiday falls: a fixed month and day; a weekday between two days of a month (the third Monday of February is the
 * Monday from the 15th to the 21st); or days after Easter Sunday (Good Friday is -2).
 */
type When =
  | { month: number; day: number }
  | { month: number; weekday: number; from: number; to: number }
  | { easter: number };

interface Holiday {
  name: string;
  when: When;
  /** The countries that keep it. Left out: all of them. */
  countries?: readonly string[];
  /** Only these provinces, states or regions of its countries. */
  only?: readonly string[];
  /** Every one but these. */
  except?: readonly string[];
}

const CANADA = 'Canada';
const US = 'United States';
const FRANCE = 'France';
const MEXICO = 'Mexico';

const monday = (month: number, from: number): When => ({ month, weekday: MONDAY, from, to: from + 6 });

const HOLIDAYS: readonly Holiday[] = [
  { name: "New Year's Day", when: { month: 1, day: 1 } },
  { name: 'Christmas Day', when: { month: 12, day: 25 } },

  { name: 'Family Day', countries: [CANADA], when: monday(2, 15), except: ['Quebec', 'Newfoundland', 'Newfoundland and Labrador', 'Northwest Territories', 'Nunavut', 'Yukon'] },
  { name: 'Good Friday', countries: [CANADA], when: { easter: -2 } },
  { name: 'Easter Monday', countries: [CANADA], when: { easter: 1 }, only: ['Quebec'] },
  { name: 'Victoria Day', countries: [CANADA], when: monday(5, 18), except: ['Newfoundland', 'Newfoundland and Labrador'] },
  { name: 'National Indigenous Peoples Day', countries: [CANADA], when: { month: 6, day: 21 }, only: ['Northwest Territories', 'Yukon'] },
  { name: 'Saint-Jean-Baptiste', countries: [CANADA], when: { month: 6, day: 24 }, only: ['Quebec'] },
  { name: 'Canada Day', countries: [CANADA], when: { month: 7, day: 1 } },
  { name: 'August long weekend', countries: [CANADA], when: monday(8, 1), except: ['Quebec', 'Newfoundland', 'Newfoundland and Labrador', 'Yukon'] },
  { name: 'Discovery Day', countries: [CANADA], when: monday(8, 15), only: ['Yukon'] },
  { name: 'National Day for Truth and Reconciliation', countries: [CANADA], when: { month: 9, day: 30 }, only: ['British Columbia', 'Manitoba', 'Northwest Territories', 'Nunavut', 'Prince Edward Island', 'Yukon'] },
  { name: 'Thanksgiving', countries: [CANADA], when: monday(10, 8) },
  { name: 'Remembrance Day', countries: [CANADA], when: { month: 11, day: 11 }, except: ['Ontario', 'Quebec'] },
  { name: 'Boxing Day', countries: [CANADA], when: { month: 12, day: 26 } },

  { name: 'Martin Luther King Jr. Day', countries: [US], when: monday(1, 15) },
  { name: "Presidents' Day", countries: [US], when: monday(2, 15) },
  { name: "Patriots' Day", countries: [US], when: monday(4, 15), only: ['Maine', 'Massachusetts'] },
  { name: 'Memorial Day', countries: [US], when: monday(5, 25) },
  { name: 'Juneteenth', countries: [US], when: { month: 6, day: 19 } },
  { name: 'Independence Day', countries: [US], when: { month: 7, day: 4 } },
  { name: 'Pioneer Day', countries: [US], when: { month: 7, day: 24 }, only: ['Utah'] },
  { name: 'Columbus Day', countries: [US], when: monday(10, 8) },
  { name: 'Veterans Day', countries: [US], when: { month: 11, day: 11 } },
  { name: 'Thanksgiving', countries: [US], when: { month: 11, weekday: THURSDAY, from: 22, to: 28 } },

  { name: 'Labour Day', countries: [CANADA, US], when: monday(9, 1) },

  { name: 'Good Friday', countries: [FRANCE], when: { easter: -2 }, only: ['Grand Est'] },
  { name: 'Easter Monday', countries: [FRANCE], when: { easter: 1 } },
  { name: 'Ascension', countries: [FRANCE], when: { easter: 39 } },
  { name: 'Whit Monday', countries: [FRANCE], when: { easter: 50 } },
  { name: 'Labour Day', countries: [FRANCE, MEXICO], when: { month: 5, day: 1 } },
  { name: 'Victory Day', countries: [FRANCE], when: { month: 5, day: 8 } },
  { name: 'National Day', countries: [FRANCE], when: { month: 7, day: 14 } },
  { name: 'Assumption', countries: [FRANCE], when: { month: 8, day: 15 } },
  { name: "All Saints' Day", countries: [FRANCE], when: { month: 11, day: 1 } },
  { name: 'Armistice Day', countries: [FRANCE], when: { month: 11, day: 11 } },
  { name: "Saint Stephen's Day", countries: [FRANCE], when: { month: 12, day: 26 }, only: ['Grand Est'] },

  { name: 'Constitution Day', countries: [MEXICO], when: monday(2, 1) },
  { name: "Benito Juárez's birthday", countries: [MEXICO], when: monday(3, 15) },
  { name: 'Independence Day', countries: [MEXICO], when: { month: 9, day: 16 } },
  { name: 'Revolution Day', countries: [MEXICO], when: monday(11, 15) },
];

/** Easter Sunday's day number (the Gregorian computus, Meeus/Jones/Butcher). */
function easterSunday(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return dayNumber(`${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`);
}

const keptIn = (h: Holiday, region: string | null | undefined): boolean => {
  if (!region) return true;
  if (h.countries && !h.countries.includes(countryForRegion(region) ?? '')) return false;
  return (!h.only || h.only.includes(region)) && !h.except?.includes(region);
};

const onDate = (when: When, n: number, year: number): boolean => {
  if ('easter' in when) return n === easterSunday(year) + when.easter;
  const ymd = ymdOf(n);
  if (Number(ymd.slice(4, 6)) !== when.month) return false;
  const day = Number(ymd.slice(6, 8));
  return 'day' in when ? day === when.day : day >= when.from && day <= when.to && dayIndex(n) === when.weekday;
};

/**
 * Whether a date (YYYYMMDD) is a public holiday in the agency's province, state or region (its config `region`), or in any
 * one of them when no region is given. The date itself only: a holiday that falls on a weekend is the weekend day.
 */
export function isPublicHoliday(ymd: string, region?: string | null): boolean {
  const n = dayNumber(ymd);
  const year = Number(ymd.slice(0, 4));
  return HOLIDAYS.some(h => keptIn(h, region) && onDate(h.when, n, year));
}

/**
 * Whether a weekday is a public holiday or the weekday kept for one that falls on the weekend: the Monday after (and for
 * two in a row, Christmas and Boxing Day, the Tuesday), or in the United States the Friday before a Saturday one.
 */
export function isHolidayWeekday(ymd: string, region?: string | null): boolean {
  if (isPublicHoliday(ymd, region)) return true;
  const n = dayNumber(ymd);
  const d = dayIndex(n);
  const holiday = (k: number) => isPublicHoliday(ymdOf(n + k), region);
  if (d === 0) return holiday(-1) || holiday(-2);
  if (d === 1) return holiday(-2) && holiday(-3);
  return d === 4 && countryForRegion(region ?? '') === US && holiday(1);
}

/** Whether a Monday-Sunday week (its Monday, YYYYMMDD) holds a public holiday of the region, or a weekday kept for one. */
export function weekHasHoliday(monday: string, region?: string | null): boolean {
  const n = dayNumber(monday);
  return [0, 1, 2, 3, 4, 5, 6].some(i => isHolidayWeekday(ymdOf(n + i), region));
}
