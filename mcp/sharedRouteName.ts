/**
 * CIV-7103 (Atlas-Internal#2232): a route name several of an agency's routes share ("King" is the TTC's 504 and its 304 night
 * streetcar) is settled here, before any tool reads it, so no tool answers for the first match alone. The tool asks which is meant
 * (CIV-5481); where only one of them fits the question (runs that day, stops there, has figures) it answers for that one.
 * A number or an id never asks.
 */
import { dayPlural } from '../shared/dayTypes';
import { DAY_TYPES, type DayType } from '../shared/rules/days';
import { MCP_ANSWER_NOTES } from './answerNotes';
import * as data from './atlasData';
import { exactRouteMatches, sameNameService } from './atlasData/routes';
import { stopById } from './atlasData/stopsNear';
import { liveRouteNames, liveNameOf } from './liveTools';
import { recordingSlugsNow } from '../shared/liveAccess';
import { isLiveEligibleSlug } from '../shared/livePollingConfig';
import { isNow } from './nowClock';
import { routeName } from './routeName';
import { routeServiceSpan } from './routeSpanTools';
import { speedRoutes } from './speedTools';
import { needAgency, nowAt, validThrough, withScheduleWarning, type Args } from './toolHelpers';
import * as trips from './tripData';

type Agency = Awaited<ReturnType<typeof needAgency>>;
type Route = data.RouteSummary;
type Handlers = Record<string, (args: Args) => unknown | Promise<unknown>>;

/** Whether a tool can answer for a route at all; null where the tool has nothing to narrow by. */
type Fits = ((r: Route) => boolean) | null;
/** Where each tool takes a route name, and which routes its question can mean. */
interface NameUse { args: readonly string[]; agency?: (arg: string) => string; fits?: (a: Agency, args: Args, day: DayType) => Promise<Fits>; everyDay?: true; now?: true; /** What a route left out by `fits` lacks, for the note naming it. */ lacks?: string; /** What none of them does, where `fits` leaves out every one. */ none?: string }

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const NONE = () => false;
const hasId = (ids: ReadonlySet<string>) => (r: Route) => r.routeIds.some(id => ids.has(id));

/** The routes that serve the stop asked about, or any of the stops its name could be; none where no stop is found, which the tool says. */
async function atStop(a: Agency, args: Args): Promise<Fits> {
  const id = text(args.stop_id), stop = text(args.stop);
  if (id) { const one = await stopById(a, id); return one ? hasId(new Set(one.routeIds)) : NONE; }
  if (!stop) return NONE;
  const m = await data.matchStopPlace(a, stop);
  const choices = new Set(m.matched === null ? m.choices : []);
  const at = m.matched !== null ? m.at : choices.size ? (await data.stopsOf(a)).filter(s => choices.has(s.name)) : [];
  return at.length ? hasId(new Set(at.flatMap(s => s.routeIds))) : NONE;
}

async function historyFits(a: Agency): Promise<Fits> {
  const names = await data.currentStore().historyIndex(a.slug);
  const kept = new Set((names ?? []).map(([short]) => short.toLowerCase()));
  if (!names?.length) return NONE;
  return (r => kept.has((r.shortName || r.name).toLowerCase()) || r.routeIds.some(id => kept.has(id.toLowerCase())));
}

const liveFits = (names: (slug: string) => Promise<readonly string[] | null>) => async (a: Agency): Promise<Fits> => {
  // No figures for the agency, or files that can't be read: none to choose from, and the tool says so itself.
  const live = await names(a.slug).catch(() => null) ?? [];
  if (!live.length) return NONE;
  return r => liveNameOf(r, live) != null;
};

