/**
 * CIV-7507: one agency's part of the service-date table (shared/serviceDates.ts), from its timetable zips: which of its ordinary
 * weekday, Saturday or Sunday each of the next weeks' dates runs, nothing, or something else, and the routes that differ.
 * A route differs where its number of trips or its first or last trip does. Dates are read from the file's own calendar.
 */
import JSZip from 'jszip';
import { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import type { GtfsCalendar, GtfsCalendarDate, GtfsData, GtfsFrequency, GtfsRoute, GtfsTrip } from '../types/gtfs.js';
import type { AgencyServiceDates, DatePattern, RouteDiffers } from '../shared/serviceDates.js';
import { DAY_TYPES, dayTypeOfDate, type DayType } from '../shared/rules/days.js';
import { isoDate } from '../shared/dateText.js';
import type { AgencyFeedConfig } from './agencyFeeds.js';
import { filterGtfsByAgencyId, filterGtfsByAgencyName, filterGtfsByExcludedShortNames, filterGtfsByExcludedTripHeadsigns, filterGtfsByRouteTypes, filterGtfsToShortNames } from './filterGtfs.js';
import { pairDirectionRoutes } from './transforms/direction-route-pairs.js';
import { mergeLetterSuffixBranches } from './transforms/letter-suffix-branches.js';
import { renameRoutes } from './transforms/route-renames.js';
import { renameCalendarServices } from './transforms/calendar-service-renames.js';
import { leaveOutSaturdayEntries } from './transforms/saturday-entries-left-out.js';
import { calendarRowsAndChanges, dayNumber, runningServices, ymdOf } from './service-days/days.js';
import { frequencyStartsOfFeed } from './frequencyTemplates.js';
import { parseCsvRecords } from './parseGtfs.js';
import { zipCsvRows, zipEntry } from './zipRows.js';

/** How far from the weeks read the file's service is looked for, so a term break or a closed season isn't its end. */
const LOOK_DAYS = 400;
/** Past this share of its routes, a date that matches no day type is something else for the whole agency (Strategy, 2026-12-25). */
const OTHER_SHARE = 0.5;

/** A route's trips on one day: how many, and when the first and last leave their first stop. */
type RouteDay = { trips: number; first: number; last: number };
type DayRoutes = Map<string, RouteDay>;

const minutesOf = (t: string | undefined): number | null => { const m = /^\s*(\d+):(\d\d)/.exec(t ?? ''); return m ? +m[1] * 60 + +m[2] : null; };

type StopTimeRow = Parameters<typeof frequencyStartsOfFeed>[0]['stopTimes'] extends Iterable<infer R> ? R : never;

/** Each trip's first departure, read as a stream: a big agency's stop_times is over a gigabyte unzipped. The rows of the trips in `keep` are put in `kept`. */
export async function tripStarts(zip: JSZip, keep?: ReadonlySet<string>, kept: StopTimeRow[] = []): Promise<Map<string, number>> {
  const starts = new Map<string, number>();
  const entry = zipEntry(zip, 'stop_times.txt');
  if (!entry) return starts;
  let trip = -1, dep = -1, arr = -1, stop = -1, seq = -1, rest = '';
  const decoder = new StringDecoder('utf8');
  const line = (raw: string) => {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!text) return;
    const cells = text.includes('"') ? parseCsvRecords(text)[0] ?? [] : text.split(',');
    if (trip < 0) {
      const names = cells.map(c => c.replace(/^\uFEFF/, '').trim());
      trip = names.indexOf('trip_id'); dep = names.indexOf('departure_time'); arr = names.indexOf('arrival_time'); stop = names.indexOf('stop_id'); seq = names.indexOf('stop_sequence');
      if (trip < 0 || (dep < 0 && arr < 0)) throw new Error('stop_times.txt has no trip_id or times.');
      return;
    }
    const id = cells[trip]?.trim();
    if (keep?.has(id)) kept.push({ trip_id: id, stop_id: cells[stop]?.trim() ?? '', stop_sequence: cells[seq]?.trim() ?? '', arrival_time: cells[arr]?.trim(), departure_time: cells[dep]?.trim() });
    const at = minutesOf(cells[dep]) ?? minutesOf(cells[arr]);
    if (at == null) return;
    const had = starts.get(id);
    if (had == null || at < had) starts.set(id, at);
  };
  // JSZip's stream is an old-style one that can't be looped over; wrap() makes it one that can.
  for await (const chunk of new Readable().wrap(entry.nodeStream()) as AsyncIterable<Buffer>) {
    const lines = (rest + decoder.write(chunk)).split('\n');
    rest = lines.pop()!;
    for (const l of lines) line(l);
  }
  line(rest + decoder.end());
  return starts;
}

