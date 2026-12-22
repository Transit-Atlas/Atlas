import { PERIOD_KEYS, type PeriodKey } from './config.js';
import { rowHasNoOwnTrips } from './ownDepartures.js';

/** Nested GeoJSON period maps → flat keys for PMTiles/MVT (tippecanoe drops nested objects). */
const PERIOD_FLAT_PREFIXES = [
  ['periodCoverageHeadway', 'pch'],
  ['worstDirectionPeriodCoverageHeadway', 'wdpch'],
  ['headwayByPeriodSustained', 'hps'],
  ['minStopHeadwayByPeriod', 'msph'],
  ['worstDirectionHeadwayByPeriod', 'wdph'],
  ['headwayByPeriod', 'hph'],
  // Partial-weekday routes (#710): true where the route runs in the period on some weekdays.
  ['partialWeekdayServiceByPeriod', 'pws'],
  // Frequency focus step 5a: the route's filter value per period from the stretch selector, and
  // whether any direction runs through the period. Read first by tileEffectiveHeadwayExpr and
  // tilePeriodServiceExpr when present.
  ['routeFilterHeadwayByPeriod', 'rv'],
  ['routeRunsByPeriod', 'rr'],
  // CIV-1579 shadow: the route's trunk (main stretch) filter value per period. Nothing reads it yet.
  ['routeTrunkHeadwayByPeriod', 'tv'],
  // CIV-238: the grades a period fails once its first and last waits count (a bit mask, shared/edgeWaits.ts).
  ['routeEdgeWaitFailByPeriod', 'ewf'],
  // CIV-3748: a steady card row's own number per period (shared/steadyCardRows.ts), read first by tileEffectiveHeadwayExpr.
  ['steadyRowHeadwayByPeriod', 'srv'],
  // CIV-4269: a line the map draws faded, in no frequency colour, per period (shared/steadyCardRows.ts). No filter or colour
  // expression reads it; only the faded-line layer's filter does.
  ['partPeriodLineByPeriod', 'ppl'],
] as const;

// MVT (the format tippecanoe/PMTiles serialize to) has no null value type -- a property written
// as `null` in the source GeoJSON is silently dropped from the compiled tile, not preserved as
// null. tileEffectiveHeadwayExpr's `has()` check then can't tell "no data was ever computed for
// this period" (key genuinely absent, correctly falls back to the all-day headway) apart from
// "computed and confirmed zero service this period" (key present with value null, should exclude
// the route entirely) -- both look identical once the tile is built. A route with real overnight
// service and none in some other period (TTC 320 midday) then wrongly passes that period's filter
// using its overnight headway. This sentinel survives MVT encoding (it's a real number, not null)
// and is far above every real headway tier (see HEADWAY_TIERS in config.ts, max 60) and every
// selectable filter threshold, so the existing `<= maxHeadway` comparison in tileEffectiveHeadwayExpr
// naturally rejects it without needing a separate has()/sentinel check at each call site.
export const NO_PERIOD_SERVICE_TILE_VALUE = 999999;

export function flattenPeriodHeadwayProps(props: Record<string, unknown>): void {
  for (const [src, prefix] of PERIOD_FLAT_PREFIXES) {
    const obj = props[src];
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    for (const key of PERIOD_KEYS) {
      const periodProps = obj as Record<string, unknown>;
      const v = periodProps[key];
      if (typeof v === 'boolean') {
        props[`${prefix}_${key}`] = v;
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        props[`${prefix}_${key}`] = v;
      } else if (v === null) {
        props[`${prefix}_${key}`] = NO_PERIOD_SERVICE_TILE_VALUE;
      }
    }
  }
  // CIV-6315 (#1912): a line none of whose own trips leaves any of its stops in the period (rowHasNoOwnTrips, the card's
  // CIV-5144 rule) is marked there, so the map doesn't draw it over the route's running line (Spokane 6 "Downtown Spokane
  // Only", whose four trips are early morning and late night, drew grey at midday). Only the true marks are kept.
  for (const key of PERIOD_KEYS) if (rowHasNoOwnTrips(props as Parameters<typeof rowHasNoOwnTrips>[0], key)) props[`${NO_OWN_TRIPS_PREFIX}_${key}`] = true;
}

