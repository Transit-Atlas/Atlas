/** The split release files (CIV-1840), as [path, value] pairs: the one place both the build and the tests make them. */
import { DAY_TYPES, type DayType } from '../shared/rules/days';
import { PERIOD_KEYS } from '../shared/config';
import { countryForRegion } from '../shared/regionCountry';
import { splitPaths, type SplitRows, type SplitStop } from '../shared/mcpSplitStore';
import type { IndexedAgency, McpAgency, McpHistoryAgency, RouteSummary } from '../shared/mcpStore';
import { buildHistoryNetwork } from './historyNetwork';
import type { ShapeProperties } from '../shared/cardTypes';
import { branchNamesPlace } from '../shared/format';
import { routeDirectionLabels } from '../shared/liveGrouping';
import { lineEndOf, rowEndStopId } from '../shared/rowEndStop';
import { withJoinedRouteIds } from './atlasData/joinedRouteIds';
import { currentStore, hasPeriodWait, labelsOf, RAIL_MODE_LABELS, rankAgencyOf, routeNameLinesOf, routesOn, summarize, waitsOf } from './atlasData';
import { listFigure } from './atlasData/figures';
import { rowRouteIds } from './atlasData/routes';
import { serviceClockMinutes } from './atlasData/serviceSpan';

import { listLastBuses } from './lastBuses';
import { hoursOf, lineHours } from './lineHours';

type Files = Array<[string, unknown]>;

