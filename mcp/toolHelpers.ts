/**
 * Helpers the MCP's tool handlers share (CIV-1864): reading an agency, a period or a time window from the arguments,
 * map links, and the notes answers carry.
 */
import { hasEstimatedClockTime, timeRange } from '../shared/timeText';
import type { RouteEstimates } from '../shared/routeEstimatedMinutes';
import * as data from './atlasData';
import { agencyTodayIso, isNow, todayIso } from './nowClock';
import { figuresAreTodays, morningSay, nowOf, outToday, todaySay, type About, type NowService } from './todayService';
import { PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey } from '../shared/config';
import { DAY_TYPES, type DayType } from '../shared/rules/days';
import { PUBLIC_TIER_MAXES } from '../shared/rules/frequency';
import { SITE_URL } from '../shared/rules/paths';
import { MAP_URL } from '../shared/urlSchema';
import { AGENCIES_PARAM } from '../shared/shareUrlState';
import { buildRouteKey } from '../shared/routeKey';
import { isoDate, longDate } from '../shared/dateText';
import { endDateWithListingEnd, listingEndOf, listingEndsNamed, routeEndedWords } from './listingEnd';
import { noEndDateValidThrough } from '../shared/agencyPages';
import { NO_END_DATE_SHORT, ROLLING_END_SHORT } from '../shared/agencyPages/dates';
import { FEED_EXPIRING_DAYS, ENDED_SCHEDULE_HIDE_DAYS, LIST_PAGE_DEFAULT, LIST_PAGE_MAX } from '../shared/rules/limits';
import { endedScheduleHidden, givesNoEndDate, temporaryScheduleUntil } from '../shared/feedAvailability';
import { temporaryScheduleNotice } from '../shared/noticeCopy';
import { PERIODS } from './toolDefs';
import { MINUTES_PER_DAY } from '../shared/rules/periods';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { joinList } from '../shared/overflowText';
import { headwayEvery } from '../shared/headwayText';
import { studioTargetMapTier } from '../shared/studioVehicles';
import { stopNameNamesOther } from '../shared/stopNameText';
import { inputError } from '../shared/mcpInputError';

export type Args = Record<string, unknown>;

/**
 * A link to the same view on the Atlas map, built from the map's own link parameters (shared/urlSchema.ts): the
 * route card, or the agencies with a frequency filter, a day and a part of the day. The map always shows the live
 * release, so a link opens on the newest schedule; the answer's scheduleValidThrough says which one that is.
 */
export function mapLink(view: { route?: { agency: string; routeId: string }; agencies?: string[]; day?: string; period?: string; every?: number }): string {
  const q = new URLSearchParams();
  if (view.agencies?.length) q.set(AGENCIES_PARAM, view.agencies.join('.'));
  if (view.route) q.set(MAP_URL.route.key, buildRouteKey(view.route.agency, view.route.routeId));
  if (view.every != null && (PUBLIC_TIER_MAXES as readonly number[]).includes(view.every)) q.set(MAP_URL.headway.key, MAP_URL.headway.serialize(view.every));
  if (view.period) q.set(MAP_URL.period.key, view.period);
  if (view.day) q.set(MAP_URL.day.key, view.day);
  return `${SITE_URL}/?${q.toString()}`;
}

// The early-morning window rule lives with the hour-by-hour view that also reads it (#1868).
export { dayStartHas, startsInWindow, windowHas } from './atlasData';
/** The schedule's end date, or for a feed that gives none Ryan's "no end date" words (CIV-3115), never the placeholder cap. */
export const validThrough = (a: { slug?: string; timezone?: string | null; lastFeedExpiry?: string | null; noFeedEnd?: boolean; noFeedEndRolling?: boolean; timetableChangedAt?: string | null }, today = agencyTodayIso(a.slug, a.timezone)) =>
  givesNoEndDate({ noFeedEnd: a.noFeedEnd, end: a.lastFeedExpiry }, today.replace(/-/g, '')) ? noEndDateValidThrough(a, today) : isoDate(a.lastFeedExpiry);

/**
 * CIV-2081: an answer whose schedule ends within FEED_EXPIRING_DAYS (scheduleValidThrough, YYYY-MM-DD) carries a
 * warning beside it, and one whose schedule has already ended says so (#1955), so the figures aren't read as lasting. Every tool's answer passes through here on both servers.
 */
