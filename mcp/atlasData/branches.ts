import type { McpAgency, McpStop } from '../../shared/mcpStore';
import { type DayType } from '../../shared/rules/days';
import type { ShapeProperties } from '../../shared/cardTypes';
import { joinList } from '../../shared/overflowText';
import { headwayEvery } from '../../shared/headwayText';
import { metresBetween } from '../../shared/geoDistance';
import { STATION_STOPS_MAX_APART_M } from '../../shared/rules/limits';
import { stopMatchText } from '../../shared/stopNameText';
import { feedPlaceName } from '../../shared/nameCase';
import { branchPlaceName, branchRepeatsRouteName } from '../../shared/format';
import { directionHourly, rowOwnStop, tailStretches } from '../../shared/measuringStop';
import { hourlyHeadways, mainStretch } from '../../shared/routeReadingFields';
import { totalDepartures } from '../../shared/combinedService';
import { stopIdsEveryBranchServes } from '../../shared/routeCardTrunk';
import { directionStopsInOrder, nowDirections, type NowRouteRow } from '../../shared/liveNow';
import { NO_TRIPS_IN_HOUR, someTripsText } from './figures';
import { directionOverridesOf } from './catalog';
import { cardRows, directionFeaturesFromStops, type CardDirectionContext } from './cardLines';
import type { RouteRows } from './routes';
import { store } from './state';
import { dayStartHas, startsInWindow, windowHas } from './timeWindows';
import { readCardAtMapStop } from '../../shared/routeCardMapStop';
import { directionStretch } from '../../shared/measuringStop';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { routeCardDirectionOrder } from '../../shared/routeCardRoute';
import { buildRouteCardModel, directionReadings } from '../../shared/routeCardRows';
import { stackBranches } from '../../shared/hourChartModel';
import { SPARKLINE_HOURS } from '../../shared/rules/periods';
import type { TimetablePattern, TimetableStops } from './timetablePatterns';
import { firstRiderStop, lastRiderStop } from '../../shared/layoverStop';
import { serviceHourRange } from './serviceSpan';

type CatalogAgency = McpAgency;

/** CIV-2915: a destination or stop name the feed sent in capitals, in normal case, as the map and Live show it. */
const placeOrNull = (name: string | null | undefined): string | null => (name?.trim() ? feedPlaceName(name) : null);
/**
 * #2178: a branch's destination as the cards name it (branchPlaceName: "Downtown Los Angeles", not "West: Downtown Los
 * Angeles"), or the feed's own words when the cleanup leaves nothing.
 */
export const towardsName = (name: string | null | undefined, shortName: string, longName: string | null): string | null => {
  if (!name?.trim()) return null;
  // #2184: a headsign that only repeats the route's own name names no destination, as on the cards (formatBranchLabel).
  if (branchRepeatsRouteName(name, shortName, longName)) return null;
  return branchPlaceName(name, shortName, longName) || feedPlaceName(name);
};

/** A row's whole-day trips (CIV-5339): the release's count where it has one (trips written before 5 AM included, #1873), else its hours' total. */
export const rowDayTrips = (row: ShapeProperties): number =>
  typeof row.departuresInDay === 'number' ? row.departuresInDay : totalDepartures(Object.values((row.departuresByHour as Record<string, number> | undefined) ?? {}));

/**
 * #2184: a row's destination: its headsign through the cards' cleanup first, then its variant, so the cleanup never sees
 * the variant's words (the cards name a branch by its headsign alone).
 */
const rowTowards = (row: { headsign?: unknown; routeVariant?: unknown }, shortName: string, longName: string | null): string | null =>
  [towardsName(row.headsign == null ? null : String(row.headsign), shortName, longName), row.routeVariant == null ? '' : String(row.routeVariant).trim()].filter(Boolean).join(' ') || null;


/**
 * CIV-3672: what route_frequency tells the model about its hourly columns. It must say what hourlyFrequency does: each
 * column is measured at its stretch's stop, as the map is (CIV-3513), else at its end stop; atlasMcp.test.ts holds the two together.
 * CIV-3736 (manager's pick 1): a column read at a stop several branches pass counts all their trips, and names them all.
 */
export const HOURLY_NOTE = "Each column is one branch's own frequency by hour, measured at the same stop as the map (timesAt): the stop where the map and the route card's hour chart read that part of the route, or the branch's end stop where it has none. Where that stop is on a stretch several branches share, the column counts all their trips and its towards names each of them. On a long route those hours can run later than departures from the first stop. Such a column's sharedStretch names the stretch all those branches run, by its first and last stops, and each hour's eachBranch gives each branch's own frequency: the column's figure holds only on that stretch, so say where it applies and how often each branch runs on its own. Branches that end at the same stop share their trips, so the direction as a whole runs more often than any one column says. For departures at one stop, use stop_frequency.";

/**
 * CIV-3513 (option "measure at the map's stop"): a row that stands for its direction's main stretch or one tail reads its hours at
 * that stretch's reference stop, the stop the map grades and the route card's chart reads (stretchMeta rows), not at the drawn
 * shape's last stop. A row without stretch rows (a variant, or older data) keeps its own reading (null here).
 */
