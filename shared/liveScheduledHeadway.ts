import type { ShapeProperties, TimePeriod } from './cardTypes';
import { dayTypeOfDow, type DayType } from './rules/days';
import { MINUTES_PER_DAY } from './rules/periods';
import { buildCurrentRoute } from './routeCardRoute';
import { buildDirectionGroups, routeDirectionOverrides, type RouteDirectionOverrides } from './routeCardDirectionGroups';
import { routeKeyForShortName } from './routeKey';
import { formatPeriodRangeLong, periodKeyForHour, TIME_PERIODS } from './config';
import { serviceDayOf } from './serviceDay';
import { LIVE_AGENCY_TIMEZONES } from './livePollingConfig';
import { localDow, localHour, localMinute } from './liveAgencyConfig';
import { routeRuns } from './routeRuns';
import { clockTime } from './timeText';
import { estimatedMinutesOfCardText } from './routeEstimatedMinutes';
import { ownDeparturesInPeriod } from './ownDepartures';
import { liveNotRunningText, noServiceInPeriodText } from './noticeCopy';
import { buildRouteCardModel, cardGroupLines, type RouteCardModel } from './routeCardRows';
import { rowDirectionKey, type CardRowKey } from './liveGrouping';
import { directionBranchFallback } from './headsignDisplay';
import { lineCoords } from './directionLabel';

/** The main map's route card model for a route now, the one source Live reads its scheduled figures from (#1234, CIV-2045). */
function liveCardModel(fc: GeoJSON.FeatureCollection, routeKey: string, day: DayType, period: TimePeriod, overrides: RouteDirectionOverrides): RouteCardModel | null {
  const slug = routeKey.slice(0, routeKey.indexOf('::'));
  const route = buildCurrentRoute(routeKey, { [slug]: fc }, day, period);
  if (!route) return null;
  return buildRouteCardModel({
    directions: route.directions,
    routeShortName: route.routeShortName,
    routeLongName: route.routeLongName,
    directionGroups: buildDirectionGroups(route, period, overrides.directionLabels, overrides.directionHeadsigns),
    agencyFeatures: fc.features,
    period,
    maxHeadway: Infinity,
    nightView: false,
    stableColors: false,
    hideSpan: false,
  });
}

/**
 * The card's direction for Live's picked one (#1664): by its name first, since Live's direction numbers come from the
 * route's Live analysis and can be the other way round from the schedule's (TTC 501: Live's 0 is westbound, the
 * schedule's 0 eastbound); by number when the name matches no direction; the first direction with neither.
 */
function cardGroupIndex(model: RouteCardModel, directionId: number | null, directionLabel: string | null): number {
  const norm = (t: string | undefined | null) => (t ?? '').trim().toLowerCase();
  const byLabel = directionLabel ? model.groups.findIndex(g => norm(g.boundLabel) === norm(directionLabel)) : -1;
  if (byLabel >= 0) return byLabel;
  return directionId == null ? 0 : model.groups.findIndex(g => g.dirId === directionId);
}

/**
 * Live's Scheduled rows (CIV-2045, Ryan: "1"; "510 Spadina ... Scheduled every 5–10 min ... doesnt reflect that half them
 * turn back at queens qya"): the route card's own lines for the picked direction (its shared stretch, each branch and
 * short turn), read with the card's one reading (cardGroupLines), never a range of its own across stops. With no
 * direction picked, the first direction the card shows. Empty when the card shows nothing.
 */
export interface LiveScheduledRow {
  /** Stable within the card: "shared", or the card row's own id. */
  key: string;
  label: string;
  value: string;
  /** The row's destination (its headsign), to tie it to the Live pattern ending there (CIV-2047); null for the shared stretch. */
  headsign: string | null;
  /** The row's own scheduled gap in minutes, what its gaps are judged against (CIV-2047); null when it gives no number. */
  headwayMin: number | null;
  /** #1958: the row's own shape, so its live gaps are measured along the streets its vehicles run (a branch past the split,
   *  replacement buses on other streets); null for the shared stretch or a row whose shape isn't a single line. */
  coordinates?: [number, number][] | null;
  /** CIV-3173: the route card's own direction for the row (its group), which the analysis may number the other way. */
  cardDirId?: number;
}