/** CIV-6315: the flat key prefix marking a period the line has no trips of its own in (`nt_midday`). */
export const NO_OWN_TRIPS_PREFIX = 'nt';

/** MapLibre property names for period headway coalesce (matches flattenPeriodHeadwayProps). */
export function periodHeadwayFlatKeys(period: PeriodKey): [string, string, string] {
  return [`msph_${period}`, `wdph_${period}`, `hph_${period}`];
}

/**
 * Scalar route properties kept in the route tiles. Everything else is dropped, above all the
 * nested stop-by-stop and per-hour tables (stopPeriodCoverageHeadways, stopPeriodHeadways,
 * stopHeadways, stopOrder, stopPositions, maxGapByHour, headwayByHour, ...). Tippecanoe stores
 * nested objects as strings no style expression can read, and the client takes those tables from
 * the agency JSON, so in tiles they were about 95% of the bytes and never read.
 *
 * Add a key here when a style expression or a queryRenderedFeatures reader needs it from the tile
 * (shared/__tests__/tileRouteProperties.test.ts fails when one is missing). The period maps are
 * kept as the flat pch_/wdpch_/hps_/msph_/wdph_/hph_/pws_/rv_/rr_/tv_/ewf_/srv_/ppl_ keys that flattenPeriodHeadwayProps adds.
 */
export const TILE_ROUTE_SCALAR_KEYS: readonly string[] = [
  'agencySlug', 'agencyName',
  'routeId', 'routeBranch', 'routeShortName', 'routeLongName', 'routeVariant', 'routeType', 'routeColor',
  'busSubType', 'directionId', 'headsign', 'day',
  'serviceClass', 'tier', 'weekdayTierVariation', 'edgeGapAllowance',
  'headway', 'worstDirectionHeadway', 'minStopHeadway',
  'routeHasIrregularDirection', 'routeHasLimitedDirection', 'worstDirectionMiddayCap',
  // Frequency focus step 6: the stretch selector's all-day filter value and #899 cap.
  'routeAllDayHeadway', 'routeMiddayCap',
  'noRouteShape', 'frequentService', 'nightService', 'nightService30', 'nightService60', 'nightService90',
  // CIV-1006: booked routes read as on-demand in the map's mode expression.
  'bookingRequired',
  // CIV-6069: the card's temporary schedule note.
  'temporaryService', 'temporaryUntil',
];

export const TILE_ROUTE_FLAT_KEY = /^(pch|wdpch|hps|msph|wdph|hph|pws|rv|rr|tv|ewf|srv|ppl|nt)_/;

/** The route properties that go into tiles: the allowed scalars plus the flat period keys. */
export function pickTileRouteProperties(props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (TILE_ROUTE_SCALAR_KEYS.includes(key) || TILE_ROUTE_FLAT_KEY.test(key)) out[key] = value;
  }
  return out;
}

/**
 * Tile properties the zoomed-out lines (below zoom 8) leave out because no filter or colour there reads them. They add a
 * quarter to a file every visitor downloads first. Everything else in the tile list is carried, so a new fact the
 * filter reads reaches both zooms by default (CIV-6207).
 * headsign and routeVariant only light up one direction of a picked route; they would add 3.6 MB.
 */
const OVERVIEW_OMITTED_KEYS: readonly string[] = [
  'agencyName', 'headsign', 'routeVariant', 'routeColor', 'busSubType', 'noRouteShape',
  'frequentService', 'nightService', 'nightService30', 'nightService60', 'nightService90',
];

/**
 * The route properties for the zoomed-out lines: the tile list without what only the detailed lines use. A trunk value
 * (tv_) goes in only where it differs from the route's own (rv_), which tileEffectiveHeadwayExpr reads when tv_ is absent.
 */
export function pickOverviewRouteProperties(props: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(pickTileRouteProperties(props)).filter(([key, value]) => (
    !OVERVIEW_OMITTED_KEYS.includes(key)
    && !key.startsWith('ppl_')
    && !(key.startsWith('tv_') && props[`rv_${key.slice(3)}`] === value)
  )));
}