const NAME_USES: Readonly<Record<string, NameUse>> = {
  route_frequency: { args: ['route'] },
  service_amounts: { args: ['route'] },
  buses_needed: { args: ['route'] },
  stop_frequency: { args: ['route'], fits: atStop, none: 'stops there' },
  stop_now: { args: ['route'], fits: async (a, args) => (isLiveEligibleSlug(a.slug) ? atStop(a, args) : NONE), now: true, none: 'stops there' },
  transfer_waits: { args: ['from_route', 'to_route'], agency: arg => (arg === 'to_route' ? 'to_agency' : 'agency'), fits: atStop, none: 'stops there' },
  route_history: { args: ['route'], fits: historyFits, everyDay: true, lacks: 'past schedules', none: 'has past schedules in Atlas' },
  route_now: { args: ['route'], fits: async a => (recordingSlugsNow().includes(a.slug) ? null : NONE), now: true },
  route_reliability: { args: ['route'], fits: liveFits(liveRouteNames), everyDay: true, lacks: 'Live recordings', none: 'has Live recordings' },
  route_bunching: { args: ['route'], fits: liveFits(liveRouteNames), everyDay: true, lacks: 'Live recordings', none: 'has Live recordings' },
  route_speed: { args: ['route'], fits: liveFits(speedRoutes), everyDay: true, lacks: 'Live recordings', none: 'has Live recordings' },
  trip_time: { args: ['routes'], fits: betweenStops },
};

/** The routes that run from one stop to the other. */
async function betweenStops(a: Agency, args: Args, day: DayType): Promise<Fits> {
  const from = text(args.from_stop), to = text(args.to_stop);
  if (!from || !to) return null;
  const read = await trips.tripTimes([{ slug: a.slug, name: a.name, label: a.name, scheduleEnds: null }], from, to, day, []);
  const ids = new Set([...read.routeIdsOf.values()].flatMap(r => [...r.ids]));
  return hasId(ids);
}

const runs = (r: Route) => r.bounds != null;

/** What to call a route by so that it alone is meant: its number, else its id (Brazos's two are both "Liberty"). */
export function callName(r: Route, routes: readonly Route[]): string {
  const own = r.shortName.trim();
  const taken = routes.some(o => o.key !== r.key && [o.shortName, o.name, o.longName ?? ''].some(n => n.trim().toLowerCase() === own.toLowerCase()));
  return own && !taken ? own : own ? r.routeIds[0] : `id:${r.routeIds[0]}`;
}

type Settled = { use: string; note?: string; /** What the answer opens with, before any figure. */ first?: string } | { ask: Record<string, unknown> } | null;

