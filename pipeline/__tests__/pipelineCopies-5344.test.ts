import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getActiveServiceIds } from '../activeServiceIds.js';
import { servicesListedOn } from '../feedCompare.js';
import { tripsByDate } from '../historyRefQuality.js';
import { serviceWeekdays, servicesWithoutRunningDates } from '../tripFlags.js';
import { samePlace } from '../vehiclePatterns.js';
import { metresBetween } from '../../shared/geoDistance.js';
import { PERIOD_KEYS } from '../../shared/rules/periods.js';
import type { GtfsCalendar, GtfsCalendarDate } from '../../types/gtfs.js';

// CIV-5344: pipeline copies folded into their shared sources, and dead exports removed. Every expected value below was
// computed from the code as it was BEFORE the fold (the old formula or the old function run on these inputs), so the
// fold changes no output. Not folded (not bit-identical, so left as they were): sharedStretch.ts haversineKm
// (12742 * asin vs metresBetween / 1000), convergingOrigins.ts metersBetween (d * PI / 180 vs d * (PI / 180)) and
// representativeWeek.ts calendarYmdToDate (parseInt of a short date is NaN, ymdToDate's Number of it is 0).

const cal = (service_id: string, days: string, start_date: string, end_date: string): GtfsCalendar => {
  const on = (d: string) => (days.includes(d) ? '1' : '0');
  return {
    service_id,
    monday: on('mo'), tuesday: on('tu'), wednesday: on('we'), thursday: on('th'),
    friday: on('fr'), saturday: on('sa'), sunday: on('su'),
    start_date, end_date,
  };
};
const added = (service_id: string, date: string): GtfsCalendarDate => ({ service_id, date, exception_type: '1' });
const removed = (service_id: string, date: string): GtfsCalendarDate => ({ service_id, date, exception_type: '2' });
const trips = (service: string, n: number) => Array.from({ length: n }, () => ({ service_id: service }));
const source = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

describe('great-circle metres: vehiclePatterns reads the shared metresBetween (same bits as its old local formula)', () => {
  // [lat, lon] pairs and the metres the old vehiclePatterns `metres` returned for them.
  const OLD: Array<[[number, number], [number, number], number]> = [
    [[43.6453, -79.3806], [43.6709, -79.3857], 2876.004587845319],
    [[40.758, -73.9855], [40.7527, -73.9772], 914.3707834080415],
    [[51.5031, -0.1132], [51.501, -0.1246], 822.9036849541693],
    [[-33.8832, 151.206], [-33.8732, 151.207], 1115.7748664368937],
    [[48.8809, 2.3553], [48.8584, 2.347], 2574.4841846043873],
    [[45.5017, -73.5673], [45.5019, -73.57], 211.59658266074294],
    [[43, -79], [43.0022, -79], 244.62883861824918],
    [[43, -79], [43.0023, -79], 255.7483312822841],
    [[0, 0], [0, 0], 0],
  ];

  it('metresBetween equals the old result to the last digit on real coordinate pairs', () => {
    for (const [a, b, metres] of OLD) {
      expect(metresBetween({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] })).toBe(metres);
    }
  });

  it('samePlace keeps its 250 m line: 244.6 m is one place, 255.7 m is not', () => {
    const places = {
      coords: new Map([
        ['a', { lat: 43, lon: -79 }], ['near', { lat: 43.0022, lon: -79 }], ['far', { lat: 43.0023, lon: -79 }],
        ['u', { lat: 45.5017, lon: -73.5673 }], ['v', { lat: 45.5019, lon: -73.57 }],
      ]),
    };
    expect(samePlace('a', 'near', places)).toBe(true);
    expect(samePlace('a', 'far', places)).toBe(false);
    expect(samePlace('u', 'v', places)).toBe(true);
    expect(samePlace('a', 'zzz', places)).toBe(false);
  });
});