function rowStretchSlot(row: ShapeProperties) {
  const main = mainStretch(row);
  const hourly = directionHourly(row);
  // Only the main stretch's stop, which every trip of the direction serves (YRT Blue toward Finch has trips from two starts), and only
  // where the row's own stops include it.
  return main && hourly && main.refStop != null && ((row.stopOrder as string[] | undefined) ?? []).includes(main.refStop) ? { ...main, hourly } : null;
}

/** A row's hourly waits as route_frequency reads them: at its stretch's stop (rowStretchSlot), else its own. */
function rowHourlyWaits(row: ShapeProperties): Record<string, number | null> | undefined {
  const own = hourlyHeadways(row, 'row') as Record<string, number | null> | undefined;
  const slot = rowStretchSlot(row);
  return slot ? Object.fromEntries(Object.keys(own ?? slot.hourly).map(h => [h, slot.hourly[Number(h)] ?? null])) : own;
}

/**
 * CIV-4882 (Strategy, under Ryan's delegation, 2026-12-09; the manager's narrower option): the hours route_frequency gives are
 * the route card's chart's. A row alone in its direction, or one that serves its direction's main-stretch stop, takes the
 * direction's chart series (directionReadings), the bars the card draws for that direction (TTC 29's shared column keeps its
 * trunk figure). Any other row takes its own hours at the stop the card reads it at (readCardAtMapStop), as the card's branch
 * stack does. An hour's trips come from that same stop.
 */
