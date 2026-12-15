// pickServiceWeek: one real Monday-Sunday week voted from the table, with the two-week cycle reader. Split out of serviceDays.ts (CIV-4132).
import { type DayName } from '../../shared/rules/days.js';
import { DAY_NAMES, SHORT_PERIOD_DAYS, PERIOD_MAJORITY, MIN_VOTE_WEEKS, MIN_CYCLE_WEEKS_EACH, dayNumber, ymdOf, dayIndex } from './days.js';
import { type ServiceDay, type ServiceDayTable } from './types.js';
import { neverUsual } from './publicHolidays.js';
import { anchorBlockWeeks, weekGrid, windowPeriods, mode, type WeekGrid } from './periods.js';

export interface SkippedDate {
  date: string;
  day: DayName;
  /**
   * lost-vote: the date's trips differ from its day's usual pattern. period-change: its week straddles a period change.
   * holiday: a near-empty weekday of an anchor week read as it is (CIV-5981, skipAnchorWeekHolidays).
   */
  reason: 'lost-vote' | 'period-change' | 'holiday';
  detail: string;
}

export interface DayVote {
  /** The winning trips-per-route signature ('' = no service is usual on this day). */
  signature: string;
  /** Weeks of the period with that signature, and weeks with any row for this day. */
  weeks: number;
  of: number;
}

export interface ServiceWeek {
  /** Monday of the real week read; null when the period holds no whole week (a feed a few days long). */
  weekStart: string | null;
  /** The real date read for each day; null when the period has no such day (the day type stays empty). */
  dates: Record<DayName, string | null>;
  /** Service_ids running on each of those dates (empty when the date is null). */
  services: Record<DayName, string[]>;
  /** Days read from another date of the period because no whole week has every day on its usual pattern (rule 5). */
  substituted: DayName[];
  /** First and last table dates of the period read (null: empty table). */
  period: { start: string; end: string } | null;
  votes: Record<DayName, DayVote | null>;
  skipped: SkippedDate[];
}

const byDayName = <T>(f: (day: DayName, i: number) => T): Record<DayName, T> =>
  Object.fromEntries(DAY_NAMES.map((day, i) => [day, f(day, i)])) as Record<DayName, T>;

/**
 * The anchor week's vote when a day runs a two-week cycle in the period: the day has exactly two
 * signatures there, each on at least MIN_CYCLE_WEEKS_EACH weeks, and one of them falls on every
 * other week with no break (its weeks exactly two apart, every week between them present), with
 * the anchor's week inside that stretch or next to it. Kingston 60 runs on alternate Sundays; a
 * game day that repeats a week later, a holiday, or a third pattern breaks the cycle (CATA's
 * game-day Saturdays stay dropped). Null when there is no such cycle.
 */
function twoWeekCycle(grid: WeekGrid, weeks: readonly number[], anchorWeek: number, d: number): DayVote | null {
  const own = weeks.includes(anchorWeek) ? grid.cells[anchorWeek][d]?.signature : undefined;
  if (own == null) return null;
  const weeksBySig = new Map<string, number[]>();
  let present = 0;
  for (const w of weeks) {
    const c = grid.cells[w][d];
    if (!c) continue;
    present++;
    weeksBySig.set(c.signature, [...(weeksBySig.get(c.signature) ?? []), w]);
  }
  if (weeksBySig.size !== 2) return null;
  for (const ws of weeksBySig.values()) {
    if (ws.length < MIN_CYCLE_WEEKS_EACH || present - ws.length < MIN_CYCLE_WEEKS_EACH) return null;
  }
  for (const ws of weeksBySig.values()) {
    const everyOther = ws.every((w, i) => i === 0 || w - ws[i - 1] === 2);
    const between = Array.from({ length: ws[ws.length - 1] - ws[0] + 1 }, (_, i) => ws[0] + i);
    const unbroken = between.every(w => weeks.includes(w) && grid.cells[w][d] != null);
    if (everyOther && unbroken && anchorWeek >= ws[0] - 1 && anchorWeek <= ws[ws.length - 1] + 1) {
      return { signature: own, weeks: weeksBySig.get(own)!.length, of: present };
    }
  }
  return null;
}

