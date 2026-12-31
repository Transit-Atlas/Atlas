/**
 * CIV-7507: the one place every tool that takes "now" learns what today's date runs. On a holiday the MCP gave the ordinary
 * weekday as now's service (Kingston and Ann Arbor on December 25, 2026, with no buses at all). The date is read from the table
 * the daily job makes from each agency's own timetable (shared/serviceDates.ts), never from the day of the week alone.
 */
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { cutList } from './listCut';
import { agencyNow, nowMs, type NowInfo } from './nowClock';
import { PERIOD_KEYS, periodWithHours } from '../shared/config';
import { clockTime } from '../shared/timeText';
import { dayNumber, ymdOf } from '../shared/dayNumbers';
import { vehiclesWordForLabels } from '../shared/modeVehicles';
import { joinList } from '../shared/overflowText';
import { dayInSentence, type DayType } from '../shared/rules/days';
import { isPublicHoliday } from '../shared/publicHolidays';
import { dateServiceOf, heldOnHoliday, type DateService } from '../shared/serviceDates';

/** The agency's now, with what its date runs. `day` is the day type whose figures stand for today, or the ordinary one where none do. */
export interface NowService extends NowInfo {
  service: DateService; who: string; vehicles: string;
  /** Overnight (2 to 6 AM), still the day before's service: what the new calendar date runs, whose morning is next. */
  morning?: DateService;
}

type Agency = { slug: string; name: string; region?: string | null };
/** The most routes named: with no trips that date, and with other trips (Strategy: names where there are ten or fewer). */
const OUT_NAMED = 40, DIFFER_NAMED = 10;

/** Whether today's date runs the timetable the figures are read from, so they can be given as now's. */
export const figuresAreTodays = (s: DateService): boolean => s.kind === 'runs' && !s.other;

export async function nowOf(a: Agency, ms = nowMs()): Promise<NowService> {
  const n = agencyNow(a, await data.timeZoneOf(a.slug), ms);
  // A table that couldn't be read is no table: the answer then says Atlas can't tell, instead of giving no warning or no answer.
  const table = (await data.currentStore().serviceDates?.().catch(() => null)) ?? null;
  const on = (date: string) => heldOnHoliday(dateServiceOf(table, a.slug, date), ymd => isPublicHoliday(ymd, a.region));
  const dayOf = (s: DateService): DayType => (s.kind === 'runs' ? s.day : s.own);
  const service = on(n.date), day = dayOf(service);
  const tomorrow = ymdOf(dayNumber(n.date) + 1);
  // The next part of the day is this date's, or the next date's first.
  const morning = n.period === PERIOD_KEYS.at(-1) ? on(tomorrow) : undefined, nextDay = morning ? dayOf(morning) : day;
  // Before 6 AM the new calendar day's own first trips run only where that date has service like the day type's.
  const newDay = n.newDay && figuresAreTodays(on(tomorrow)) ? dayOf(on(tomorrow)) : undefined;
  const { newDay: _newDay, ...rest } = n;
  const vehicles = service.kind === 'none' || morning?.kind === 'none' ? vehiclesWordForLabels((await data.routeList(a as never, service.own)).map(r => r.mode)) : '';
  return {
    ...rest, ...(newDay ? { newDay } : {}), day, service, ...(morning ? { morning } : {}), who: a.name, vehicles: vehicles === 'vehicles' ? 'trips' : vehicles || 'trips',
    used: n.used.replace(/^[^,]+/, figuresAreTodays(service) ? day : `The ordinary ${dayInSentence(day)}`),
    // Named only where that date runs the day's timetable: at 5:30 AM on December 25, Kingston's next service isn't "Weekday, AM peak".
    next: { ...n.next, day: nextDay, label: figuresAreTodays(morning ?? service) ? `${nextDay}, ${periodWithHours(n.next.period)}` : '' },
  };
}

/** Which routes an answer is about: one route by its ids, or the ones it lists, by name or by id; everything when left out. */
export interface About { routeIds?: readonly string[]; names?: ReadonlySet<string>; ids?: ReadonlySet<string> }

type Differs = Extract<DateService, { kind: 'runs' }>['differs'][number];
const hit = (d: Differs, about: About) => (about.routeIds ? d.ids.some(id => about.routeIds!.includes(id)) : about.ids ? d.ids.some(id => about.ids!.has(id)) : !about.names || about.names.has(d.name));

