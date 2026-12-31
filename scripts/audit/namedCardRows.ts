/**
 * CIV-6775, CIV-7589: every list of route cards named by hand, and which of its names have nothing left in an agency's file. A refresh that changes a
 * route ID, a short name, a direction or a destination stops a name matching, and the card then goes back to the words it was named to avoid.
 */
import { CODE_EXCEPTIONS } from './codeExceptions';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildRouteFacts } from '../../shared/routeFacts';
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { COUNTS_BY_ARRIVAL_ROWS, HOURS_ARE_ARRIVALS_ROUTES } from '../../shared/arrivalHourCards';
import { KEPT_STOP_LINES } from '../../shared/cutTripStops';
import { COUNTS_DROP_OFF_ONLY } from '../../shared/dropOffOnlyRows';
import { NO_STRETCH_LINE_CARDS, OTHER_ROUTES_BUSES_CARDS, UNEVEN_LINE_CARDS } from '../../shared/lastStopLines';
import { LISTS_KEPT_AS_MAIN } from '../../shared/listsKeptAsMain';
import { NO_BUS_CARDS, OWN_TRIPS_CARDS, UNTRUE_FIGURE_CARDS } from '../../shared/routeCardEmptyCard';
import { OWN_BUSES_RANGE_ROUTES } from '../../shared/routeCardRowValue';
import { LATE_START_ROWS, NO_BUS_ROWS, WRONG_COUNT_ROWS } from '../../shared/routeCardSetOffRows';
import { LIST_READS_DIRECTION } from '../../shared/routeListRange';
import { READ_WITHOUT_LINE, ROWS_KEPT_AS_MAIN } from '../../shared/rowsKeptAsMain';
import { KEEPS_FIRST_PLATFORM } from '../../shared/stopRoutes';
import { nameWithoutTimetable, UNEVEN_SHARED_LINES } from '../../shared/stopRowStages';
import { MISSES_UNTIMED_BUSES } from '../../shared/untimedStopRows';

/**
 * How a list names its cards. `line`: agency::route id::direction[|destination]|day|part of the day. `route`: agency::route id. `short`: agency::short name.
 * `list`: agency::route id|day|part of the day.
 * `stop`: agency::route id|stop id|day|part of the day.
 * `day`: agency::short name::day::part of the day.
 * `way`: agency::short name::day::part of the day::direction[::sign], as routeCardSetOffRows names a row.
 * `card`: agency::short name[ route ids]::direction|day|part of the day, as the route's card is put together (countsOtherRoutesBuses).
 */
export type NameKind = 'line' | 'route' | 'short' | 'list' | 'stop' | 'day' | 'way' | 'card';
export interface NamedList { list: string; kind: NameKind; names: ReadonlySet<string>; /** Where it is, as scripts/audit/codeExceptions.ts names it. */ file: string }

/** Every such list in shared/. A test fails when a new one isn't here. */
export const NAMED_LISTS: readonly NamedList[] = [
  { list: 'ROWS_KEPT_AS_MAIN', kind: 'line', names: ROWS_KEPT_AS_MAIN, file: 'shared/rowsKeptAsMain.ts' },
  { list: 'READ_WITHOUT_LINE', kind: 'line', names: READ_WITHOUT_LINE, file: 'shared/rowsKeptAsMain.ts' },
  { list: 'UNEVEN_LINE_CARDS', kind: 'line', names: UNEVEN_LINE_CARDS, file: 'shared/lastStopLines.ts' },
  { list: 'COUNTS_BY_ARRIVAL_ROWS', kind: 'line', names: COUNTS_BY_ARRIVAL_ROWS, file: 'shared/arrivalHourCards.ts' },
  { list: 'COUNTS_DROP_OFF_ONLY', kind: 'line', names: COUNTS_DROP_OFF_ONLY, file: 'shared/dropOffOnlyRows.ts' },
  { list: 'MISSES_UNTIMED_BUSES', kind: 'line', names: MISSES_UNTIMED_BUSES, file: 'shared/untimedStopRows.ts' },
  { list: 'KEEPS_FIRST_PLATFORM', kind: 'line', names: KEEPS_FIRST_PLATFORM, file: 'shared/stopRoutes.ts' },
  { list: 'HOURS_ARE_ARRIVALS_ROUTES', kind: 'route', names: HOURS_ARE_ARRIVALS_ROUTES, file: 'shared/arrivalHourCards.ts' },
  { list: 'OWN_BUSES_RANGE_ROUTES', kind: 'short', names: OWN_BUSES_RANGE_ROUTES, file: 'shared/routeCardRowValue.ts' },
  { list: 'LISTS_KEPT_AS_MAIN', kind: 'list', names: new Set(LISTS_KEPT_AS_MAIN.keys()), file: 'shared/listsKeptAsMain.ts' },
  { list: 'KEPT_STOP_LINES', kind: 'stop', names: KEPT_STOP_LINES, file: 'shared/cutTripStops.ts' },
  { list: 'OWN_TRIPS_CARDS', kind: 'day', names: OWN_TRIPS_CARDS, file: 'shared/routeCardEmptyCard.ts' },
  { list: 'UNTRUE_FIGURE_CARDS', kind: 'day', names: UNTRUE_FIGURE_CARDS, file: 'shared/routeCardEmptyCard.ts' },
  { list: 'NO_BUS_CARDS', kind: 'day', names: NO_BUS_CARDS, file: 'shared/routeCardEmptyCard.ts' },
  { list: 'LIST_READS_DIRECTION', kind: 'day', names: new Set(LIST_READS_DIRECTION.keys()), file: 'shared/routeListRange.ts' },
  { list: 'WRONG_COUNT_ROWS', kind: 'way', names: WRONG_COUNT_ROWS, file: 'shared/routeCardSetOffRows.ts' },
  { list: 'NO_BUS_ROWS', kind: 'way', names: NO_BUS_ROWS, file: 'shared/routeCardSetOffRows.ts' },
  { list: 'LATE_START_ROWS', kind: 'way', names: LATE_START_ROWS, file: 'shared/routeCardSetOffRows.ts' },
  { list: 'NO_STRETCH_LINE_CARDS', kind: 'card', names: NO_STRETCH_LINE_CARDS, file: 'shared/lastStopLines.ts' },
  { list: 'UNEVEN_SHARED_LINES', kind: 'card', names: new Set(Object.keys(UNEVEN_SHARED_LINES)), file: 'shared/stopRowStages.ts' },
  { list: 'OTHER_ROUTES_BUSES_CARDS', kind: 'card', names: OTHER_ROUTES_BUSES_CARDS, file: 'shared/lastStopLines.ts' },
];

