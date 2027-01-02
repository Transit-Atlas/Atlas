import type { UnevenMarks } from './unevenStopRows';
import type { TimePeriod } from './cardTypes';
import { metricValueForPeriod, type HeadwayMetric } from './routeFacts';
import { frequencyShown } from './frequencyDisplay';
import { waitFitsEvery } from './stopEdges';

/**
 * The stop card's row type and its figures: which number a row, the route line and the ordering read (split from stopRoutes.ts, output
 * unchanged; that file still exports them).
 */
export interface StopBranch {
  rKey: string;
  headsign: string | null;
  /** CIV-5426 (#1623): the row's last stop (its end stop where set), for a destination where the feed's headsign names none. */
  endStopId?: string;
  /** CIV-5426: that stop's name where the layer has it (the map's stop points), so the card can name the destination. */
  endStopName?: string;
  /** CIV-7795: the row is a loop that ends at the stop being read, and its sign names no place. */
  loopsHere?: true;
  /** The route's departures at the stop, pooled across its patterns where they share it (CIV-82). */
  service: HeadwayMetric;
  /** The branch's own value for the period, as its route card row shows it (CIV-918). */
  rowHeadway?: number | null;
  directionId: number;
  /** #934: part-period wording shown in place of a number, as on the route card's row. */
  periodText?: string;
  estimatedMinutes?: readonly number[]; // CIV-6221: periodText's clock times Atlas worked out (minutes); the card marks these 'about'
  /**
   * CIV-1251 row 8: where the stop is on the direction's shared stretch (two or more of its destinations serve it) and that
   * stretch starts late or ends early, its own words and spacing for the stop card's Shared stretch row, as the route card.
   */
  sharedEdge?: { text: string; every: number; /** CIV-6221: as estimatedMinutes, for the text. */ estimated?: readonly number[] };
  /** CIV-7588: the direction's longest wait here, where the shared stretch's change of pace doesn't hold: the line then has a number only if every wait fits it. */
  sharedOffPace?: number;
  /** CIV-7605: this direction's Shared stretch line keeps its words here, by name (KEPT_SHARED_LINES). */
  sharedKept?: true;
  /** CIV-7605: what the Shared stretch line says where its change of pace doesn't hold here and one of the direction's buses has no line of its own: every bus's trips and hours. */
  sharedTripsText?: string;
  /** CIV-7605: this direction's Shared stretch line has no number here, by name (dropUnevenSharedLines). */
  sharedNumberLeftOut?: true;
  /** CIV-7605: its own buses here are fewer than the trips it named, which counted another destination's too. */
  tripsFell?: true;
  /** CIV-7605: its buses start too late here for a number alone, and no start time holds: its trips. */
  startsLate?: true;
  /** CIV-7588: this row's slowdown was left out here; the longest wait of its own buses and of the direction's (StopEdgesByPeriod.offPaceWaits). */
  paceLeftOut?: readonly [own: number, all: number];
  /** CIV-7588: the number this row lost because its own buses wait longer (dropNumbersThatDontFit): the route line is still compared with it. */
  numberLeftOut?: number;
  /** CIV-7605: its number was taken off because its own buses wait longer, so its 1 or 2 buses still give their own hours (dropWaitsOfFewBuses). */
  waitLeftOut?: true;
  /**
   * CIV-1764 (DECISIONS 2026-10-31, #1267): Overnight on data with the night verdict. The row shows exactly what the route card's
   * Overnight row shows (rowHeadway: the route's Night Service number on a lit row of a passing direction, else none), never the
   * stop's own 2-6 AM departures, so the stop card cannot say "every 71" beside Night Service 30 (TTC 301).
   */
  overnightCard?: true;
  /** CIV-3928: the stop's value counts only this destination's buses (RouteProperties.stopValuesOwnDestination). */
  ownDestinationStop?: true;
  /**
   * #1667 (Ryan, 2026-11-21, "1"): where patterns share the stop unevenly, the merged list's typical wait, the low end of a
   * range whose top is the stop's value (its longest gap): MBTA 16 at Columbia Rd @ Seaver St, PM peak, every 11-21.
   */
  rangeLow?: number;
  /** CIV-7604: rangeLow counts another destination's buses too, so this row never shows it; the route's direction still reads it (stopRouteDirectionGap). */
  sharesRange?: true;
  /**
   * CIV-3745: the row's words come only from its measuring stop (its last stop has none), so its trips still count toward the
   * route's own line at the stop, as they did before it had words: a line never goes because a destination gained them
   * (Ryan's CIV-3676 answer, 2026-12-02: a row that would go stays on the card).
   */
  poolsWithWords?: true;
  /**
   * CIV-7566: the buses behind the row's number don't come evenly, so it shows their usual wait to the longest one, or no number
   * where there's no such range (its trips or "Irregular" then). `rowHeadway` stays, so the route line and the live gap compare the rows as they did.
   */
  uneven?: { low: number; longest: number } | 'no number';
  /** CIV-7566: what the test reads, taken off once the row is tested (testRoutes). */
  unevenTest?: UnevenMarks;
  /** CIV-6931: the row's words are its own number with its own from / until time added, so the number still counts in the route line's figure. */
  wordsAddTime?: true;
  /**
   * The row's trips in the period and their hours ("2 trips from 9–11 AM"), read where the row has no figure then (CIV-3966,
   * Ryan 2026-12-04 picked 1), in the route card's kept-row words; the no-number word where it has no trips by hour.
   */
  tripsText?: string;
  /**
   * CIV-4832 B (Ryan, 2026-12-09, picked 1): the row's number is its own buses at this stop (stopOwnTripsFigure), alone: never
   * the route row's figure or the stop's pooled one in its place, so a row with too few buses here has no number.
   */
  ownTripsAtStop?: true;
  /**
   * CIV-7593: the row as it was before its wait came off for too few buses here (stopFewBuses.ts). The route's own line at the stop is
   * compared with that row, so the line neither goes nor appears because a destination under it lost a wait.
   */
  lineRow?: StopBranch;
  /**
   * CIV-6924 (stopThreeTrips.ts): the number this row gave before it said its trips. Only the route's own line still compares
   * with it, so no line appears or goes because a row says trips.
   */
  numberAsTrips?: number;
}

