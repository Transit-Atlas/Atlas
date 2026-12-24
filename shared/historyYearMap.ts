import { routesForYear, shapeForYear, snapshotValue, type HistoryShapesFile, type HistorySnapshotLike, type HistoryRouteLike, type SnapshotValue } from './historyV2Reader';
import type { HeadwayByPeriod, PeriodKey } from './config';
import type { TimePeriod } from './cardTypes';
import { isDrawableLineCoordinates } from './routeGeometry';
import { localRouteHeadwayColor } from './colors';
import type { ColorVisionMode } from './colors';
import type { DayType } from './dayTypes';
import { headwayFilterApplies } from './routeHeadwayFilter';

/**
 * One route drawn in History's year view (#1028 batch A). The routes routesForYear lists for the year: each route's own
 * snapshot that year, or on older data its last number carried into a year it didn't change (#1591). The colour is that year's value on the view's day
 * (Weekday unless History's day picker says otherwise, CIV-1425) in the shared tier colours; a limited
 * or unknown value takes the map's no-value colour (never hidden, per the reader contract). A route with
 * no trips that day is not drawn, as on the main map (CIV-1434, passesHistoryLimit). `coordinates` is that year's own line from the shapes file (CIV-456) when it
 * has one; otherwise, and always for the latest year, the route is drawn on today's map line. A route that isn't on today's
 * map (CIV-2064) is drawn only on its own line from that year's schedule data, the latest year included; a year with none
 * (a carried year, or no stored line) draws no line for it.
 */
export interface HistoryYearRoute {
  routeShortName: string;
  color: string;
  /** The year's minutes on the view's day, or null for a limited, no-trips or unknown value. */
  headway: number | null;
  /** That year's own line (shapeForYear); absent = drawn on today's map line. */
  coordinates?: number[][];
  /** The line is drawn from the stop order (straight links between stops), not a published shape. */
  approximate?: boolean;
}

type Snapshot = HistorySnapshotLike & { headwayByPeriod?: HeadwayByPeriod; noTripPeriods?: readonly PeriodKey[] };

/**
 * What History shows: a time period, a frequency limit (Infinity = All) and the
 * day (CIV-1425: Weekday unless the beta-only day picker is on and set to Saturday or Sunday). History has no
 * "All day" option (CIV-1097); 'all' is only the internal default (HISTORY_VIEW_ALL), which no screen reaches
 * (docs/product/FREQUENCY_RULES.md).
 */
export interface HistoryView {
  period: TimePeriod;
  maxHeadway: number;
  day: DayType;
}
export const HISTORY_VIEW_ALL: HistoryView = { period: 'all', maxHeadway: Infinity, day: 'Weekday' };

/**
 * A snapshot's value in a period (CIV-389): internal 'all' is the weekday all-day value (snapshotValue);
 * a period reads the snapshot's own per-period headway (v2 rep.p, else the v1 headwayByPeriod).
 * A period the snapshot doesn't have is blank, never borrowed from another period or day; it is `none` only when the
 * build recorded that the route ran no trip at all in it that weekday (noTripPeriods, CIV-471). A limited reading
 * with no figure in the period is `limited` there too (CIV-5952: the year shows "limited", never another period's
 * number), unless the build recorded no trips in that period, which is the plainer fact.
 */
export function historyPeriodValue(snapshot: Snapshot, period: TimePeriod): SnapshotValue {
  if (period === 'all') return snapshotValue(snapshot, 'weekday');
  const min = snapshot.v2?.rep?.p?.[period] ?? snapshot.headwayByPeriod?.[period];
  if (typeof min === 'number' && Number.isFinite(min) && min > 0) return { kind: 'value', min };
  if (snapshot.noTripPeriods?.includes(period)) return { kind: 'none' };
  return snapshot.v2?.rep?.lim ? { kind: 'limited' } : { kind: 'blank' };
}

/**
 * A snapshot's value on a day in a period (CIV-1425). Weekday is `historyPeriodValue`, unchanged. Saturday and
 * Sunday read only that day's own stored value: an old v1 snapshot is blank; a day with no trips ({none}) is
 * 'none' in every period (it fails any frequency limit); otherwise the day's per-period value `p[period]` when
 * stored, else 'limited' when the day itself is limited (CIV-5952), else blank. Internal 'all' is the day's
 * all-day value (snapshotValue). Never borrowed from the weekday (rep.p, headwayByPeriod) or, for a period,
 * from the day's all-day h.
 */