function cardHourReader(rows: readonly ShapeProperties[]): (row: ShapeProperties) => { hourly: Record<string, number | null> | undefined; counts: Record<string, number>; stop: string | null } {
  const feats = cardRows(rows);
  const atStop = new Map(feats.map(p => [p, readCardAtMapStop(p)] as const));
  const original = new Map([...atStop].map(([p, read]) => [read, p] as const));
  const series = new Map<ShapeProperties, Record<number, number | null>>();
  const perDirection = new Map<string, number>();
  for (const p of feats) perDirection.set(String(p.directionId ?? '0'), (perDirection.get(String(p.directionId ?? '0')) ?? 0) + 1);
  try {
    const directions = routeCardDirectionOrder([...atStop.values()], 'all');
    if (directions.length) {
      const card = { routeShortName: directions[0].routeShortName ?? null, routeLongName: directions[0].routeLongName ?? null, directions };
      const groups = buildDirectionGroups(card, 'all');
      const model = buildRouteCardModel({ ...card, directionGroups: groups, period: 'all', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
      const readings = directionReadings({ directions, maxHeadway: Infinity, nightView: false, hours: SPARKLINE_HOURS, groupsFor: p => (p === 'all' ? groups : buildDirectionGroups(card, p)) });
      for (const g of model.displayGroups) {
        const members = stackBranches(g).map(m => original.get(m)).filter((m): m is ShapeProperties => m != null);
        for (const m of members) {
          const ref = directionStretch(m)?.refStop;
          const onMain = ref != null && ((m.stopOrder as string[] | undefined) ?? []).includes(ref);
          if (perDirection.get(String(m.directionId ?? '0')) === 1 || onMain) series.set(m, readings.of(g, 'all').byHour);
        }
      }
    }
  } catch { /* a route the card can't model keeps each row's own hours at the map's stop */ }
  return row => {
    const read = atStop.get(row) ?? readCardAtMapStop(row);
    const own = series.get(row);
    const hourly = own ? Object.fromEntries(Object.entries(own).map(([h, v]) => [h, v])) : (hourlyHeadways(read, 'row') as Record<string, number | null> | undefined);
    // The stop the card read the row at: its stretch's measuring stop where readCardAtMapStop moved it, else its own.
    const stop = own && directionStretch(row)?.refStop != null ? directionStretch(row)!.refStop! : read !== row ? rowOwnStop(row) : null;
    const mainTrips = own ? (directionStretch(row) as { departuresByHour?: Record<string, number> } | null)?.departuresByHour : undefined;
    // #1621: the column is read at the main stretch's stop, so an hour with fewer than two trips there has no gap of its own to
    // give (TTC 304 Saturday 1-2 AM: one trip at its branch end read "every 9", the gap to its next trip, while none passed
    // Church St); it says its trips instead, as the column's counts give them.
    const counts = ((mainTrips ?? read.departuresByHour ?? row.departuresByHour) as Record<string, number> | undefined) ?? {};
    const shown = hourly ? Object.fromEntries(Object.entries(hourly).map(([h, v]) => [h, (counts[h] ?? 0) < 2 ? null : v])) : hourly;
    return { hourly: shown, counts, stop };
  };
}

/**
 * CIV-3891 (Ryan picked 1 on CIV-3731, "1 so we need to refactor then?"): the one way route_frequency groups a route's rows into
 * branches, for its branch list (branchesOf) and its hourly columns (hourlyFrequency). Rows of one direction that end at the same
 * stop and read the same every hour are one branch (TTC 29 northbound, from either loop to Wilson); a "via" pattern that reads
 * differently is its own (TTC 100 toward Don Valley "via Linkwood"). Null when the end stop has no name.
 */
export function branchGroupKey(row: ShapeProperties, end: string | null | undefined): string | null {
  return end ? `${row.directionId ?? '0'}|${end}|${JSON.stringify(rowHourlyWaits(row) ?? null)}` : null;
}

/**
 * branchesOf's key: branchGroupKey where the row's end stop has a name; else one branch per end stop, and for a row with no stop
 * list (night rows, short turns) one per destination. With branchGroupKey, the only place MCP code keys rows by direction and end.
 */
function branchListKey(row: ShapeProperties, to: string | null, towards: string | null, hasStops: boolean): string {
  const direction = String(row.directionId ?? '0');
  return hasStops ? branchGroupKey(row, to) ?? `${direction}|to:${to}` : `${direction}|towards:${towards}`;
}

const rowHours = (row: ShapeProperties) => (row.departuresByHour as Record<string, number> | undefined) ?? {};
const rowTrips = (row: ShapeProperties) => totalDepartures(Object.values(rowHours(row)));
const rowDirection = (row: ShapeProperties) => String(row.directionId ?? '0');

/**
 * The rows that get a column in hourlyFrequency, in column order: the day's rows (a tenth of their direction's trips), then the
 * other rows with trips in the window.
 */
function keptRows(rows: ShapeProperties[], hourWindow: { start: number; end: number }, inWindow = (h: number) => windowHas(h * 60, hourWindow)): ShapeProperties[] {
  // #1714: a row that carries a tenth of its direction's trips inside the asked window keeps its column too, after the
  // day's columns, so a branch that runs mostly late (TTC 501 Sunday westbound "towards Long Branch": 23 of 253 trips a
  // day, nearly all after 10 PM) is not left out. The day's columns and their order stay as they were.
  const windowTrips = (row: ShapeProperties) => totalDepartures(Object.entries(rowHours(row)).map(([h, n]) => (inWindow(+h) ? n : 0)));
  const dirTrips = new Map<string, number>(), dirWindow = new Map<string, number>();
  for (const row of rows) {
    dirTrips.set(rowDirection(row), (dirTrips.get(rowDirection(row)) ?? 0) + rowTrips(row));
    dirWindow.set(rowDirection(row), (dirWindow.get(rowDirection(row)) ?? 0) + windowTrips(row));
  }
  const byDay = (row: ShapeProperties) => rowTrips(row) >= 0.1 * (dirTrips.get(rowDirection(row)) ?? 0);
  const byWindow = (row: ShapeProperties) => (dirWindow.get(rowDirection(row)) ?? 0) > 0 && windowTrips(row) >= 0.1 * dirWindow.get(rowDirection(row))!;
  const order = (a: ShapeProperties, b: ShapeProperties) => String(a.directionId).localeCompare(String(b.directionId)) || rowTrips(b) - rowTrips(a);
  const dayKept = rows.filter(byDay).sort(order);
  // #1788: any other row with a trip in the window keeps its column too, after those, so every branch route_frequency lists
  // that runs then has a row (RTD 31 weekday 3-7 PM: 106th & Melody, 9 trips a day, had none).
  const windowKept = rows.filter(row => !byDay(row) && byWindow(row)).sort(order);
  return [...dayKept, ...windowKept, ...rows.filter(row => !byDay(row) && !byWindow(row) && windowTrips(row) > 0).sort(order)];
}

/**
 * The columns of hourlyFrequency: the kept rows, with rows that end at the same stop and read the same each hour as one column.
 */
function hourColumns(
  kept: ShapeProperties[],
  endOf: ((row: ShapeProperties) => string | null) | undefined,
  shortName: string,
  longName: string | null,
  towardsOf: (row: ShapeProperties) => string | null,
): Array<{ row: ShapeProperties; towards: string | null }> {
  // Rows that end at the same stop and read the same each hour are one way to the end (TTC 29 northbound, from either
  // loop to Wilson), as route_frequency's branches show it: one column, not one per starting loop.
  const columns: Array<{ row: ShapeProperties; towards: string | null }> = [];
  const seen = new Map<string, number>();
  for (const row of kept) {
    const end = endOf?.(row);
    const sig = branchGroupKey(row, end);
    const at = sig != null ? seen.get(sig) : undefined;
    if (at != null) {
      const first = columns[at];
      const heads = new Set(kept.filter(k => String(k.directionId ?? '0') === String(row.directionId ?? '0') && endOf?.(k) === end).map(k => String(k.headsign ?? '')).filter(Boolean));
      first.towards = heads.size === 1 ? towardsName([...heads][0], shortName, longName) : first.towards;
      continue;
    }
    if (sig != null) seen.set(sig, columns.length);
    columns.push({ row, towards: towardsOf(row) });
  }
  return columns;
}

/** A column's stop list. */
const rowStops = (row: ShapeProperties) => (row.stopOrder as string[] | undefined) ?? [];

type ThroughPattern = { row: ShapeProperties; towards: string | null };

/** hourlyFrequency's naming of a column by the branches whose trips pass its stop (CIV-5615: split out of it). */
function throughReaders(r: RouteRows, endOf: ((row: ShapeProperties) => string | null) | undefined, nameOf: ((stopId: string) => string | null) | undefined) {
  const trips = rowTrips;
  const dirOf = rowDirection;
  const stopsOf = rowStops;
  const towardsOf = (row: ShapeProperties) => rowTowards(row, r.shortName, r.longName);
  // CIV-3736 (manager's pick 1): a column read at the main stretch's stop counts every trip through that stop, so it names
  // every destination whose trips pass it, its own first (OC Transpo 40 toward Greenboro: "Elmvale or Greenboro", not "Elmvale").
  // The patterns whose trips pass a column's stretch stop, one per end stop (the busiest pattern's, the column's own first), so
  // "via" variants that end at the same stop aren't listed twice. Empty for a column read at its own end stop.
  const throughPatterns = (row: ShapeProperties, own: string | null) => {
    const slot = rowStretchSlot(row);
    if (!slot) return [];
    const through = r.rows.filter(o => dirOf(o) === dirOf(row) && trips(o) > 0 && stopsOf(o).includes(slot.refStop))
      .sort((a, b) => (a === row ? -1 : b === row ? 1 : trips(b) - trips(a)));
    const ends = new Map<string, { row: ShapeProperties; towards: string | null }>();
    for (const o of through) { const k = endOf?.(o) ?? towardsOf(o) ?? ''; if (!ends.has(k)) ends.set(k, { row: o, towards: o === row ? own : towardsOf(o) }); }
    return [...ends.values()];
  };
  const sharedTowards = (row: ShapeProperties, own: string | null) => {
    const names = [...new Set(throughPatterns(row, own).map(p => p.towards).filter((n): n is string => !!n))];
    return names.length ? joinList(names, { conjunction: 'or' }) : own;
  };
  // CIV-4251 (#2202, Ryan's pick 1 on "name the shared stretch by its ends": "i mean sure but king and church is random is
  // all"): a column that counts several branches' trips names the stretch they all run, by its first and last stops (the
  // stops every one of those branches serves, in travel order), and each hour gives each branch's own frequency, so a
  // figure true only on the shared part (TTC 504 at Church St: every 3–4 min) isn't read as any one branch's (about every
  // 10). Both from the rows; the stop that measures the column is unchanged.
  const sharedStretchOf = (row: ShapeProperties, own: string | null) => {
    const patterns = throughPatterns(row, own);
    if (patterns.length < 2 || !nameOf) return null;
    const ids = stopIdsEveryBranchServes(patterns.map(p => p.row));
    const from = ids.length ? nameOf(ids[0]) : null, to = ids.length ? nameOf(ids[ids.length - 1]) : null;
    return from && to && from !== to ? { between: `${from} and ${to}`, patterns } : null;
  };
  return { sharedTowards, sharedStretchOf };
}

/**
 * Each branch's own frequency in an hour, as the route card's branch line reads it: the hourly figure of a tail of the branch's
 * own row (a tail only that branch runs first, else the tail its row carries its own figure on). Atlas-Internal#1565: reading
 * the column row's tails left TTC 504 to Broadview with none, and the fallback, the row's hourly read at the shared stop, said
 * every 4 beside the card's every 10 (501 to Humber: 5 beside 10). That figure is the stretch's, never a branch's, so it is gone.
 */
function eachBranchReader(shared: { patterns: ThroughPattern[] } | null) {
  type Tail = { refStop?: string | null; hourly?: Record<string, number | null> | null; rows?: { hourly?: Record<string, number | null> | null } | null };
  const hourlyOf = (t: Tail) => t.rows?.hourly ?? t.hourly;
  const branchHourly = (p: { row: ShapeProperties }) => {
    const mine = (tailStretches(p.row) as Tail[]).filter(t => t.refStop != null && rowStops(p.row).includes(t.refStop) && hourlyOf(t) != null);
    const alone = mine.find(t => shared!.patterns.every(o => o.row === p.row || !rowStops(o.row).includes(t.refStop!)));
    return alone ? hourlyOf(alone) : mine.find(t => t.rows?.hourly != null)?.rows?.hourly;
  };
  return (h: number) => {
    if (!shared) return null;
    // A branch with no trips of its own that hour (TTC 501 to Long Branch at noon) is left out, not given the stretch's figure.
    const running = shared.patterns.filter(p => (rowHours(p.row)[String(h)] ?? 0) > 0);
    const parts = running.map(p => { const v = branchHourly(p)?.[h]; return p.towards && v != null ? `${p.towards} ${headwayEvery(v)}` : null; });
    // Two branches or more, each with its own figure, or none: one branch's figure alone would read as the whole column's split.
    return parts.length > 1 && parts.every(Boolean) ? joinList(parts as string[]) : null;
  };
}

/**
 * A route's hour-by-hour frequency in a time window, per branch (each drawn pattern: direction and destination), from
 * the hourly chart data on the route's rows (headwayByHour: the typical wait for trips leaving that hour). Branches of
 * one direction can differ (TTC 29's Dufferin Gate and Princes' Gates ends), so each is listed; patterns with under a
 * tenth of their direction's trips are left out.
 */
export function hourlyFrequency(r: RouteRows, start: number, end: number, endOf?: (row: ShapeProperties) => string | null, nameOf?: (stopId: string) => string | null, dayStartOnly = false) {
  // CIV-4882: an hour's figure and the trips behind its "some trips (n)" both come from the card's reading at the map's stop,
  // so an hour with trips there never says "no trips" (Kingston 1 at Montreal / Joseph, 8 and 9 AM: 2 trips each).
  const cardHours = cardHourReader(r.rows);
  const countsOf = (row: ShapeProperties) => cardHours(row).counts;
  // #1868: an early-morning window reads the night's hours too (2 AM to 6 AM is 26:00 to 28:00 and 5 AM), in clock order.
  const hourWindow = { start: Math.floor(start / 60) * 60, end };
  // CIV-5925: dayStartOnly reads only the day's own first hours (4 AM is 4:00, never this day's 28:00 night tail), for the
  // new day's early trips beside the previous day's late ones before 6 AM.
  const inWindow = (h: number) => (dayStartOnly ? dayStartHas : windowHas)(h * 60, hourWindow);
  const clockOrder = (h: number) => startsInWindow([h * 60], hourWindow)[0] ?? h * 60;
  const dirOf = rowDirection;
  const towardsOf = (row: ShapeProperties) => rowTowards(row, r.shortName, r.longName);
  const kept = keptRows(r.rows, hourWindow, inWindow);
  const columns = hourColumns(kept, endOf, r.shortName, r.longName, towardsOf);
  // An hour with trips but no gap figure is listed too ("some trips (n)"), so no hour with buses is left out.
  const hours = (row: ShapeProperties) => Object.entries((({ hourly, counts }) => ({ ...Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0).map(([h]) => [h, null])), ...(hourly ?? {}) }))(cardHours(row)))
    .map(([h, v]) => [+h, v] as const).filter(([h]) => inWindow(h)).sort((a, b) => clockOrder(a[0]) - clockOrder(b[0]));
  const runs = (row: ShapeProperties) => hours(row).some(([, v]) => v != null);
  const stopsOf = rowStops;
  // #1714 (part 2): a column with no regular trips in any hour of the window is left out when another column of its direction
  // passes its end stop and runs then: TTC 501 Sunday after 11 PM, the cars to Long Branch serve Humber Loop every 10, so
  // "Humber: no regular trips" would be false for a rider there.
  const servedByAnother = (row: ShapeProperties) => {
    const last = stopsOf(row).at(-1);
    return last != null && columns.some(c => c.row !== row && dirOf(c.row) === dirOf(row) && runs(c.row) && stopsOf(c.row).includes(last));
  };
  // #2126: two branches read at the same shared stop give the same column (GO Barrie north: "Allandale or Aurora" and
  // "Aurora or Allandale", both at Maple GO with the same figures). Only the first is kept.
  const { sharedTowards, sharedStretchOf } = throughReaders(r, endOf, nameOf);
  const sharedSeen = new Set<string>();
  return columns.filter(({ row }) => runs(row) || !servedByAnother(row)).filter(({ row }) => {
    const slot = rowStretchSlot(row);
    if (slot?.refStop == null) return true;
    const key = `${dirOf(row)}|${slot.refStop}|${JSON.stringify(hours(row))}|${JSON.stringify(countsOf(row))}`;
    if (sharedSeen.has(key)) return false;
    sharedSeen.add(key);
    return true;
  }).map(({ row, towards }) => {
    const shared = sharedStretchOf(row, towards);
    const eachBranch = eachBranchReader(shared);
    return {
    towards: sharedTowards(row, towards),
    ...(shared ? { sharedStretch: shared.between } : {}),
    // #2025, CIV-3513: the MCP names the stop each column is measured at: the stretch's stop, as the map and the hour chart
    // read it, else the branch's end stop (GO Barrie toward Allandale: 6–7 PM reads trips reaching Allandale). HOURLY_NOTE says so.
    ...(() => { const stop = cardHours(row).stop; const at = stop != null ? nameOf?.(stop) : endOf?.(row); return at ? { timesAt: at } : {}; })(),
    // #1788 (Ryan "1"): an hour with departures but no regular gap says how many, in the periods' own words.
    byHour: hours(row).map(([h, v]) => {
      const each = v != null ? eachBranch(h) : null;
      return { hour: serviceHourRange(h), every: v != null ? headwayEvery(v) : (countsOf(row)[String(h)] ?? 0) > 0 ? someTripsText(countsOf(row)[String(h)]) : NO_TRIPS_IN_HOUR, ...(each ? { eachBranch: each } : {}) };
    }),
    };
  });
}