/** One agency's files: a summary per day, each route's rows with its stop names, its stops, its route names and its comparison. */
export async function agencyFiles(a: McpAgency): Promise<Files> {
  const store = currentStore();
  const stops = (await store.stops(a.slug)) ?? [];
  const stopName = new Map(stops.map(s => [s.id, s.name]));
  const stopParent = new Map(stops.filter(s => s.parent).map(s => [s.id, s.parent!]));
  const files: Files = [];
  const routeNames = new Map<string, [string, string, string | null, string]>();
  // CIV-4019: each row carries the map's direction label (the longest shape's headsign), since this release has no shapes.
  const features = (await store.routeFeatures(a.slug)) as unknown as GeoJSON.Feature[] | null;
  const mapLabels = new Map<string, Map<number, string>>();
  const mapLabelOf = (row: { routeShortName?: unknown; directionId?: unknown }): string | undefined => {
    if (!features || row.routeShortName == null || row.directionId == null) return undefined;
    const short = String(row.routeShortName);
    const labels = mapLabels.get(short) ?? mapLabels.set(short, routeDirectionLabels(features, short)).get(short)!;
    return labels.get(Number(row.directionId));
  };
  // CIV-7795: nor has it the end of each row's line, so a row whose sign names no place carries its end stop where its list stops short of it.
  const points = new Map(stops.map(s => [s.id, { lat: s.lat, lon: s.lon }]));
  const lineEnds = new Map((features ?? []).map(f => [f.properties as unknown, lineEndOf(f.geometry)]));
  const lineEndStop = (row: ShapeProperties): string | undefined => {
    const end = lineEnds.get(row);
    if (!end || row.endStopId || branchNamesPlace(row.headsign, row.routeShortName ?? '', row.routeLongName ?? null)) return undefined;
    const id = rowEndStopId(row, end, points, (features ?? []).map(f => f.properties as unknown as ShapeProperties));
    return id !== row.stopOrder?.[row.stopOrder.length - 1] ? id : undefined;
  };
  const tt = await store.timetableIndex?.(a.slug);
  for (const day of DAY_TYPES) {
    const routes = await routesOn(a, day);
    // CIV-7718: the lists' words, and their hours (CIV-7740), end at the last bus people can board, as the route's own answer does.
    // CIV-7713: with the ids its card joins, before its hours are read, so they count every id's buses.
    const joined = withJoinedRouteIds(routes.map(r => ({ shortName: r.shortName, routeIds: rowRouteIds(r) })), tt, day);
    const list: RouteSummary[] = [];
    // One route at a time, so its card is made once for all its words (cardModelFor).
    for (const [i, r] of routes.entries()) {
      const { routeIds } = joined[i], lastBuses = await listLastBuses(a, r, day, routeIds), s = { ...summarize(r, a.slug, lastBuses), routeIds };
      const given = hoursOf((await lineHours(a, r, s, day, { nameOf: id => stopName.get(id) ?? null, lastBuses })).span), last = serviceClockMinutes(given.hours?.last ?? '');
      // CIV-7752: the Overnight words name the last trip the row's own hours end at.
      list.push({ ...s, ...given, ...(last == null ? {} : { figures: { ...s.figures, overnight: listFigure(r, 'overnight', lastBuses, last) } }) });
    }
    files.push([splitPaths.summary(a.slug, day), list]);
    for (const r of routes) {
      const names: Record<string, string> = {};
      const parents: Record<string, string> = {};
      for (const row of r.rows) for (const id of [...((row.stopOrder as string[] | undefined) ?? []), ...(row.endStopId ? [String(row.endStopId)] : [])]) { const n = stopName.get(id); if (n != null) names[id] = n; const p = stopParent.get(id); if (p != null) parents[id] = p; }
      files.push([splitPaths.rows(a.slug, day, r.key), { rows: r.rows.map(row => { const l = mapLabelOf(row), e = lineEndStop(row); return { ...row, ...(l ? { mapDirectionLabel: l } : {}), ...(e ? { lineEndStopId: e } : {}) }; }), names, ...(Object.keys(parents).length ? { parents } : {}) } satisfies SplitRows]);
      for (const row of r.rows) routeNames.set(String(row.routeId), [String(row.routeId), r.name, r.longName, r.mode]);
    }
    for (const r of list) for (const id of r.routeIds) if (!routeNames.has(id)) routeNames.set(id, [id, r.name, r.longName, r.mode]);
  }
  files.push([splitPaths.routeNames(a.slug), [...routeNames.values()]]);
  files.push([splitPaths.stops(a.slug), stops.map((s): SplitStop => s.routePeriodBits ? [s.id, s.name, s.lon, s.lat, s.routeIds, s.parent ?? null, s.routePeriodBits] : s.parent ? [s.id, s.name, s.lon, s.lat, s.routeIds, s.parent] : [s.id, s.name, s.lon, s.lat, s.routeIds])]);
  const cmp = await store.comparison(a.slug);
  if (cmp) files.push([splitPaths.comparison(a.slug), cmp]);
  const veh = await store.vehicles(a.slug);
  if (veh) files.push([splitPaths.vehicles(a.slug), veh]);
  // CIV-4437: each row's per-stop first / last / count, for stop_frequency's from / until words and trip counts.
  const edges = await store.stopEdges?.(a.slug);
  // CIV-6370: only the fields readers use, so the file is byte for byte the same while the agency's stops don't change. The
  // agency file it comes from also carries the release's stamp, which made every agency's folder differ in every release.
  // CIV-7449: a file whose hours are empty is still written, so it never reads as one built before them.
  if (edges && (Object.keys(edges.edges).length > 0 || edges.leaving)) files.push([splitPaths.stopEdges(a.slug), { version: edges.version, edges: edges.edges, ...(edges.estimated ? { estimated: edges.estimated } : {}), ...(edges.fewBuses ? { fewBuses: edges.fewBuses } : {}), ...(edges.leaving ? { leaving: edges.leaving } : {}), ...(edges.ownLeaving ? { ownLeaving: edges.ownLeaving } : {}), ...(edges.uneven ? { uneven: edges.uneven } : {}), ...(edges.threeBuses ? { threeBuses: edges.threeBuses } : {}) }]);
  // CIV-3205: the timetable's index and its shards by place, for trip_time and combined_frequency.
  if (tt) {
    files.push([splitPaths.timetableIndex(a.slug), tt]);
    for (let n = 0; n < tt.shards; n++) files.push([splitPaths.timetableShard(a.slug, n), { places: (await store.timetableShard!(a.slug, n)) ?? {} }]);
  }
  return files;
}