/** The stop's own value for a branch in the period: every trip of the direction at the stop, pooled where patterns share it. */
function stopBranchHeadway(branch: StopBranch, period: TimePeriod): number | null {
  return metricValueForPeriod(branch.service, period);
}

/**
 * #2125: the stop's figure for the period only where it has one of its own. A thin period (under MIN_SCHEDULE_DEPARTURES
 * departures) has none, the pipeline withholds it, and metricValueForPeriod then falls back to the stop's all-day value,
 * which is not what runs in that period (VTA 23 late: 2 trips, the line read "every 15"). The route line reads this.
 */
export function stopPeriodFigure(branch: StopBranch, period: TimePeriod): number | null {
  if (period !== 'all' && typeof branch.service.byPeriod?.[period as keyof NonNullable<StopBranch['service']['byPeriod']>] !== 'number') return null;
  return stopBranchHeadway(branch, period);
}

/**
 * The value a destination row shows: the less frequent of the branch's own value and the stop's value. The
 * stop's value counts every trip of the direction (504A and 504B together at King and Bay) and the branch's
 * route-wide value can count trips that don't reach this stop, so taking the larger never overstates.
 * A part-period row shows words instead (null).
 * CIV-3966 (#2153): the stop's value is its figure for the period only (stopPeriodFigure), never the all-day figure standing
 * in for a period with none: NJT 113 "to New York Parkway Exp" runs only in the AM peak at Watchung Ave at E 4th St and read
 * "every 17" at midday from its all-day figure.
 */
export function stopRowHeadway(branch: StopBranch, period: TimePeriod): number | null {
  if (branch.uneven && !branch.periodText) return branch.uneven === 'no number' ? null : branch.uneven.longest;
  return stopCardFigure(branch, period, 'row');
}

/** Where a stop-card figure is read: a destination row, the route line's pooled stop value, or the ordering of routes. */
type FigureUse = 'row' | 'line-pool' | 'ordering';

