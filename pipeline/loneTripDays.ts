/**
 * CIV-7059 (Atlas-Internal#2206): the one-off trips a stop lists for a Weekday row are one day's trips. A one-off trip repeats on each
 * weekday it runs, so a trip timed 9:10 on two dates and 9:12 on the rest was listed as two (RTC 382 at Chauveau read 3 trips from
 * 9 AM to 3 PM where 2 leave). The day is the one the row's other figures read (its destination's representative weekday). A part of the day
 * the row has no trip in at the stop on that day keeps the trips of the one other weekday with the most, so no line goes missing.
 * Where the row's usual trips leave in that part of the day they stand in for the other days' one-off trip, as nothing else may say them
 * there: BC Ferries' 12:10 to Long Harbour leaves Swartz Bay every weekday, one-off on one of them, and SEPTA T5 to Elmwood-Island has
 * three trips after midnight and no line on the card but the one its one-off trip gave.
 */
import { PERIOD_KEYS, isHourInPeriod } from '../shared/rules/periods.js';

/** A line that keeps every weekday's one-off trips: at the stops named (every stop of the direction without them) and in the part of the day named (all of them without it). */
interface KeptLine { agency: string; route: string; dirId: string; stops?: readonly string[]; period?: string }
/**
 * Broome 28 at stop 2826: buses leave at 7:20, 7:50 and 8:00 on most weekdays, but the 7:50 is in no count (Atlas-Internal#2256), so
 * Wednesday's 8:20 is what keeps the card at 3 trips from 7 to 9 AM. It comes out with #2256's fix.
 * The others (Atlas-Internal#2284, Strategy 2026-12-24: a new wait more than a minute further from the timetable's middle gap than
 * today's doesn't ship): with one day's trips their wait reads further from the timetable than
 * before (Nanaimo 8 to VIU, 3 to 7 PM: 50 min became 60, where buses average 45). Each comes out as its cause is fixed there.
 * CTA 53 and VTA School 246: the card says only the one-off trips where 5 and 4 buses leave, so one weekday's would read 1 where every
 * weekday's read 2. They come out with CIV-7277, which took over CIV-7065.
 * UTA 750 to Ogden: every 60 would read "every 60, from 50", where no two trains are less than 60 min apart (CIV-7604).
 */
const KEEPS_EVERY_WEEKDAY: readonly KeptLine[] = [
  { agency: 'broome', route: '28', dirId: '1', stops: ['2826'] },
  { agency: 'nanaimo', route: '8', dirId: '1', period: 'pmPeak' },
  { agency: 'octa', route: '54', dirId: '1', period: 'pmPeak' },
  { agency: 'lavta', route: '15', dirId: '0', stops: ['882206', '882207'], period: 'midday' },
  { agency: 'westcat', route: 'J', dirId: '0', stops: ['791469'], period: 'amPeak' },
  { agency: 'go', route: 'LW', dirId: '0', stops: ['WR'], period: 'pmPeak' },
  {
    agency: 'septa', route: '63', dirId: '1', period: 'pmPeak',
    stops: [
      '24526', '24527', '24528', '24529', '24530', '24531', '24532', '24533', '24535', '24536', '24537', '199', '20749',
      '20750', '24538', '24539', '24540', '24541', '24542', '24543', '28300', '201', '24544', '28303', '24545', '24546',
      '24547', '24548', '28304', '24549', '24550', '95', '96', '11422', '24551', '24552', '24553', '24554',
    ],
  },
  { agency: 'victoria', route: '22A', dirId: '1', stops: ['101119'], period: 'midday' },
  {
    agency: 'beach-cities-transit', route: '102', dirId: '0', period: 'pmPeak',
    stops: ['5726735', '5726736', '5726737', '5726738', '5726739', '5726752', '5726753', '5726754', '5726757', '5726758', '5726759', '5726760', '5726761'],
  },
  { agency: 'cta', route: '53', dirId: '0', period: 'overnight' },
  { agency: 'vta', route: 'School 246', dirId: '1', period: 'pmPeak' },
  { agency: 'uta', route: '750', dirId: '0', stops: ['23073', '23076', '25330'], period: 'evening' },
];

