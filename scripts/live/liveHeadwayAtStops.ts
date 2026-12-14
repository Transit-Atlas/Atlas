/**
 * CIV-5729: a Live route's scheduled headway read where Live measures it, at its target stops, from the agency's GTFS,
 * not from the route card's best stretch. HSR 01's card reads every 6 min at midday (the shared Eastgate–King at Hughson
 * stretch), but two of the three stops Live watches in each direction sit on the Hamilton GO Centre branch, every 12; a
 * rerun had flipped Live's 01 to 6, so normal 12-minute gaps there would have read as twice the schedule.
 */
import { MIN_SCHEDULE_DEPARTURES } from '../../shared/rules/frequency';
import { medianHeadway } from '../../shared/segmentStats';

/** One target stop's departures in one direction, in minutes after the service day's midnight. */
export interface StopDepartures { direction: string; stop: string; minutes: readonly number[] }

/**
 * The route's headway in a window [fromMin, toMin): at each target stop and direction with at least
 * MIN_SCHEDULE_DEPARTURES departures in it, the median gap between them; then the median of those. None where no target
 * stop has enough departures (a rush-hour-only route at midday).
 */
export function headwayAtTargetStops(departures: readonly StopDepartures[], fromMin: number, toMin: number): number | null {
  const figures: number[] = [];
  for (const d of departures) {
    const times = d.minutes.filter(t => t >= fromMin && t < toMin).sort((a, b) => a - b);
    if (times.length < MIN_SCHEDULE_DEPARTURES) continue;
    figures.push(medianHeadway(times.slice(1).map((t, i) => t - times[i])));
  }
  return figures.length ? medianHeadway(figures) : null;
}
