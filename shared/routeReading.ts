/**
 * CIV-2953 (route reading step 1, CIV-2951's map): one place every reader takes a route's frequency reading for a period
 * from, with its reason. It is built from the functions each reader already called, with no rule of its own, so no
 * shown value changes (proven zero-diff across a release with tmp/civ2951's scan). Readers: the MCP's route_frequency,
 * agency pages and schedule_changes, and the app's route lists, agency card and nearby list (`list`, CIV-2976 F9).
 *
 * - `filter`: the map's grade (routeFilterReading): the number the frequency filter and the map colour compare.
 * - `filterDisplay`: the filter's number with its range low end and edge words (routeListFilterDisplay); `wait` is its
 *   number as the MCP's waitMinutes and schedule_changes give it (routeWaitMinutes).
 * - `list`: the route list's reading, the card's own lowest and highest numbers and words (routeListDisplay); `text` is
 *   its words (routeListCellText).
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { routeFilterReading, type RouteFilterReading } from './routeHeadwayFilter';
import { routeListCellText, routeWaitMinutes, type RouteListDisplay } from './effectiveHeadway';
import { routeListDisplay, routeListFilterDisplay } from './routeListDisplay';
import { directionStretch, type MainStretch } from './measuringStop';
import { hourlyHeadways, type FieldReading } from './routeReadingFields';
import type { HeadwayByHour } from './routeProperties';

export interface RouteReading {
  filter: RouteFilterReading;
  filterDisplay: RouteListDisplay;
  wait: number | null;
  list: RouteListDisplay;
  /** The list's words; `compact` gives the tight-spot form (agency pages). */
  text(compact?: boolean): string | null;
  /** The filter's number in the same words (agency pages compare it with `text`, CIV-2976 F8). */
  filterText(compact?: boolean): string | null;
  /** CIV-4166: each row's hourly waits, in row order, read where `fieldReading` says (routeReadingFields' hourlyHeadways). */
  readonly hours: ReadonlyArray<HeadwayByHour | undefined>;
}

/**
 * A route's reading for a period, from its direction and branch rows (one route, one day). `fieldReading` (CIV-4166) says
 * where the rows' hourly waits are read; its default follows MAIN_STRETCH_READINGS_ENABLED, on since Ryan's go (2026-12-08).
 */
export function routeReading(rows: readonly ShapeProperties[], period: TimePeriod, fieldReading?: FieldReading): RouteReading {
  // Each part is worked out when first read (CIV-2976 F9): the app's lists read only `list`, row by row, and must not
  // pay for the filter's reading too. Same functions, same values.
  let filterDisplay: RouteListDisplay | undefined;
  let list: RouteListDisplay | undefined;
  let filter: RouteFilterReading | undefined;
  let hours: Array<HeadwayByHour | undefined> | undefined;
  const readFilterDisplay = () => (filterDisplay ??= routeListFilterDisplay(rows, period));
  const readList = () => (list ??= routeListDisplay(rows, period));
  return {
    get filter() { return (filter ??= period === 'all' ? { wait: readFilterDisplay().headway, breaks: 0 } : routeFilterReading(rows, period as PeriodKey)); },
    get filterDisplay() { return readFilterDisplay(); },
    get wait() { return routeWaitMinutes(readFilterDisplay()); },
    get list() { return readList(); },
    text: (compact = false) => routeListCellText(readList(), compact),
    filterText: (compact = false) => routeListCellText(readFilterDisplay(), compact),
    get hours() { return (hours ??= rows.map(row => hourlyHeadways(row, fieldReading))); },
  };
}

/**
 * CIV-3615's stack bar, read through the accessor (CIV-3616 guard): a direction's trips in one hour at its main stretch,
 * from the first branch whose stretch carries an hourly count (stretchMeta.main.departuresByHour); 0 when none does.
 */
/** CIV-5368: the direction's main stretch data (the first branch that has it), as mainStretchTripsInHour reads it. */
export function mainStretchData(branches: readonly ShapeProperties[]) {
  return directionStretch(branches.find(branch => directionStretch(branch)?.departuresByHour));
}

export function mainStretchTripsInHour(branches: readonly ShapeProperties[], hour: number): number {
  return mainStretchData(branches)?.departuresByHour?.[hour] ?? 0;
}

/**
 * CIV-3777 (#2175): the row with its main stretch swapped for `main` (a named direction's main stretch), so the hour chart can
 * read a named row at the main stretch's stop as the card read it before the split. Unchanged without `main` or stretch data.
 */
export function withMainStretch(d: ShapeProperties, main: MainStretch | undefined): ShapeProperties {
  return main && d.stretchMeta ? { ...d, stretchMeta: { ...d.stretchMeta, main } } : d;
}
