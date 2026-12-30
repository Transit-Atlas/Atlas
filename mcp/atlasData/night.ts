import type { RouteSummary } from '../../shared/mcpStore';
import { formatPeriodRange } from '../../shared/config';
import { DAY_TYPES, dayPlural, type DayType } from '../../shared/rules/days';
import { joinList } from '../../shared/overflowText';
import { DAYTIME_PERIOD_KEYS } from '../../shared/rules/periods';
import { NIGHT_GRADE_WIDEST, OVERNIGHT_NIGHT_GRADE, routeNightGrade, routeRunsThroughNight, rowPassesNightGrade, type NightFlags, type NightServiceFrequency } from '../../shared/nightService';
import type { RouteRows } from './routes';
import { MCP_ANSWER_NOTES } from '../answerNotes';

/** A route's summary: what the list tools read, made with the same functions route_frequency uses. */
/**
 * CIV-2080: the Night Service page's rule: the route's rows that pass at 90 or better, graded as its list grades them.
 * CIV-4368 (#2230, the settled CIV-1331 rule): only when every direction has such a row; one direction alone (SEPTA T5)
 * is not night service.
 */
export function nightGradeOf(rows: RouteRows['rows']): NightServiceFrequency | null {
  const all = rows as unknown as Array<NightFlags & { directionId?: unknown }>;
  if (!routeRunsThroughNight(all, NIGHT_GRADE_WIDEST)) return null;
  return routeNightGrade(all.filter(row => rowPassesNightGrade(row, NIGHT_GRADE_WIDEST)));
}

/** CIV-7341: whether the map marks the graded route's night service as on part of the route, as its card does. */
export const nightOnPartOfRoute = (rows: RouteRows['rows']): boolean =>
  nightGradeOf(rows) != null && rows.some(row => (row as { nightServicePartOfRoute?: boolean }).nightServicePartOfRoute === true);

/** #1867: whether a route runs all night, by the Night Service rule night_service lists routes by (its night grade at the Overnight view's 60). */
export const runsThroughNight = (night: NightServiceFrequency | null | undefined): boolean => night != null && night <= OVERNIGHT_NIGHT_GRADE;

/**
 * #1867: a night-only route, among those that run all night: no service in Midday, PM peak or Evening (the shared parts
 * of the day). The AM peak is left out: a night route's last trips run into it (TTC 320 weekday: 3 trips before 6:18 AM).
 */
const NIGHT_ONLY_EMPTY_PERIODS = DAYTIME_PERIOD_KEYS.filter(k => k !== 'amPeak');
const runsOvernightOnly = (s: Pick<RouteSummary, 'figures'>): boolean => NIGHT_ONLY_EMPTY_PERIODS.every(k => ['no service', MCP_ANSWER_NOTES.stillRunning].includes(s.figures[k]?.shown ?? ''));

/**
 * #1867 (Ryan, option 1: "if you ask 'what time is the first trip on the red line' is that different than 'does the red
 * line run all night'"): an all-night route's service says it runs all night, with its Overnight figure, in place of a
 * first or last time; and 24 hours, with the days, where every hour has service in every direction.
 */
export function allNightService(s: Pick<RouteSummary, 'figures' | 'span' | 'night'>, everyHourOn: readonly DayType[]) {
  // Ryan's words for a night-only route (2026-11-26): only "Runs overnight only", with no frequency, no clock times and so
  // no breaks (TTC 320's "6:18 AM–1:12 AM" is its daytime, not a break in its service).
  if (isNightRoute(s)) return { first: null, last: null, runsOvernightOnly: 'Runs overnight only', breaks: [] };
  const allWeek = everyHourOn.length === DAY_TYPES.length;
  return {
    first: null, last: null,
    runsAllNight: `Runs all night: ${s.figures.overnight.shown} overnight (${formatPeriodRange('overnight')})`,
    ...(allWeek ? { runs24Hours: 'Runs 24 hours, 7 days a week' } : everyHourOn.length ? { runs24Hours: `Runs 24 hours on ${joinList(everyHourOn.map(dayPlural))}` } : {}),
    breaks: s.span?.breaks ?? [],
  };
}

/**
 * Routes near a place: stops whose names hold every part of the place ("Bathurst and Bloor": a stop named with both
 * streets, or the station), then every stop within `metres` of those. Each route gets the stops it uses there.
 */
/**
 * A route that runs only at night, the one verdict every tool gives (Ryan, 2026-11-26: the MCP never contradicts itself):
 * it runs all night by the Night Service rule and has no service in Midday, PM peak or Evening. route_frequency says
 * "Runs overnight only" for it, routes_near marks it nightRoute, and a name two routes share picks the daytime one first.
 */
export const isNightRoute = (r: Pick<RouteSummary, 'figures' | 'night'>): boolean => runsThroughNight(r.night) && runsOvernightOnly(r);
