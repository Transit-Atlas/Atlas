/**
 * CIV-7090 (Strategy, 2026-12-28): when an agency's file lists most of its routes only to a date (the catalog's listingEndedOn), the map keeps
 * their last full week and the site says so. Every Studio answer about one of these agencies says the same, and never gives an end date later
 * than the route's own last day: YARTS's Sonora HWY 120 read "until May 28, 2027" with its last day on September 30.
 */
import * as data from './atlasData';
import { listingEndedNotice, listingEndedPageLine, listingEndHasPassed } from '../shared/agencyPages';
import { DAY_TYPES } from '../shared/rules/days';
import { isoDate, longDate, shortDate } from '../shared/dateText';
import { endedScheduleHidden } from '../shared/feedAvailability';
import type { McpAgency } from '../shared/mcpStore';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { agencyTodayIso } from './nowClock';

/** Agencies that run though their file stops listing them, so nothing is said of them, by the item that brings the newer data. Washington State Ferries: the state's own file has every crossing to February 14 (CIV-7806, due January 2); remove it when that lands. */
export const LISTING_END_NOT_SAID: Readonly<Record<string, string>> = { wsf: 'CIV-7806' };

type Ended = McpAgency & { listingEndedOn: string };
const hasEnd = (a: McpAgency | null | undefined): a is Ended => !!a?.listingEndedOn && !LISTING_END_NOT_SAID[a.slug];
const todayOf = (a: McpAgency) => agencyTodayIso(a.slug, a.timezone).replace(/-/g, '');

/** An agency's sentence, the site's own: "ends" before the date, "ended" from it on. */
const sentenceOf = (a: Ended): string => listingEndedNotice(shortDate(a.listingEndedOn)!, listingEndHasPassed(a.listingEndedOn, todayOf(a)));

/** What an answer about one of these agencies' schedules is changed by, before its end date is worded. */
export interface ListingEnd {
  /** The route's own last day (YYYY-MM-DD), where the question names a route. */
  lastDay: string | null;
  /** The route asked about, as the answer names it. */
  route: string | null;
  /** Several routes compared side by side (trip_time's `routes`), some still running: each says its own last day, and none hides the others' figures. */
  each?: true;
  fields: Record<string, unknown>;
}

/** The question's own arguments that name routes, as every tool takes them. */
export interface AskedRoutes { route?: unknown; routes?: unknown; from_route?: unknown; to_route?: unknown; to_agency?: unknown; also_agencies?: unknown; day?: unknown }

/** The routes a question names at the agency asked: one that may be another agency's (to_agency, also_agencies) isn't looked for here. */
const routesAsked = (args: AskedRoutes): string[] =>
  [args.route, args.from_route, args.to_agency ? null : args.to_route, ...(Array.isArray(args.routes) && !args.also_agencies ? args.routes : [])]
    .filter(r => typeof r === 'string' || typeof r === 'number').map(r => String(r).trim()).filter(Boolean);

/** The routes a question names with their last days in the agency's file, over all their route ids, earliest first; none where it names none or no last day is known. */
const lastDaysAsked = async (a: McpAgency, args: AskedRoutes): Promise<Array<{ route: string; lastDay: string }>> =>
  (await Promise.all(routesAsked(args).map(r => routeLastDay(a, r, args.day)))).filter(r => r !== null).sort((x, y) => x.lastDay.localeCompare(y.lastDay));
async function routeLastDay(a: McpAgency, asked: string, day: unknown): Promise<{ route: string; lastDay: string } | null> {
  const last = await data.currentStore().routeLastDays?.(a.slug);
  if (!last) return null;
  const first = data.parseDay(day);
  for (const d of [first, ...DAY_TYPES.filter(x => x !== first)]) {
    const found = await data.findRouteOn(a, asked, d);
    const days = (found?.routeIds ?? []).flatMap(id => last[id] ?? []).sort();
    if (found && days.length) return { route: found.name, lastDay: isoDate(days.at(-1))! };
  }
  return null;
}

const pastRow = (name: string, lastDay: string, today: string): string => `${name} | ${isoDate(lastDay)}${endedScheduleHidden(lastDay, today) ? ` | ${MCP_ANSWER_NOTES.noFiguresForRoute}` : ''}`;

/** The agency's routes whose last day has passed, for an answer about more than one route: "Sonora HWY 120 | 2026-09-30", saying which passed too long ago to give figures for. */
async function routesPastTheirLastDay(a: McpAgency): Promise<string[]> {
  const last = await data.currentStore().routeLastDays?.(a.slug), names = new Map<string, string>(), today = todayOf(a);
  if (!last) return [];
  for (const [id, { name }] of await data.routeIdNames(a)) if (last[id] && last[id] > (names.get(name) ?? '')) names.set(name, last[id]);
  return [...names].filter(([, d]) => d < today).map(([name, d]) => pastRow(name, d, today));
}

