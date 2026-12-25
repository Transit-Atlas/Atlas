/**
 * CIV-7489: a route History holds that is on no day of the agency's current schedule (Winnipeg 72, last held for Sep 2019).
 * route_history answered "now" with that old schedule, so a change from 2016 to 2019 read as a change up to today.
 */
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { DAY_TYPES } from '../../shared/rules/days';
import { monthYearText } from '../../shared/dateText';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { holidayWeekRead } from './holidayWeek';
import { findRoute, routeInOtherFileNote, routeList } from './routes';
import { stoppedRouteNote } from './stoppedRoutes';

const plain = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
/** A route number without its writing: "033A", "33a" and "Route 33A" are one number. */
const number = (s: string) => plain(s).replace(/^(route|line|rt)\s+/, '').replace(/[^a-z0-9]/g, '').replace(/^0+(?=\d)/, '');

/**
 * What to say for a route with no current schedule, or null where it has one or that isn't certain: it runs on another day,
 * is out for a break, is in another agency's file, or a route of today has its number written another way or its long name
 * (LA Metro's J Line, 910/950). `newest` is History's last schedule for it: YYYY-MM, or null where only its label is known.
 */
export async function noCurrentScheduleFor(agency: CatalogAgency, route: { name: string; longName: string | null }, newest: { label: string; month: string | null }): Promise<{ says: string; tell: string } | null> {
  const today = (await Promise.all(DAY_TYPES.map(day => routeList(agency, day)))).flat();
  if (!today.length || findRoute(today, route.name)) return null;
  const long = plain(route.longName);
  if (today.some(r => number(r.shortName) === number(route.name) || (long && [r.name, r.longName].some(n => plain(n) === long)))) return null;
  if (await stoppedRouteNote(agency, route.name) || await routeInOtherFileNote(agency, route.name, 'Weekday')) return null;
  const holidayWeek = await holidayWeekRead(agency);
  const says = MCP_ANSWER_NOTES.noCurrentSchedule(monthYearText(newest.month) ?? newest.label);
  return { says, tell: says + (holidayWeek ? MCP_ANSWER_NOTES.routeMayBeMissing(holidayWeek) : '') + MCP_ANSWER_NOTES.noCurrentScheduleSay };
}