/** One typed name: the route it means here, or the question to ask; null where it isn't a shared name. */
async function settle(a: Agency, typed: string, day: DayType, use: NameUse, args: Args): Promise<Settled> {
  if (!typed) return null;
  const lists = await Promise.all(DAY_TYPES.map(async d => [d, exactRouteMatches(await data.routeList(a, d).catch(() => [] as Route[]), typed).filter(runs)] as const));
  const byKey = new Map(lists.flatMap(([, rs]) => rs.map(r => [r.key, r] as const)));
  if (byKey.size < 2) return null;
  const all = [...byKey.values()], today = lists.find(([d]) => d === day)![1];
  // None of them runs that day: said first, or the answer is another route's (GO "Richmond Hill" on a Saturday gave the 40, Hamilton / Richmond Hill).
  if (!use.everyDay && !today.length) return { use: typed, first: MCP_ANSWER_NOTES.sharedNameNoneFit(typed, all.map(r => routeName(a, r.name, r.longName)), `runs on ${dayPlural(day)}`) };
  const fits = use.fits ? await use.fits(a, args, day) : null;
  const running = use.everyDay ? all : today;
  const left = fits ? running.filter(fits) : running;
  // The one that does stop there has no service that day (GO "Milton" at Milton GO on a Saturday: the train, not the 21 bus): the answer is about it.
  const offToday = !left.length && fits && use.none && !use.everyDay ? all.filter(r => !today.some(t => t.key === r.key) && fits(r)) : [];
  if (offToday.length) {
    const named = (rs: readonly Route[]) => rs.map(r => routeName(a, r.name, r.longName));
    return { use: offToday.length === 1 ? callName(offToday[0], all) : typed, first: MCP_ANSWER_NOTES.sharedNameOffToday(typed, named(offToday), named(running), day) };
  }
  if (!left.length) return use.none && fits !== NONE && running.length > 1 ? { use: typed, first: MCP_ANSWER_NOTES.sharedNameNoneFit(typed, running.map(r => routeName(a, r.name, r.longName)), use.none) } : null;
  if (left.length === 1) {
    const others = all.filter(r => r.key !== left[0].key).map(r => routeName(a, r.name, r.longName));
    if (use.lacks && others.length) {
      // The route asked for may be the one Atlas has nothing for (TTC "Bloor-Danforth": Line 2, not the 300 night bus), so that comes first.
      const [r] = left, [on, own] = lists.map(([d, rs]) => [d, rs.find(t => t.key === r.key)] as const).find(([d, t]) => t && (d === day || !today.some(x => x.key === r.key)))!;
      const { runsOvernightOnly } = await sameNameService(a, own!, o => routeServiceSpan(a.slug, o, on)) as { runsOvernightOnly?: unknown };
      return { use: callName(r, all), first: MCP_ANSWER_NOTES.sharedNameNoFigures(typed, others, use.lacks, `${routeName(a, r.name, r.longName)} (${r.mode}${runsOvernightOnly ? ', runs overnight only' : ''})`) };
    }
    return { use: callName(left[0], all), ...(running.length === 1 && others.length ? { note: MCP_ANSWER_NOTES.sharedNameNotToday(others, day) } : {}) };
  }
  const matches = await Promise.all(left.map(async r => {
    // A route that doesn't run on the day asked (a history or Live question) has its hours from a day it does.
    const on = today.some(t => t.key === r.key) ? day : lists.find(([, rs]) => rs.some(t => t.key === r.key))![0];
    const own = lists.find(([d]) => d === on)![1].find(t => t.key === r.key)!;
    const call = callName(r, all), rows = (await data.routeWithRows(a, on, own)).rows as unknown as Array<{ headsign?: string | null }>;
    return {
      route: r.name, name: routeName(a, r.name, r.longName), mode: r.mode, ...(call !== r.name ? { askWith: call } : {}),
      goesTo: [...new Set(rows.flatMap(x => x.headsign?.trim() || []))], day: on, service: await sameNameService(a, own, o => routeServiceSpan(a.slug, o, on)),
    };
  }));
  return { ask: { agency: a.name, route: typed, matches, note: MCP_ANSWER_NOTES.routeNameTie(typed), scheduleValidThrough: validThrough(a) } };
}

/** Every tool's route names settled first (NAME_USES). */
export function withSharedNamesSettled<T extends Handlers>(handlers: T): T {
  return Object.fromEntries(Object.entries(handlers).map(([tool, h]) => {
    const use = NAME_USES[tool];
    if (!use) return [tool, h];
    return [tool, async (args: Args) => {
      const next: Args = { ...args }, notes: string[] = [], firsts: string[] = [];
      for (const arg of use.args) {
        const typed = Array.isArray(args[arg]) ? (args[arg] as unknown[]).map(text) : [text(args[arg])];
        if (!typed.some(Boolean)) continue;
        const agencyArg = use.agency?.(arg) ?? 'agency';
        // An agency that can't be told is the tool's own error to give.
        const a = await needAgency(args[agencyArg] ?? args.agency, typed[0]).catch(() => null);
        if (!a) continue;
        const nowAsked = use.now || isNow(args.period) || isNow(args.from_time);
        const day = nowAsked && args.day == null ? await nowAt(a).then(n => n.day, () => data.parseDay(undefined)) : data.parseDay(args.day);
        const settled: string[] = [];
        for (const name of typed) {
          const s = await settle(a, name, day, use, args);
          if (s && 'ask' in s) return withScheduleWarning({ [tool]: (_: Args) => s.ask })[tool]({ agency: a.name });
          if (s?.note) notes.push(s.note);
          if (s?.first) firsts.push(s.first);
          settled.push(s ? s.use : name);
        }
        if (settled.some((s, i) => s !== typed[i])) next[arg] = Array.isArray(args[arg]) ? settled : settled[0];
      }
      const res = await h(next);
      if (!(notes.length || firsts.length) || !res || typeof res !== 'object' || Array.isArray(res)) return res;
      return { ...(firsts.length ? { sayFirst: firsts.join(' ') } : {}), ...res, ...(notes.length ? { sharedNameNote: notes.join(' ') } : {}) };
    }];
  })) as T;
}