/** One route's own line for the date, or null where it runs exactly the day its figures are read from. */
function routeLine(s: Extract<DateService, { kind: 'runs' }>, about: About): { say: string; out: boolean; whole?: true } | null {
  // The date differs somewhere and the file has no such route id, so nothing says whether this one is among them.
  if ((s.differs.length || s.other) && about.routeIds!.some(id => s.unmatched?.includes(id))) return { say: MCP_ANSWER_NOTES.dateRouteUnknown(s.date, s.day), out: false, whole: true };
  const mine = s.differs.filter(d => hit(d, about));
  if (!mine.length) return null;
  // A route the agency doesn't list has no ids and gets no line.
  const ids = about.routeIds!, every = ids.every(id => mine.some(d => d.ids.includes(id)));
  const out = mine.every(d => d.trips === 0);
  if (out && every) return { say: MCP_ANSWER_NOTES.dateNoService('This route', 'trips', s.date), out: true };
  const [d] = mine, counted = mine.length === 1 && every && !d.countsUnsure;
  if (counted && d.trips !== d.ordinary.trips && d.ordinary.trips) return { say: MCP_ANSWER_NOTES.dateRouteTrips(s.date, s.day, d.trips, d.ordinary.trips), out: false };
  if (counted && d.trips && d.trips === d.ordinary.trips) return { say: MCP_ANSWER_NOTES.dateRouteOtherTimes(s.date), out: false };
  const firsts = mine.flatMap(x => x.first ?? []), lasts = mine.flatMap(x => x.last ?? []);
  return every && firsts.length ? { say: MCP_ANSWER_NOTES.dateRouteTimes(s.date, s.day, { first: clockTime(Math.min(...firsts)), last: clockTime(Math.max(...lasts)) }), out: false }
    : { say: MCP_ANSWER_NOTES.dateDiffers('This route', s.date, s.day), out: false };
}

/** What to say of a route the file has no id for, on a date that differs: its figures aren't known to be today's (Miami's Metrorail). */
export const unsureToday = (s: DateService, routeIds: readonly string[]): string | null => {
  const line = s.kind === 'runs' ? routeLine(s, { routeIds }) : null;
  return line?.whole ? line.say : null;
};

/** Whether a route has no trips on the date though the day its figures are read from does. */
export const outToday = (s: DateService, routeIds: readonly string[]): boolean => s.kind === 'runs' && !!routeLine(s, { routeIds })?.out;

export const notRunning = (who: string, vehicles: string, s: Exclude<DateService, { kind: 'runs' }>) =>
  s.kind === 'unknown' ? MCP_ANSWER_NOTES.dateUnknown(who, s) : MCP_ANSWER_NOTES.dateNoService(`${who}'s timetable`, vehicles, s.date);

/**
 * Which agencies' buses go into one number for "now" (Strategy, 2026-12-26): those whose date runs the same day's timetable, the first such
 * agency's. Any other is left out and named, since an app quotes the number and not the note beside it. Where none is known to run a
 * day's timetable, the figures are the ordinary day's, labelled, for every agency but those with no buses at all.
 * `given`: the person named the day. Then an agency is left out only where that day's timetable runs today at one of them; else the
 * question isn't about today (Saturday, on a Thursday).
 */
export function countedToday(nows: ReadonlyMap<string, NowService>, first: NowService, { on = 'service', read, given = false }: { on?: 'service' | 'morning'; read?: DayType; given?: boolean } = {}): { day: DayType; head: NowService; out: Map<string, DateService>; today: boolean } {
  const all = [...nows].flatMap(([slug, n]) => (n[on] ? [{ slug, n, s: n[on] }] : []));
  const dayRun = (s: DateService) => (s.kind === 'runs' && figuresAreTodays(s) ? s.day : null);
  const day = read ?? all.map(x => dayRun(x.s)).find(d => d != null) ?? first.day;
  const known = all.some(x => dayRun(x.s) === day), noneRuns = all.every(x => x.s.kind === 'none');
  if (given && !known) return { day, head: first, out: new Map(), today: false };
  const out = new Map(all.filter(x => (known ? dayRun(x.s) !== day : !noneRuns && x.s.kind === 'none')).map(x => [x.slug, x.s]));
  return { day, head: all.find(x => !out.has(x.slug))?.n ?? first, out, today: true };
}

/** An agency left out of a "now" number for `read`, and why. */
export const notCounted = (who: string, vehicles: string, s: DateService, read: DayType): string => {
  const word = vehicles === 'vehicles' ? 'trips' : vehicles;
  return s.kind === 'none' ? notRunning(who, word, s) : s.kind === 'unknown' ? MCP_ANSWER_NOTES.leftOutUnknown(who, word)
    : s.other ? `${MCP_ANSWER_NOTES.dateDiffers(who, s.date, s.own)} ${MCP_ANSWER_NOTES.leftOutToo(word)}` : MCP_ANSWER_NOTES.leftOutOtherDay(who, word, s.date, s.day, read);
};