/** The agency's own routes and trips of a feed, by the settings its processing reads (agencyProcessOptions). Stop times aren't read. */
function ownTrips(gtfs: GtfsData, agency: Partial<AgencyFeedConfig>): GtfsData {
  let g = gtfs;
  if (agency.calendarServiceRenames?.length) g = renameCalendarServices(g, agency.calendarServiceRenames).gtfs;
  if (agency.saturdayEntriesLeftOut?.length) g = leaveOutSaturdayEntries(g, agency.saturdayEntriesLeftOut).gtfs;
  if (agency.agencyName) g = filterGtfsByAgencyName(g, agency.agencyName);
  if (agency.routeTypes?.length) g = filterGtfsByRouteTypes(g, agency.routeTypes);
  if (agency.agencyId) g = filterGtfsByAgencyId(g, agency.agencyId);
  if (agency.routeRenames?.length) g = renameRoutes(g, agency.routeRenames).gtfs;
  if (agency.directionRoutePairs?.suffixes.length) g = pairDirectionRoutes(g, agency.directionRoutePairs).gtfs;
  if (agency.excludeRouteShortNames?.length) g = filterGtfsByExcludedShortNames(g, agency.excludeRouteShortNames);
  if (agency.onlyRouteShortNames?.length) g = filterGtfsToShortNames(g, agency.onlyRouteShortNames);
  g = filterGtfsByExcludedTripHeadsigns(g, agency.excludeTripHeadsigns);
  return agency.skipLetterSuffixMerge ? g : mergeLetterSuffixBranches(g).gtfs;
}

/** The settings of agencyProcessOptions `ownTrips` applies, and the ones it leaves out because they don't change which trips a route runs on which date
 *  (or change them the same way on every date). A setting in neither list fails service-date-table-7507.test.ts, so a new one is thought about here. */
export const SETTINGS_READ = ['agencyName', 'routeTypes', 'excludeRouteShortNames', 'onlyRouteShortNames', 'calendarServiceRenames', 'saturdayEntriesLeftOut', 'routeRenames', 'directionRoutePairs', 'excludeTripHeadsigns', 'skipLetterSuffixMerge', 'joinSplitTripRoutes', 'agencyId'] as const;