// ---- Branches, places, nearby agencies, history and buses needed (0.5.0) ----

type Stop = McpStop;
/** An agency's stops from its route file: name, place and the routes that stop there. */
export async function stopsOf(agency: CatalogAgency): Promise<Stop[]> {
  const stops = await store.stops(agency.slug);
  if (!stops) throw new Error(`No stops for ${agency.slug}.`);
  return stops;
}

/** The names of the stops a route's rows use: from the store's ready-made list for the route, else from the agency's stops. */
async function stopNamesFor(agency: CatalogAgency, day: DayType, r: RouteRows): Promise<Map<string, string>> {
  if (store.stopNames) {
    const names = await store.stopNames(agency.slug, day, r.key);
    if (names) return new Map(Object.entries(names));
  }
  return new Map((await stopsOf(agency)).map(s => [s.id, s.name]));
}

/** #1778: the parent station of each stop a route's rows use that has one: from the store's list for the route, else from the agency's stops. */
async function stopParentsFor(agency: CatalogAgency, day: DayType, r: RouteRows): Promise<Map<string, string>> {
  if (store.stopParents) return new Map(Object.entries((await store.stopParents(agency.slug, day, r.key)) ?? {}));
  return new Map((await stopsOf(agency)).filter(s => s.parent).map(s => [s.id, s.parent!]));
}