/**
 * Picks one real week from the table (plan 3b, rules 1-5 and 7).
 *
 * 1. The service period in force on the anchor, read whole until its last day, so an old Saturday
 *    is never paired with new weekdays. A new timetable is never read before it starts (plan
 *    question 5, Ryan 2026-10-27: "why would we show anything other than what is running today").
 *    An anchor in the week a timetable changes reads the period its own day runs. With the anchor
 *    outside the table (an archived or not-yet-started feed), the nearest period.
 * 2. Each day of the week takes the signature seen on the most weeks of that period. When that
 *    vote is tied or thin (fewer than MIN_VOTE_WEEKS weeks of the day in the period), it goes to the
 *    period's signature seen on the most weeks of that day from the period's start to the table's
 *    end, so a one-off never beats a pattern that recurs (HSR 41: a two-Monday period tied a
 *    one-off 1:1, and the regular Monday continues after it); then to the signature
 *    seen nearest the anchor (the later date when two are equally near). A day on a two-week
 *    cycle in the period (two signatures, one on every other week with no break, the anchor's
 *    week inside it; see twoWeekCycle) takes the anchor week's own signature instead of the
 *    majority (Kingston 60, every other Sunday); rule 3 then reads a week of that same phase.
 * 3. The week read is the whole week of the period nearest the anchor where every day carries its
 *    vote (the later week on a tie). Days that lose the vote are logged as skipped: holidays, bus
 *    bridges, game days and break weeks, judged from the feed's own pattern only.
 * 4. Only whole weeks inside the feed's span and the table qualify, and straddling weeks never do.
 * 5. When no whole week has every day on its vote (a short feed), the whole week with the most
 *    such days is read and each other day reads the period's date nearest the anchor with its
 *    vote. A day with no date at all stays empty.
 * 6. CIV-6050: a public holiday, and every day of the weeks holding Christmas, New Year's Day and US
 *    Thanksgiving, never votes (neverUsual): Spokane's three identical break Wednesdays beat four ordinary
 *    ones that differ by a trip. A period with no other date of a day (its only Fridays are Dec 25 and Jan 1)
 *    reads the nearest other date of that day, and only a feed with none at all reads the holiday.
 * 7. Each day reads its own date, so per-day service_ids never stack and part-week routes stay
 *    part-week.
 */
