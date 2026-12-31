/**
 * CIV-7489: a route History holds that is on no day of the agency's current schedule (Winnipeg 72, last held for Sep 2019).
 * route_history answered "now" with that old schedule, so a change from 2016 to 2019 read as a change up to today.
 */
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { DAY_TYPES, type DayType } from '../../shared/rules/days';
import { compareRouteNumber } from '../../shared/sortCompare';
import { isoDate, monthYearText } from '../../shared/dateText';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { holidayWeekOf, weekReadOn } from './holidayWeek';
import { otherDaysNote, routeNoServiceNote } from './closestNames';
import { SAME_NAME_MAX_ROUTES, routeInOtherFileNote, routeList } from './routes';
import { findRouteOn } from './routeThatDay';
import { stoppedRouteNote } from './stoppedRoutes';

const plain = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
/** A route number without its writing: "033A", "33a" and "Route 33A" are one number. */
const number = (s: string) => plain(s).replace(/^(route|line|rt)\s+/, '').replace(/[^a-z0-9]/g, '').replace(/^0+(?=\d)/, '');

/** Strategy, Dec 25: a last schedule from the 12 months before the week read ("2026-08"), or, with only a year, that year or the one before. */
function heldLately(newest: { label: string; month: string | null }, readOn: string): boolean {
  const [year, month] = isoDate(readOn)!.split('-');
  if (newest.month) return newest.month >= `${Number(year) - 1}-${month}`;
  return /^\d{4}$/.test(newest.label.trim()) && Number(newest.label) >= Number(year) - 1;
}

/**
 * What to say for a route with no schedule for the day asked, and the sentence that stands for "now"; null where it has one or that
 * isn't certain: a route of today has its number written another way, or no number and
 * its very name (LA Metro's J Line, 910/950: the same route, still to be matched). A route that only shares its name with others is
 * named beside them, unless the name is most of the network's ("Metro Local Line"). `newest` is History's last schedule for it.
 */
export async function noCurrentScheduleFor(agency: CatalogAgency, route: { name: string; longName: string | null }, day: DayType, newest: { label: string; month: string | null }): Promise<{ says: string; tell: string } | null> {
  const today = (await Promise.all(DAY_TYPES.map(d => routeList(agency, d)))).flat();
  if (!today.length) return null;
  const last = monthYearText(newest.month) ?? newest.label;
  const held = (words: string, say: string = MCP_ANSWER_NOTES.noCurrentScheduleSay) => ({ says: words + MCP_ANSWER_NOTES.lastScheduleHeld(last), tell: words + MCP_ANSWER_NOTES.lastScheduleHeld(last) + say });
  // CIV-7331: a day's own route of that name, never another the name also fits ("1-3-4-2" for a Saturday's 1).
  const runs = new Map((await Promise.all(DAY_TYPES.map(async d => [d, await findRouteOn(agency, route.name, d)] as const))).flatMap(([d, r]) => (r ? [[d, r] as const] : [])));
  if (runs.has(day)) return null;
  if (runs.size) {
    // CIV-8084: on any day asked, a weekend too (TTC 984 on Saturdays), in the words a route with no figures that day gets elsewhere (routeNotFoundNote).
    const says = await routeNoServiceNote(agency, route.name, [...new Set([...runs.values()].flatMap(r => r.routeIds))], day, [...runs.keys()])
      ?? await otherDaysNote(agency, route.name, day, d => runs.has(d));
    return says ? held(says, MCP_ANSWER_NOTES.noScheduleThatDaySay(day)) : null;
  }
  const stopped = await stoppedRouteNote(agency, route.name);
  if (stopped) return held(stopped);
  const long = plain(route.longName);
  const alike = long ? today.filter(r => [r.name, r.longName].some(n => plain(n) === long)) : [];
  if (today.some(r => number(r.shortName) === number(route.name)) || alike.some(r => !r.shortName.trim())) return null;
  const elsewhere = await routeInOtherFileNote(agency, route.name, day);
  if (elsewhere) return held(elsewhere);
  const readOn = await weekReadOn(agency);
  const holidayWeek = readOn && holidayWeekOf(readOn, agency.region);
  const sameName = [...new Set(alike.map(r => r.shortName))].sort(compareRouteNumber);
  const shared = sameName.length > 0 && sameName.length <= SAME_NAME_MAX_ROUTES;
  // One held lately may only be out for the holidays (TTC 944), unless another route has its name now.
  if (!shared && readOn && holidayWeek && heldLately(newest, readOn)) {
    const says = MCP_ANSWER_NOTES.notInHolidayWeek(holidayWeek, last);
    return { says, tell: says + MCP_ANSWER_NOTES.noCurrentScheduleSay };
  }
  const says = shared ? MCP_ANSWER_NOTES.noCurrentScheduleNumber(last, sameName) : MCP_ANSWER_NOTES.noCurrentSchedule(last);
  return { says, tell: says + (shared ? MCP_ANSWER_NOTES.noCurrentScheduleApart : '') + (holidayWeek ? MCP_ANSWER_NOTES.routeMayBeMissing(holidayWeek) : '') + MCP_ANSWER_NOTES.noCurrentScheduleSay };
}