/**
 * #1778: how many stops a row's stop list has, counting a station once. Atlas copies a platform's departures up to its parent station
 * (AI-117), so both are in the list (OC Transpo Line 1: each of its 13 stations and its platform, 26). A parent station is left out
 * where one of its own platforms is in the same list.
 */
export function stopCount(order: readonly string[], parentOf: ReadonlyMap<string, string>): number {
  return withoutListedParents(order, parentOf).length;
}

/** The list with each parent station left out where one of its own platforms is in the same list (the count's rule, #1778). */
export function withoutListedParents(order: readonly string[], parentOf: ReadonlyMap<string, string>): string[] {
  const parentsInList = new Set(order.map(id => parentOf.get(id)).filter((p): p is string => p != null));
  return order.filter(id => !parentsInList.has(id));
}

/**
 * CIV-6046: where a pattern's trips really end past its listed stops: endStopId, the end the pipeline names where its
 * stop list stops short (CIV-5684, #1719), named from the same stop names. Null where the listed stops already reach
 * the end, or the end has no name here. The stops between the last listed stop and this one are not known here and
 * are never listed: this only names where the route continues to.
 */
export function continuesToForPattern(rows: readonly ShapeProperties[], patternStopIds: readonly string[], nameOf: (stopId: string) => string | null, parentOf: ReadonlyMap<string, string>): string | null {
  // Both sides without a station listed beside its own platform: route_now passes its patterns as listed.
  const keyOf = (order: readonly string[]) => withoutListedParents(order, parentOf).join('\u0000');
  const key = keyOf(patternStopIds);
  // Rows can share a listed pattern and end apart (SFMTA 5: 31 trips to the Transit Center, 12 to Market + 4th). The row
  // with the most trips speaks for it, so a few longer trips never move the end of a pattern that stops where its list does.
  const [row] = rows.filter(r => keyOf((r.stopOrder as string[] | undefined) ?? []) === key).sort((a, b) => rowDayTrips(b) - rowDayTrips(a));
  const order = (row?.stopOrder as string[] | undefined) ?? [];
  const end = row?.endStopId as string | undefined;
  const to = end && !order.includes(end) ? nameOf(end) : null;
  // Two stops of one name (Bx28 at Bainbridge Av/E 206 St): the list already reads as reaching it.
  return to && to !== nameOf(order[order.length - 1]) ? to : null;
}

