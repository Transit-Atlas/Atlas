/**
 * CIV-6775, CIV-7589: every list of route cards named by hand, and which of its names have nothing left in an agency's file. A refresh that changes a
 * route ID, a short name, a direction or a destination stops a name matching, and the card then goes back to the words it was named to avoid.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { CODE_EXCEPTIONS } from './codeExceptions';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildRouteFacts } from '../../shared/routeFacts';
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { COUNTS_BY_ARRIVAL_ROWS, HOURS_ARE_ARRIVALS_ROUTES } from '../../shared/arrivalHourCards';
import { CUT_TRIP_STOPS, KEPT_STOP_LINES } from '../../shared/cutTripStops';
import { COUNTS_DROP_OFF_ONLY } from '../../shared/dropOffOnlyRows';
import { END_ONLY_NAMES } from '../../shared/endOnlyStationLines';
import { FEW_BUSES_KEPT_AS_MAIN } from '../../shared/fewBusesKeptAsMain';
import { NO_STRETCH_LINE_CARDS, OTHER_ROUTES_BUSES_CARDS, UNEVEN_LINE_CARDS } from '../../shared/lastStopLines';
import { LISTS_KEPT_AS_MAIN } from '../../shared/listsKeptAsMain';
import { NO_BUS_CARDS, OWN_TRIPS_CARDS, UNTRUE_FIGURE_CARDS } from '../../shared/routeCardEmptyCard';
import { OWN_BUSES_RANGE_ROUTES } from '../../shared/routeCardRowValue';
import { isNamedRow, LATE_START_ROWS, NO_BUS_ROWS, WRONG_COUNT_ROWS } from '../../shared/routeCardSetOffRows';
import { LIST_READS_DIRECTION } from '../../shared/routeListRange';
import { READ_WITHOUT_LINE, ROWS_KEPT_AS_MAIN } from '../../shared/rowsKeptAsMain';
import { KEEPS_FIRST_PLATFORM } from '../../shared/stopRoutes';
import { GIVES_OWN_TRIPS, KEPT_ON_THE_CARD, KEPT_PACE_LINES, KEPT_SHARED_LINES, KEPT_TRIP_COUNTS, KEPT_WHOLE_CARDS, nameWithoutTimetable, NO_SHARED_TRIPS, UNEVEN_SHARED_LINES } from '../../shared/stopRowStages';
import { MISSES_UNTIMED_BUSES } from '../../shared/untimedStopRows';
import { STOP_ROWS_KEPT_AS_MAIN } from '../../shared/stopCardsKeptAsMain';

/**
 * How a list names its cards. `line`: agency::route id::direction[|destination]|day|part of the day. `route`: agency::route id. `short`: agency::short name.
 * `list`: agency::route id|day|part of the day.
 * `stop`: agency::route id|stop id[|day|part of the day], a line on a stop card.
 * `shortStop`: agency::short name (route id where it has none)|stop id|day|part of the day, a line on a stop card.
 * `day`: agency::short name::day::part of the day.
 * `platform`: as `stop`, for a route the station's other platforms would add to this stop's card; it need not run in the file's week (OC Transpo 302).
 * `stopRow`: agency::stop id|day|part of the day|route id|destination, or (route) for the route's own line, a line on a stop card (CIV-7567).
 * `signStop`: agency::short name (route id where it has none)::direction|day|part of the day|destination|stop id, a line on a stop card (CIV-7605).
 * `way`: agency::short name::day::part of the day::direction[::sign], as routeCardSetOffRows names a row, where the card can draw it from a sister route.
 * `row`: named as `way`, and read by the row's own short name only (isNamedRow).
 * `card`: agency::short name[ route ids]::direction|day|part of the day, as the route's card is put together (countsOtherRoutesBuses).
 */
export type NameKind = 'line' | 'route' | 'short' | 'list' | 'stop' | 'shortStop' | 'platform' | 'stopRow' | 'signStop' | 'day' | 'way' | 'row' | 'card';
export interface NamedList { list: string; kind: NameKind; names: ReadonlySet<string>; /** Where it is, as scripts/audit/codeExceptions.ts names it. */ file: string; /** The day each name was read, where the list itself says. */ dates?: ReadonlyMap<string, string> }

interface AgencyConfigRow { route: string; day: string; period: string; stopIds: string[]; date?: string }
/** The lists in config/agencies/{slug}.json that name a stop card's lines by route, day, part of the day and stops (CIV-7590). */
export const AGENCY_CONFIG_LISTS = ['bareEndTimes'] as const;
/** Such a list as names, from each agency's settings. */
export function agencyConfigList(list: string, configs: Iterable<readonly [string, Record<string, unknown>]>): NamedList {
  const dates = new Map<string, string>(), names = new Set<string>();
  for (const [slug, config] of configs) for (const row of (config[list] ?? []) as AgencyConfigRow[]) for (const stop of row.stopIds) {
    const name = `${slug}::${row.route}|${stop}|${row.day}|${row.period}`;
    names.add(name);
    if (row.date) dates.set(name, row.date);
  }
  return { list, kind: 'shortStop', names, file: 'config/agencies', dates };
}
/** Every agency's settings, by slug. */
export const agencyConfigs = (folder = 'config/agencies'): Array<[string, Record<string, unknown>]> =>
  readdirSync(folder).filter(n => n.endsWith('.json') && n !== 'order.json').map(n => [n.slice(0, -5), JSON.parse(readFileSync(`${folder}/${n}`, 'utf8')) as Record<string, unknown>]);

