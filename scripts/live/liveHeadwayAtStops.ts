/**
 * CIV-5729: a Live route's scheduled headway read where Live measures it, at its target stops, from the agency's GTFS,
 * not from the route card's best stretch. HSR 01's card reads every 6 min at midday (the shared Eastgate–King at Hughson
 * stretch), but two of the three stops Live watches in each direction sit on the Hamilton GO Centre branch, every 12; a
 * rerun had flipped Live's 01 to 6, so normal 12-minute gaps there would have read as twice the schedule.
 */
import { MIN_SCHEDULE_DEPARTURES } from '../../shared/rules/frequency';
import { medianHeadway } from '../../shared/segmentStats';

/**
 * CIV-5743, CIV-5744: the share of the window a stop's departures must cover (their count times their median gap) to
 * give it a figure for the window. MiWay 126's nine "midday" departures all fall before about 10:30 AM, then a 4-hour
 * break: every 14 min for 2 hours is not a midday service, so the route reads its AM peak instead.
 */
export const MIN_WINDOW_COVERAGE = 0.75;

/** One target stop's departures in one direction, in minutes after the service day's midnight. */
export interface StopDepartures { direction: string; stop: string; minutes: readonly number[] }

/**
 * The route's headway in a window [fromMin, toMin): at each target stop and direction with at least
 * MIN_SCHEDULE_DEPARTURES departures in it that cover MIN_WINDOW_COVERAGE of the window, the median gap between them;
 * then the median of those. None where under half of the target stops the route serves that day have such a service
 * (a rush-hour-only route at midday: MiWay 135's 3 midday trips gave two of its six stops every 170 min).
 */
export function headwayAtTargetStops(departures: readonly StopDepartures[], fromMin: number, toMin: number): number | null {
  const figures: number[] = [];
  const served = departures.filter(d => d.minutes.length > 0).length;
  for (const d of departures) {
    const times = d.minutes.filter(t => t >= fromMin && t < toMin).sort((a, b) => a - b);
    if (times.length < MIN_SCHEDULE_DEPARTURES) continue;
    const gap = medianHeadway(times.slice(1).map((t, i) => t - times[i]));
    if (times.length * gap < MIN_WINDOW_COVERAGE * (toMin - fromMin)) continue;
    figures.push(gap);
  }
  return figures.length && figures.length * 2 >= served ? medianHeadway(figures) : null;
}