describe('calendar day columns: tripFlags reads CALENDAR_DAY_FIELDS', () => {
  it('serviceWeekdays keys each service by the weekdays it runs, Monday first, plus the weekday of added dates', () => {
    const w = serviceWeekdays({
      calendar: [cal('W', 'mo tu we th fr', '20260101', '20261231'), cal('E', 'sa su', '20260101', '20261231'), cal('M', 'mo we', '20260101', '20261231')],
      // 20261108 is a Sunday, 20261111 a Wednesday.
      calendarDates: [added('Z', '20261108'), added('M', '20261111'), removed('W', '20261110')],
    });
    expect([...w.entries()]).toEqual([['W', 'days:1111100'], ['E', 'days:0000011'], ['M', 'days:1010000'], ['Z', 'days:0000001']]);
  });

  it('servicesWithoutRunningDates reads all seven columns, with the start-before-end rule', () => {
    const gtfs = {
      trips: [...trips('W', 1), ...trips('SU', 1), ...trips('ZERO', 1), ...trips('NONE', 1), ...trips('BACKWARDS', 1), ...trips('ADDED', 1)].map((t, i) => ({ ...t, trip_id: `t${i}` })),
      calendar: [
        cal('W', 'mo', '20260101', '20261231'),
        cal('SU', 'su', '20260101', '20261231'),
        cal('ZERO', '', '20260101', '20261231'),
        cal('BACKWARDS', 'we', '20261231', '20260101'),
      ],
      calendarDates: [added('ADDED', '20260301')],
    };
    expect([...servicesWithoutRunningDates(gtfs as never)].sort()).toEqual(['BACKWARDS', 'NONE', 'ZERO']);
  });
});

describe('weekday calendar columns: getActiveServiceIds reads WEEKDAY_CALENDAR_FIELDS', () => {
  // Brandon Transit (#751): A runs Mon/Thu/Fri, B runs Tue/Wed; each Friday swaps A for B.
  const calendar = [cal('A', 'mo th fr', '20261008', '20261227'), cal('B', 'tu we', '20261008', '20261227')];
  const swapped = ['20261016', '20261023', '20261030', '20261106', '20261113', '20261120', '20261204', '20261211', '20261218'];
  const calendarDates = [...swapped.flatMap(d => [removed('A', d), added('B', d)]), added('H', '20261012')];

  it('a weekday service added where the weekday service was removed runs', () => {
    expect([...getActiveServiceIds(calendar, calendarDates, 'Friday', '20261116')]).toEqual(['B']);
    expect([...getActiveServiceIds(calendar, calendarDates, 'Thursday', '20261116')]).toEqual(['A']);
  });

  it('a Saturday-only service added on a weekday is not a weekday replacement', () => {
    const rows = [cal('A', 'mo th fr', '20261008', '20261227'), cal('S', 'sa', '20261008', '20261227')];
    const dates = swapped.flatMap(d => [removed('A', d), added('S', d)]);
    expect([...getActiveServiceIds(rows, dates, 'Friday', '20261116')]).toEqual([]);
  });

  it('a Saturday addition still needs a Saturday service, a Sunday one a Sunday service', () => {
    const rows = [cal('SA', 'sa', '20261008', '20261227'), cal('SU', 'su', '20261008', '20261227'), cal('WK', 'mo tu we th fr', '20261008', '20261227')];
    const saturdays = ['20261017', '20261024', '20261031', '20261107', '20261114', '20261121', '20261128'];
    const sat = saturdays.flatMap(d => [removed('SA', d), added('WK', d), added('SU', d)]);
    expect([...getActiveServiceIds(rows, sat, 'Saturday', '20261116')]).toEqual([]);
    const sundays = ['20261018', '20261025', '20261101', '20261108', '20261115', '20261122', '20261129'];
    const sun = sundays.flatMap(d => [removed('SU', d), added('WK', d), added('SA', d)]);
    expect([...getActiveServiceIds(rows, sun, 'Sunday', '20261116')]).toEqual([]);
  });
});

