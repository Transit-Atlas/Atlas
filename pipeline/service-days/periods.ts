// Service periods: the week grid, the period split and the anchor block that narrows a period's vote. Split out of serviceDays.ts (CIV-4132).
import { DAY_NAMES, MIN_NEW_PERIOD_WEEKS, MIN_OLD_PERIOD_WEEKS, PERIOD_MAJORITY, PERIOD_LOOK_WEEKS, MIN_BLOCK_WEEKS, dayNumber, ymdOf, dayIndex } from './days.js';
import { type ServiceDay, type ServiceDayTable } from './types.js';

/**
 * #2093: the weeks of a period whose calendar.txt rows (those overlapping the week) are exactly the anchor week's, when
 * there are at least MIN_BLOCK_WEEKS of them; otherwise the period's weeks unchanged. A feed that lists each short
 * timetable as its own rows (Unitrans: fall service to Dec 4, finals week, winter break, each in its own rows, none
 * long enough to be a period of its own) then votes among the anchor's own timetable's weeks, not the break's.
 */
export function anchorBlockWeeks(table: ServiceDayTable, grid: WeekGrid, weeks: number[], anchorWeek: number): number[] {
  if (!table.ranges?.length || !weeks.includes(anchorWeek)) return weeks;
  const rowsOf = (w: number) => {
    const mon = grid.mondays[w];
    // A row counts for the week only where it runs on one of its days: HSR's Saturday rows that change on Sunday Nov 8
    // leave the week of Nov 2 the same timetable as the week before.
    const runs = (r: { start: number; end: number; flags: boolean[] }) => [0, 1, 2, 3, 4, 5, 6].some(i => mon + i >= r.start && mon + i <= r.end && r.flags[dayIndex(mon + i)]);
    return table.ranges!.filter(runs).map(r => r.id).sort().join('|');
  };
  const own = rowsOf(anchorWeek);
  const block = weeks.filter(w => rowsOf(w) === own);
  return block.length >= MIN_BLOCK_WEEKS && block.length < weeks.length ? block : weeks;
}

/** Weeks of the table as a grid: one row per Monday-Sunday week, a day's cell null when the table has no row for it. */
export interface WeekGrid {
  mondays: number[];
  cells: Array<Array<ServiceDay | null>>;
}

export function weekGrid(table: ServiceDayTable): WeekGrid {
  if (table.days.length === 0) return { mondays: [], cells: [] };
  const first = dayNumber(table.days[0].date);
  const last = dayNumber(table.days[table.days.length - 1].date);
  const firstMonday = first - dayIndex(first);
  const byDay = new Map(table.days.map(d => [dayNumber(d.date), d]));
  const mondays: number[] = [];
  const cells: Array<Array<ServiceDay | null>> = [];
  for (let m = firstMonday; m <= last; m += 7) {
    mondays.push(m);
    cells.push(DAY_NAMES.map((_, i) => byDay.get(m + i) ?? null));
  }
  return { mondays, cells };
}

/**
 * The table's periods and straddling weeks, by window week. The split also reads the history before
 * the window (CIV-1011, the manager 2026-10-27): with only the 7 days before the anchor in view, a
 * holiday fortnight at the window's start (a Dec 28 run: Dec 24 and 31 both holiday Thursdays) looked
 * like the period in force, and the map read the holiday (SEPTA weekdays at a third of their trips,
 * TriMet and King County's New Year's Day as a Friday). With the weeks before it in view, the
 * fortnight is a break inside the regular period. Votes and day selection still read the window only.
 */
export function windowPeriods(table: ServiceDayTable, grid: WeekGrid): { periods: number[][]; straddling: number[]; starts: number[] } {
  const own = () => { const split = splitPeriods(grid); return { ...split, starts: split.periods.map(ws => grid.mondays[ws[0]]) }; };
  if (!table.history?.length || grid.mondays.length === 0) return own();
  const full = weekGrid({ ...table, days: [...table.history, ...table.days] });
  const offset = full.mondays.indexOf(grid.mondays[0]);
  if (offset < 0) return own();
  const split = splitPeriods(full);
  const inWindow = (w: number) => w - offset >= 0 && w - offset < grid.mondays.length;
  const kept = split.periods.filter(ws => ws.some(inWindow));
  return {
    periods: kept.map(ws => ws.filter(inWindow).map(w => w - offset)),
    straddling: split.straddling.filter(inWindow).map(w => w - offset),
    // Where each period starts, history included: a day the window cuts off reads from there.
    starts: kept.map(ws => full.mondays[ws[0]]),
  };
}

