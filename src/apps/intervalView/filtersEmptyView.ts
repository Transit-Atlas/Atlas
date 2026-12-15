import { formatPeriodRangeLong, TIME_PERIODS } from '../../../shared/config';
import type { DayType } from '../../../shared/dayTypes';
import { filteredViewEmptyNotice, filtersEmptyViewNotice } from '../../../shared/noticeCopy';
import { knownModeLabel, ON_DEMAND_MODE } from '../../../shared/modes';

/**
 * CIV-5801 (Ryan, map near Kingston with Day and Time set: "like why do i see nothing here rn omfg"): the map's frequency
 * filters leave no route in view, so the map sits blank and reads as broken. Returns N147's line and the filters its "Show all
 * routes" button clears: the frequency with its time and day, else the mode, else the agencies; null when no filter is the
 * cause. Only once the counts are ready (never while networks load), never in Compare or the research modes (Night and Frequent Service state their own rule, N52 and N129).
 * The routes in view are the map's own in-view count where it has one, else the routes the filters keep.
 */
export interface FiltersEmptyView { text: string; clears: 'frequency' | 'modes' | 'agencies' }

export function filtersEmptyView(o: {
  compareActive: boolean;
  researchView: boolean;
  /** Chips on screen set what the map draws. Not Live or Bustang, which draw their routes whatever the filters say, nor History
   * with an agency open, which draws that year's routes (CIV-6062). */
  filtersShown: boolean;
  countsReady: boolean;
  /** The routes in view with the frequency cleared, then the mode too (useIntervalStats, only where none pass). */
  stats: { matching: number; matchingAnyFrequency?: number; matchingAnyMode?: number } | null;
  modes: ReadonlySet<number>;
  /** An agency switched off in the Agencies menu runs here: its routes never load, so they can't be counted. */
  offAgencyInView: boolean;
  inViewRouteCount: number | null;
  maxHeadway: number;
  period: string;
  day: DayType;
}): FiltersEmptyView | null {
  if (!o.filtersShown || o.compareActive || o.researchView || !o.countsReady || !o.stats) return null;
  const routes = o.inViewRouteCount ?? o.stats.matching;
  if (routes > 0) return null;
  if (Number.isFinite(o.maxHeadway) && o.stats.matchingAnyFrequency) {
    const p = o.period === 'all' ? undefined : TIME_PERIODS.find(t => t.key === o.period);
    return { text: filtersEmptyViewNotice(o.maxHeadway, p ? formatPeriodRangeLong(p.startHour, p.endHour) : null, o.day), clears: 'frequency' };
  }
  // CIV-5801 (critic): another filter's empty view isn't blamed on the frequency. On-demand zones aren't routes, so a view
  // that may be drawing them isn't called empty.
  if (o.modes.has(ON_DEMAND_MODE)) return null;
  if (o.stats.matchingAnyMode) return { text: filteredViewEmptyNotice(o.modes.size === 1 ? knownModeLabel([...o.modes][0]) : null), clears: 'modes' };
  return o.offAgencyInView ? { text: filteredViewEmptyNotice(), clears: 'agencies' } : null;
}