describe('day-name to calendar column: feedCompare reads DAY_FIELD_MAP', () => {
  const rows = {
    calendar: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map(d => cal(d.toUpperCase(), d, '20261101', '20261231')),
    calendarDates: [added('EXTRA', '20261111'), removed('WE', '20261111'), added('LATER', '20261112')],
    calendarSynthesized: false,
  };

  it('lists the one service per weekday, and applies the date additions and removals', () => {
    // 20261109 is a Monday.
    const days = ['20261109', '20261110', '20261111', '20261112', '20261113', '20261114', '20261115'];
    expect(days.map(d => [...servicesListedOn(rows, d)])).toEqual([['MO'], ['TU'], ['EXTRA'], ['TH', 'LATER'], ['FR'], ['SA'], ['SU']]);
  });

  it('a synthesized calendar lists only the date additions', () => {
    expect([...servicesListedOn({ ...rows, calendarSynthesized: true }, '20261111')]).toEqual(['EXTRA']);
  });
});

describe('UTC day numbers: historyRefQuality reads service-days dayNumber and ymdOf', () => {
  it('counts trips per date across a leap-day month end', () => {
    const byDate = tripsByDate({
      calendar: [cal('W', 'mo tu we th fr', '20240227', '20240302'), cal('E', 'sa su', '20240227', '20240302')],
      calendarDates: [],
      trips: [...trips('W', 3), ...trips('E', 2)],
    });
    expect([...byDate.entries()]).toEqual([['20240227', 3], ['20240228', 3], ['20240229', 3], ['20240301', 3], ['20240302', 2]]);
  });

  it('counts trips per date across a year end, with an added and a removed date', () => {
    const byDate = tripsByDate({
      calendar: [cal('W', 'mo tu we th fr', '20251230', '20260103'), cal('E', 'sa su', '20251230', '20260103')],
      calendarDates: [removed('W', '20260101'), added('E', '20260101'), added('E', '20260105')],
      trips: [...trips('W', 3), ...trips('E', 2)],
    });
    expect([...byDate.entries()]).toEqual([
      ['20251230', 3], ['20251231', 3], ['20260101', 2], ['20260102', 3], ['20260103', 2],
      ['20260104', 0], ['20260105', 2],
    ]);
  });
});

describe('period keys: stretchDirections reads PERIOD_KEYS', () => {
  it('PERIOD_KEYS is the six keys, in the order its old hand-typed list had', () => {
    expect([...PERIOD_KEYS]).toEqual(['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight']);
  });
});

describe('the folds and removals stay done (no private copy, no dead export)', () => {
  it('removed dead code is gone', () => {
    expect(existsSync(resolve(__dirname, '../transit-spacing.ts'))).toBe(false);
    const barrel = source('transit-logic.ts');
    for (const name of ['calculateStopSpacing', 'calculateTiers', 'm2t', 'transit-spacing']) expect(barrel).not.toContain(name);
    expect(source('transit-utils.ts')).not.toContain('m2t');
    expect(source('transit-phase2.ts')).not.toContain('calculateTiers');
    expect(source('utils.ts')).not.toContain('formatDistance');
    expect(source('releaseDiffRules.ts')).not.toContain('GATE_PERIODS');
    expect(source('releaseDiffRules.ts')).toContain('GATE_DAYS');
  });

  it('no file types out a day, period or distance list the shared modules own', () => {
    const DAY_LIST = /'monday',\s*'tuesday'/;
    expect(source('tripFlags.ts')).not.toMatch(DAY_LIST);
    expect(source('activeServiceIds.ts')).not.toMatch(DAY_LIST);
    expect(source('stretchDirections.ts')).not.toMatch(/'amPeak',\s*'midday'/);
    expect(source('feedCompare.ts')).not.toContain('DOW_FIELD');
    expect(source('vehiclePatterns.ts')).not.toContain('12742000');
    const quality = source('historyRefQuality.ts');
    expect(quality).not.toContain('Date.UTC');
    expect(quality).not.toContain('getUTCFullYear');
  });
});
