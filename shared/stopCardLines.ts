import type { TimePeriod } from './cardTypes';
import { fmtHeadway, resolveBranchLabel } from './format';
import { frequencyShown, frequencyText } from './frequencyDisplay';
import { ESTIMATED_TIME_PREFIX, SHARED_STRETCH_LABEL } from './noticeCopy';
import { stopRowNumber } from './stopRowFigures';
import { stopRowWords } from './stopRowText';
import { stopRouteLineHeadway, stopRowRangeLow, type StopBranch, type StopRoute } from './stopRoutes';
import { clockTimeMatcher, estimatedClockTest, type EstimatedClockTimes } from './timeText';

/**
 * A destination row's label at this stop (resolveBranchLabel): where its sign says it goes, or the stop it ends at where the sign names no
 * place (CIV-7795). '' only where neither is known, which leaves the row out.
 * CIV-5456: the card's route count reads the same labels (stopRouteListed), so it counts only routes the card lists.
 */
export function stopBranchLabel(branch: StopBranch, route: { shortName: string; longName: string; stopName?: string }, multipleDirections: boolean): string {
  return resolveBranchLabel({
    headsign: branch.headsign,
    endStopName: branch.endStopName,
    loopsHere: branch.loopsHere,
    shortName: route.shortName,
    longName: route.longName,
    directionId: branch.directionId,
    multipleDirections,
    stopName: route.stopName,
  });
}

/** Whether the stop card lists this route: a no-number line, or at least one destination row with a label (CIV-5456). */
export function stopRouteListed(route: Pick<StopRoute, 'shortName' | 'longName' | 'branches' | 'noNumber'>, stopName?: string): boolean {
  if (route.noNumber) return true;
  const multiple = new Set(route.branches.map(b => b.directionId)).size > 1;
  return route.branches.some(b => stopBranchLabel(b, { shortName: route.shortName, longName: route.longName, stopName }, multiple) !== '');
}

/** One line of a stop card under a route's name: a destination, or its direction's "Shared stretch". */
export interface StopCardLine {
  kind: 'shared' | 'destination';
  label: string;
  directionId: number;
  headway: number | null;
  /** #1667: the low end of a range where patterns share the stop unevenly (every 11–21). */
  low?: number | null;
  /** A number whose words also say when it runs. */
  headwayLabel?: string;
  /** The words stand in place of a number (stopRowWords). */
  limited: boolean;
  limitedLabel?: string;
  /** CIV-6221: which clock times in the words read "about". */
  estimated: EstimatedClockTimes;
  /** The destination's row, for its key, its hover and its link; none on a "Shared stretch". */
  branch?: StopBranch;
}

/**
 * One route's lines on a stop card, in the card's order. StopRouteGroup draws them, and the dry-run compare reads their words
 * (CIV-7684), so neither can show or judge a line the other doesn't have.
 */
export function stopRouteLines({ shortName, longName, branches, stopName, period, estimatedTimes = false }: Pick<StopRoute, 'shortName' | 'longName' | 'branches'> & {
  /** The stop the card reads (CIV-4392): a destination naming it is a loop back here. */
  stopName?: string;
  period: TimePeriod;
  /** Every time at the stop is one Atlas worked out: used where a row names no times of its own. */
  estimatedTimes?: boolean;
}): StopCardLine[] {
  const multipleDirections = new Set(branches.map(b => b.directionId)).size > 1;
  const mapped = branches
    .map(branch => ({
      branch,
      directionId: branch.directionId,
      // CIV-5426: a row whose headsign names no place goes toward its end stop (shared/stopRoutes.ts endStopName), never dropped.
      label: stopBranchLabel(branch, { shortName, longName, stopName }, multipleDirections),
      // #934: part-period wording replaces the number. The row value never overstates (stopRowHeadway).
      // CIV-6931: a row whose words only add a time to its number keeps that number's colour and place (stopRowNumber).
      hw: stopRowNumber(branch, period),
    }))
    .filter(item => item.label);
  // CIV-5720: a card never leads with a row that has no figure ("no figure, 1 trip") while another direction has one: a
  // direction with a figure in the period comes first, then by direction id. Within a direction, rows with a figure
  // already come first (shared/stopRoutes.ts sorts by value, no figure last).
  const hasFigure = (item: (typeof mapped)[number]) => item.hw != null || !!item.branch.overnightCard || period === 'all';
  const figuredDirections = new Set(mapped.filter(hasFigure).map(item => item.directionId));
  const items = mapped.sort((a, b) =>
    Number(figuredDirections.has(b.directionId)) - Number(figuredDirections.has(a.directionId)) || a.directionId - b.directionId);

  return items.flatMap((item, i) => {
    const { branch, directionId } = item;
    const words = stopRowWords({ ...branch, hw: item.hw }, period);
    const line: StopCardLine = {
      kind: 'destination', branch, label: item.label, directionId, headway: item.hw ?? null, low: stopRowRangeLow(branch, period),
      headwayLabel: branch.wordsAddTime ? branch.periodText ?? undefined : undefined,
      // CIV-3966: a row with no number for the period (the stop has no figure of its own then) reads its trips and their
      // hours ("2 trips from 9–11 AM"; Ryan 2026-12-04 picked 1), or the card's "Irregular" (CIV-3136) where it has no trips
      // by hour; never a blank. Overnight rows keep the route card's Overnight reading.
      limited: !branch.wordsAddTime && words.limited,
      limitedLabel: words.label,
      estimated: branch.estimatedMinutes ?? estimatedTimes,
    };
    if (items[i - 1]?.directionId === directionId) return [line];
    // CIV-1078: where a direction's destinations share the stop, the route card's "Shared stretch" row carries their
    // combined value above that direction's rows (stopRouteLineHeadway: only where it is better than every destination).
    // A direction with one destination has no branches to combine: no shared row there, as on the route card.
    const rows = items.filter(other => other.directionId === directionId);
    // CIV-1251 row 8: a shared stretch that starts late or ends early gives its own words ("every 15 min from 8:07 AM").
    const edge = branch.sharedEdge;
    const headway = edge?.every ?? (rows.length > 1 ? stopRouteLineHeadway(rows.map(other => ({ ...other.branch, label: other.label, hw: other.hw })), period) : null);
    // CIV-7605: where neither holds at this stop and a bus would be on no line, every bus's trips and hours ("9 trips from 3–7 PM").
    const trips = headway == null ? branch.sharedTripsText : undefined;
    return headway == null && !trips ? [line] : [{
      kind: 'shared' as const, label: SHARED_STRETCH_LABEL, directionId, headway, headwayLabel: edge?.text, limited: !!trips, limitedLabel: trips, estimated: edge?.estimated ?? estimatedTimes,
    }, line];
  });
}

/** A line's words as the card prints them, each worked-out time marked "about" (CIV-6221). */
export function stopCardLineText(line: Pick<StopCardLine, 'headway' | 'low' | 'headwayLabel' | 'limited' | 'limitedLabel' | 'estimated'>): string {
  const range = line.limited ? null : frequencyShown(line.low, line.headway);
  const words = line.limited ? line.limitedLabel ?? ''
    : range?.top != null ? frequencyText(range.value, range.top, 'about')
      : line.headway == null ? '' : line.headwayLabel ?? fmtHeadway(line.headway);
  if (!line.estimated) return words;
  const isEstimated = estimatedClockTest(line.estimated);
  return words.replace(clockTimeMatcher(), time => (isEstimated(time) ? `${ESTIMATED_TIME_PREFIX}${time}` : time));
}