export function historyDayPeriodValue(snapshot: Snapshot, day: DayType, period: TimePeriod): SnapshotValue {
  if (day === 'Weekday') return historyPeriodValue(snapshot, period);
  if (!snapshot.v2) return { kind: 'blank' };
  if (period === 'all') return snapshotValue(snapshot, day === 'Saturday' ? 'sat' : 'sun');
  const dayValue = day === 'Saturday' ? snapshot.v2.sat : snapshot.v2.sun;
  if (!dayValue) return { kind: 'blank' };
  if ('none' in dayValue) return { kind: 'none' };
  const min = dayValue.p?.[period];
  if (typeof min === 'number' && Number.isFinite(min) && min > 0) return { kind: 'value', min };
  return 'lim' in dayValue && dayValue.lim ? { kind: 'limited' } : { kind: 'blank' };
}

/**
 * CIV-1431: a weekend day's shared-stretch low end in a period (`tp[period]`; internal 'all' reads the day's `t`), stored the
 * same way as the weekday's. Undefined when the day has none (never borrowed from the weekday or another period).
 */
export function historyDayTrunk(snapshot: Snapshot, day: 'Saturday' | 'Sunday', period: TimePeriod): number | undefined {
  const dayValue = day === 'Saturday' ? snapshot.v2?.sat : snapshot.v2?.sun;
  if (!dayValue || !('h' in dayValue)) return undefined;
  const t = period === 'all' ? dayValue.t : dayValue.tp?.[period];
  return typeof t === 'number' && Number.isFinite(t) && t > 0 ? t : undefined;
}

/**
 * Whether a snapshot stores any value by time of day for a weekend day (CIV-1425), or positively has no trips that
 * day (which needs none). History says so for the agency when none of its routes has either.
 */
export function historyDayHasPeriods(snapshot: Snapshot, day: 'Saturday' | 'Sunday'): boolean {
  const dayValue = day === 'Saturday' ? snapshot.v2?.sat : snapshot.v2?.sun;
  if (!dayValue) return false;
  if ('none' in dayValue) return true;
  return Object.values(dayValue.p ?? {}).some(min => typeof min === 'number' && Number.isFinite(min) && min > 0);
}

/**
 * Whether any route of an agency stores a weekend day's values by time of day (CIV-1425). The History config the
 * app already loads carries them (v2 sat/sun `p`) only for agencies built with weekend values; for every other agency
 * the Day chip would show blanks, so History hides it and stays on Weekday (CIV-1646). A day with no trips ({none})
 * is not a value.
 */
export function agencyHasWeekendValues(agency: { routes: readonly { snapshots: readonly Snapshot[] }[] }): boolean {
  return agency.routes.some(r => r.snapshots.some(s => (['sat', 'sun'] as const).some(day => {
    const dayValue = s.v2?.[day];
    return !!dayValue && !('none' in dayValue) && Object.values(dayValue.p ?? {}).some(min => typeof min === 'number' && Number.isFinite(min) && min > 0);
  })));
}

/**
 * Whether a value passes the frequency limit (CIV-392), by the map filter's comparison (frequency at
 * or under the limit). A limited, no-trips or unknown value fails any limit. Under "All", a route with
 * no trips that day is dropped wherever the map's filter applies (headwayFilterApplies: a period is
 * picked), as the main map drops a route with no service then (CIV-1434); limited and unknown pass.
 */
export function passesHistoryLimit(value: SnapshotValue, maxHeadway: number, period: TimePeriod): boolean {
  if (value.kind === 'none' && headwayFilterApplies(period, maxHeadway)) return false;
  if (!Number.isFinite(maxHeadway)) return true;
  return value.kind === 'value' && value.min <= maxHeadway;
}

