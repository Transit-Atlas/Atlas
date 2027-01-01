import { routeWeekdayDays, type DayName } from '../../shared/rules/days';
import { MCP_ANSWER_NOTES as N } from '../answerNotes';
import type { RouteRows } from './routes';

/**
 * CIV-6184: route_frequency's words on which weekdays a route runs: the list, where its rows carry one (#710), or a note that Atlas
 * has none, where every row is a part-week one (it runs on fewer than three weekdays in the week read: Conneaut Lake, Tahoe 51).
 * A route whose file was built before the list existed can miss it without a sign of it here, so the tool's description says
 * what no list means.
 */
export function weekdayDaysField(rows: RouteRows['rows']): { weekdayDays?: DayName[]; weekdayDaysNote?: string } {
  const weekdayDays = routeWeekdayDays(rows);
  if (weekdayDays) return { weekdayDays };
  return rows.length > 0 && rows.every(row => row.partialWeekdayServiceByPeriod) ? { weekdayDaysNote: N.weekdaysNotListed } : {};
}