/** The shape a card row stands for: the model copies a shape's properties, so it is found by what names it. */
function rowShape(fc: GeoJSON.FeatureCollection, p: ShapeProperties): GeoJSON.Feature | undefined {
  const same = (k: keyof ShapeProperties, q: GeoJSON.GeoJsonProperties) => (q?.[k as string] ?? null) === (p[k] ?? null);
  return fc.features.find(f => f.properties === p)
    ?? fc.features.find(f => (['routeId', 'day', 'directionId', 'headsign', 'routeVariant', 'stretchIndex'] as const).every(k => same(k, f.properties)));
}

export function liveScheduledRows(
  fc: GeoJSON.FeatureCollection,
  routeKey: string,
  day: DayType,
  period: TimePeriod,
  directionId: number | null,
  overrides: RouteDirectionOverrides = {},
  /** The direction's name as Live shows it ("Westbound"): it picks the card's direction first (#1664). */
  directionLabel: string | null = null,
): LiveScheduledRow[] {
  const model = liveCardModel(fc, routeKey, day, period, overrides);
  if (!model) return [];
  const gi = cardGroupIndex(model, directionId, directionLabel);
  const group = model.groups[gi];
  if (!group) return [];
  const lines = cardGroupLines(group, gi, model.limitedWord, false);
  const shared = lines.filter(l => l.shared);
  const rest = lines.filter(l => !l.shared);
  // The card's lines come shared first, then one per row in order, then span rows.
  return [
    ...shared.map(l => ({ key: 'shared', label: l.label, value: l.value, headsign: null, headwayMin: group.shared?.headway ?? null, coordinates: null, cardDirId: group.dirId })),
    ...rest.map((l, i) => {
      const row = group.rows[i];
      const v = row && !row.night ? row.display(null).value : null;
      const shape = row ? lineCoords(rowShape(fc, row.feature)?.geometry) : [];
      return { key: row?.id ?? `span-${i}`, label: l.label, value: l.value, headsign: row?.feature.headsign ?? null, headwayMin: v && !v.isLimited ? v.headway ?? null : null, coordinates: shape.length >= 2 ? shape : null, cardDirId: group.dirId };
    }),
  ];
}

/**
 * Live's "scheduled every N" (#1234): the route card's own number, read from the card model, so Live never says
 * every 16 where the card says every 8 (TTC 29 northbound, both branches pooled on the shared stretch). A direction's
 * number is its Shared stretch / Combined row when the card shows one, else its most frequent row. With a direction
 * picked, that direction's; else the most frequent direction's. Null when the card shows no number.
 */
export function liveScheduledHeadway(
  fc: GeoJSON.FeatureCollection,
  routeKey: string,
  day: DayType,
  period: TimePeriod,
  directionId: number | null,
  overrides: RouteDirectionOverrides = {},
  /** The direction's name as Live shows it: picks the card's direction first (#1664). */
  directionLabel: string | null = null,
): number | null {
  const model = liveCardModel(fc, routeKey, day, period, overrides);
  if (!model) return null;
  const picked = directionId != null || directionLabel ? cardGroupIndex(model, directionId, directionLabel) : -1;
  let best: number | null = null;
  for (const [gi, group] of model.groups.entries()) {
    if (picked >= 0 ? gi !== picked : directionId != null) continue;
    const rowValues = group.rows
      .map(row => row.display(null).value)
      .filter(value => !value.isLimited && value.headway != null)
      .map(value => value.headway as number);
    const value = group.shared?.headway ?? (rowValues.length > 0 ? Math.min(...rowValues) : null);
    if (value != null && (best == null || value < best)) best = value;
  }
  return best;
}

/**
 * The agency's own clock (#2055): its service day type and hour in its time zone, not the viewer's, so a rider in
 * Vancouver looking at TTC at 8:30 AM Toronto time gets the AM peak. Before 6 AM is the previous day's service, as the
 * MCP reads it (serviceDayOf, #2061): 1 AM Saturday is Friday's Weekday late period. An agency with no Live zone reads
 * the runtime's clock. Not the MCP's agencyNow (mcp/nowClock.ts), which needs a zone, throws without one and
 * returns the period too (CIV-3937).
 */