/**
 * The one place the stop-card figure is picked from its three sources: the stop's own figure (stopPeriodFigure, or stopBranchHeadway
 * for ordering), the route row's (branch.rowHeadway) and the Night Service verdict overnight (also branch.rowHeadway, flagged
 * overnightCard). Precedence, once:
 *  1. Overnight with the night verdict (overnightCard): the verdict's number is the whole answer for a row and for ordering,
 *     never the stop's own 2-6 AM departures (CIV-1764); the route line has no pooled number of its own then.
 *  2. A row with part-period words has no number (row); on the line, only where the words come from the measuring stop alone
 *     (poolsWithWords, CIV-3745) does its stop figure still pool.
 *  3. The stop's own figure for the period, never the all-day figure standing in (#2125, CIV-3966): where the stop has one
 *     value but not for this period, the row has no number, nor the route row's in its place (NJT 165 at stop 1273, AM peak).
 *  4. A row takes the less frequent (larger) of the stop's figure and the route row's; either alone when the other is missing.
 *     The route line and ordering read the stop's figure only.
 */
function stopCardFigure(branch: StopBranch, period: TimePeriod, use: FigureUse): number | null {
  if (use === 'ordering') return branch.overnightCard ? branch.rowHeadway ?? null : stopBranchHeadway(branch, period);
  if (use === 'line-pool') return (branch.periodText && !branch.poolsWithWords && !branch.wordsAddTime) || branch.overnightCard ? null : stopPeriodFigure(branch, period);
  if (branch.periodText || branch.startsLate) return null;
  if (branch.overnightCard) return branch.rowHeadway ?? null;
  if (branch.ownTripsAtStop) return branch.rowHeadway ?? null;
  const atStop = stopPeriodFigure(branch, period);
  if (atStop == null && stopBranchHeadway(branch, period) != null) return null;
  // CIV-3928 (NJ Transit only): a stop value that counts only the row's own destination shows, even below the row's own
  // figure: NJT 40 "North Arlington" at stop 2240, AM peak, every 35 (6 buses board there), not its own trips' 37.
  if (branch.ownDestinationStop && atStop != null) return atStop;
  const own = branch.rowHeadway ?? null;
  if (own == null) return atStop;
  if (atStop == null) return own;
  return Math.max(own, atStop);
}

/** #1667: the low end of the row's range, where the row shows the stop's value and frequencyShown shows a range (CIV-3746). */
export function stopRowRangeLow(branch: StopBranch, period: TimePeriod): number | null {
  if (branch.uneven && !branch.periodText) return branch.uneven === 'no number' ? null : branch.uneven.low;
  const hw = stopRowHeadway(branch, period);
  if (branch.rangeLow == null || branch.sharesRange || hw == null || branch.overnightCard || hw !== stopPeriodFigure(branch, period)) return null;
  return frequencyShown(branch.rangeLow, hw)?.top != null ? branch.rangeLow : null;
}

/** The row's number for comparing rows: a row whose words only add its own time to it (wordsAddTime) still has one. */
export function stopRowNumber(branch: StopBranch, period: TimePeriod): number | null {
  return stopRowHeadway(branch.wordsAddTime ? { ...branch, periodText: undefined } : branch, period);
}

/** stopRowNumber before the evenness test (CIV-7566), for comparing rows with the route line and with live gaps, which the test doesn't change. */
const numberBeforeTest = (branch: StopBranch, period: TimePeriod): number | null => stopRowNumber({ ...branch, uneven: undefined }, period);

/**
 * The value on a route's own line: the stop's best value, only where it is better than every destination row
 * (the route's patterns share the stop, so the route comes more often than any one destination); else none.
 */