/** One zip's days: each date's running services, and what they run by route. `idPrefix`: what the published route ids of this feed start with (supplementalIdPrefixes). */
async function feedDays(buf: Buffer, agency: Partial<AgencyFeedConfig>, idPrefix: string) {
  const zip = await JSZip.loadAsync(buf);
  const rows = async <T>(name: string) => (await zipCsvRows(zip, name)).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim(), typeof v === 'string' ? v.trim() : v]))) as T[];
  const [agencies, routes, trips, calendar, calendarDates, frequencies] = await Promise.all([
    rows<GtfsData['agencies'][number]>('agency.txt'), rows<GtfsRoute>('routes.txt'), rows<GtfsTrip>('trips.txt'),
    rows<GtfsCalendar>('calendar.txt'), rows<GtfsCalendarDate>('calendar_dates.txt'), rows<GtfsFrequency>('frequencies.txt'),
  ]);
  const own = ownTrips({ agencies, routes, trips, stops: [], stopTimes: [], calendar, calendarDates, shapes: [], frequencies }, agency);
  // NJ Transit's rail and bus files both number routes from 1; its rail ids are published as "rail:1", and joined without it a train line replaced a bus route.
  const routeId = (id: string) => `${idPrefix}${id}`;
  const byService = new Map<string, GtfsTrip[]>();
  for (const t of own.trips) (byService.get(t.service_id) ?? byService.set(t.service_id, []).get(t.service_id)!).push(t);
  const cal = calendarRowsAndChanges(own.calendar, own.calendarDates);
  const services = (day: number) => runningServices(cal.rows, cal.changesByDay, day).filter(s => byService.has(s));
  // CIV-8116: "every N minutes" rows are read as the map and the trip counts read them, never added up here. Only routes with such rows need their stops.
  const repeated = new Set(frequencies.map(f => f.trip_id)), repeatedRoutes = new Set(own.trips.filter(t => repeated.has(t.trip_id)).map(t => t.route_id));
  const withRows = new Set(own.trips.filter(t => repeatedRoutes.has(t.route_id)).map(t => t.trip_id));
  let everyStarts: ReturnType<typeof frequencyStartsOfFeed> = new Map();
  const readStarts = async () => {
    const stopTimes: StopTimeRow[] = [], found = await tripStarts(zip, withRows, stopTimes);
    everyStarts = frequencyStartsOfFeed({ trips: own.trips, stopTimes, frequencies });
    return found;
  };
  let starts: Map<string, number> | null = null;
  const perService = new Map<string, DayRoutes>();
  const add = (into: DayRoutes, route: string, d: RouteDay) => {
    const had = into.get(route);
    into.set(route, had ? { trips: had.trips + d.trips, first: Math.min(had.first, d.first), last: Math.max(had.last, d.last) } : d);
  };
  const serviceRoutes = (id: string): DayRoutes => {
    let found = perService.get(id);
    if (found) return found;
    found = new Map();
    for (const t of byService.get(id)!) {
      const runs = everyStarts.get(t.trip_id)?.starts.map(Math.floor);
      const at = starts!.get(t.trip_id);
      // None left: every bus its rows give is one the file also lists, and that trip counts it.
      if (runs) { if (runs.length) add(found, routeId(t.route_id), { trips: runs.length, first: Math.min(...runs), last: Math.max(...runs) }); }
      else if (at != null) add(found, routeId(t.route_id), { trips: 1, first: at, last: at });
    }
    perService.set(id, found);
    return found;
  };
  return {
    names: new Map(own.routes.map(r => [routeId(r.route_id), (r.route_short_name || r.route_long_name || r.route_id).trim()])),
    services,
    async routesOn(day: number): Promise<DayRoutes> {
      starts ??= await readStarts();
      const out: DayRoutes = new Map();
      for (const s of services(day)) for (const [route, d] of serviceRoutes(s)) add(out, route, d);
      return out;
    },
  };
}

/**
 * The agency's dates from `from` (YYYYMMDD) for `days` days. `read`: the date each day type's published figures were read on, so
 * a date is set against exactly what Atlas shows. `published`: the routes Atlas gives, as [id, name]; one the file has no id for is
 * listed as `unmatched`, since nothing read here can speak for it (Miami-Dade's Metrorail, which Atlas gives as two lines). Throws when a zip can't be read.
 */