export function mode(values: readonly string[]): { value: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: { value: string; count: number } | null = null;
  for (const [value, count] of counts) if (!best || count > best.count) best = { value, count };
  return best;
}

export interface ServicePeriodSplit {
  /** Mondays (YYYYMMDD) of the weeks each period holds, in order. */
  periods: string[][];
  /** Mondays of weeks that straddle a period change (part old, part new); never read. */
  straddling: string[];
}

/** The weeks (grid rows) at which one day of the week (Monday 0) switches to a new pattern and keeps it: the split's own test, per day. */
export function changeWeeks(grid: WeekGrid, d: number): Set<number> {
  const n = grid.mondays.length;
  const changes = new Set<number>();
  const sig = grid.cells.map(week => week[d]?.signature ?? null);
  for (let b = 1; b < n; b++) {
    if (sig[b] == null || sig[b - 1] == null) continue;
    const before = sig.slice(Math.max(0, b - PERIOD_LOOK_WEEKS), b).filter((s): s is string => s != null);
    const after = sig.slice(b, b + PERIOD_LOOK_WEEKS).filter((s): s is string => s != null);
    if (before.length < MIN_OLD_PERIOD_WEEKS || after.length < MIN_NEW_PERIOD_WEEKS) continue;
    const oldMode = mode(before)!;
    const newMode = mode(after)!;
    if (oldMode.value === newMode.value || sig[b] !== newMode.value || sig[b - 1] === newMode.value) continue;
    if (oldMode.count < before.length * PERIOD_MAJORITY || newMode.count < after.length * PERIOD_MAJORITY) continue;
    changes.add(b);
  }
  return changes;
}

/**
 * Splits the table into service periods (plan 3b rule 1). A period changes at a week when some day
 * of the week switches to a new pattern and keeps it: the weeks before mostly carry the old pattern
 * (at least MIN_OLD_PERIOD_WEEKS, PERIOD_MAJORITY of up to 4 weeks) and the weeks from the change
 * mostly carry the new one (at least MIN_NEW_PERIOD_WEEKS). All seven days are checked, because a
 * new schedule can keep the same weekday trips and change only the weekend (VTA, #1082). A one- or
 * two-week holiday, a bus-bridge weekend, a game day or service that alternates week by week does
 * not hold long enough, so it stays inside its period and loses the vote there. When days change
 * in neighbouring weeks (a schedule starting mid-week), the weeks between them straddle the change.
 */
function splitPeriods(grid: WeekGrid): { periods: number[][]; straddling: number[] } {
  const n = grid.mondays.length;
  const changes = new Set<number>(DAY_NAMES.flatMap((_, d) => [...changeWeeks(grid, d)]));
  // Neighbouring change weeks are one change; the weeks between the first and last straddle it.
  const sorted = [...changes].sort((a, b) => a - b);
  const straddling: number[] = [];
  const starts: number[] = [0];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] - sorted[j] <= 1) j++;
    for (let w = sorted[i]; w < sorted[j]; w++) straddling.push(w);
    starts.push(sorted[j]);
    i = j + 1;
  }
  const periods: number[][] = [];
  for (let k = 0; k < starts.length; k++) {
    const weeks: number[] = [];
    const stop = k + 1 < starts.length ? starts[k + 1] : n;
    for (let w = starts[k]; w < stop; w++) if (!straddling.includes(w)) weeks.push(w);
    if (weeks.length > 0) periods.push(weeks);
  }
  return { periods, straddling };
}

/** The table's service periods and straddling weeks, by Monday (exported for tests and the shadow report). */
export function splitServicePeriods(table: ServiceDayTable): ServicePeriodSplit {
  const grid = weekGrid(table);
  const { periods, straddling } = windowPeriods(table, grid);
  return {
    periods: periods.map(weeks => weeks.map(w => ymdOf(grid.mondays[w]))),
    straddling: straddling.map(w => ymdOf(grid.mondays[w])),
  };
}