/** The departures a stop lists: `oneDay`, but every weekday's in a part of the day a named line keeps. */
export function withKeptWeekdays(agency: string | undefined, route: string, dirId: string, stopId: string, every: readonly LoneDeparture[], oneDay: readonly number[]): readonly number[] {
  const line = KEEPS_EVERY_WEEKDAY.find(k => k.agency === agency && k.route === route && k.dirId === String(dirId) && (!k.stops || k.stops.includes(stopId)));
  if (!line) return oneDay;
  const kept = (mins: number) => line.period == null || periodOf(mins) === line.period;
  return [...new Set([...oneDay.filter(m => !kept(m)), ...every.map(d => d.mins).filter(kept)])].sort((a, b) => a - b);
}

/** One departure of a lone trip at a stop: whether its trip is alone on its pattern on the row's own weekday, and every weekday (0-4) it is. */
export interface LoneDeparture { mins: number; onRowDay: boolean; weekdays: ReadonlySet<number> }

export const periodOf = (mins: number): string => PERIOD_KEYS.find(key => isHourInPeriod(Math.floor(mins / 60), key)) ?? '';

/** The departures of one day at one stop, in each part of the day. `usual`: the row's other trips there on its own weekday; `standIn`: those of them listed in place of another day's one-off trip. */
export function oneDayDepartures(departures: readonly LoneDeparture[], usual: readonly number[], standIn: readonly number[] = []): number[] {
  const byPeriod = new Map<string, LoneDeparture[]>();
  for (const d of departures) byPeriod.set(periodOf(d.mins), [...(byPeriod.get(periodOf(d.mins)) ?? []), d]);
  const usualPeriods = new Set(usual.map(periodOf));
  const kept = [...byPeriod].flatMap(([period, all]) => {
    const own = all.filter(d => d.onRowDay);
    if (own.length > 0) return own;
    if (usualPeriods.has(period)) return standIn.filter(mins => periodOf(mins) === period).map(mins => ({ mins }));
    const onDay = [0, 1, 2, 3, 4].map(day => all.filter(d => d.weekdays.has(day)));
    return onDay.reduce((best, day) => (day.length > best.length ? day : best));
  });
  return [...new Set(kept.map(d => d.mins))].sort((a, b) => a - b);
}

const tallyOf = <T>(items: readonly T[]) => items.reduce((n, item) => n.set(item, (n.get(item) ?? 0) + 1), new Map<T, number>());

/**
 * The departures of a stop's usual weekday, in each part of the day (Strategy 2026-12-26, CIV-7059), from every weekday's. Usual is the list the
 * most weekdays share. Where none is shared by more days than another, it is the number of trips the most weekdays have, the smaller one on a tie.
 * A weekday with no bus in that part of the day isn't compared, so a Friday-only line keeps its trips.
 */
export function usualWeekdayDepartures(byWeekday: readonly (readonly number[])[]): number[] {
  const days = byWeekday.map(list => [...new Set(list)].sort((a, b) => a - b));
  return PERIOD_KEYS.flatMap(period => {
    const lists = days.map(list => list.filter(mins => periodOf(mins) === period)).filter(list => list.length > 0);
    const shared = tallyOf(lists.map(String)), most = Math.max(0, ...shared.values());
    const daysWith = (list: readonly number[]) => shared.get(String(list))!;
    const top = lists.filter(list => daysWith(list) === most);
    if (new Set(top.map(String)).size <= 1) return top[0] ?? [];
    const sizes = tallyOf(lists.map(list => list.length)), mostSize = Math.max(...sizes.values());
    const size = Math.min(...[...sizes].flatMap(([n, count]) => (count === mostSize ? [n] : [])));
    return lists.filter(list => list.length === size).reduce((best, list) => (daysWith(list) > daysWith(best) ? list : best));
  }).sort((a, b) => a - b);
}