/** Every such list, in shared/ and in the agencies' settings. A test fails when a new one isn't here. */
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
  { list: 'CUT_TRIP_STOPS', kind: 'stop', names: CUT_TRIP_STOPS, file: 'shared/cutTripStops.ts' },
  { list: 'END_ONLY', kind: 'platform', names: END_ONLY_NAMES.END_ONLY, file: 'shared/endOnlyStationLines.ts' },
  { list: 'WITHOUT_HOURS', kind: 'platform', names: END_ONLY_NAMES.WITHOUT_HOURS, file: 'shared/endOnlyStationLines.ts' },
  { list: 'END_ONLY_ROWS', kind: 'stop', names: END_ONLY_NAMES.END_ONLY_ROWS, file: 'shared/endOnlyStationLines.ts' },
  { list: 'STOP_ROWS_KEPT_AS_MAIN', kind: 'stopRow', names: STOP_ROWS_KEPT_AS_MAIN, file: 'shared/stopCardsKeptAsMain.ts' },
  { list: 'FEW_BUSES_KEPT_AS_MAIN', kind: 'signStop', names: FEW_BUSES_KEPT_AS_MAIN, file: 'shared/fewBusesKeptAsMain.ts' },
  { list: 'OWN_TRIPS_CARDS', kind: 'day', names: OWN_TRIPS_CARDS, file: 'shared/routeCardEmptyCard.ts' },
  { list: 'UNTRUE_FIGURE_CARDS', kind: 'day', names: UNTRUE_FIGURE_CARDS, file: 'shared/routeCardEmptyCard.ts' },
  { list: 'NO_BUS_CARDS', kind: 'day', names: NO_BUS_CARDS, file: 'shared/routeCardEmptyCard.ts' },
  { list: 'LIST_READS_DIRECTION', kind: 'day', names: new Set(LIST_READS_DIRECTION.keys()), file: 'shared/routeListRange.ts' },
  { list: 'WRONG_COUNT_ROWS', kind: 'row', names: WRONG_COUNT_ROWS, file: 'shared/routeCardSetOffRows.ts' },
  { list: 'NO_BUS_ROWS', kind: 'way', names: NO_BUS_ROWS, file: 'shared/routeCardSetOffRows.ts' },
  { list: 'LATE_START_ROWS', kind: 'row', names: LATE_START_ROWS, file: 'shared/routeCardSetOffRows.ts' },
  { list: 'NO_STRETCH_LINE_CARDS', kind: 'card', names: NO_STRETCH_LINE_CARDS, file: 'shared/lastStopLines.ts' },
  { list: 'UNEVEN_SHARED_LINES', kind: 'card', names: new Set(Object.keys(UNEVEN_SHARED_LINES)), file: 'shared/stopRowStages.ts' },
  { list: 'KEPT_SHARED_LINES', kind: 'card', names: new Set(Object.keys(KEPT_SHARED_LINES)), file: 'shared/stopRowStages.ts' },
  { list: 'NO_SHARED_TRIPS', kind: 'card', names: new Set(Object.keys(NO_SHARED_TRIPS)), file: 'shared/stopRowStages.ts' },
  { list: 'KEPT_PACE_LINES', kind: 'signStop', names: new Set(Object.entries(KEPT_PACE_LINES).flatMap(([line, stops]) => stops.map(stop => `${line}|${stop}`))), file: 'shared/stopRowStages.ts' },
  { list: 'GIVES_OWN_TRIPS', kind: 'signStop', names: new Set(Object.entries(GIVES_OWN_TRIPS).flatMap(([line, stops]) => stops.map(stop => `${line}|${stop}`))), file: 'shared/stopRowStages.ts' },
  { list: 'KEPT_TRIP_COUNTS', kind: 'signStop', names: new Set(Object.entries(KEPT_TRIP_COUNTS).flatMap(([line, stops]) => stops.map(stop => `${line}|${stop}`))), file: 'shared/stopRowStages.ts' },
  { list: 'KEPT_WHOLE_CARDS', kind: 'card', names: KEPT_WHOLE_CARDS, file: 'shared/stopRowStages.ts' },
  { list: 'KEPT_ON_THE_CARD', kind: 'signStop', names: new Set([...KEPT_ON_THE_CARD].flatMap(line => (KEPT_PACE_LINES[line] ?? KEPT_TRIP_COUNTS[line] ?? []).map(stop => `${line}|${stop}`))), file: 'shared/stopRowStages.ts' },
  { list: 'OTHER_ROUTES_BUSES_CARDS', kind: 'card', names: OTHER_ROUTES_BUSES_CARDS, file: 'shared/lastStopLines.ts' },
  ...AGENCY_CONFIG_LISTS.map(list => agencyConfigList(list, agencyConfigs())),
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
  if (kind === 'row') {
    return own.filter(name => { const period = name.split('::')[3] as TimePeriod, one = new Set([name]); return !lines.some(({ properties: p }) => isNamedRow(one, { ...p, agencySlug: agency } as unknown as ShapeProperties, period)); });
  }
  if (kind === 'platform') {
    const stops = features.map(f => f.properties).filter(p => p.stopId != null), byId = new Map(stops.map(p => [String(p.stopId), p]));
    const together = (a: Record<string, unknown>, b: Record<string, unknown>) => a === b || (['parentStation', 'hubId'] as const).some(k => a[k] != null && a[k] === b[k]);
    return own.filter(name => { const [route, stop] = name.split('::')[1].split('|'), at = byId.get(stop); return !at || !stops.some(p => together(at, p) && ((p.routeIds ?? []) as string[]).map(String).includes(route)); });
  }
  if (kind === 'stopRow') {
    const calls = new Set(features.flatMap(({ properties: p }) => (p.stopId == null ? [] : ((p.routeIds ?? []) as string[]).map(id => `${id}|${p.stopId}`))));
    return own.filter(name => { const [stop, day, , route, sign] = name.slice(agency.length + 2).split('|'); return !calls.has(`${route}|${stop}`) || !lines.some(({ properties: p }) => String(p.routeId) === route && p.day === day && (sign === '(route)' || p.headsign === sign)); });
  }
  if (kind === 'signStop') {
    const calls = new Set(features.flatMap(({ properties: p }) => (p.stopId == null ? [] : ((p.routeIds ?? []) as string[]).map(id => `${id}|${p.stopId}`))));
    return own.filter(name => {
      const [, route, rest] = name.split('::'), [direction, day, , sign, stop] = rest.split('|');
      return !lines.some(({ properties: p }) => cardName(p) === route && String(p.directionId ?? 0) === direction && p.day === day && String(p.headsign ?? '') === sign && calls.has(`${p.routeId}|${stop}`));
    });
  }
  if (kind === 'list') {
    const days = new Set(lines.map(({ properties: p }) => `${agency}::${p.routeId}|${p.day}`));
    return own.filter(name => !days.has(place(name)));
  }
  if (kind === 'stop') {
    const days = new Set(lines.map(({ properties: p }) => `${p.routeId}|${p.day}`));
    const calls = new Set(features.flatMap(({ properties: p }) => (p.stopId == null ? [] : ((p.routeIds ?? []) as string[]).map(id => `${id}|${p.stopId}`))));
    return own.filter(name => { const [route, stop, day] = name.split('::')[1].split('|'); return (day !== undefined && !days.has(`${route}|${day}`)) || !calls.has(`${route}|${stop}`); });
  }
  if (kind === 'shortStop') {
    const calls = new Set(features.flatMap(({ properties: p }) => (p.stopId == null ? [] : ((p.routeIds ?? []) as string[]).map(id => `${id}|${p.stopId}`))));
    return own.filter(name => {
      const [route, stop, day] = name.split('::')[1].split('|');
      return !lines.some(({ properties: p }) => String(p.routeShortName || p.routeId) === route && p.day === day && calls.has(`${p.routeId}|${stop}`));
    });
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
  const day = /[|:](Weekday|Saturday|Sunday)[|:]/.exec(name)?.[1], parts = name.split('::')[1].split('|'), route = kind === 'stopRow' ? parts[3] : parts[0];
  if (!day || kind === 'platform') return false; // a platform's name doesn't depend on the day
  const byShort = kind === 'shortStop' || kind === 'card' || kind === 'signStop' || kind === 'day' || kind === 'way' || kind === 'row';
  const own = features.map(f => f.properties).filter(p => p.routeId != null && p.stopId == null && (byShort ? route === (kind === 'shortStop' ? String(p.routeShortName || p.routeId) : kind === 'card' || kind === 'signStop' ? cardName(p) : String(p.routeShortName ?? '')) || (kind === 'card' && route.startsWith(`${cardName(p)} `)) : route === String(p.routeId)));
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
  const from = NAMED_LISTS.find(l => l.list === list), file = from?.file, agency = name.split('::')[0];
  if (from?.dates) return from.dates.get(name) ?? null;
  return CODE_EXCEPTIONS.filter(e => e.file === file && e.agency === agency && e.date).map(e => e.date!).sort()[0] ?? null;
}

/** What a name that still matches doesn't show: a timetable that changed behind it. How many names were last read on each day. */
export function lastReadLines(lists: readonly NamedList[] = NAMED_LISTS): string[] {
  const days = new Map<string, number>();
  for (const { list, names } of lists) for (const name of names) { const day = lastRead(name, list) ?? 'no date'; days.set(day, (days.get(day) ?? 0) + 1); }
  return ['A name that matches can still be out of date: this does not check whether the timetable behind it changed. Names last read against a timetable:',
    ...[...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, n]) => `- ${day}: ${n}`)];
}
