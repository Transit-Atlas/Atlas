import { TRUNK_FILTER_ENABLED, type PeriodKey } from './config.js';
import { NO_OWN_TRIPS_PREFIX, NO_PERIOD_SERVICE_TILE_VALUE, periodHeadwayFlatKeys } from './pmtilesProps.js';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility.js';
import { PUBLIC_TIER_MAXES, edgeWaitBit } from './rules/frequency.js';
import { buildEffectiveModeExpression } from './modes.js';
import { tileNightServiceExpr } from './nightService.js';
import { NO_HEADWAY_LIMIT } from './rules/limits.js';
import { splitRouteKey } from './routeKey.js';

type PeriodFilter = PeriodKey | 'all';

/** MapLibre expression for isLimitedService (shared/irregularRoutes.ts): same rule on tiles. */
export function tileLimitedServiceExpr(): unknown[] {
  return ['case',
    ['has', 'routeAllDayHeadway'],
    ['==', ['coalesce', ['get', 'routeHasLimitedDirection'], false], true],
    ['any',
      ['==', ['get', 'serviceClass'], 'time-limited'],
      ['==', ['coalesce', ['get', 'routeHasLimitedDirection'], false], true],
    ],
  ];
}

/**
 * MapLibre expression for "not hidden by the irregular-service filter": the tile side of
 * isHiddenByIrregularFilter (shared/irregularRoutes.ts), negated. A route whose other direction
 * has no sustained pattern is hidden too (#318).
 */
export function tileShownByIrregularFilterExpr(): unknown[] {
  return ['!', ['any',
    ['==', ['get', 'serviceClass'], 'irregular'],
    // Legacy artifacts without a service class: a span tier is irregular (isIrregularService).
    ['all', ['!', ['has', 'serviceClass']], ['==', ['get', 'tier'], 'span']],
    ['==', ['coalesce', ['get', 'routeHasIrregularDirection'], false], true],
  ]];
}

/** MapLibre expression matching the canonical agency::route[:branch] key. */
export function tileRouteKeyExpr(): unknown[] {
  const base: unknown[] = [
    'concat',
    ['coalesce', ['get', 'agencySlug'], ''],
    '::',
    ['coalesce', ['get', 'routeId'], ''],
  ];
  return [
    'case',
    ['all', ['has', 'routeBranch'], ['!=', ['get', 'routeBranch'], '']],
    [...base, '::branch:', ['get', 'routeBranch']],
    base,
  ];
}

/** Matches a route's tile features by its key: a key without a branch matches every branch of the route. */
export function routeKeyMatchExpression(key: string): any {
  const { agencySlug, routeId, routeBranch } = splitRouteKey(key);
  if (routeBranch) return ['==', tileRouteKeyExpr(), key];
  return ['==', ['concat', ['coalesce', ['get', 'agencySlug'], ''], '::', ['coalesce', ['get', 'routeId'], '']], `${agencySlug}::${routeId}`];
}

/**
 * Headway expression for MapLibre layer filters (PMTiles).
 * Filter-safe: no to-number or numeric coalesce fallbacks — those break the
 * style-spec compiler when combined with direction/day clauses.
 */
/** Whether a row itself runs in the period: its own wait or coverage there, or its steady-wait flag. */
function tileRowRunsInPeriodExpr(period: PeriodKey): unknown[] {
  const [, , hph] = periodHeadwayFlatKeys(period);
  return ['any',
    ...[hph, `pch_${period}`].map(key => ['all', ['has', key], ['<', ['get', key], NO_PERIOD_SERVICE_TILE_VALUE]]),
    ['==', ['get', `pws_${period}`], true],
  ];
}

/**
 * CIV-4678 (#1500, Ryan on Calgary MAX Purple: "i dont have the setting to hide any irregular or infrequent routes turned on
 * tho"): the headway the map's zoom gate reads for a line's opacity and click target. A limited or irregular (span) row has
 * no frequency, so tileEffectiveHeadwayExpr never passes it, and with the hide setting off its line drew nothing and could
 * not be clicked. Here it reads as the no-limit wait, so it draws whole once the zoom shows every route, where it runs in
 * the period. Whether it shows at all stays with the map's filter (the hide setting, a frequency filter).
 */