export function stopRouteLineHeadway(rowsNow: readonly StopBranch[], period: TimePeriod): number | null {
  if (rowsNow.some(b => b.sharedNumberLeftOut)) return null;
  const branches = rowsNow.map(b => b.lineRow ?? b);
  const numbers = (list: readonly StopBranch[]) => list.map(b => numberBeforeTest(b, period) ?? b.numberAsTrips).filter((hw): hw is number => hw != null);
  // CIV-3745: where every row has words, the rows whose words come only from their measuring stop are compared by their
  // numbers, so the line doesn't go just because they gained words (OC Transpo 6 at Elgin / Queen, PM peak).
  const plain = numbers(branches);
  const measured = plain.length > 0 ? plain : numbers(branches.filter(b => b.poolsWithWords).map(b => ({ ...b, periodText: undefined })));
  // CIV-7588: where every row lost its number to its own long waits, the line keeps the one it had over them (LA Metro 81 at 4983, Saturday midday: every 17).
  // CIV-7605: or that went because its first bus here comes too late for it.
  const leftOut = branches.map(b => b.numberLeftOut).filter((hw): hw is number => hw != null);
  const rows = measured.length > 0 ? measured : leftOut.length > 0 ? leftOut : numbers(branches.filter(b => b.startsLate).map(b => ({ ...b, startsLate: undefined, periodText: undefined })));
  // CIV-1764: Overnight has no Shared stretch number of the stop's own (the route card's Overnight is one number).
  const pool = (list: readonly StopBranch[]) => {
    const values = list.map(b => stopCardFigure(b, period, 'line-pool')).filter((hw): hw is number => hw != null);
    return values.length > 0 ? Math.min(...values) : null;
  };
  // CIV-7588: beside a slowdown left out, the line has a number only if the direction's longest wait here fits it (Metro Transit 68 at 18095:
  // every 45, where buses leave at 8:28, 9:28 and 10:29 PM).
  const holds = (every: number | null): every is number => every != null && (branches.some(b => b.sharedKept) || !branches.some(b => [b.sharedOffPace, b.paceLeftOut?.[1]].some(w => w != null && !waitFitsEvery(w, every))));
  // CIV-7605: a row that lost its words to a late first bus never took part in the line's number, so where its own usual wait hides a longer one the
  // other rows' stands (NJ Transit 165 at 1257, weekday PM peak: every 21, not the Parkway Express's 10).
  const pooled = [pool(branches), pool(branches.filter(b => !b.startsLate))].find(holds) ?? null;
  if (pooled == null) return null;
  return rows.length > 0 && pooled < Math.min(...rows) ? pooled : null;
}

/**
 * CIV-5163 (Atlas-Internal#1594): the scheduled gap between any of a route's trips one way at a stop, for judging live gaps:
 * the route line's figure, or where the card shows its destination rows alone because the stop's own value is no better than
 * the best row (TTC 504 east at King & Spadina, PM peak: Distillery every 5, Broadview every 10, the stop every 5), that stop
 * value, which counts every trip there. Null where the stop has no value of its own.
 * Atlas-Internal#2089 (Strategy, 2026-12-22): where that figure is the long end of a range, its low end, the typical wait, as the
 * weekly figures use the middle scheduled gap: TTC 504 west at King & John, weekday evening, is judged against 4, not 10. The low
 * end counts even where the card prints the long end alone (headwayRangeShown leaves out a low end under 5 min).
 */
export function stopRouteDirectionGap(branches: readonly StopBranch[], period: TimePeriod): number | null {
  const gap = stopRouteDirectionFigure(branches, period);
  if (gap == null) return null;
  const lows = branches.filter(b => !b.overnightCard && b.rangeLow != null && b.rangeLow < gap && stopPeriodFigure(b, period) === gap).map(b => b.rangeLow!);
  return lows.length ? Math.min(...lows) : gap;
}

function stopRouteDirectionFigure(branches: readonly StopBranch[], period: TimePeriod): number | null {
  // CIV-6924: a row that says its 3 trips still has the wait it had, which a live gap is judged against.
  if (branches.length === 1) return numberBeforeTest(branches[0], period) ?? branches[0].numberAsTrips ?? null;
  const line = stopRouteLineHeadway(branches, period);
  if (line != null) return line;
  const pooled = branches.map(b => stopCardFigure(b, period, 'line-pool') ?? b.numberAsTrips).filter((hw): hw is number => hw != null);
  return pooled.length ? Math.min(...pooled) : null;
}

/** The stop's best value across a route's branches, for ordering the stop card's routes. */
export function stopRouteBestHeadway(branches: readonly StopBranch[], period: TimePeriod): number | null {
  const vals = branches.map(b => stopCardFigure(b, period, 'ordering')).filter((h): h is number => h != null);
  return vals.length ? Math.min(...vals) : null;
}
