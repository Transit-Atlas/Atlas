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
import { routeShortLabel } from '../shared/format';
import { ENDED_SCHEDULE_HIDE_DAYS } from '../shared/rules/limits';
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
  /** The route the question is about, with its own last day (YYYY-MM-DD). */
  own: RouteEnd | null;
  /** The last day of what the answer is about: that route's, or the latest of the routes compared. Null for the whole agency. */
  lastDay: string | null;
  fields: Record<string, unknown>;
}

/** The question's own arguments that name routes, as every tool takes them. */
export interface AskedRoutes { route?: unknown; routes?: unknown; from_route?: unknown; to_route?: unknown; to_agency?: unknown; also_agencies?: unknown; day?: unknown }

const asText = (r: unknown): string => (typeof r === 'string' || typeof r === 'number' ? String(r).trim() : '');
/** Several routes a question compares side by side (trip_time's `routes`), where each keeps its own end. */
const compared = (args: AskedRoutes): string[] => (Array.isArray(args.routes) && args.routes.length > 1 && !args.also_agencies ? args.routes.map(asText).filter(Boolean) : []);
/** The one route a question is about, or the two of a change between routes, which needs both; one that may be another agency's (to_agency, also_agencies) isn't looked for here. */
const askedAlone = (args: AskedRoutes): string[] =>
  [args.route, args.from_route, args.to_agency ? null : args.to_route, Array.isArray(args.routes) && args.routes.length === 1 && !args.also_agencies ? args.routes[0] : null].map(asText).filter(Boolean);

interface RouteEnd { route: string; lastDay: string }
const byLastDay = (x: RouteEnd, y: RouteEnd) => x.lastDay.localeCompare(y.lastDay);

/** A route asked for and its last day in the agency's file, over all its route ids; null where no last day is known. */
async function routeLastDay(a: McpAgency, asked: string, day: unknown): Promise<RouteEnd | null> {
  const last = await data.currentStore().routeLastDays?.(a.slug);
  if (!last) return null;
  const first = data.parseDay(day);
  for (const d of [first, ...DAY_TYPES.filter(x => x !== first)]) {
    const found = await data.findRouteOn(a, asked, d);
    const days = (found?.routeIds ?? []).flatMap(id => last[id] ?? []).sort();
    if (found && days.length) return { route: nameInSentence(found.name), lastDay: isoDate(days.at(-1))! };
  }
  return null;
}
/** A route in a sentence: "Sonora HWY 120", but "Route 2" where the name is only its number or letters. */
const nameInSentence = (name: string): string => (/^[A-Za-z0-9-]{1,4}$/.test(name) ? routeShortLabel(name) : name);

const pastRow = ({ route, lastDay }: RouteEnd, today: string): string => `${route} | ${lastDay}${endedLong(lastDay, today) ? ` | ${MCP_ANSWER_NOTES.noFiguresForRoute}` : ''}`;
const endedLong = (lastDay: string, today: string): boolean => endedScheduleHidden(lastDay.replace(/-/g, ''), today.replace(/-/g, ''));

/** Every route of the agency with its last day, by the names and ids an answer's rows give it. */
async function endsByName(a: McpAgency): Promise<{ all: RouteEnd[]; of: (row: { route?: unknown; name?: unknown }) => RouteEnd | null }> {
  const last = await data.currentStore().routeLastDays?.(a.slug), named = new Map<string, RouteEnd>(), keys = new Map<string, string>();
  for (const [id, { name, longName }] of last ? await data.routeIdNames(a) : []) {
    const lastDay = isoDate(last![id]);
    if (!lastDay) continue;
    if (lastDay > (named.get(name)?.lastDay ?? '')) named.set(name, { route: nameInSentence(name), lastDay });
    for (const k of [id, name, longName ?? '']) if (k && !keys.has(k)) keys.set(k, name);
  }
  return { all: [...named.values()], of: row => named.get(keys.get(asText(row.route)) ?? keys.get(asText(row.name)) ?? '') ?? null };
}