export function liveAgencyDayHour(slug: string, d: Date = new Date()): { day: DayType; hour: number } {
  const timeZone = LIVE_AGENCY_TIMEZONES[slug];
  const hour = localHour(d.getTime(), timeZone);
  return { day: serviceDayOf(localDow(d.getTime(), timeZone), hour).day, hour };
}

/**
 * CIV-5765 (Ryan, 2026-12-14: "instead of justs aying its not running right now"): the route card's own no-trips line
 * ("No trips from 9 AM to 3 PM", noServiceInPeriodText) when none of a route's rows has a trip of its own in the part of
 * the day, read as the card reads a row with none (ownDeparturesInPeriod). Null when it has some, even with no regular
 * frequency (MiWay 108 at weekday midday: some trips, whose words the card's own Scheduled lines give), or when its rows
 * don't say.
 */
export function noTripsInPeriodLine(rows: ReadonlyArray<{ departuresByHour?: Record<string, number> | null }>, period: TimePeriod): string | null {
  const p = TIME_PERIODS.find(t => t.key === period);
  if (!p || rows.length === 0 || rows.some(r => !r.departuresByHour)) return null;
  return rows.every(r => ownDeparturesInPeriod(r.departuresByHour as Record<string, number>, p.key) === 0)
    ? noServiceInPeriodText(formatPeriodRangeLong(p.startHour, p.endHour)) : null;
}

/**
 * CIV-5788: minutes after the service day's midnight in the agency's own clock (#2055): before 6 AM reads past 24:00, as
 * the previous day's service, as the route's published times count them.
 */
export function liveServiceMinute(slug: string, d: Date = new Date()): number {
  const timeZone = LIVE_AGENCY_TIMEZONES[slug];
  const hour = localHour(d.getTime(), timeZone);
  return (serviceDayOf(localDow(d.getTime(), timeZone), hour).afterMidnight ? hour + 24 : hour) * 60 + localMinute(d.getTime(), timeZone);
}

/**
 * CIV-5788 (Ryan, 2026-12-14: "instead of justs aying its not running right now"): whether a route's schedule has a trip
 * under way at a minute of its service day, and if not, when its next trip is that day. Read as the route card's hours bar
 * reads it (routeRuns, every trip counted): from the first boarding to the last, less each break, or between the first
 * and last departures at the reference stops, where Live's gaps are read. A trip past its last boarding still counts until
 * it passes them (MiWay 108's last morning trip boards at 10:18 AM and passes at 10:57). Null when its rows give no hours.
 */
export function scheduledAtMinute(rows: Parameters<typeof routeRuns>[0], minute: number): { running: boolean; next: number | null } | null {
  const atStops = rows.map(({ tripStartFirst: _a, tripStartLast: _b, fullTripFirst: _c, fullTripLast: _d, ...rest }) => rest);
  const readings = [routeRuns(rows, undefined, 'all'), routeRuns(atStops, undefined, 'all')].filter((r): r is NonNullable<typeof r> => r != null && r.hours.length > 0);
  if (readings.length === 0) return null;
  const hour = Math.floor(minute / 60);
  const running = readings.some(runs => hour >= runs.hours[0] && hour <= runs.hours[runs.hours.length - 1]
    && !(runs.first != null && minute < runs.first) && !(runs.last != null && minute > runs.last)
    && !(runs.gaps ?? []).some(([from, to]) => minute > from && minute < to));
  // The next trip: the earliest exact restart after this minute (the day's first, or a break's end); none after the last.
  const restarts = readings.flatMap(runs => [runs.first, ...(runs.gaps ?? []).map(g => g[1])]).filter((t): t is number => t != null && t > minute);
  return { running, next: running || restarts.length === 0 ? null : Math.min(...restarts) };
}