/**
 * CIV-4788: each direction's stops in order, by name, from the schedule's own stop lists: its main pattern, the one most trips run (shared with
 * route_now, directionStopsInOrder), then each other pattern that serves a different list (a branch, a short turn, a pattern
 * that skips stops) with its own stops. A stop counts once where its parent station is listed too, as branchesOf's count does.
 */
export async function stopsInOrderOf(agency: CatalogAgency, day: DayType, r: RouteRows, fromTimetable?: TimetableStops | null) {
  const name = new Map([...(fromTimetable?.names ?? []), ...await stopNamesFor(agency, day, r)]);
  const skipLayovers = (await store.meta()).get(agency.slug)?.lastOpenStopNames === true; // CIV-4954
  const parentOf = await stopParentsFor(agency, day, r);
  const placed = new Map([...name].map(([id, n]) => [id, { name: n, lat: 0, lon: 0 }]));
  const rows = r.rows.filter(row => rowDayTrips(row) > 0);
  // CIV-7322: a direction whose rows carry no stop list is listed from the timetable. Each pattern is named by its own trips' sign, in the row's
  // spelling where a row has it; with no sign, by the direction's rows where they agree, so one branch's name never heads another's stops.
  const signFor = (p: TimetablePattern) => {
    const signs = [...new Set(rows.filter(row => Number(row.directionId ?? '0') === p.directionId).map(row => row.headsign as string | undefined))];
    if (!p.headsign) return signs.length === 1 ? signs[0] : undefined;
    // The timetable may write the route's number into the sign (River Valley's "421-FF RD Express"), which its rows leave off.
    const place = (h: string | undefined) => branchPlaceName(h, r.shortName ?? '', r.longName ?? null).toLowerCase();
    return signs.find(h => h?.toLowerCase() === p.headsign!.toLowerCase()) ?? signs.find(h => !!place(h) && place(h) === place(p.headsign!)) ?? p.headsign;
  };
  const listed = [...rows, ...(fromTimetable?.patterns ?? []).map(p => ({ ...p, headsign: signFor(p) }))];
  return nowDirections(listed as unknown as NowRouteRow[], placed, null).map(d => {
    const counted = { ...d, patterns: d.patterns.map(p => { const keep = new Set(withoutListedParents(p.map(s => s.stopId), parentOf)); return p.filter(s => keep.has(s.stopId)); }) };
    const main = directionStopsInOrder(counted).stopsInOrder;
    // CIV-6046: name where the pattern continues to where its listed stops stop short of its real end.
    const dirRows = rows.filter(row => Number(row.directionId ?? '0') === d.directionId);
    const nameOf = (id: string) => name.get(id) ?? null;
    const continuesTo = continuesToForPattern(dirRows, counted.patterns[0]?.map(s => s.stopId) ?? [], nameOf, parentOf);
    const seen = new Set([main.join('\u0000')]);
    const others = counted.patterns.slice(1).map(p => ({ ids: p.map(s => s.stopId), names: p.map(s => s.name) })).filter(o => { const k = o.names.join('\u0000'); return !seen.has(k) && !!seen.add(k); });
    return {
      direction: d.label, from: firstRiderStop(main, n => n, skipLayovers), to: continuesTo ?? lastRiderStop(main, n => n, skipLayovers), stopCount: main.length, stopsInOrder: main,
      ...(continuesTo ? { continuesTo } : {}),
      ...(others.length ? { otherPatterns: others.map(({ ids, names }) => { const otherTo = continuesToForPattern(dirRows, ids, nameOf, parentOf); return { from: names[0], to: otherTo ?? names[names.length - 1], ...(otherTo ? { continuesTo: otherTo } : {}), stopCount: names.length, stopsInOrder: names, notOnMainPattern: names.filter(n => !main.includes(n)), mainStopsNotServed: main.filter(n => !names.includes(n)) }; }) } : {}),
    };
  });
}