/** An answer's rows about these agencies (rank_agencies), each with the end-date sentence an answer about it alone would give. */
const withOwnEndNotes = (answer: object, ended: ReadonlyMap<string, Ended>): Record<string, unknown> => Object.fromEntries(Object.entries(answer).filter(([, v]) => Array.isArray(v)).map(([k, rows]) => [k, (rows as unknown[]).map(row => {
  const r = row as { agency?: unknown; scheduleValidThrough?: unknown } | null, a = typeof r?.agency === 'string' ? ended.get(r.agency) : undefined;
  const line = a && typeof r!.scheduleValidThrough === 'string' && 'scheduleValidThroughNote' in r! ? endDateWithListingEnd(a, r!.scheduleValidThrough) : null;
  return line ? { ...r, scheduleValidThroughNote: MCP_ANSWER_NOTES.giveEndDateLine(line) } : row;
})]));

/** The agencies an answer names that have a listing end, each with its sentence, as its own field for an answer about several agencies. */
export async function listingEndsNamed(answer: object, names: readonly string[]): Promise<Record<string, unknown>> {
  if (!names.length) return {};
  const named = new Set(await data.catalogNamesIn(names));
  const ended = (await data.publicAgencies()).filter(hasEnd).filter(a => named.has(a.name));
  return ended.length ? { ...withOwnEndNotes(answer, new Map(ended.map(a => [a.name, a]))), mostRoutesEnd: ended.map(a => `${a.name}: ${sentenceOf(a)}`), mostRoutesEndNote: MCP_ANSWER_NOTES.mostRoutesEnd } : {};
}

/** The end-date sentence of an answer about the whole agency: the agency page's own, so the file's last day never stands alone. */
export const endDateWithListingEnd = (a: McpAgency | null | undefined, end: string): string | null =>
  hasEnd(a) && longDate(end) && end.replace(/-/g, '') > a.listingEndedOn ? listingEndedPageLine(shortDate(end)!, shortDate(a.listingEndedOn)!, listingEndHasPassed(a.listingEndedOn, todayOf(a))) : null;

/** What one agency's answer says of its listing end; null for an agency without one. */
export async function listingEndOf(a: McpAgency | null | undefined, args: AskedRoutes, readsMapWeek: boolean): Promise<ListingEnd | null> {
  if (!hasEnd(a)) return null;
  const asked = await lastDaysAsked(a, args), today = todayOf(a), ran = (r: { lastDay: string }) => r.lastDay.replace(/-/g, '') < today;
  // A change between two routes needs both, so it ends with the first (from_route, to_route); routes compared side by side don't.
  const own = asked[0] ?? null, latest = asked.at(-1), each = Array.isArray(args.routes) && !!own && ran(own) && !!latest && !ran(latest), passed = listingEndHasPassed(a.listingEndedOn, today);
  if (each) return { lastDay: latest!.lastDay, route: latest!.route, each, fields: { mostRoutesEnd: sentenceOf(a), mostRoutesEndNote: MCP_ANSWER_NOTES.mostRoutesEnd, routesPastLastDay: asked.filter(ran).map(r => pastRow(r.route, r.lastDay.replace(/-/g, ''), today)), routesPastLastDayNote: MCP_ANSWER_NOTES.routesPastLastDay,
    ...(readsMapWeek && passed && latest!.lastDay.replace(/-/g, '') > a.listingEndedOn ? { figuresFrom: MCP_ANSWER_NOTES.namedRouteRunsOn(asked.filter(r => !ran(r)).map(r => r.route), longDate(a.listingEndedOn)!) } : {}) } };
  const past = own ? [] : await routesPastTheirLastDay(a);
  const runsOn = readsMapWeek && own && passed && own.lastDay.replace(/-/g, '') >= today && own.lastDay.replace(/-/g, '') > a.listingEndedOn;
  return {
    lastDay: own?.lastDay ?? null, route: own?.route ?? null,
    fields: {
      mostRoutesEnd: sentenceOf(a), mostRoutesEndNote: MCP_ANSWER_NOTES.mostRoutesEnd,
      ...(runsOn ? { figuresFrom: MCP_ANSWER_NOTES.routeRunsOn(longDate(a.listingEndedOn)!) } : {}),
      ...(past.length ? { routesPastLastDay: past, routesPastLastDayNote: MCP_ANSWER_NOTES.routesPastLastDay } : {}),
    },
  };
}