/**
 * From 2 to 6 AM, when "now" is still the day before's service: what the new date itself runs, where it isn't its ordinary day.
 * No figures here are that date's, so nothing is said of them. A date Atlas can't tell isn't said twice.
 */
export function morningSay(n: Pick<NowService, 'service' | 'who' | 'vehicles' | 'morning'>, about: About = {}): string | null {
  const s = n.morning;
  if (!s || (s.kind === 'unknown' && n.service.kind === 'unknown')) return null;
  if (s.kind !== 'runs') return notRunning(n.who, n.vehicles, s);
  if (about.routeIds) { const line = routeLine(s, about); if (line?.out) return line.say; }
  return s.other ? MCP_ANSWER_NOTES.dateDiffers(n.who, s.date, s.own) : s.day !== s.own ? MCP_ANSWER_NOTES.dateOtherDay(n.who, s.date, s.day, s.own) : null;
}

/**
 * What today's date runs, in the order an answer gives it: no service, another day's, something else, or that Atlas can't tell, then
 * what the figures beside it are. `shown` is the day type the figures are for. Null where the date is the ordinary day.
 */
export function todaySay(n: Pick<NowService, 'service' | 'who' | 'vehicles'>, shown: DayType, about: About = {}): string | null {
  const s = n.service, own = MCP_ANSWER_NOTES.dateFiguresAre(shown);
  if (s.kind !== 'runs') return `${notRunning(n.who, n.vehicles, s)} ${own}`;
  const said: string[] = [];
  if (about.routeIds) {
    const line = routeLine(s, about);
    if (line?.whole) return line.say;
    if (line?.out) return `${line.say} ${own}`;
    if (!s.other && s.day !== s.own) said.push(MCP_ANSWER_NOTES.dateOtherDay(n.who, s.date, s.day, s.own));
    if (line) said.push(line.say);
    if (!said.length) return null;
    return [...said, line || s.day !== shown ? own : MCP_ANSWER_NOTES.dateFiguresOther(shown)].join(' ');
  }
  if (s.other) said.push(MCP_ANSWER_NOTES.dateDiffers(n.who, s.date, s.own));
  else if (s.day !== s.own) said.push(MCP_ANSWER_NOTES.dateOtherDay(n.who, s.date, s.day, s.own));
  const mine = s.differs.filter(d => hit(d, about));
  const out = [...new Set(mine.filter(d => d.trips === 0).map(d => d.name))], other = [...new Set(mine.filter(d => d.trips > 0).map(d => d.name))];
  if (out.length) { const named = cutList(out, OUT_NAMED); said.push(MCP_ANSWER_NOTES.dateRoutesOut(named.rows.join(', '), out.length - named.rows.length)); }
  if (other.length) said.push(MCP_ANSWER_NOTES.dateRoutesDiffer(other.length, other.length <= DIFFER_NAMED ? joinList(other) : null));
  if (!said.length) return null;
  return [...said, s.other || s.day !== shown ? own : s.day !== s.own ? MCP_ANSWER_NOTES.dateFiguresOther(shown) : ''].filter(Boolean).join(' ');
}

/** Said before why a route has no figures "now", where today runs another day's timetable: "doesn't run on Sundays" alone is no answer on a Friday. */
export const otherDayLead = (n: Pick<NowService, 'service' | 'who'>): string => {
  const s = n.service;
  return s.kind === 'runs' && !s.other && s.day !== s.own ? `${MCP_ANSWER_NOTES.dateOtherDay(n.who, s.date, s.day, s.own)} ` : '';
};

/**
 * The same line for a tool asked about a kind of day, not "now", when today is that kind of day and doesn't run it as usual: an app
 * asked about today often reads stop_frequency, trip_time or route_frequency ("the last bus today", asked as Weekday). Where Atlas can't tell, it says so and why (Strategy, 2026-12-25). Nothing on an ordinary day.
 * `onlyWhenSure` is route_frequency's, which most questions about ordinary days call: "can't tell" is said there only on a public holiday.
 */
export async function todayLine(a: Agency, dayType: DayType, about: About = {}, { onlyWhenSure = false } = {}): Promise<{ today?: string }> {
  const n = await nowOf(a).catch(() => null);
  if (!n || n.service.own !== dayType) return {};
  if (n.service.kind === 'unknown' && onlyWhenSure && !isPublicHoliday(n.service.date, a.region)) return {};
  if (n.service.kind === 'unknown') return { today: `${MCP_ANSWER_NOTES.dateUnknown(n.who, n.service)} ${MCP_ANSWER_NOTES.dateTheseAre(dayType)}` };
  const say = todaySay(n, dayType, about);
  return say ? { today: say } : {};
}