export function tileDrawGateHeadwayExpr(period?: PeriodFilter, trunk: boolean = TRUNK_FILTER_ENABLED): unknown[] {
  const headway = tileEffectiveHeadwayExpr(period, trunk);
  const runs: unknown = !period || period === 'all' ? true
    : period === 'overnight' ? ['all', tileRowRunsInPeriodExpr(period), tileNightServiceExpr()]
    : tileRowRunsInPeriodExpr(period);
  return ['case', ['all', ['==', ['get', 'tier'], 'span'], runs], NO_HEADWAY_LIMIT, headway];
}

export function tileEffectiveHeadwayExpr(period?: PeriodFilter, trunk: boolean = TRUNK_FILTER_ENABLED): unknown[] {
  // This expression is the single definition of the frequency-filter rule: in-memory surfaces
  // evaluate it via shared/routeHeadwayFilter.ts. Worst direction decides. minStopHeadway (the
  // busiest stop) is deliberately not a fallback: a busy stretch must never make a route pass.
  // Step 6: a route stamped by the stretch selector reads its all-day value (routeAllDayHeadway:
  // every direction's main stretch and steady tails, 6-22h) first; span rows never pass.
  const allDay: unknown[] = [
    'case',
    ['has', 'routeAllDayHeadway'],
    ['case', ['==', ['get', 'tier'], 'span'], NO_PERIOD_SERVICE_TILE_VALUE, ['get', 'routeAllDayHeadway']],
    ['coalesce', ['get', 'worstDirectionHeadway'], ['get', 'headway']],
  ];
  if (period && period !== 'all') {
    // wdph (worst-direction) must win: every direction has to meet the threshold, not just
    // this one feature's own branch. msph (min-stop / shared-core) is deliberately excluded
    // here — it can reflect a combined frequency that only applies to part of the line, and
    // without geometry clipping to match, using it here would let a partial match pass the
    // whole (unclipped) route through the filter (#314/#315).
    const [, wdph, hph] = periodHeadwayFlatKeys(period);
    const periodKeys = [wdph, hph];
    const coverageKeys = [`wdpch_${period}`, `pch_${period}`];
    const periodValue = [
      'coalesce',
      ...periodKeys.map((key) => ['get', key]),
      NO_PERIOD_SERVICE_TILE_VALUE,
    ];
    const coverage = [
      'case',
      // Span routes can contain tightly clustered school/special trips, but those
      // clusters are not regular frequency. Do not use their max-gap fallback to
      // pass an active-period frequency filter.
      ['==', ['get', 'tier'], 'span'], NO_PERIOD_SERVICE_TILE_VALUE,
      ['has', coverageKeys[0]], ['get', coverageKeys[0]],
      ['has', coverageKeys[1]], ['get', coverageKeys[1]],
      // Older tiles can contain an explicit unsustained marker without the
      // coverage field. Do not let their partial-period median pass as a
      // full-period frequency match.
      ['==', ['get', `hps_${period}`], false], NO_PERIOD_SERVICE_TILE_VALUE,
      ['any', ...periodKeys.map((key) => ['has', key])],
      periodValue,
      // A period-specific filter must not silently become an all-day filter when
      // an old or incomplete tile has no period properties at all.
      NO_PERIOD_SERVICE_TILE_VALUE,
    ];
    const regularPeriod = [
      'case',
      ['has', periodKeys[0]], ['get', periodKeys[0]],
      ['has', periodKeys[1]], ['get', periodKeys[1]],
      NO_PERIOD_SERVICE_TILE_VALUE,
    ];
    const qualifiedCadence = [
      'case',
      ['all', ['==', ['get', `hps_${period}`], true], ['<=', coverage, PERIOD_COVERAGE_MAX_HEADWAY]],
      regularPeriod,
      coverage,
    ];
    // Frequency focus step 5a: a route stamped with the stretch selector's filter value (rv_) is
    // judged on it, every direction's worst counting stretch, for each row that is not span and
    // runs in the period itself; a null value (no regular cadence) arrives as the sentinel. Routes
    // without rv_ (older releases, routes with no stretch data) keep the rule below.
    const rowRuns = tileRowRunsInPeriodExpr(period);
    const legacy = [
      'case',
      // New artifacts keep the active cadence for a properly sustained period that covers
      // the window (coverage <= 60). If the period is marked unsustained or has no service for most
      // of the window (e.g. Calgary overnight routes starting around 5 AM), use the full-window
      // coverage value so a late-start route cannot pass as frequent or receive a normal tier (#507).
      // Older or incomplete tiles have no period properties and fail closed rather
      // than falling back to daytime/all-day values.
      ['has', `hps_${period}`],
      qualifiedCadence,
      coverage,
    ];
    // CIV-1822: with the trunk rule on (TRUNK_FILTER_ENABLED), the route's value is its trunk's (tv_: every direction's
    // main stretch alone, the slower branches left out), where the tiles carry it; otherwise rv_. tv_ equals rv_ where
    // a route has no tail or its trunk is too short to read, and Overnight's tv_ is the night value, as rv_'s is.
    const stretchValue = trunk
      ? ['case', ['has', `tv_${period}`], ['get', `tv_${period}`], ['get', `rv_${period}`]]
      : ['get', `rv_${period}`];
    // CIV-3748 (Ryan 2026-12-05, "1"): a card row whose own trips run steadily where it would read "Irregular" shows the
    // slower of its own and the route's wait (srv_, shared/steadyCardRows.ts); its line is coloured at that same number.
    const value = [
      'case',
      ['has', `srv_${period}`],
      ['get', `srv_${period}`],
      ['has', `rv_${period}`],
      ['case',
        ['==', ['get', 'tier'], 'span'], NO_PERIOD_SERVICE_TILE_VALUE,
        rowRuns, stretchValue,
        NO_PERIOD_SERVICE_TILE_VALUE,
      ],
      legacy,
    ];
    // #1322: Overnight counts only a row that runs through the night by the Night Service test
    // (shared/nightService.ts), so a first trip of the morning at 3 AM never reads as overnight service.
    if (period === 'overnight') return ['case', tileNightServiceExpr(), value, NO_PERIOD_SERVICE_TILE_VALUE];
    return value;
  }
  return allDay;
}

