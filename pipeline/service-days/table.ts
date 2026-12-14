// buildServiceDayTable: the service_ids and trips per route for each real date around the anchor. Split out of serviceDays.ts (CIV-4132).
import { DAY_NAMES, WINDOW_DAYS_BEFORE, HISTORY_DAYS_BEFORE, WINDOW_WEEKS_AFTER, dayNumber, ymdOf, dayIndex, runningServices, calendarRowsAndChanges } from './days.js';
import { type ServiceDay, type ServiceDayTable, type ServiceDayTableInput } from './types.js';

/**
 * Builds the date-by-date service table (plan 3a). A service runs on a date when its calendar.txt
 * range covers the date and its weekday flag is set, unless calendar_dates removes it (type 2);
 * calendar_dates additions (type 1) run whatever their service's calendar row says. Unlike
 * servicesRunningOn (serviceDates.ts), additions are not filtered by day kind: the table records
 * the feed as published, and an odd day (a Sunday timetable on a holiday Wednesday) then loses the
 * vote in pickServiceWeek.
 */
export function buildServiceDayTable(input: ServiceDayTableInput): ServiceDayTable {
  const { calendar, calendarDates, trips, anchor } = input;
  const daysBefore = input.daysBefore ?? WINDOW_DAYS_BEFORE;
  const daysAfter = 7 * (input.weeksAfter ?? WINDOW_WEEKS_AFTER) - 1;

  const tripsByService = new Map<string, Map<string, number>>();
  for (const t of trips) {
    const byRoute = tripsByService.get(t.service_id) ?? new Map<string, number>();
    byRoute.set(t.route_id, (byRoute.get(t.route_id) ?? 0) + 1);
    tripsByService.set(t.service_id, byRoute);
  }
  const { rows, changesByDay } = calendarRowsAndChanges(calendar, calendarDates);

  const servicesOn = (n: number): string[] => runningServices(rows, changesByDay, n);
  const signatureOf = (services: readonly string[]): string => {
    const counts = new Map<string, number>();
    for (const id of services) for (const [route, k] of tripsByService.get(id) ?? []) counts.set(route, (counts.get(route) ?? 0) + k);
    return [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([r, k]) => `${r}:${k}`).join(',');
  };
  const hasService = (n: number): boolean => signatureOf(servicesOn(n)) !== '';

  // The feed's span: rows and additions of services that carry trips. Placeholder rows with no
  // weekday flag set do not extend it.
  const bearing = (id: string) => tripsByService.has(id);
  const spanDays: number[] = [];
  for (const r of rows) if (bearing(r.id) && r.flags.some(Boolean) && r.start <= r.end) spanDays.push(r.start, r.end);
  for (const [n, changes] of changesByDay) if (changes.some(c => c.add && bearing(c.id))) spanDays.push(n);
  const anchorDay = dayNumber(anchor);
  const empty: ServiceDayTable = { anchor, span: null, window: null, source: 'empty', days: [] };
  if (spanDays.length === 0) return empty;
  const lo = Math.min(...spanDays);
  const hi = Math.max(...spanDays);
  const span = { start: ymdOf(lo), end: ymdOf(hi) };

  // Places where service can start or stop: row starts and ends, additions, and the days next to
  // removals. Searching from these (7 days each) finds the first or last date with service without
  // walking a row to its far end (Clemson runs to 2050, #1040).
  const firstServiceFrom = (from: number): number | null => {
    const points = new Set<number>([from]);
    for (const r of rows) if (r.start >= from) points.add(r.start);
    for (const [n, changes] of changesByDay) if (n >= from) points.add(changes.some(c => c.add) ? n : n + 1);
    for (const p of [...points].sort((a, b) => a - b)) {
      for (let n = p; n < p + 7 && n <= hi; n++) if (n >= lo && hasService(n)) return n;
    }
    return null;
  };
  const lastServiceBefore = (before: number): number | null => {
    const points = new Set<number>([Math.min(before, hi)]);
    for (const r of rows) if (r.end <= before) points.add(r.end);
    for (const [n, changes] of changesByDay) if (n <= before) points.add(changes.some(c => c.add) ? n : n - 1);
    for (const p of [...points].sort((a, b) => b - a)) {
      for (let n = p; n > p - 7 && n >= lo; n--) if (n <= hi && hasService(n)) return n;
    }
    return null;
  };

  let start: number;
  let end: number;
  let source: ServiceDayTable['source'];
  const aheadEnd = anchorDay + daysAfter;
  const firstAhead = firstServiceFrom(Math.max(anchorDay, lo));
  if (firstAhead != null && firstAhead <= aheadEnd) {
    // The feed's service ends inside the 8 weeks when its last date with service is a whole week
    // or more before the window's end. The rows can run on past it with every date removed (SLO
    // Transit's main services, removed daily from Oct 20 to the 2027 row end), so this is read
    // from the dates, not the rows' end_date.
    const last = lastServiceBefore(Math.min(hi, aheadEnd));
    if (last != null && last <= aheadEnd - 7) {
      // Start earlier so the vote still covers up to 8 weeks of service, as for an archived zip,
      // and stop at the last date with service. Otherwise a holiday fortnight at the feed's end
      // outvotes the one or two regular weeks left (CIV-469; New Year's Day in History's winter
      // feed), and the empty weeks after the end read as a new, empty period.
      end = last;
      start = Math.max(lo, Math.min(anchorDay - daysBefore, last - daysAfter));
      source = 'anchor-feed-end';
    } else {
      end = Math.min(hi, aheadEnd);
      start = Math.max(lo, anchorDay - daysBefore);
      source = 'anchor';
    }
  } else if (firstAhead != null) {
    // Nothing runs in the 8 weeks from the anchor but service resumes later (a seasonal pause):
    // the first 8 weeks of service from then.
    start = firstAhead;
    end = Math.min(hi, firstAhead + daysAfter);
    source = 'first-weeks';
  } else {
    // Nothing runs from the anchor on (an archived zip read after it ended): its last 8 weeks.
    const last = lastServiceBefore(anchorDay - 1);
    if (last == null) return { ...empty, span };
    start = Math.max(lo, last - daysAfter);
    end = last;
    source = 'last-weeks';
  }

  const row = (n: number): ServiceDay => {
    const services = servicesOn(n);
    return { date: ymdOf(n), day: DAY_NAMES[dayIndex(n)], services, signature: signatureOf(services) };
  };
  const days: ServiceDay[] = [];
  for (let n = start; n <= end; n++) days.push(row(n));
  const history: ServiceDay[] = [];
  if (source === 'anchor' || source === 'anchor-feed-end') for (let n = Math.max(lo, anchorDay - HISTORY_DAYS_BEFORE); n < start; n++) history.push(row(n));
  const ranges = rows.filter(r => bearing(r.id) && r.flags.some(Boolean) && r.start <= r.end).map(r => ({ id: r.id, start: r.start, end: r.end, flags: r.flags }));
  return { anchor, span, window: { start: ymdOf(start), end: ymdOf(end) }, source, days, history, ranges };
}