/** A route past its last day, said in its own sentence: with its figures as the ones it had then, or none once the day is long past. */
export const routeEndedWords = ({ route, lastDay }: RouteEnd, today: string): { words: string; hidden: boolean } => {
  const hidden = endedLong(lastDay, today), day = longDate(lastDay)!;
  return { hidden, words: hidden ? MCP_ANSWER_NOTES.routePastLastDayHidden(route, day, ENDED_SCHEDULE_HIDE_DAYS) : MCP_ANSWER_NOTES.routePastLastDay(route, day) };
};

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

/** What one agency's answer says of its listing end; null for an agency without one. `ownFigures`: the tool's figures are the map week's, not another date's. */
export async function listingEndOf(a: McpAgency | null | undefined, args: AskedRoutes, answer: object, ownFigures: boolean): Promise<ListingEnd | null> {
  if (!hasEnd(a)) return null;
  const today = agencyTodayIso(a.slug, a.timezone), passed = listingEndHasPassed(a.listingEndedOn, todayOf(a)), stopDay = isoDate(a.listingEndedOn)!;
  const said = { mostRoutesEnd: sentenceOf(a), mostRoutesEndNote: MCP_ANSWER_NOTES.mostRoutesEnd };
  const runsOn = (r: RouteEnd) => ownFigures && passed && r.lastDay >= today && r.lastDay > stopDay;
  const own = (await Promise.all(askedAlone(args).map(r => routeLastDay(a, r, args.day)))).filter(r => r !== null).sort(byLastDay)[0];
  if (own) return { own, lastDay: own.lastDay, fields: { ...said, ...(runsOn(own) ? { figuresFrom: MCP_ANSWER_NOTES.routeRunsOn(longDate(stopDay)!) } : {}) } };

  // An answer about several routes: each row past its last day says so itself, and one long past gives no figures.
  const ends = await endsByName(a), shown: RouteEnd[] = [], rows: Record<string, unknown> = {};
  for (const [key, list] of Object.entries(answer)) {
    if (!Array.isArray(list) || !list.some(x => typeof x?.route === 'string')) continue;
    rows[key] = list.map(row => {
      const end = typeof row?.route === 'string' ? ends.of(row) : null;
      if (end) shown.push(end);
      if (!end || end.lastDay >= today) return row;
      if (!ownFigures) return { ...row, routeEnded: MCP_ANSWER_NOTES.routeLastDay(end.route, longDate(end.lastDay)!) };
      const { words, hidden } = routeEndedWords(end, today);
      return hidden ? { route: row.route, ...(row.name ? { name: row.name } : {}), routeEnded: words, figuresHidden: true } : { ...row, routeEnded: words };
    });
  }
  // combined_frequency names the routes its figures are of as plain names: with only ended ones, the answer ends when the last of them did.
  const plain = 'routes' in answer && Array.isArray(answer.routes) && answer.routes.every(r => typeof r === 'string') ? answer.routes.map(r => ends.of({ route: r })) : [];
  const read = plain.filter(r => r !== null).sort(byLastDay), latest = plain.length && read.length === plain.length ? read.at(-1)! : null;
  if (latest && latest.lastDay < today) return { own: latest, lastDay: latest.lastDay, fields: { ...said, routesPastLastDay: read.map(r => pastRow(r, today)), routesPastLastDayNote: MCP_ANSWER_NOTES.routesPastLastDay } };
  const names = compared(args), asked = (await Promise.all(names.map(r => routeLastDay(a, r, args.day)))).filter(r => r !== null);
  const about = names.length ? (shown.length ? shown : asked) : [], still = about.filter(runsOn);
  const past = [...new Set((names.length ? [...asked, ...shown] : ends.all).filter(r => r.lastDay < today).sort(byLastDay).map(r => pastRow(r, today)))];
  return {
    own: null, lastDay: [...about].sort(byLastDay).at(-1)?.lastDay ?? null,
    fields: {
      ...rows, ...said,
      ...(still.length ? { figuresFrom: MCP_ANSWER_NOTES.namedRouteRunsOn([...new Set(still.map(r => r.route))], longDate(stopDay)!) } : {}),
      ...(past.length ? { routesPastLastDay: past, routesPastLastDayNote: MCP_ANSWER_NOTES.routesPastLastDay } : {}),
    },
  };
}
