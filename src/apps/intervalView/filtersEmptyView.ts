import { formatPeriodRangeLong, TIME_PERIODS } from '../../../shared/config';
import type { DayType } from '../../../shared/dayTypes';
import { filtersEmptyViewNotice } from '../../../shared/noticeCopy';

/**
 * CIV-5801 (Ryan, map near Kingston with Day and Time set: "like why do i see nothing here rn omfg"): the map's frequency
 * filter leaves no route in view, so the map sits blank and reads as broken. Returns N147's line naming the filter, its time
 * and day (the footer adds the button that shows all routes), else null. Only once the counts are ready (never while
 * networks load), never in Compare or the research modes (Night and Frequent Service state their own rule, N52 and N129).
 * The routes in view are the map's own in-view count where it has one, else the routes the filters keep.
 */
export function filtersEmptyViewText(o: {
  compareActive: boolean;
  researchView: boolean;
  countsReady: boolean;
  /** matchingAnyFrequency: the routes in view every filter but the frequency keeps (useIntervalStats, only where none pass). */
  stats: { matching: number; matchingAnyFrequency?: number } | null;
  inViewRouteCount: number | null;
  maxHeadway: number;
  period: string;
  day: DayType;
}): string | null {
  if (o.compareActive || o.researchView || !o.countsReady || !o.stats || !Number.isFinite(o.maxHeadway)) return null;
  const routes = o.inViewRouteCount ?? o.stats.matching;
  if (routes > 0) return null;
  // CIV-5801 (critic): only where the frequency filter is what empties the view; another filter's empty view (a mode the
  // area has none of) isn't blamed on the frequency, and "Show all routes" wouldn't bring it back.
  if (!o.stats.matchingAnyFrequency) return null;
  const p = o.period === 'all' ? undefined : TIME_PERIODS.find(t => t.key === o.period);
  return filtersEmptyViewNotice(o.maxHeadway, p ? formatPeriodRangeLong(p.startHour, p.endHour) : null, o.day);
}