/** MapLibre expression that detects any computed service in a selected period. */
export function tilePeriodServiceExpr(period: PeriodFilter): unknown[] {
  if (period === 'all') return ['literal', true];
  const [, wdph, hph] = periodHeadwayFlatKeys(period);
  const keys = [`msph_${period}`, wdph, hph, `wdpch_${period}`, `pch_${period}`];
  const legacy = ['any',
    ...keys.map(key => [
      'all',
      ['has', key],
      ['<', ['get', key], NO_PERIOD_SERVICE_TILE_VALUE],
    ]),
    // A route that runs on only some weekdays (#710) has no headway values for the Weekday
    // tier ("limited"), but it still has service in this period on those weekdays.
    ['==', ['get', `pws_${period}`], true],
  ];
  // Step 5a: a route stamped by the stretch selector runs in the period only when one of its
  // directions runs through it (rr_); stray or part-day trips alone (YRT Viva overnight) no longer
  // draw it under "All". The row must still run there itself.
  // #1322: Overnight asks the Night Service test instead (shared/nightService.ts, the page's own rule): the
  // 2-6 AM midpoint test (rr_) and the partial-weekday flag both let the first trips of the morning through
  // (RTD A Line from 3:00 AM). The row must still run there itself.
  if (period === 'overnight') return ['all', tileNightServiceExpr(), legacy];
  return ['case', ['has', `rr_${period}`], ['all', ['==', ['get', `rr_${period}`], true], legacy], legacy];
}

/**
 * CIV-6315 (#1912): false where the line has no trips of its own in the period (the `nt_` mark, rowHasNoOwnTrips), so it
 * isn't drawn over the route's running line: the route-wide "runs in this period" values passed it. A tile built before the
 * mark has none and draws as before.
 */
export function tileHasOwnTripsExpr(period: PeriodKey): unknown[] {
  return ['!=', ['get', `${NO_OWN_TRIPS_PREFIX}_${period}`], true];
}