/**
 * CIV-5765, CIV-5788: Live's line for a route that isn't running now. With no trip under way at the agency's clock: "Not
 * running right now", with the next trip's time where the schedule gives it that day. Else, with no trips at all in this
 * part of the day, the card's no-trips line. Null while it runs, or where its rows don't say. Live, Studio's Live panel
 * and the MCP's route_now read it.
 */
export function liveNotRunningNow(
  fc: GeoJSON.FeatureCollection | undefined,
  slug: string,
  routeShortName: string,
  now: Date = new Date(),
): string | null {
  const route = liveRouteNow(fc, slug, routeShortName, now);
  const minute = liveServiceMinute(slug, now);
  const line = route && notRunningLine(route.rows, route.period, minute);
  // A route with no service the day before (a weekday-only one early on a Monday) has the morning's trips to go by.
  if ((route && line == null) || minute < MINUTES_PER_DAY) return line;
  // CIV-6247: before 6 AM the new day's own first trips may be out already (notRunningLine's `newDay`).
  const newDay = liveRouteNow(fc, slug, routeShortName, now, null, dayTypeOfDow(localDow(now.getTime(), LIVE_AGENCY_TIMEZONES[slug])));
  const period = route?.period ?? newDay?.period;
  return period ? notRunningLine(route?.rows ?? [], period, minute, newDay?.rows ?? []) : null;
}

/**
 * The line for a route's rows at a period and minute of its service day (liveNotRunningNow), shared with route_now. Before 6 AM
 * that day is the previous one (serviceDayOf), so its minute is past 24:00. CIV-6247: `newDay`, the rows of the day whose own
 * service has begun, then count too: TTC 86 at 5:34 AM read "Not running right now." on the night's timetable alone, with the
 * morning's first buses out. One of its trips under way means it runs; else its first trip can be the next one.
 */
export function notRunningLine(rows: ReadonlyArray<object>, period: TimePeriod, minute: number, newDay: ReadonlyArray<object> = []): string | null {
  const at = scheduledAtMinute(rows as Parameters<typeof routeRuns>[0], minute);
  const morning = minute >= MINUTES_PER_DAY ? scheduledAtMinute(newDay as Parameters<typeof routeRuns>[0], minute - MINUTES_PER_DAY) : null;
  if (morning?.running) return null;
  if (at ? !at.running : rows.length === 0 && morning) {
    const next = [at?.next, morning?.next != null ? morning.next + MINUTES_PER_DAY : null].filter((t): t is number => t != null);
    return liveNotRunningText(next.length ? clockTime(Math.min(...next)) : null);
  }
  return noTripsInPeriodLine(rows as Array<{ departuresByHour?: Record<string, number> | null }>, period);
}

/** The route's rows now (the agency's day, or `ofDay`, and clock hour's period), or one card direction's. */
function liveRouteNow(fc: GeoJSON.FeatureCollection | undefined, slug: string, routeShortName: string, now: Date, dirId: number | null = null, ofDay: DayType | null = null) {
  const { day: serviceDay, hour } = liveAgencyDayHour(slug, now);
  const day = ofDay ?? serviceDay;
  const period = periodKeyForHour(hour);
  const routeKey = fc ? routeKeyForShortName(slug, fc.features, routeShortName, day) : null;
  const route = fc && routeKey && period ? buildCurrentRoute(routeKey, { [slug]: fc }, day, period) : null;
  if (!route || !period) return null;
  return { period, rows: dirId == null ? route.directions : route.directions.filter(p => Number(p.directionId ?? 0) === dirId) };
}

/**
 * The Live route card's Scheduled lines right now (CIV-2045) for a route by its short name: the agency's day type and
 * the period of its clock hour (#2055), its direction overrides, the picked direction by its number and name. Null where
 * the route has no card or the hour has no period. One call for main Live and Studio's Live route panel (CIV-2021).
 */