type Feature = { properties: Record<string, unknown> };
/** The name a card is listed under: its short name, or where the agency gives none (LA Metro, Metro-North), its route id. */
const cardName = (p: Record<string, unknown>): string => String(p.routeShortName || nameWithoutTimetable(String(p.routeId)));
/** A name without its part of the day. */
const place = (name: string): string => name.slice(0, name.lastIndexOf('|'));

/** The names the agency's cards answer to on one day, by the card's own short name and by that with its route ids. */
function cardPlaces(agency: string, features: readonly Feature[], day: string, shortNames: ReadonlySet<string>): Set<string> {
  const held = new Set<string>(), layers = { [agency]: { type: 'FeatureCollection', features } } as unknown as Record<string, GeoJSON.FeatureCollection>;
  const keys = new Set(features.filter(f => f.properties.day === day && shortNames.has(cardName(f.properties))).map(f => buildRouteFacts(f.properties as unknown as ShapeProperties, agency).key));
  for (const key of keys) {
    const card = buildCurrentRoute(key, layers, day as never, 'midday' as TimePeriod);
    if (!card) continue;
    const short = nameWithoutTimetable(card.routeShortName), ids = [...new Set(card.directions.map(d => d.routeId))].sort().join('+');
    for (const d of card.directions) for (const route of [short, `${short} ${ids}`]) held.add(`${agency}::${route}::${d.directionId}|${d.day}`);
  }
  return held;
}

