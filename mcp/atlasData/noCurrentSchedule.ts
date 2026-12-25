/**
 * CIV-7489: a route History holds that is on no day of the agency's current schedule (Winnipeg 72, last held for Sep 2019).
 * route_history answered "now" with that old schedule, so a change from 2016 to 2019 read as a change up to today.
 */
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { DAY_TYPES, type DayType } from '../../shared/rules/days';
import { compareRouteNumber } from '../../shared/sortCompare';
import { monthYearText } from '../../shared/dateText';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { holidayWeekRead } from './holidayWeek';
import { otherDaysNote } from './closestNames';
import { SAME_NAME_MAX_ROUTES, findRoute, routeInOtherFileNote, routeList } from './routes';
import { stoppedRouteNote } from './stoppedRoutes';

const plain = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
/** A route number without its writing: "033A", "33a" and "Route 33A" are one number. */
const number = (s: string) => plain(s).replace(/^(route|line|rt)\s+/, '').replace(/[^a-z0-9]/g, '').replace(/^0+(?=\d)/, '');

/**
 * What to say for a route with no schedule for the day asked, and the sentence that stands for "now"; null where it has one or that
 * isn't certain: it is in another agency's file, or a route of today has its number written another way, or no number and
 * its very name (LA Metro's J Line, 910/950: the same route, still to be matched). A route that only shares its name with others is
 * named beside them, unless the name is most of the network's ("Metro Local Line"). `newest` is History's last schedule for it.
 */
export async function noCurrentScheduleFor(agency: CatalogAgency, route: { name: string; longName: string | null }, day: DayType, newest: { label: string; month: string | null }): Promise<{ says: string; tell: string } | null> {
  const today = (await Promise.all(DAY_TYPES.map(d => routeList(agency, d)))).flat();
  if (!today.length) return null;
  const last = monthYearText(newest.month) ?? newest.label;
  const held = (words: string) => ({ says: words + MCP_ANSWER_NOTES.lastScheduleHeld(last), tell: words + MCP_ANSWER_NOTES.lastScheduleHeld(last) + MCP_ANSWER_NOTES.noCurrentScheduleSay });
  if (findRoute(today, route.name)) {
    const otherDays = day === 'Weekday' ? await otherDaysNote(agency, route.name, day, async d => findRoute(await routeList(agency, d), route.name) != null) : null;
    return otherDays && !findRoute(await routeList(agency, day), route.name) ? held(otherDays) : null;
  }
  const stopped = await stoppedRouteNote(agency, route.name);
  if (stopped) return held(stopped);
  const long = plain(route.longName);
  const alike = long ? today.filter(r => [r.name, r.longName].some(n => plain(n) === long)) : [];
  if (today.some(r => number(r.shortName) === number(route.name)) || alike.some(r => !r.shortName.trim())) return null;
  if (await routeInOtherFileNote(agency, route.name, 'Weekday')) return null;
  const holidayWeek = await holidayWeekRead(agency);
  const sameName = [...new Set(alike.map(r => r.shortName))].sort(compareRouteNumber);
  const shared = sameName.length > 0 && sameName.length <= SAME_NAME_MAX_ROUTES;
  const says = shared ? MCP_ANSWER_NOTES.noCurrentScheduleNumber(last, sameName) : MCP_ANSWER_NOTES.noCurrentSchedule(last);
  return { says, tell: says + (shared ? MCP_ANSWER_NOTES.noCurrentScheduleApart : '') + (holidayWeek ? MCP_ANSWER_NOTES.routeMayBeMissing(holidayWeek) : '') + MCP_ANSWER_NOTES.noCurrentScheduleSay };
}