export async function agencyServiceDates(zips: readonly Buffer[], agency: Partial<AgencyFeedConfig>, read: Partial<Record<DayType, string>>, from: string, days: number, published: ReadonlyArray<readonly [id: string, name: string]> = []): Promise<AgencyServiceDates> {
  const feeds = await Promise.all(zips.map((z, i) => feedDays(z, agency, (i ? agency.supplementalIdPrefixes?.[agency.supplementalFeedUrls?.[i - 1] ?? ''] : null) ?? '')));
  const servicesOn = (day: number) => feeds.map(f => f.services(day));
  const runs = (day: number) => servicesOn(day).some(s => s.length > 0);
  const first = dayNumber(from), last = first + days - 1;
  const find = (at: number, step: 1 | -1) => { for (let i = 0; i < LOOK_DAYS; i++) if (runs(at + i * step)) return at + i * step; return null; };
  const before = find(first - 1, -1), after = find(last + 1, 1);
  const start = before != null ? null : find(first, 1), end = after != null ? null : find(last, -1);
  const inFile = new Map(feeds.flatMap(f => [...f.names])), unmatched = published.flatMap(([id]) => (inFile.has(id) ? [] : [id]));
  // A route goes by the name Atlas gives it, which is what a list of routes is matched on.
  const names = new Map([...inFile, ...published.filter(([id]) => inFile.has(id))]);
  const keyOf = (day: number) => JSON.stringify(servicesOn(day));
  const memo = new Map<string, Promise<DayRoutes>>();
  const routesOn = (day: number) => {
    const key = keyOf(day);
    return memo.get(key) ?? memo.set(key, Promise.all(feeds.map(f => f.routesOn(day))).then(all => new Map(all.flatMap(m => [...m])))).get(key)!;
  };
  // CIV-4682: routes whose trips the file cuts in two; joining them needs every stop time, so their counts are marked instead.
  const split = new Set(agency.joinSplitTripRoutes ?? []);
  const readDays = DAY_TYPES.flatMap((d, i) => (read[d] ? [{ day: d, i, at: dayNumber(read[d]!) }] : []));
  const routes: AgencyServiceDates['routes'] = [], routeAt = new Map<string, number>();
  const placeOf = (id: string) => routeAt.get(id) ?? (routeAt.set(id, routes.length), routes.push([names.get(id) ?? id, [id]]) - 1);
  const patternOf = async (at: number, own: DayType): Promise<DatePattern> => {
    // The day's own type first, so a tie reads as the ordinary day.
    const against = [...readDays].sort((a, b) => Number(b.day === own) - Number(a.day === own));
    const same = against.find(r => keyOf(r.at) === keyOf(at));
    if (same) return { day: same.i };
    const here = await routesOn(at);
    if (!here.size) return null;
    type Found = { i: number; share: number; differs: Array<[string, RouteDay | undefined, RouteDay | undefined]> };
    let best: Found | null = null, ofOwn: Found | null = null;
    for (const r of against) {
      const there = await routesOn(r.at), all = new Set([...here.keys(), ...there.keys()]);
      const differs = [...all].flatMap(id => { const a = here.get(id), b = there.get(id); return a?.trips === b?.trips && a?.first === b?.first && a?.last === b?.last ? [] : [[id, a, b] as [string, RouteDay | undefined, RouteDay | undefined]]; });
      const found: Found = { i: r.i, share: differs.length / all.size, differs };
      if (r.day === own) ofOwn = found;
      if (!best || found.share < best.share) best = found;
    }
    if (!best) return { day: DAY_TYPES.indexOf(own), other: true };
    const other = best.share > OTHER_SHARE, used = other ? ofOwn ?? best : best;
    const differs = used.differs.map(([id, a, b]): RouteDiffers => {
      const both: RouteDiffers = [placeOf(id), a?.trips ?? 0, a?.first ?? null, a?.last ?? null, b?.trips ?? 0, b?.first ?? null, b?.last ?? null];
      if (split.has(inFile.get(id) ?? id)) both.push(1);
      return both;
    });
    return { day: used.i, ...(differs.length ? { differs } : {}), ...(other ? { other: true as const } : {}) };
  };
  const patterns: DatePattern[] = [], at = new Map<string, number>(), dates: number[] = [];
  for (let day = first; day <= last; day++) {
    if ((start != null && day < start) || (end != null && day > end) || (before == null && start == null)) { dates.push(-1); continue; }
    const own = dayTypeOfDate(isoDate(ymdOf(day))!);
    const p = runs(day) ? await patternOf(day, own) : read[own] && runs(dayNumber(read[own]!)) ? null : { day: DAY_TYPES.indexOf(own) };
    const key = JSON.stringify(p);
    dates.push(at.get(key) ?? (at.set(key, patterns.length), patterns.push(p) - 1));
  }
  return { ...(start != null ? { start: ymdOf(start) } : {}), ...(end != null ? { end: ymdOf(end) } : {}), routes, ...(unmatched.length ? { unmatched } : {}), patterns, dates };
}
