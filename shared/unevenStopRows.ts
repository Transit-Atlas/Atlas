/**
 * CIV-7566 (Strategy, 2026-12-25; Ryan's December 11 pick on CIV-4883, one evenness test everywhere): a stop card line whose buses don't come evenly never
 * says one number. It gives the usual wait to the longest one, as the stop's combined figure does (#1667), or its trips where it has under four buses or the range rule shows none.
 */
import type { TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { frequencyShown } from './frequencyDisplay';
import { stopRowHeadway, stopRowRangeLow, type StopBranch } from './stopRowFigures';
import type { UnevenAtStop, UnevenFill } from './unevenStops';

/** What a line's number is tested on: the stop's marks for its row, and whether the number is its destination's (every bus going there) or its own. */
export interface UnevenMarks { marks?: UnevenAtStop; readsToward?: boolean; /** How many rows with buses here the line stands for. */ served?: number; /** Its route and direction. */ dirKey?: string }

/**
 * Whether buses to the same last stop whose sign has no line on this card make the line come evenly for its number: then it keeps it, since a range would name
 * a gap where a bus comes (NJ Transit 400 at 11525, weekday midday: "every 60", its 11:02 signed "Philadelphia Belmwr Ind Pk"). Where such a sign has a
 * line of its own, the card already shows those buses, so they don't count (Strategy, 2026-12-26). A line with only its trips is one too (Milton 2 at MI2030,
 * weekday midday: the 12:51 reads "1 trip from 12–1 PM").
 */
function filledByUnlisted(fill: UnevenFill | undefined, shown: number, listed: ReadonlySet<string>): boolean {
  if (!fill) return false;
  const unlisted = fill.signs.reduce((choice, sign, i) => (listed.has(sign) ? choice : choice + 2 ** i), 0);
  return fill.passes.some(([choice, upTo]) => choice === unlisted && shown > upTo);
}

/** Tests each line's number, last of all, on the buses it was read from. Lines with words have no number to test; lines with a range already are left alone. */
export function testStopRows(rows: Iterable<StopBranch & UnevenMarks>, period: PeriodKey): void {
  if (period === 'overnight') return;
  const lines = [...rows], listed = new Map<string, Set<string>>();
  for (const row of lines) if (row.headsign) (listed.get(row.dirKey ?? '') ?? listed.set(row.dirKey ?? '', new Set()).get(row.dirKey ?? '')!).add(row.headsign);
  for (const row of lines) {
    const mark = (row.readsToward ? row.marks?.toward : row.marks?.own)?.[period];
    const shown = stopRowHeadway(row, period);
    if (!mark || shown == null || stopRowRangeLow(row, period) != null) continue;
    // A line that stands for two rows under one sign counts both rows' buses, and the marks are one row's, so it keeps its number (CTA Green Line to Harlem:
    // two branches of 12 trains make one every 10 min). Its destination's marks weigh every bus going there.
    if (!row.readsToward && (row.served ?? 0) > 1) continue;
    if (mark.upTo != null && shown > mark.upTo) continue;
    if (filledByUnlisted(mark.fill, shown, listed.get(row.dirKey ?? '') ?? new Set())) continue;
    // Never faster than the number it had.
    const low = Math.max(mark.low, Math.round(shown)), { longest } = mark;
    // Where the shared range rule shows none (Brampton 20, weekday midday: 25 and 255), the longest wait alone would be no frequency either, so its trips show.
    row.uneven = mark.low > 0 && frequencyShown(low, longest)?.top != null ? { low, longest } : 'no number';
  }
}

/** Every route's rows tested, on the number each ends up with: after today's number is kept where leaving out ending buses would lower it (CIV-7591). */
export function testRoutes<R extends { branches: StopBranch[] }>(routes: readonly R[], period: TimePeriod): R[] {
  return routes.map(route => {
    if (!route.branches.some(b => b.unevenTest)) return route;
    const rows = route.branches.map(({ unevenTest, ...b }) => ({ ...b, ...unevenTest }));
    if (period !== 'all') testStopRows(rows, period);
    return { ...route, branches: rows.map(({ marks: _marks, readsToward: _toward, served: _served, dirKey: _dir, ...b }) => b) };
  });
}