export function pickServiceWeek(table: ServiceDayTable): ServiceWeek {
  const grid = weekGrid(table);
  const { periods, straddling, starts } = windowPeriods(table, grid);
  const emptyWeek: ServiceWeek = {
    weekStart: null, dates: byDayName(() => null), services: byDayName(() => []), substituted: [],
    period: null, votes: byDayName(() => null), skipped: [],
  };
  if (periods.length === 0) return emptyWeek;

  const anchorDay = dayNumber(table.anchor);
  const anchorMonday = anchorDay - dayIndex(anchorDay);
  const anchorWeek = (anchorMonday - grid.mondays[0]) / 7;

  // Rule 1: the period in force on the anchor. An anchor in a straddling week (the timetable
  // changes mid-week) reads the earlier period while its own day still runs the earlier pattern.
  let k = periods.findIndex(weeks => weeks[weeks.length - 1] >= anchorWeek);
  if (k < 0) k = periods.length - 1;
  if (k > 0 && periods[k][0] > anchorWeek && straddling.includes(anchorWeek)) {
    const d = dayIndex(anchorDay);
    const own = grid.cells[anchorWeek]?.[d]?.signature;
    const earlier = mode(periods[k - 1].map(w => grid.cells[w][d]?.signature).filter((s): s is string => s != null));
    if (own == null || own === earlier?.value) k--;
  } else if (k > 0 && periods[k][0] === anchorWeek) {
    // CIV-5879: a period whose change falls later in the anchor's own week (Winter Park's holiday Sunday, Dec 20, made the
    // week of Dec 14 its first week) hasn't started on the anchor. When every day of the week up to and including the
    // anchor's own runs as it did a week earlier (same trips and service_ids, history included), nothing has changed yet and the earlier period is
    // read, so the holiday is never read on Dec 15. A day with no date a week earlier, or one that differs, keeps the
    // period as it was (Winter Park's Jan 10: its Monday, Jan 4, already ran the new pattern).
    // Same trips and the same service_ids: VTA's new weekday rows start on Monday with the old trips (#1082), so its new
    // timetable has started even though only its weekend changes.
    const byDate = new Map([...(table.history ?? []), ...table.days].map(c => [dayNumber(c.date), `${c.signature}|${c.services.join(',')}`]));
    const monday = grid.mondays[anchorWeek];
    const unchanged = Array.from({ length: dayIndex(anchorDay) + 1 }, (_, d) => monday + d)
      .every(n => byDate.has(n) && byDate.has(n - 7) && byDate.get(n) === byDate.get(n - 7));
    if (unchanged) k--;
  }
  // #2093: within the period, the weeks that run the anchor week's own calendar.txt rows (when there are 2 or more).
  const weeks = anchorBlockWeeks(table, grid, periods[k], anchorWeek);
  const narrowed = weeks !== periods[k];
  const distance = (n: number) => Math.abs(n - anchorDay);
  /** Nearer the anchor first; on a tie, the later one. */
  const nearer = (a: number, b: number) => distance(a) - distance(b) || b - a;

  /** Rule 6: the dates of a day that may vote: the weeks' own that can be usual service, else the nearest other date of the day, else all of them. */
  const otherDates = new Map<DayName, ServiceDay>();
  const voting = byDayName((day, d): ServiceDay[] => {
    const cells = weeks.map(w => grid.cells[w][d]).filter((c): c is ServiceDay => c != null);
    const ordinary = cells.filter(c => !neverUsual(c.date));
    if (ordinary.length > 0 || cells.length === 0) return ordinary;
    const others = [...(table.history ?? []), ...table.days].filter(c => c.day === day && c.signature !== '' && !neverUsual(c.date));
    others.sort((a, b) => nearer(dayNumber(a.date), dayNumber(b.date)));
    if (others.length === 0) return cells;
    otherDates.set(day, others[0]);
    return [others[0]];
  });

  // Rule 2: the vote per day.
  const anchorInPeriod = weeks.includes(anchorWeek);
  const votes = byDayName((day, d): DayVote | null => {
    const cells = voting[day];
    if (cells.length === 0) return null;
    const cycle = anchorInPeriod ? twoWeekCycle(grid, weeks, anchorWeek, d) : null;
    if (cycle) return cycle;
    const counts = new Map<string, { weeks: number; nearest: number }>();
    for (const c of cells) {
      const n = dayNumber(c.date);
      const prev = counts.get(c.signature);
      counts.set(c.signature, { weeks: (prev?.weeks ?? 0) + 1, nearest: prev && nearer(prev.nearest, n) <= 0 ? prev.nearest : n });
    }
    const ranked = [...counts].sort(([, a], [, b]) => b.weeks - a.weeks || nearer(a.nearest, b.nearest));
    const tied = ranked.length > 1 && ranked[0][1].weeks === ranked[1][1].weeks;
    if (tied || cells.length < MIN_VOTE_WEEKS) {
      // The table's weeks of this day from the period's start on decide among the period's leading
      // signatures (only signatures seen in the period are candidates). Earlier periods are an older
      // timetable and do not count: VTA's archived zip has six different Thursdays in its last
      // period, and a bus bridge on Sep 10 (the period before) and Sep 17 must not win as a repeat.
      const inWindow = new Map<string, number>();
      for (const week of narrowed ? weeks.map(w => grid.cells[w]) : grid.cells.slice(weeks[0])) {
        const c = week[d];
        if (c && !neverUsual(c.date)) inWindow.set(c.signature, (inWindow.get(c.signature) ?? 0) + 1);
      }
      const top = cells.length < MIN_VOTE_WEEKS ? ranked : ranked.filter(([, v]) => v.weeks === ranked[0][1].weeks);
      top.sort(([sa, a], [sb, b]) => (inWindow.get(sb) ?? 0) - (inWindow.get(sa) ?? 0) || nearer(a.nearest, b.nearest));
      const [signature, best] = top[0];
      return { signature, weeks: best.weeks, of: cells.length };
    }
    const [signature, best] = ranked[0];
    return { signature, weeks: best.weeks, of: cells.length };
  });

  // Rule 2, short current period: a thin day whose only pattern is seen on no other week of the
  // table nor of the history before it, while the history repeats another pattern for that day, is a
  // one-off; the day reads the history's pattern (Embark 302: an extra Monday service on Oct 26, in
  // a period of 1.5 weeks because Friday changes on Nov 6). A day matching its history (the last days
  // of a timetable that still runs, Dutchess and Blacksburg) keeps its vote.
  const currentDays = weeks.reduce((n, w) => n + grid.cells[w].filter(c => c != null).length, 0);
  const historyFill = new Map<DayName, ServiceDay[]>();
  if (anchorInPeriod && currentDays < SHORT_PERIOD_DAYS && table.history?.length) {
    for (const [d, day] of DAY_NAMES.entries()) {
      const vote = votes[day];
      if (!vote || vote.of >= MIN_VOTE_WEEKS || otherDates.has(day)) continue;
      const tableWeeks = grid.cells.filter(week => week[d]?.signature === vote.signature).length;
      const past = table.history.filter(c => c.day === day);
      if (tableWeeks > 1 || past.some(c => c.signature === vote.signature)) continue;
      const usual = mode(past.map(c => c.signature));
      if (!usual || usual.count < 2 || usual.count < past.length * PERIOD_MAJORITY) continue;
      votes[day] = { signature: usual.value, weeks: usual.count, of: past.length };
      historyFill.set(day, past.filter(c => c.signature === usual.value));
    }
  }

  // Rules 3 and 4: the nearest whole week where every day carries its vote, counted in weeks from
  // the anchor's week (the later week on a tie).
  const matches = (w: number) => DAY_NAMES.filter((day, d) => grid.cells[w][d]?.signature === votes[day]?.signature).length;
  const whole = weeks.filter(w => grid.cells[w].every(c => c != null));
  const ranked = whole
    .map(w => ({ w, matched: matches(w) }))
    .sort((a, b) => b.matched - a.matched || Math.abs(a.w - anchorWeek) - Math.abs(b.w - anchorWeek) || b.w - a.w);
  const picked = ranked.length > 0 ? ranked[0].w : null;

  // A day of the period in force with no date in the window (its start lies in the history: an
  // anchor in a week the timetable changes mid-week) reads the period's latest date of that day.
  if (table.history?.length) {
    for (const day of DAY_NAMES) {
      if (votes[day]) continue;
      const own = table.history.filter(c => c.day === day && dayNumber(c.date) >= starts[k] && c.signature !== '');
      const latest = own[own.length - 1];
      if (!latest) continue;
      votes[day] = { signature: latest.signature, weeks: 1, of: 1 };
      historyFill.set(day, [latest]);
    }
  }

  // Rule 5: a day whose vote is not in the picked week reads the period's nearest date with it.
  const substituted: DayName[] = [];
  const chosen = byDayName((day, d): ServiceDay | null => {
    const vote = votes[day];
    if (!vote) return null;
    const own = picked != null ? grid.cells[picked][d] : null;
    if (otherDates.has(day)) {
      substituted.push(day);
      return otherDates.get(day)!;
    }
    if (own && own.signature === vote.signature) return own;
    let options = weeks.map(w => grid.cells[w][d]).filter((c): c is ServiceDay => c?.signature === vote.signature);
    // A one-off's usual pattern (above) is read from the table's nearest date with it, or from history.
    if (options.length === 0 && historyFill.has(day)) {
      options = grid.cells.map(week => week[d]).filter((c): c is ServiceDay => c?.signature === vote.signature);
      if (options.length === 0) options = historyFill.get(day)!;
    }
    options.sort((a, b) => nearer(dayNumber(a.date), dayNumber(b.date)));
    substituted.push(day);
    return options[0];
  });

  const skipped: SkippedDate[] = [];
  // Every week of the period, the ones the vote was narrowed past too (#2093): their dates still lost it (Humboldt's
  // Thanksgiving week runs extra calendar.txt rows, so it was left out of the vote, and it is still reported).
  for (const w of periods[k]) {
    DAY_NAMES.forEach((day, d) => {
      const c = grid.cells[w][d];
      const vote = votes[day];
      if (!c || !vote || c.signature === vote.signature) return;
      skipped.push({ date: c.date, day, reason: 'lost-vote', detail: `differs from the usual ${day} (seen on ${vote.weeks} of ${vote.of} weeks)` });
    });
  }
  const first = periods[k][0];
  const last = periods[k][periods[k].length - 1];
  for (const w of straddling) {
    if (w !== first - 1 && w !== last + 1) continue;
    DAY_NAMES.forEach((day, d) => {
      const c = grid.cells[w][d];
      if (c) skipped.push({ date: c.date, day, reason: 'period-change', detail: 'week straddles a change of schedule period' });
    });
  }
  skipped.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const periodDays = weeks.flatMap(w => grid.cells[w]).filter((c): c is ServiceDay => c != null);
  return {
    weekStart: picked != null ? ymdOf(grid.mondays[picked]) : null,
    dates: byDayName(day => chosen[day]?.date ?? null),
    services: byDayName(day => chosen[day]?.services ?? []),
    substituted,
    period: { start: periodDays[0].date, end: periodDays[periodDays.length - 1].date },
    votes,
    skipped,
  };
}