/** CIV-4443 (Ryan picked 1): whether a schedule end date (YYYY-MM-DD) is over ENDED_SCHEDULE_HIDE_DAYS days ended on `today`: the same test as the map and the cards (shared/feedAvailability). */
export const endedLongIso = (end: unknown, today = todayIso()): boolean =>
  typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end) && endedScheduleHidden(end.replace(/-/g, ''), today.replace(/-/g, ''));
/** CIV-5339: each public agency's schedule end date by slug (validThrough), as the ranking and totals read it. */
export const scheduleEnds = async (): Promise<Map<string, string | null>> => new Map((await data.publicAgencies()).map((x): [string, string | null] => [x.slug, validThrough(x)]));
/** CIV-5339: whether every feed of a ranked agency has a schedule over ENDED_SCHEDULE_HIDE_DAYS days ended (endedLongIso), by the ends scheduleEnds gives. */
export const endedLongEntry = (members: ReadonlyArray<{ slug: string; timezone?: string | null }>, ends: ReadonlyMap<string, string | null>): boolean => members.every(m => endedLongIso(ends.get(m.slug), agencyTodayIso(m.slug, m.timezone)));
/** CIV-5339: the page a paged list asks for (offset and limit): where it starts (0 when no offset) and how many rows it holds (LIST_PAGE_DEFAULT when no limit, at least 1, at most LIST_PAGE_MAX). */
export const pageOf = (args: Args): { from: number; size: number } => ({
  from: args.offset != null ? Math.max(0, Number(args.offset)) : 0,
  size: args.limit != null ? Math.max(1, Math.min(LIST_PAGE_MAX, Number(args.limit))) : LIST_PAGE_DEFAULT,
});
/** The shared list cut (listCut.ts, apart so atlasData can use it without a cycle), re-exported here with the other shared helpers. */
export { cutList } from './listCut.js';
/** CIV-6221: the stop card's explanation of a time Atlas worked out, as a note, when `estimated` says an answer gives one. */
/**
 * CIV-6221: whether route_frequency gives a clock time Atlas worked out: in a card line's words, or a direction's last departure at
 * its line stop. `est` is what the route's rows name (data.routeEstimatedTimes); a line's own minutes are its `estimated`, from the edge that wrote its words.
 */
export function estimatedLinesShown(
  est: RouteEstimates,
  periods: ReadonlyArray<{ period: PeriodKey; cardLines?: Array<{ lines: Array<{ value: string; estimated?: readonly number[] }> }> }>,
  directionSpans: ReadonlyArray<{ lastAtLineStop?: { time: string } }>,
): boolean {
  const lineHit = periods.some(p => (p.cardLines ?? []).flatMap(d => d.lines).some(l => hasEstimatedClockTime(l.value, est.all || l.estimated)));
  return lineHit || directionSpans.some(d => !!d.lastAtLineStop && hasEstimatedClockTime(d.lastAtLineStop.time, est.all || est.spans));
}

export const estimatedTimesField = (estimated: boolean): { estimatedTimesNote: string } | Record<string, never> =>
  estimated ? { estimatedTimesNote: MCP_ANSWER_NOTES.estimatedTimes } : {};
/**
 * Atlas-Internal#1783 (CIV-5353 b3): a name matched loosely is said to match no route exactly, with the route answered
 * for named. A route asked for by its own name (routeAskedByOwnName) carries no such note.
 */
export const noExactRouteNameNote = <R extends Pick<data.RouteRows, 'shortName' | 'name' | 'longName'>>(found: R | null | undefined, asked: unknown, foundLabel: string) =>
  found && !data.routeAskedByOwnName(found, String(asked ?? '')) ? { noExactRouteNameNote: MCP_ANSWER_NOTES.routeAskedNoExactMatch(asked, foundLabel) } : {};
/**
 * CIV-5280 (Atlas-Internal#1639): a schedule that has ended, but under ENDED_SCHEDULE_HIDE_DAYS days ago, still has its
 * figures; every tool says it has ended, in these words. NFTA (ended 2026-12-05) read as current in compare_agencies and
 * list_agencies.
 */