/** CIV-4792: what the route card names a route's directions by that the MCP can read: the agency's own words and each direction's stop line, for cardLinesFor. */
export async function cardDirectionContext(agency: CatalogAgency, r: Pick<RouteRows, 'shortName' | 'rows'>): Promise<CardDirectionContext> {
  const stops = new Map((await stopsOf(agency)).map(s => [s.id, { lat: s.lat, lon: s.lon }]));
  return { ...await directionOverridesOf(agency.slug, r.shortName), features: directionFeaturesFromStops(r.rows, stops) };
}

/** A stop's name by id, for naming a stretch's reference stop. */
export async function stopNameOfRows(agency: CatalogAgency, day: DayType, r: RouteRows): Promise<(stopId: string) => string | null> {
  const name = await stopNamesFor(agency, day, r);
  return id => name.get(id) ?? null;
}

/** CIV-6830: a stop's parent station by id, for telling two bays of one station from a stretch between two places. */
export async function stopParentOfRows(agency: CatalogAgency, day: DayType, r: RouteRows): Promise<(stopId: string) => string | null> {
  const parents = await stopParentsFor(agency, day, r);
  return id => parents.get(id) ?? null;
}

/** Where each row of an agency's route ends (its last stop's name), for grouping branches that end at the same place. */
export async function endOfRows(agency: CatalogAgency, day: DayType, r: RouteRows): Promise<(row: ShapeProperties) => string | null> {
  const name = await stopNamesFor(agency, day, r);
  return row => { const end = rowEndStop(row); return end ? name.get(end) ?? null : null; };
}

/** #1719: a row's last stop: its own end (endStopId, an agency's hand-checked branch end) where stopOrder stops short of it. */
export function rowEndStop(row: ShapeProperties): string | null {
  const order = (row.stopOrder as string[] | undefined) ?? [];
  return order.length ? (row.endStopId as string | undefined) ?? order[order.length - 1] : null;
}

/**
 * Each branch of a route on a day: its direction, where it goes, its first and last stops and its trips. Rows are grouped as
 * the hourly columns are (branchGroupKey, CIV-3891): rows of one direction that end at the same stop and read the same each hour
 * are one row (TTC 29 northbound runs to Wilson Station from either of two loops), their trips counted once where they carry
 * the same departures (a shared trunk) and added where they differ; a "via" pattern that reads differently is its own row.
 */
/** CIV-7070: the one stop a branch is said to run from, the stop where most of its trips start, and a sentence where some of its trips never leave it. Null where it can't be told. `kept` is a stop that must stay the one named. */
export type BranchStart = (direction: number, end: string, trips: number, kept: string | null) => Promise<{ from: string; startsNote?: string } | null>;