/** The names of this agency's cards that match nothing in its file. */
export function namesMatchingNothing({ kind, names }: Pick<NamedList, 'kind'> & { names: Iterable<string> }, agency: string, features: readonly Feature[]): string[] {
  const own = [...names].filter(name => name.startsWith(`${agency}::`));
  const lines = features.filter(f => f.properties.routeId != null && f.properties.stopId == null);
  if (kind === 'route' || kind === 'short') {
    const routes = new Set(lines.map(({ properties: p }) => `${agency}::${kind === 'route' ? p.routeId : p.routeShortName}`));
    return own.filter(name => !routes.has(name));
  }
  if (kind === 'day') {
    const days = new Set(lines.map(({ properties: p }) => `${agency}::${p.routeShortName}::${p.day}`));
    return own.filter(name => !days.has(name.slice(0, name.lastIndexOf('::'))));
  }
  if (kind === 'way') {
    const held = new Set(lines.flatMap(({ properties: p }) => {
      const way = `${agency}::${p.routeShortName ?? ''}::${p.day}::${Number(p.directionId ?? 0)}`;
      return [way, `${way}::${String(p.headsign ?? '').trim().toLowerCase()}`];
    }));
    return own.filter(name => {
      const [, short, day, , direction, sign] = name.split('::');
      if (held.has([agency, short, day, direction, ...(sign === undefined ? [] : [sign])].join('::'))) return false;
      // The card can draw a sister route's direction (NJ Transit 163S shows the 163's).
      return sign !== undefined || !cardPlaces(agency, lines, day, new Set([short])).has(`${agency}::${short}::${direction}|${day}`);
    });
  }
  if (kind === 'list') {
    const days = new Set(lines.map(({ properties: p }) => `${agency}::${p.routeId}|${p.day}`));
    return own.filter(name => !days.has(place(name)));
  }
  if (kind === 'stop') {
    const days = new Set(lines.map(({ properties: p }) => `${p.routeId}|${p.day}`));
    const calls = new Set(features.flatMap(({ properties: p }) => (p.stopId == null ? [] : ((p.routeIds ?? []) as string[]).map(id => `${id}|${p.stopId}`))));
    return own.filter(name => { const [route, stop, day] = name.split('::')[1].split('|'); return !days.has(`${route}|${day}`) || !calls.has(`${route}|${stop}`); });
  }
  if (kind === 'line') {
    const held = new Set(lines.flatMap(({ properties: p }) => {
      const direction = `${agency}::${p.routeId}::${p.directionId}`;
      return [`${direction}|${p.day}`, `${direction}|${p.headsign}|${p.day}`];
    }));
    return own.filter(name => !held.has(place(name)));
  }
  const byDay = new Map<string, Set<string>>();
  return own.filter(name => {
    const day = place(name).slice(place(name).lastIndexOf('|') + 1);
    if (!byDay.has(day)) {
      const routes = own.map(n => n.split('::')[1]);
      byDay.set(day, cardPlaces(agency, lines, day, new Set(lines.map(f => cardName(f.properties)).filter(short => routes.some(r => r === short || r.startsWith(`${short} `))))));
    }
    return !byDay.get(day)!.has(place(name));
  });
}

/**
 * Whether a name matches nothing only because its route doesn't run on that day in this file (T3 23 has no Saturday buses in the week of December 26): the
 * route is there, by the id or short name its list uses, on other days only. The name comes back into use with the day, so it isn't stale.
 */
export function routeOffThatDay(kind: NameKind, name: string, agency: string, features: readonly Feature[]): boolean {
  const day = /[|:](Weekday|Saturday|Sunday)[|:]/.exec(name)?.[1], route = name.split('::')[1].split('|')[0];
  if (!day) return false;
  const byShort = kind === 'card' || kind === 'day' || kind === 'way';
  const own = features.map(f => f.properties).filter(p => p.routeId != null && p.stopId == null && (byShort ? route === (kind === 'card' ? cardName(p) : String(p.routeShortName ?? '')) || (kind === 'card' && route.startsWith(`${cardName(p)} `)) : route === String(p.routeId)));
  return own.length > 0 && !own.some(p => p.day === day);
}

export interface NamedCardsResult { checked: number; stale: Array<{ name: string; list: string }>; offThatDay: Array<{ name: string; list: string }>; unread: string[] }

/** Every named card against its agency's file. A file that can't be read is listed apart: its names are neither stale nor fine. */
export async function checkNamedCards(read: (agency: string) => Promise<string>, lists: readonly NamedList[] = NAMED_LISTS): Promise<NamedCardsResult> {
  const names = lists.flatMap(l => [...l.names]), out: NamedCardsResult = { checked: names.length, stale: [], offThatDay: [], unread: [] };
  await Promise.all([...new Set(names.map(name => name.split('::')[0]))].map(async agency => {
    let features: Feature[];
    try { features = (JSON.parse(await read(agency)) as { features: Feature[] }).features; } catch (e) { out.unread.push(`${agency}: ${String(e).slice(0, 160)}`); return; }
    for (const { list, kind, names: own } of lists) for (const name of namesMatchingNothing({ kind, names: own }, agency, features)) (routeOffThatDay(kind, name, agency, features) ? out.offThatDay : out.stale).push({ name, list });
  }));
  for (const found of [out.stale, out.offThatDay]) found.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/**
 * The day a name was last read against a timetable: its agency's earliest date for that file on the exceptions list, so it is never later than the real one.
 * Null where the list has none.
 */
export function lastRead(name: string, list: string): string | null {
  const file = NAMED_LISTS.find(l => l.list === list)?.file, agency = name.split('::')[0];
  return CODE_EXCEPTIONS.filter(e => e.file === file && e.agency === agency && e.date).map(e => e.date!).sort()[0] ?? null;
}

/** What a name that still matches doesn't show: a timetable that changed behind it. How many names were last read on each day. */
export function lastReadLines(lists: readonly NamedList[] = NAMED_LISTS): string[] {
  const days = new Map<string, number>();
  for (const { list, names } of lists) for (const name of names) { const day = lastRead(name, list) ?? 'no date'; days.set(day, (days.get(day) ?? 0) + 1); }
  return ['A name that matches can still be out of date: this does not check whether the timetable behind it changed. Names last read against a timetable:',
    ...[...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, n]) => `- ${day}: ${n}`)];
}