export const endedRecentlyIso = (end: unknown, today = todayIso()): end is string =>
  typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end) && end < today && !endedLongIso(end, today);
export const scheduleEndedNote = (end: string): string =>
  `This schedule ended on ${end}. Atlas has no current figures for this agency until it publishes a new schedule; say so first, and give these figures only as the ended schedule's.`;
/** What an answer says in place of figures for an agency whose schedule has been over ENDED_SCHEDULE_HIDE_DAYS days ended. */
export const figuresHiddenNote = (end: string): string =>
  `This schedule ended on ${end}, over ${ENDED_SCHEDULE_HIDE_DAYS} days ago. Atlas no longer shows its figures until the agency publishes a new schedule; say so, and give no frequency or headway for this agency.`;
const KEPT_WHEN_HIDDEN = ['agency', 'route', 'place', 'stop', 'day', 'period', 'scheduleValidThrough', 'source'];
/** An answer for an ended-long agency without its figures: only what it was asked about, the end date and the note. */
function withoutFigures(answer: object, end: string, note = figuresHiddenNote(end)): object {
  const kept = Object.fromEntries(Object.entries(answer).filter(([k]) => KEPT_WHEN_HIDDEN.includes(k)));
  return { ...kept, scheduleEnded: note, figuresHidden: true };
}

/** CIV-5153 (#1584): the answer's end date with the note to give it, placed right after scheduleValidThrough. */
function withEndDateNote(answer: object, end: string): object {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(answer)) { out[k] = v; if (k === 'scheduleValidThrough') out.scheduleValidThroughNote = MCP_ANSWER_NOTES.giveEndDate(end); }
  return out;
}