export async function branchesOf(agency: CatalogAgency, day: DayType, r: RouteRows, startOfBranch?: BranchStart) {
  const name = await stopNamesFor(agency, day, r);
  // CIV-4954: where the agency skips layover stops (CIV-4022), a branch starts and ends at stops riders can use by name.
  const skipLayovers = (await store.meta()).get(agency.slug)?.lastOpenStopNames === true;
  const startOf = (order: readonly string[]) => firstRiderStop(order, id => name.get(id), skipLayovers);
  const parentOf = await stopParentsFor(agency, day, r);
  type Branch = { direction: string; towards: string | null; from?: string | null; to?: string | null; stops?: number; trips: number; startsAt?: string[] };
  const groups = new Map<string, { rows: ShapeProperties[]; branch: Branch; hours: Map<string, number>; from: string[]; headsigns: Set<string> }>();
  const hoursOf = (row: ShapeProperties) => (row.departuresByHour as Record<string, number> | undefined) ?? {};
  for (const row of r.rows) {
    const order = (row.stopOrder as string[] | undefined) ?? [];
    const towards = rowTowards(row, r.shortName, r.longName);
    const direction = String(row.directionId ?? '0');
    // #1873: the row's whole-day count where the release has it (trips written before 5 AM included), else its hours'.
    const trips = rowDayTrips(row);
    if (trips <= 0 || !(towards || order.length)) continue;
    // Some rows carry no stop list (night rows, short turns): give where they head, not empty ends.
    const end = rowEndStop(row);
    const to = order.length ? name.get(row.endStopId ? end! : lastRiderStop(order, id => name.get(id), skipLayovers)!) ?? null : null;
    // CIV-3891: one branch per group the hourly columns use (branchGroupKey). A row with no named end keeps one per end, and a row
    // with no stop list one per destination.
    const key = branchListKey(row, to, towards, order.length > 0);
    const sig = JSON.stringify(Object.entries(hoursOf(row)).sort(([a], [b]) => +a - +b));
    // #1719: stopOrder's count stops short of an own end it doesn't list, so such a branch gives no stop count.
    const g = groups.get(key) ?? groups.set(key, { rows: [], branch: { direction, towards, ...(order.length ? { from: name.get(startOf(order)!) ?? null, to, ...(row.endStopId ? {} : { stops: stopCount(order, parentOf) }) } : {}), trips: 0 }, hours: new Map(), from: [], headsigns: new Set() }).get(key)!;
    g.rows.push(row);
    g.hours.set(sig, trips); // the same departures count once
    const from = order.length ? name.get(startOf(order)!) : null;
    if (from && !g.from.includes(from)) g.from.push(from);
    if (row.headsign) g.headsigns.add(String(row.headsign));
  }
  // CIV-7070: OC Transpo 19, Sunday: "from Hurdman D, 27 trips", where 5 of them start at St-Laurent and never call there.
  const starts = new Map(await Promise.all([...groups.values()].filter(g => g.from.length).map(async g => {
    const order = g.rows[0].stopOrder as string[], end = rowEndStop(g.rows[0]);
    return [g, end ? await startOfBranch?.(Number(g.branch.direction), end, totalDepartures([...g.hours.values()]), skipLayovers ? startOf(order)! : null) ?? null : null] as const;
  })));
  const list = [...groups.values()].map(g => {
    const start = starts.get(g) ?? null, merged = g.rows.length > 1 && g.from.length > 1;
    const b = {
      ...g.branch,
      trips: totalDepartures([...g.hours.values()]),
      // Rows that start at different stops but end at the same one are a single way to the end.
      ...(merged ? { towards: g.headsigns.size === 1 ? towardsName([...g.headsigns][0], r.shortName, r.longName) : g.branch.towards, from: g.from.join(' or '), ...(start ? {} : { startsAt: g.from }) } : {}),
      ...(start ? { from: start.from } : {}),
    };
    // CIV-2915: where it goes and its end stops in normal case, as the map shows them ("HAMILTON GO CENTRE" -> "Hamilton GO Centre").
    // #1623: the stops its trips reach, to check its destination against.
    const stopNames = [...new Set(g.rows.flatMap(row => ((row.stopOrder as string[] | undefined) ?? []).map(id => name.get(id)).filter((n): n is string => !!n).map(feedPlaceName)))];
    return {
      ...b, stopNames,
      ...('from' in b ? { from: b.startsAt ? b.startsAt.map(feedPlaceName).join(' or ') : placeOrNull(b.from), to: placeOrNull(b.to) } : {}),
      ...(b.startsAt ? { startsAt: b.startsAt.map(feedPlaceName) } : {}),
      ...(start?.startsNote ? { startsNote: start.startsNote } : {}),
    };
  }).filter(b => b.trips > 0);
  // #1623 : the end stops' places, to tell a short turn from a stop beside the place its headsign names.
  const at = new Map((await stopsOf(agency)).map(s => [feedPlaceName(s.name), s] as const));
  const apart = (x: string, y: string) => { const p = at.get(x), q = at.get(y); return p && q ? metresBetween(p, q) : null; };
  const withStops = list.map(b => ({ direction: b.direction, stopNames: b.stopNames }));
  return list.map(({ stopNames, ...b }, i) => shortTurnTowards(b, stopNames, withStops.filter((_, k) => k !== i), apart)).sort((a, b) => a.direction.localeCompare(b.direction) || b.trips - a.trips);
}

/**
 * #1623 (CIV-5426): a short turn whose trips keep the full run's headsign (TTC 510's College St trips read "King") is named
 * for the stop it ends at: where its own end stop doesn't name the headsign's place and another branch of the same direction
 * ends at a stop that does, the trips go to their end stop, and the feed's words stay as headsignSays.
 */
export function shortTurnTowards<B extends { direction: string; towards: string | null; to?: string | null }>(b: B, stopNames: readonly string[], others: ReadonlyArray<{ direction: string; stopNames: readonly string[] }>, apart: (x: string, y: string) => number | null): B | (B & { headsignSays: string }) {
  if (!b.towards || !b.to) return b;
  const place = stopMatchText(b.towards);
  const names = (n: string) => stopMatchText(n).includes(place);
  // Its own trips reach a stop named for the place: the headsign is right.
  if (!place || stopNames.some(names)) return b;
  // Another branch of the same direction passes a stop named for it: the place is real on this route, and these trips end short.
  const placeStops = others.filter(o => o.direction === b.direction).flatMap(o => o.stopNames.filter(names));
  if (!placeStops.length) return b;
  // Only where its end stop is further than a station's spread from every such stop: MBTA 2's "Portland St @ Causeway St" is
  // beside North Station and keeps "North Station".
  const metres = placeStops.map(n => apart(b.to!, n)).filter((m): m is number => m != null);
  if (!metres.length || Math.min(...metres) <= STATION_STOPS_MAX_APART_M) return b;
  return { ...b, towards: b.to, headsignSays: b.towards };
}