export function historyYearRoutes(
  agency: { routes: Array<HistoryRouteLike<Snapshot> & HistoryRouteOnMap>; coverageYears?: readonly number[] },
  year: number,
  colorMode: ColorVisionMode,
  view: HistoryView = HISTORY_VIEW_ALL,
  /**
   * The agency's per-year shapes file (CIV-456), or null when there is none. A parent agency's (CIV-1963) is a lookup by
   * feed: each snapshot's line comes from the shapes file of the feed it was read from (its memberSlug).
   */
  shapes: HistoryShapesFile | null | ((memberSlug: string | undefined) => HistoryShapesFile | null) = null,
  /** The latest year: it uses today's map lines, as the map does, so no year shape is read for it. */
  latestYear?: number,
  /** CIV-6343: the dark map's colours (its own Infrequent grey), as the map's lines use on the dark basemap. */
  darkMap = false,
): HistoryYearRoute[] {
  const out: HistoryYearRoute[] = [];
  for (const { route, snapshot, carriedFrom } of routesForYear<Snapshot, HistoryRouteLike<Snapshot> & HistoryRouteOnMap>(agency, year)) {
    const value = historyDayPeriodValue(snapshot, view.day, view.period);
    if (!passesHistoryLimit(value, view.maxHeadway, view.period)) continue;
    const headway = value.kind === 'value' ? value.min : null;
    out.push({
      routeShortName: route.routeShortName,
      headway,
      color: localRouteHeadwayColor(headway, colorMode, darkMap),
      // The year's own line when it has one (not for the latest year); otherwise today's map line.
      // Snapshots' old v1 `geometry` is not used (reader contract).
      // A route carried into an unchanged year (#1591) is drawn on the line of the year its number comes from.
      // A route off today's map (CIV-2064, Ryan) only on that year's own line: never a carried line, and in the latest
      // year its own line too, since today's map has none for it.
      ...(onTodaysMap(route)
        ? yearShape(shapeFile(shapes, snapshot), route.routeShortName, carriedFrom ?? year, latestYear)
        : yearShape(shapeFile(shapes, snapshot), route.routeShortName, year)),
    });
  }
  return out;
}

/** The build's mark that a route is on today's map: it carries today's route type (pipeline/build-history currentRouteType). */
interface HistoryRouteOnMap { currentRouteType?: number | string | null }

/** Whether a History route is on today's map (the build resolved it to today's route, so it has today's route type). */
function onTodaysMap(route: HistoryRouteOnMap): boolean {
  return route.currentRouteType != null && route.currentRouteType !== '';
}

function shapeFile(shapes: HistoryShapesFile | null | ((memberSlug: string | undefined) => HistoryShapesFile | null), snapshot: Snapshot): HistoryShapesFile | null {
  return typeof shapes === 'function' ? shapes((snapshot as { memberSlug?: string }).memberSlug) : shapes;
}

function yearShape(shapes: HistoryShapesFile | null, routeKey: string, year: number, latestYear?: number): { coordinates?: number[][]; approximate?: boolean } {
  if (year === latestYear) return {};
  const shape = shapeForYear(shapes, routeKey, year);
  return shape.kind === 'shape' && isDrawableLineCoordinates(shape.coordinates)
    ? { coordinates: shape.coordinates, ...(shape.approximate ? { approximate: true } : {}) }
    : {};
}

/** The year's routes drawn on today's map lines (those without their own shape). */
export function onTodaysLines(routes: readonly HistoryYearRoute[]): HistoryYearRoute[] {
  return routes.filter(r => !r.coordinates);
}

/**
 * A today's-map route's History key, as the History build names it (pipeline/historyRouteKey): its short name, or its
 * route id when the short name is blank (#1738: MBTA's subway, commuter rail and ferries, the CTA L, LA Metro Rail,
 * SkyTrain and two Simi Valley routes have no short name, so History keys them by id and they drew no line).
 */
export function historyFeatureKey(props: { routeShortName?: unknown; routeId?: unknown }): string {
  const short = String(props.routeShortName ?? '').trim();
  return short || String(props.routeId ?? '').trim();
}

/** historyFeatureKey as a MapLibre expression on a tile feature. */
export function historyTileKeyExpression(): unknown {
  return ['let', 'short', ['to-string', ['coalesce', ['get', 'routeShortName'], '']],
    ['case', ['==', ['var', 'short'], ''], ['to-string', ['coalesce', ['get', 'routeId'], '']], ['var', 'short']]];
}

/** CIV-6429: the History line property marking a line drawn straight from stop to stop (dashed on the map). */
export const HISTORY_APPROXIMATE_PROP = 'approximate';

/** A MapLibre colour for an agency's tile lines: each year route's colour by its History key. */
export function historyYearColorExpression(routes: readonly HistoryYearRoute[], fallback: unknown): unknown {
  const tiled = onTodaysLines(routes);
  if (tiled.length === 0) return fallback;
  return ['match', historyTileKeyExpression(), ...tiled.flatMap(r => [r.routeShortName, r.color]), fallback];
}