export function liveScheduledRowsNow(
  fc: GeoJSON.FeatureCollection | undefined,
  agencies: Parameters<typeof routeDirectionOverrides>[0],
  slug: string,
  routeShortName: string,
  counted: { directionId: number; label: string } | null,
  now: Date = new Date(),
): LiveScheduledRow[] | null {
  const { day, hour } = liveAgencyDayHour(slug, now);
  const routeKey = fc ? routeKeyForShortName(slug, fc.features, routeShortName, day) : null;
  if (!fc || !routeKey) return null;
  const period = periodKeyForHour(hour);
  if (!period) return null;
  const rows = liveScheduledRows(fc, routeKey, day, period, counted?.directionId ?? null, routeDirectionOverrides(agencies, slug, routeShortName), counted?.label ?? null);
  // CIV-5788: no Scheduled line while the card's direction has no trip under way (MiWay 108 at noon read "every 29 min
  // until 10:48 AM", its last morning trip long past).
  const dir = rows[0]?.cardDirId != null ? liveRouteNow(fc, slug, routeShortName, now, rows[0].cardDirId) : null;
  return dir && scheduledAtMinute(dir.rows as Parameters<typeof routeRuns>[0], liveServiceMinute(slug, now))?.running === false ? [] : rows;
}

/** The main map's route card model for a route now (the agency's day and clock hour's period, #2055): what Studio's Live panel draws its rows from, as the map's card does. */
export function liveCardModelNow(
  fc: GeoJSON.FeatureCollection | undefined,
  agencies: Parameters<typeof routeDirectionOverrides>[0],
  slug: string,
  routeShortName: string,
  now: Date = new Date(),
): RouteCardModel | null {
  const { day, hour } = liveAgencyDayHour(slug, now);
  const period = periodKeyForHour(hour);
  return period ? liveCardModelAt(fc, agencies, slug, routeShortName, day, period) : null;
}

/**
 * CIV-6221: which clock times in Live's route card words (the rows liveCardModelNow draws) Atlas worked out, asked of one line's
 * words: the minutes the edge that wrote them names, none where it names none. The same function the map's card marks "about" by.
 */
export function liveCardEstimatedOf(fc: GeoJSON.FeatureCollection | undefined, slug: string, routeShortName: string, now: Date = new Date()): (text: string) => readonly number[] | undefined {
  const { day, hour } = liveAgencyDayHour(slug, now);
  const period = periodKeyForHour(hour);
  const routeKey = fc && period ? routeKeyForShortName(slug, fc.features, routeShortName, day) : null;
  const route = fc && period && routeKey ? buildCurrentRoute(routeKey, { [slug]: fc }, day, period) : null;
  return text => (route && period ? estimatedMinutesOfCardText(route.directions, period, text) : undefined);
}

/** The same model for a given day and period. */
export function liveCardModelAt(
  fc: GeoJSON.FeatureCollection | undefined,
  agencies: Parameters<typeof routeDirectionOverrides>[0],
  slug: string,
  routeShortName: string,
  day: DayType,
  period: TimePeriod,
): RouteCardModel | null {
  const routeKey = fc ? routeKeyForShortName(slug, fc.features, routeShortName, day) : null;
  if (!fc || !routeKey) return null;
  return liveCardModel(fc, routeKey, day, period, routeDirectionOverrides(agencies, slug, routeShortName));
}

/** The destination rows the route card draws now (every row and span row, by direction), for placing live vehicles under them (#1877). */
export function liveCardRowKeys(model: RouteCardModel | null, routeShortName: string): CardRowKey[] {
  return (model?.groups ?? []).flatMap(g => {
    const rows = [...g.rows, ...g.spanRows];
    // #1916: a row with no destination stands for its whole direction when it is the only one, and for both directions when
    // the card folds them into one row (collapseGroups: no destinations, the same frequency both ways).
    if (rows.length === 1 && !rowDirectionKey(rows[0].feature?.headsign, routeShortName)) return [{ key: directionBranchFallback(g.dirId), directionId: g.dirId, ...(model!.collapseGroups ? { bothDirections: true } : {}) }];
    return rows.flatMap(r => { const k = rowDirectionKey(r.feature?.headsign, routeShortName); return k ? [{ key: k, directionId: g.dirId }] : []; });
  });
}

/** The directions the route card draws a section for now. */
export function liveCardDirections(model: RouteCardModel | null): Set<number> {
  return new Set((model?.groups ?? []).map(g => g.dirId));
}