/** The catalog with only the fields the tools use (the config behind it is about 90 fields an agency). */
export const slimCatalog = (catalog: McpAgency[]): McpAgency[] => catalog.map(a => ({
  slug: a.slug, name: a.name, ...(a.region != null ? { region: a.region } : {}), ...(a.cities ? { cities: a.cities } : {}),
  ...(a.lastFeedExpiry != null ? { lastFeedExpiry: a.lastFeedExpiry } : {}), ...(a.noFeedEnd ? { noFeedEnd: true } : {}), ...(a.noFeedEnd && a.noFeedEndRolling ? { noFeedEndRolling: true } : {}),
  ...(a.timetableChangedAt != null ? { timetableChangedAt: a.timetableChangedAt } : {}), ...(a.lastRefreshedAt != null ? { lastRefreshedAt: a.lastRefreshedAt } : {}),
  ...(a.temporaryService && a.temporaryUntil ? { temporaryService: true, temporaryUntil: a.temporaryUntil } : {}),
  ...(a.temporaryWeekend ? { temporaryWeekend: a.temporaryWeekend } : {}),
  ...(a.listingEndedOn ? { listingEndedOn: a.listingEndedOn } : {}),
  ...(a.center ? { center: a.center } : {}), ...(a.feedCredit ? { feedCredit: a.feedCredit } : {}),
  ...(a.dataLicense ? { dataLicense: a.dataLicense } : {}),
}));

/**
 * One agency's ranking index entry, from the summaries agencyFiles just made for it: the same entry the separate
 * index build made (localData indexAgency), whose period figures are these summaries' figures (listFigure is
 * periodFigure, with a schedule line beside it), so the split needs no second pass over the route file to rank.
 */
export function indexEntryOf(a: McpAgency, byDay: Partial<Record<DayType, RouteSummary[]>>, parentAgency: string | null): IndexedAgency {
  const days: IndexedAgency['days'] = {};
  for (const d of DAY_TYPES) {
    const routes = byDay[d] ?? [];
    if (routes.length) days[d] = routes.map(r => {
      const readings = PERIOD_KEYS.map(k => { const f = r.figures[k]; return [k, hasPeriodWait(f) ? f.filter! : { wait: null, breaks: 0 }] as const; });
      const breaks = Object.fromEntries(readings.filter(([, f]) => f.breaks).map(([k, f]) => [k, f.breaks]));
      return { route: r.name, name: r.longName, mode: r.mode, wait: Object.fromEntries(readings.map(([k, f]) => [k, f.wait])), ...(Object.keys(breaks).length ? { breaks } : {}), ...(r.occasional ? { occasional: true as const } : {}) };
    });
  }
  const railRoutes = (byDay.Weekday ?? []).filter(r => RAIL_MODE_LABELS.has(r.mode)).length;
  return { slug: a.slug, name: a.name, region: a.region ?? null, country: countryForRegion(a.region), partOf: parentAgency, railRoutes, days };
}

/** The ranking files from the index: the agency list, each day's waits, each agency's route names (per agency, and per day for every agency, CIV-4940), and the weekday route-name text. */
export function rankFiles(index: IndexedAgency[]): Files {
  const files: Files = [[splitPaths.rankAgencies, index.map(rankAgencyOf)]];
  for (const day of DAY_TYPES) files.push([splitPaths.rankWaits(day), Object.fromEntries(index.map(a => [a.slug, waitsOf(a.days[day] ?? [])]))]);
  for (const day of DAY_TYPES) files.push([splitPaths.rankLabelsDay(day), Object.fromEntries(index.filter(a => a.days[day]).map(a => [a.slug, labelsOf(a.days[day]!)]))]);
  for (const a of index) files.push([splitPaths.rankLabels(a.slug), Object.fromEntries(DAY_TYPES.filter(d => a.days[d]).map(d => [d, labelsOf(a.days[d]!)]))]);
  files.push([splitPaths.routeNameText, Object.fromEntries(index.map(a => [a.slug, routeNameLinesOf(a, a.days.Weekday ?? []).join('\n')]))]);
  return files;
}

/** History per agency: the list of its routes, then one file a route. */
export function historyFiles(history: McpHistoryAgency[]): Files {
  const files: Files = [];
  const years: Record<string, number[]> = {};
  for (const ag of history) {
    files.push([splitPaths.historyIndex(ag.slug), ag.routes.map(r => [r.routeShortName, r.routeName ?? null])]);
    ag.routes.forEach((r, i) => files.push([splitPaths.historyRoute(ag.slug, i), r]));
    // CIV-3206: the whole network in each year, for network_history.
    const net = buildHistoryNetwork(ag);
    files.push([splitPaths.historyNetwork(ag.slug), net]);
    years[ag.slug] = net.years;
  }
  // CIV-5382: which agencies History has and its years, for list_agencies' history list in one read.
  files.push([splitPaths.historyYears, years]);
  return files;
}