/** MapLibre filter clause for the selected period and frequency ceiling. */
export function buildTileHeadwayFilterClause(period: PeriodFilter | undefined, maxHeadway: number, trunk: boolean = TRUNK_FILTER_ENABLED): unknown[] {
  const clause = periodGradeClause(period, maxHeadway, trunk);
  // CIV-6315: in a part of the day, a line with no trips of its own there is never drawn, at any grade.
  return period && period !== 'all' ? ['all', tileHasOwnTripsExpr(period), clause] : clause;
}

function periodGradeClause(period: PeriodFilter | undefined, maxHeadway: number, trunk: boolean): unknown[] {
  // When Frequency = All for a specific period, the service predicate is already
  // boolean. Do not wrap it in a numeric <= comparison; MapLibre 6 rejects that
  // expression and it never represented a numeric headway threshold.
  if (maxHeadway === Infinity && period && period !== 'all') {
    return tilePeriodServiceExpr(period);
  }

  const threshold = maxHeadway === Infinity ? NO_PERIOD_SERVICE_TILE_VALUE - 1 : maxHeadway;
  const clause = ['<=', tileEffectiveHeadwayExpr(period, trunk), threshold];
  // #899: all day, a direction with little or no midday service caps the route at its midday wait
  // (worstDirection.ts; no midday service at all fails every threshold). A tile without the cap
  // behaves as before.
  if ((!period || period === 'all') && maxHeadway !== Infinity) {
    return ['all', ['<=', ['coalesce', ['get', 'routeMiddayCap'], ['get', 'worstDirectionMiddayCap'], 0], threshold], clause];
  }
  // CIV-238 (Ryan, 2026-11-19): a period also fails a grade its first or last wait breaks (ewf_, shared/edgeWaits.ts).
  // Night Service keeps its own rule. A tile without the mask behaves as before.
  // CIV-3685 (Strategy, 2026-12-01): an edge wait that breaks a looser grade breaks every tighter one too ("counts like any
  // gap between buses" at every grade), so the grade fails when its own bit or any looser grade's bit is set. The bits
  // rise with the grade, so that is mask >= bit.
  const bit = period && period !== 'overnight' ? edgeWaitBit(maxHeadway) : null;
  if (bit != null) {
    const key = `ewf_${period}`;
    const breaks = ['all', ['has', key], ['>=', ['get', key], bit]];
    return ['all', clause, ['!', breaks]];
  }
  return clause;
}

/**
 * CIV-3685 (Strategy, 2026-12-01: the map colour follows the filter): the headway a line is coloured by, read through the
 * filter's own clause at each public grade (buildTileHeadwayFilterClause, with the all-day midday cap and the CIV-238
 * edge-wait mask), so a line is never drawn in a grade's colour while that grade's filter hides it. The value itself
 * (tileEffectiveHeadwayExpr) where it already sits in the tightest grade the filter keeps; otherwise that grade's own
 * number, or just past the last grade where the filter keeps it at none. Colour only: widths, opacity and numbers keep
 * the value.
 */
export function tileFilterColourHeadwayExpr(period?: PeriodFilter, trunk: boolean = TRUNK_FILTER_ENABLED): unknown[] {
  const value = tileEffectiveHeadwayExpr(period, trunk);
  const out: unknown[] = ['case'];
  PUBLIC_TIER_MAXES.forEach((grade, i) => {
    out.push(buildTileHeadwayFilterClause(period, grade, trunk), i === 0 ? value : ['case', ['>', value, PUBLIC_TIER_MAXES[i - 1]], value, grade]);
  });
  const last = PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1];
  out.push(['case', ['>', value, last], value, last + 1]);
  return out;
}

/** Flat per-mode matchers (avoids nested case expr that breaks filter compilation). */
export function buildModeFilterClause(modes: Set<number>): unknown[] | null {
  if (!modes || modes.size === 0) return null;
  // On-demand matches booked routes (CIV-1006); with no booked route in view it matches none, as before.
  const routeModes = [...modes];

  const effectiveMode: unknown[] = buildEffectiveModeExpression();
  const parts: unknown[] = [];

  for (const m of routeModes) {
    // Every chip matches the effective mode, so listed per-route overrides move routes between chips.
    parts.push(['==', effectiveMode, m]);
  }

  return ['any', ...parts];
}