export function scheduleEndsSoon(result: unknown, today = todayIso()): unknown {
  const rows = (result as { agencies?: unknown } | null)?.agencies;
  const rowEnd = (r: unknown) => (r as { scheduleValidThrough?: unknown } | null)?.scheduleValidThrough;
  // CIV-5280: a compare row whose schedule ended under 90 days ago keeps its figures and says it has ended.
  if (Array.isArray(rows) && rows.some(r => endedLongIso(rowEnd(r), today) || endedRecentlyIso(rowEnd(r), today))) {
    return { ...(result as object), agencies: rows.map(r => { const e = rowEnd(r); return endedLongIso(e, today) ? withoutFigures(r as object, e as string) : endedRecentlyIso(e, today) ? { ...(r as object), scheduleEnded: scheduleEndedNote(e) } : r; }) };
  }
  const end = (result as { scheduleValidThrough?: unknown } | null)?.scheduleValidThrough;
  if (typeof end === 'string' && [NO_END_DATE_SHORT, ROLLING_END_SHORT].some(words => end.startsWith(words))) return withEndDateNote(result as object, end);
  if (typeof end !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return result;
  // CIV-4443: over 90 days ended, no figures at all; a compare answer hides each such agency's own row the same way.
  if (endedLongIso(end, today)) return withoutFigures(result as object, end);
  // #1955: a schedule that has already ended (Moose Jaw, 2024-03-31) said nothing, so its figures read as current.
  if (end < today) return { ...(result as object), scheduleEnded: scheduleEndedNote(end) };
  const days = Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000);
  if (days > FEED_EXPIRING_DAYS) return withEndDateNote(result as object, end);
  return { ...(result as object), scheduleEndsSoon: `This schedule ends ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`} (${end}). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.` };
}

/** Every agency name an answer names: its `agency` and `toAgency` (transfer_waits, CIV-7346) fields at any depth, and list_agencies' "name | …" rows. */
export function agencyNamesIn(result: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown, key?: string) => {
    if (typeof v === 'string') { if (key === 'agency' || key === 'agencies' || key === 'toAgency') out.push(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(result);
  return out;
}
/** #1694, CIV-3102: an answer that uses an agency whose licence or feed publisher requires a credit carries it, to give at the end with its link. */
export async function withFeedCredits(result: unknown, usedNames: readonly string[] = []): Promise<unknown> {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const names = [...new Set([...agencyNamesIn(result), ...usedNames])];
  if (!names.length) return result;
  const credits = await data.creditsFor(names);
  if (!credits.length) return result;
  // CIV-5282 (Atlas-Internal#1641): an answer naming agencies the credit is not for (REM beside STM, ION's matches beside
  // TTC) says whose it is: Haiku gave STM's credit for REM. One agency's answer reads as before.
  const named = await data.catalogNamesIn(names);
  const credited = new Set(credits.flatMap(c => c.agencies));
  const own = [...new Set(credits.filter(c => c.ownWords).flatMap(c => c.agencies))];
  const others = named.some(n => !credited.has(n));
  return {
    ...(result as object), credit: credits.map(creditMarkdown).join('; '),
    ...(others ? { creditFor: credits.map(c => `${joinList(c.agencies)}: ${creditMarkdown(c)}`) } : {}),
    creditNote: [own.length ? CREDIT_NOTE_OWN_WORDS : CREDIT_NOTE, ...(own.length ? [MCP_ANSWER_NOTES.creditOwnWords(own)] : []), ...(others ? [MCP_ANSWER_NOTES.creditForOnly] : [])].join(' '),
  };
}

/** CIV-3192: how an assistant gives the credit: word for word, its link kept as a link on the licence's name. */
export const CREDIT_NOTE = 'Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence\'s name; show no bare address): the data\'s licence requires it.';
/** CIV-5282: the same, where a credit's linked words are ones its licence sets, which can be a site's name ("Visit fairfaxconnector.com"). */
const CREDIT_NOTE_OWN_WORDS = 'Give this credit word for word at the end of the answer, keeping its markdown link exactly as given, site name included, and add no other address: the data\'s licence requires it.';

/**
 * CIV-3192 (Ryan: "like the text is the link i mean"): a credit as markdown, its words unchanged. The licence's name,
 * where the credit says it, becomes the link; otherwise the whole line is the link. Never a bare address.
 */
export function creditMarkdown(c: { label: string; href: string; linkText?: string | null }): string {
  const esc = (s: string) => s.replace(/([\\[\]])/g, '\\$1');
  if (c.linkText && c.label.includes(c.linkText)) {
    const i = c.label.indexOf(c.linkText);
    return `${esc(c.label.slice(0, i))}[${esc(c.linkText)}](${c.href})${esc(c.label.slice(i + c.linkText.length))}`;
  }
  return `[${esc(c.label)}](${c.href})`;
}

/** CIV-3192: which assistant asked, from the MCP initialize clientInfo name; "mcp" when it doesn't say. */
export type McpClient = 'claude' | 'chatgpt' | 'mcp';
export const MCP_CLIENTS: readonly McpClient[] = ['claude', 'chatgpt', 'mcp'];
export function mcpClientFrom(name: unknown): McpClient {
  if (typeof name !== 'string') return 'mcp';
  if (/claude|anthropic/i.test(name)) return 'claude';
  if (/openai|chatgpt/i.test(name)) return 'chatgpt';
  return 'mcp';
}

/** CIV-3192: every Atlas link in an answer carries utm_source=mcp and utm_medium=<the assistant>, so visits from MCP answers can be counted. */
export function withMapLinkTags(value: unknown, client: McpClient): unknown {
  if (typeof value === 'string') {
    if (!value.startsWith(`${SITE_URL}/`)) return value;
    const u = new URL(value);
    u.searchParams.set('utm_source', 'mcp');
    u.searchParams.set('utm_medium', client);
    return u.toString();
  }
  if (Array.isArray(value)) return value.map(v => withMapLinkTags(v, client));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withMapLinkTags(v, client)]));
  return value;
}
/**
 * CIV-4391 (#2246): an answer about one agency that gives no schedule end date of its own (the Live tools, on-demand
 * zones) gets the agency's, read as the tool read the agency, so every answer says how current the schedule behind it is.
 */
/** The agency an answer names, or null when none is named or none is found: a catalog read that fails must not fail the answer. */
async function namedAgency(args: Args): Promise<Awaited<ReturnType<typeof data.findAgency>>> {
  if (typeof args.agency !== 'string' || !args.agency.trim()) return null;
  try { return await data.findAgency(args.agency, await data.publicAgencies()); } catch { return null; }
}

export async function withAgencyScheduleEnd(result: unknown, args: Args, agency?: Awaited<ReturnType<typeof data.findAgency>>): Promise<unknown> {
  if (!result || typeof result !== 'object' || Array.isArray(result) || 'scheduleValidThrough' in result) return result;
  if (typeof args.agency !== 'string' || !args.agency.trim()) return result;
  const a = agency !== undefined ? agency : await namedAgency(args);
  return a ? { ...result, scheduleValidThrough: validThrough(a) } : result;
}

/** CIV-6870: the tools whose figures come from the week the map reads. History, comparisons and the Live tools read other dates. */
const READS_MAP_WEEK = new Set(['route_frequency', 'stop_frequency', 'combined_frequency', 'trip_time', 'transfer_waits', 'night_service', 'routes_by_hours',
  'routes_at_frequency', 'route_standards', 'service_amounts', 'buses_needed']);

/**
 * CIV-6870 (#2101): the route card's and agency card's own sentence (N148) where the week read is a holiday or break week, beside the
 * schedule's end date: Kingston 12's answer gave May 2, 2027 and never said its trips were the Christmas break's. A route named in
 * the question reads its own rows for the day answered; with no route named, the agency's own note for that day (CIV-7694: Saturday and Sunday have their own).
 */
export async function withTemporarySchedule(result: unknown, args: Args, tool: string, a: Awaited<ReturnType<typeof namedAgency>>): Promise<unknown> {
  if (!a || !READS_MAP_WEEK.has(tool) || !result || typeof result !== 'object' || Array.isArray(result) || 'scheduleEnded' in result || 'figuresHidden' in result) return result;
  const day = data.parseDay((result as { day?: unknown }).day ?? args.day);
  const route = typeof args.route === 'string' && args.route.trim() ? args.route : null;
  const found = route && await data.findRouteOn(a, route, day);
  const until = found ? (await data.routeWithRows(a, day, found)).rows.map(row => temporaryScheduleUntil(row, a)).find(d => d != null)
    : route ? null : temporaryScheduleUntil(day === 'Weekday' ? a : { temporaryService: true, temporaryUntil: a.temporaryWeekend?.[day] }, a);
  return until ? { ...result, temporarySchedule: temporaryScheduleNotice(found ? 'route' : 'agency', until), temporaryScheduleNote: MCP_ANSWER_NOTES.temporarySchedule } : result;
}

/** CIV-7090: one agency's answer with its listing end said, and the route's own last day where the file's comes later. A route past its last day says so, and shows no figures over ENDED_SCHEDULE_HIDE_DAYS days after it; a tool that reads other dates (READS_MAP_WEEK) only says it, since its figures are not that week's. */
async function withListingEnd(result: unknown, args: Args, tool: string, named: Awaited<ReturnType<typeof namedAgency>>, today: string, used: readonly string[] = []): Promise<unknown> {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return scheduleEndsSoon(result, today);
  const answered = (result as { agency?: unknown }).agency;
  const a = named ?? (typeof answered === 'string' ? (await data.publicAgencies()).find(x => x.name === answered) : null);
  const ownFigures = READS_MAP_WEEK.has(tool) || tool === 'routes_near', listing = await listingEndOf(a, args, result, ownFigures);
  if (!listing || endedLongIso((result as { scheduleValidThrough?: unknown }).scheduleValidThrough, today)) {
    const out = scheduleEndsSoon(result, today);
    return { ...(out as object), ...(listing ? {} : await listingEndsNamed(out as object, [...agencyNamesIn(out), ...used])) };
  }
  const { own, lastDay, fields } = listing, dated = lastDay ? { ...result, scheduleValidThrough: lastDay } : result;
  if (own && own.lastDay < today) {
    if (!ownFigures) return { ...dated, routeEnded: MCP_ANSWER_NOTES.routeLastDay(own.route, longDate(own.lastDay)!), ...fields };
    const { words, hidden } = routeEndedWords(own, today);
    return { ...(hidden ? withoutFigures(dated, own.lastDay, words) : { ...dated, routeEnded: words }), ...fields };
  }
  // Every route compared has ended: each row says so, and the date is the last of theirs, already past.
  if (lastDay && lastDay < today) return { ...dated, ...fields };
  const out = scheduleEndsSoon(dated, today) as Record<string, unknown>, end = out.scheduleValidThrough;
  const whole = !lastDay && 'scheduleValidThroughNote' in out && typeof end === 'string' ? endDateWithListingEnd(a, end) : null;
  return { ...out, ...(whole ? { scheduleValidThroughNote: MCP_ANSWER_NOTES.giveEndDateLine(whole) } : {}), ...fields };
}

/** #1591: answers that use no agency's data (find_route's closest guesses), so they carry no feed credit. */
const UNCREDITED = new WeakSet<object>();
export const withoutCredit = <T extends object>(answer: T): T => { UNCREDITED.add(answer); return answer; };

/**
 * CIV-7346 (Atlas-Internal#2322): the catalog names of the agencies an answer uses, where it writes them another way ("UP Express", "TTC").
 * Credits are found by catalog name, so without these the answer carries none.
 */
const USED_AGENCIES = new WeakMap<object, readonly string[]>();
export const usingAgencies = <T extends object>(answer: T, names: readonly string[]): T => { USED_AGENCIES.set(answer, names); return answer; };

/** Every tool's answer, with the schedule-ending warning (CIV-2081) and any credit a feed publisher requires (#1694). */
export function withScheduleWarning<T extends Record<string, (args: Args) => unknown | Promise<unknown>>>(handlers: T): T {
  return Object.fromEntries(Object.entries(handlers).map(([name, h]) => [name, async (args: Args) => {
    const raw = await h(args);
    // A one-agency answer's end-date wording reads that agency's own today, as the site does; multi-agency
    // answers keep the UTC default until each row can carry its zone.
    const named = await namedAgency(args), used = raw && typeof raw === 'object' ? USED_AGENCIES.get(raw) : undefined;
    const out = await withTemporarySchedule(await withListingEnd(await withAgencyScheduleEnd(raw, args, named), args, name, named, agencyTodayIso(named?.slug, named?.timezone), used), args, name, named);
    // CIV-5279: an agency found by a place it serves is named as such, so its answer never reads as another agency's.
    const place = named && out && typeof out === 'object' && !Array.isArray(out) ? await data.foundByPlace(named, String(args.agency)) : null;
    const byPlace = named && place ? { ...(out as object), agencyReadAsPlaceNote: MCP_ANSWER_NOTES.agencyReadAsPlace(String(args.agency), named.name, place) } : out;
    return raw && typeof raw === 'object' && UNCREDITED.has(raw) ? byPlace : withFeedCredits(byPlace, used);
  }])) as T;
}
export const SOURCE = "Atlas's published schedule data for this agency.";

/**
 * The agency a tool was asked about. CIV-4445: a name that answers to several (MTA New York's feeds, "Valley Metro") is
 * settled by the route asked, when exactly one of them runs a route by that name; a name that matches none says the
 * closest few, as find_route lists them.
 */
export async function needAgency(q: unknown, route?: unknown) {
  let a;
  try { a = await data.findAgency(String(q ?? '')); } catch (e) {
    const r = typeof route === 'string' || typeof route === 'number' ? String(route).trim() : '';
    if (!(e instanceof data.AgencyChoiceError) || !r) throw e;
    const running = (await Promise.all(e.candidates.map(async c => (await data.runsRouteNamed(c, r)) ? c : null))).filter(c => c !== null);
    if (running.length !== 1) throw e;
    return running[0];
  }
  if (!a) {
    const elsewhere = await data.agencyNotOnThisServer(String(q ?? ''));
    if (elsewhere) throw inputError(await data.notOnThisServerNote([elsewhere.name]));
    throw await data.noAgencyMatching(q);
  }
  return a;
}
/**
 * CIV-5340: the agency a name finds among the public agencies (not only those this server has schedules for), or the one
 * "no agency matching" error with the closest few of that same list. The tools that need no schedule files (History, schedule
 * changes, Live) ask this; needAgency is for those that read the schedule.
 */
export async function needPublicAgency(q: unknown) {
  const list = await data.publicAgencies();
  const a = await data.findAgency(String(q ?? ''), list);
  if (!a) throw await data.noAgencyMatching(q, list);
  return a;
}
/**
 * CIV-4418: a period left out (or sent as the text "undefined") says it is missing, and a day type sent as the period
 * says to pass it as day, each with the choices, instead of echoing 'Unknown period "undefined"'.
 * `nowToo` adds "now" to the choices, for the tools that take it.
 */
export function needPeriod(p: unknown, nowToo = false) {
  const k = data.parsePeriod(p);
  if (k) return k;
  const choices = `${PERIODS.join(', ')}${nowToo ? ', or "now" for the agency\'s current part of the day' : ''}`;
  const typed = String(p ?? '').trim();
  if (!typed || typed === 'undefined' || typed === 'null') throw inputError(`No period was given. Call again with period set to one of: ${choices}.`);
  const day = DAY_TYPES.find(d => d.toLowerCase() === typed.toLowerCase());
  if (day) throw inputError(`"${day}" is a day type, not a part of the day: pass it as day, and period as one of: ${choices}.`);
  throw inputError(`Unknown period "${typed}". Use one of: ${choices}.`);
}
/** A time window from from_time/to_time, or null when neither is given. */
export function window(args: Args): { start: number; end: number; label: string; periods: string[] } | null {
  if (args.from_time == null && args.to_time == null) return null;
  const start = data.parseClock(args.from_time ?? '0:00'), clockEnd = data.parseClock(args.to_time ?? '24:00');
  // Both times given and equal spans nothing, not a day: say so instead of reading it as 24 hours past midnight.
  if (args.from_time != null && args.to_time != null && start != null && start === clockEnd) throw inputError('Give an end time after the start time: from_time and to_time are the same, so the window spans nothing. To run past midnight, give the end earlier on the clock, such as "22:00" and "04:00".');
  // A window that ends earlier on the clock runs past midnight (10 PM to 4 AM), read as the schedule writes it (to 28:00).
  const end = clockEnd != null && start != null && clockEnd <= start && clockEnd + MINUTES_PER_DAY - start <= MINUTES_PER_DAY ? clockEnd + MINUTES_PER_DAY : clockEnd;
  if (start == null || end == null || end <= start) throw inputError('Give the window as from_time and to_time, such as "10:00" and "18:00", or "22:00" and "04:00" past midnight.');
  return { start, end, label: timeRange(start, end), periods: data.periodsIn(start, end) };
}
/** The asked agency plus any also_agencies, each once. */
export async function withAlso(a: Awaited<ReturnType<typeof needAgency>>, args: Args) {
  const more = await Promise.all((Array.isArray(args.also_agencies) ? args.also_agencies : []).map(q => needAgency(q)));
  return [a, ...more].filter((x, i, all) => all.findIndex(y => y.slug === x.slug) === i);
}
/**
 * #1629 point 5: a window before 6 AM reads two mornings, so the note says which is which (TTC 320 Saturday 5-6 AM read
 * Saturday's own first hour while naming Overnight, which on Saturday's service day is Sunday morning).
 */
export const windowNote = (w: { start: number; label: string; periods: string[] }) => `The window ${w.label} overlaps these Atlas periods: ${w.periods.join(', ')}. Hourly figures are the typical wait in trips leaving that hour.${w.start < FIRST_PERIOD_START ? EARLY_WINDOW_NOTE : ''}`;
const FIRST_PERIOD_START = PERIOD_MINUTES[PERIOD_KEYS[0]].start;
const EARLY_WINDOW_NOTE = ' Before 6 AM a day type holds two mornings: an hour or time marked "(after midnight)" is the night after this day\'s evening, early the next calendar morning, as the service day runs, and the 5 AM hour is this day\'s own first hour. Say which morning each figure is.';

/** The agency's "now" (#1627): its local time, day type and Atlas period, from its own time zone, and what its date runs (CIV-7507). */
export async function nowAt(a: { slug: string; name: string; region?: string | null }): Promise<NowService> { return nowOf(a); }
/**
 * What "now" used, for the answer: first what today's date runs where it isn't the ordinary day (CIV-7507), then the clock, plus a
 * no-service note when nothing is scheduled in this period. `shown` is the day type the answer's figures are for.
 */
export const nowBlock = (n: NowService, shown: DayType, noService = false, about: About = {}) => {
  const own = todaySay(n, shown, about), today = [own, morningSay(n, about)].filter(Boolean).join(' '), todays = figuresAreTodays(n.service) && !(about.routeIds && outToday(n.service, about.routeIds));
  return {
    ...(today ? { today } : {}),
    now: { used: n.used, say: MCP_ANSWER_NOTES.nowSay, ...(own ? {} : { date: MCP_ANSWER_NOTES.dateOrdinary(n.service.date, n.service.own) }) },
    ...(noService && todays ? { nowNote: MCP_ANSWER_NOTES.nowNoService(n) } : {}),
  };
};
/**
 * CIV-7155: what a route near a place has in a part of the day. "no service" only where Atlas has its hours that day, or the route never runs then;
 * else its hours and its schedule would disagree. CIV-7293: a route not in the day's list with none on the date read repeats its hours' words.
 */
export const nearSchedule = (r: { service?: unknown; weekdayService?: unknown }, day: DayType, shown: string | null | undefined): string =>
{
  if (shown && shown !== 'no service') return shown;
  const hours = r.service ?? r.weekdayService;
  if (hours === MCP_ANSWER_NOTES.nearNoHours(day)) return MCP_ANSWER_NOTES.nearNoFigures(day);
  return !shown && typeof hours === 'string' && hours !== MCP_ANSWER_NOTES.nearNoServiceThatDay(day, null) ? hours : 'no service';
};
/** A period argument that may be "now": the period and day to read, and the "now" used, if any. */
export async function periodOrNow(a: { slug: string; name: string; region?: string | null }, p: unknown, d: unknown): Promise<{ key: PeriodKey; dayType: DayType; now: NowService | null }> {
  if (!isNow(p)) return { key: needPeriod(p, true), dayType: data.parseDay(d), now: null };
  const now = await nowAt(a);
  return { key: now.period, dayType: d != null ? data.parseDay(d) : now.day, now };
}
/** A time window that may start "now": the hour from the agency's current time, on the service day's clock (1:30 AM after a weekday is 25:30). */
export async function windowOrNow(a: { slug: string; name: string; region?: string | null }, args: Args): Promise<{ w: ReturnType<typeof window>; now: NowService | null }> {
  if (!isNow(args.from_time) && !isNow(args.to_time)) return { w: window(args), now: null };
  const now = await nowAt(a);
  const start = now.minutes, end = now.minutes + 60;
  return { w: { start, end, label: timeRange(start, end), periods: data.periodsIn(start, end) }, now };
}

/**
 * CIV-2087 (#1685), Ryan picked option 1: each answer says which figure it gives. The frequency tools give the typical
 * wait; History and Changes give the map's grade. The numbers are unchanged.
 */
export const FIGURE_LABELS = {
  typical: 'the typical wait',
  grade: 'the slowest regular wait in this part of the day (the map\'s grade)',
} as const;

/**
 * CIV-3731: the one sentence History and Changes answers use to say their figure is the map's grade, and which tool gives
 * the typical wait instead ("Each figure is ..., not the typical wait route_frequency gives.").
 */
export const gradeFigure = (subject: string, typicalTool: string): string =>
  `${subject} ${FIGURE_LABELS.grade}, not ${FIGURE_LABELS.typical} ${typicalTool} gives.`;

/**
 * CIV-4720: every tool that takes both a stop name and a stop_id says when the name names a different stop, never
 * answering for the stop_id's stop without a word.
 */
export function stopIdNameNote(stopId: string | null, matched: string, asked: unknown): { stopAsked?: string; stopNameNote?: string } {
  const name = String(asked ?? '').trim();
  return stopId && stopNameNamesOther(name, matched) ? { stopAsked: name, stopNameNote: MCP_ANSWER_NOTES.stopIdNameDiffers(stopId, matched, name) } : {};
}

/** CIV-5234: the map tier a typed buses_needed target would be drawn in (the map's own rule, publicTierOf), with its note; nothing for a preset or no target. */
export function busesMapTier(every: number | null): { mapTier?: string; mapTierNote?: string } {
  const tier = every == null ? null : studioTargetMapTier(every);
  return every != null && tier != null && tier !== every ? { mapTier: headwayEvery(tier), mapTierNote: MCP_ANSWER_NOTES.busesMapTier(every, tier) } : {};
}

/** CIV-6783: an answer in which any route names shorter buses before its first full-route bus also says what they are. */
export const withShorterTripsNote = (answer: unknown): unknown =>
  JSON.stringify(answer)?.includes('"shorterTripsFirst":') ? { ...(answer as object), shorterTripsFirstNote: MCP_ANSWER_NOTES.shorterTripsFirstRow } : answer;
