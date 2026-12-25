import { describe, it, expect } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { buildModeFilterClause, buildTileHeadwayFilterClause, tileDrawGateHeadwayExpr, tileEffectiveHeadwayExpr, tileHasOwnTripsExpr, tileLimitedServiceExpr, tilePeriodServiceExpr } from '../tileFilterExprs';
import { flattenPeriodHeadwayProps, NO_PERIOD_SERVICE_TILE_VALUE } from '../pmtilesProps';
import { ON_DEMAND_MODE, VIRTUAL_LRT_MODE } from '../modes';
import { NO_HEADWAY_LIMIT } from '../rules/limits';

const compileFilter = (filter: unknown) => featureFilter(filter as any, {} as any);

function productionLikeFilter(maxHeadway: number, modes = new Set<number>()) {
  const clauses: unknown[] = [
    ['==', ['get', 'day'], 'Weekday'],
    ['==', ['get', 'directionId'], 0],
  ];
  if (maxHeadway !== Infinity) {
    clauses.push(['<=', tileEffectiveHeadwayExpr('all'), maxHeadway]);
  }
  const modeClause = buildModeFilterClause(modes);
  if (modeClause) clauses.push(modeClause);
  return ['all', ...clauses];
}

function periodFilter(period: 'late', maxHeadway: number) {
  return ['all', ['<=', tileEffectiveHeadwayExpr(period), maxHeadway]];
}

const feat = (properties: Record<string, unknown>) => ({ type: 2, properties });

describe('tileEffectiveHeadwayExpr', () => {
  it('compiles with direction/day clauses (MapLibre filter-safe)', () => {
    expect(() => compileFilter(productionLikeFilter(10))).not.toThrow();
  });

  it('filters high headway routes at ≤10m', () => {
    const compiled = compileFilter(productionLikeFilter(10));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({
      day: 'Weekday',
      directionId: 0,
      worstDirectionHeadway: 60,
      headway: 60,
    }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({
      day: 'Weekday',
      directionId: 0,
      worstDirectionHeadway: 10,
      headway: 10,
    }) as any)).toBe(true);
  });

  it('does not fall back to all-day service when the active period is explicit null', () => {
    const compiled = compileFilter(periodFilter('late', 15));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({
      hph_late: null,
      headway: 10,
    }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({
      hph_late: 15,
      headway: 60,
    }) as any)).toBe(true);
  });

  // MVT (what PMTiles actually serves) has no null type -- a flat property written as null is
  // silently dropped by tippecanoe, not preserved the way the test above assumes. Real tiles then
  // have the key genuinely absent, has() returns false, and this fell through to the all-day
  // fallback -- letting an overnight-only route (TTC 320) pass a midday filter on its overnight
  // headway. flattenPeriodHeadwayProps writes a sentinel instead of null specifically so this
  // stays caught once the property has gone through the real tippecanoe-bound flattening step,
  // not just in a hand-built test feature (issue #297 follow-up).
  it('still excludes a period with no service after going through the real flatten step (not just a hand-built null property)', () => {
    const props: Record<string, unknown> = {
      headway: 5,
      worstDirectionHeadway: 5,
      headwayByPeriod: { midday: null, overnight: 5 },
      worstDirectionHeadwayByPeriod: { midday: null, overnight: 5 },
    };
    flattenPeriodHeadwayProps(props);
    // Simulates what actually reaches the client: no `hph_midday`/`wdph_midday` null property
    // survives MVT encoding -- only the sentinel-bearing keys flattenPeriodHeadwayProps wrote.
    const compiled = compileFilter(periodFilter('midday' as any, 10));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat(props) as any)).toBe(false);
  });

  it('requires wdph (worst-direction) to qualify, not just this feature\'s own hph (#314)', () => {
    const compiled = compileFilter(periodFilter('late', 30));
    const ctx = { zoom: 10 };
    // Kingston 701 case: this direction's own late-period headway (10) would pass a 30-min
    // filter alone, but the route's worst direction (45) doesn't -- must fail.
    expect(compiled.filter(ctx, feat({
      hph_late: 10,
      wdph_late: 45,
      headway: 10,
    }) as any)).toBe(false);
    // msph (min-stop / shared-core) must not smuggle a route past the filter either -- it can
    // reflect a combined frequency for only part of the line, and there's no clipping to match
    // it to (#315). Only wdph/hph decide pass/fail here.
    expect(compiled.filter(ctx, feat({
      msph_late: 1,
      hph_late: 45,
      headway: 45,
    }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({
      hph_late: 10,
      wdph_late: 10,
      headway: 10,
    }) as any)).toBe(true);
  });

  it('uses full-window coverage when the route has been reprocessed', () => {
    const compiled = compileFilter(periodFilter('late', 10));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ wdpch_late: 120, hph_late: 5 }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({ wdpch_late: 10, hph_late: 5 }) as any)).toBe(true);
    expect(compiled.filter(ctx, feat({ hph_late: 5 }) as any)).toBe(true);
  });

  it('fails closed instead of using all-day data when period properties are absent', () => {
    const compiled = compileFilter(periodFilter('late', 30));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ headway: 5, worstDirectionHeadway: 5 }) as any)).toBe(false);
  });

  it('uses active cadence for sustained periods that cover the window, but coverage when unsustained or exceeding frequent tiers', () => {
    const compiled = compileFilter(periodFilter('late', 10));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ hps_late: true, wdpch_late: 15, hph_late: 10 }) as any)).toBe(true);
    expect(compiled.filter(ctx, feat({ hps_late: false, wdpch_late: 15, hph_late: 10 }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({ hps_late: true, wdpch_late: 190, hph_late: 10 }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({ hps_late: false, hph_late: 10 }) as any)).toBe(false);
  });

  it('does not let span-route clusters pass an active-period frequency filter', () => {
    const compiled = compileFilter(periodFilter('late', 15));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ tier: 'span', hph_late: 3 }) as any)).toBe(false);
  });
});

// CIV-4678 (#1500, Calgary MAX Purple to Chestermere): a limited or irregular (span) row the map shows draws and takes clicks
// once the zoom shows every route, where it runs in the period; the frequency rule itself still never passes it.
describe('tileDrawGateHeadwayExpr', () => {
  const ctx = { zoom: 12 };
  const gate = (period: Parameters<typeof tileDrawGateHeadwayExpr>[0]) => compileFilter(['<=', tileDrawGateHeadwayExpr(period), NO_HEADWAY_LIMIT]);
  it('lets a span row through the zoom gate all day and in a period it runs in', () => {
    expect(gate('all').filter(ctx, feat({ tier: 'span', routeAllDayHeadway: 20 }) as any)).toBe(true);
    expect(gate('midday').filter(ctx, feat({ tier: 'span', hph_midday: 120 }) as any)).toBe(true);
    // The frequency rule is unchanged: the same row still fails any frequency filter.
    expect(compileFilter(['<=', tileEffectiveHeadwayExpr('midday'), NO_HEADWAY_LIMIT]).filter(ctx, feat({ tier: 'span', hph_midday: 120 }) as any)).toBe(false);
  });
  it('keeps a span row out of a period it doesn\'t run in, and out of Overnight unless it runs through the night', () => {
    expect(gate('midday').filter(ctx, feat({ tier: 'span', hph_amPeak: 30 }) as any)).toBe(false);
    expect(gate('overnight').filter(ctx, feat({ tier: 'span', hph_overnight: 60, nightService60: false }) as any)).toBe(false);
  });
  it('reads every other row as the frequency rule does', () => {
    expect(gate('midday').filter(ctx, feat({ tier: 'frequent', hps_midday: true, hph_midday: 8, pch_midday: 8 }) as any))
      .toBe(compileFilter(['<=', tileEffectiveHeadwayExpr('midday'), NO_HEADWAY_LIMIT]).filter(ctx, feat({ tier: 'frequent', hps_midday: true, hph_midday: 8, pch_midday: 8 }) as any));
  });
});

describe('tilePeriodServiceExpr', () => {
  it('matches real service even when the period is not sustained', () => {
    const compiled = compileFilter(tilePeriodServiceExpr('pmPeak'));
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ hps_pmPeak: false, hph_pmPeak: 20 }) as any)).toBe(true);
    expect(compiled.filter(ctx, feat({ hps_pmPeak: false, hph_pmPeak: NO_PERIOD_SERVICE_TILE_VALUE }) as any)).toBe(false);
  });

  it('fails closed when no period-specific fields exist', () => {
    const compiled = compileFilter(tilePeriodServiceExpr('pmPeak'));
    expect(compiled.filter({ zoom: 10 }, feat({ headway: 5 }) as any)).toBe(false);
  });
  // #1322: Overnight asks the Night Service test, so the first trips of the morning are not overnight service.
  it('Overnight draws a row only when it runs through the night (RTD A Line from 3:00 AM is not)', () => {
    const compiled = compileFilter(tilePeriodServiceExpr('overnight'));
    const ctx = { zoom: 10 };
    // RTD A Line: trips from 3:00 AM pass the old 2-6 AM midpoint test (rr_), but not the Night Service test.
    expect(compiled.filter(ctx, feat({ rr_overnight: true, hph_overnight: 30, nightService60: false }) as any)).toBe(false);
    // A single stray trip on some weekdays (Transfort GOLD) no longer gets in through the partial-weekday flag.
    expect(compiled.filter(ctx, feat({ pws_overnight: true, nightService60: false }) as any)).toBe(false);
    // TTC 320: night service passes, at either grade, and with the older flag.
    expect(compiled.filter(ctx, feat({ rr_overnight: true, hph_overnight: 10, nightService30: true, nightService60: true }) as any)).toBe(true);
    expect(compiled.filter(ctx, feat({ hph_overnight: 20, nightService: true }) as any)).toBe(true);
    // A night row must still run in the window itself.
    expect(compiled.filter(ctx, feat({ hph_overnight: NO_PERIOD_SERVICE_TILE_VALUE, nightService60: true }) as any)).toBe(false);
    // Other periods keep their own test.
    expect(compileFilter(tilePeriodServiceExpr('late')).filter(ctx, feat({ rr_late: true, hph_late: 30 }) as any)).toBe(true);
  });

  it('Overnight values are read only on rows that run through the night, so a limit never passes a first trip', () => {
    const compiled = compileFilter(['<=', tileEffectiveHeadwayExpr('overnight'), 60]);
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ rv_overnight: 30, hph_overnight: 30, nightService60: false }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({ rv_overnight: 30, hph_overnight: 30, nightService60: true }) as any)).toBe(true);
  });
});

describe('buildTileHeadwayFilterClause', () => {
  it('uses the boolean period-service predicate for an unbounded period filter', () => {
    const clause = buildTileHeadwayFilterClause('late', Infinity);
    // CIV-6315: with the line's own-trips test in front.
    expect(clause).toEqual(['all', tileHasOwnTripsExpr('late'), tilePeriodServiceExpr('late')]);
    expect(() => compileFilter(clause)).not.toThrow();
  });

  it('keeps the numeric sentinel ceiling for an unbounded all-day filter', () => {
    expect(buildTileHeadwayFilterClause('all', Infinity)).toEqual([
      '<=',
      tileEffectiveHeadwayExpr('all'),
      NO_PERIOD_SERVICE_TILE_VALUE - 1,
    ]);
  });
});

describe('tileLimitedServiceExpr', () => {
  it('matches only explicit time-limited service', () => {
    const compiled = compileFilter(['!', tileLimitedServiceExpr()]);
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ serviceClass: 'time-limited' }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({ serviceClass: 'regular', routeHasLimitedDirection: true }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({ serviceClass: 'regular', tier: 'infrequent' }) as any)).toBe(true);
    expect(compiled.filter(ctx, feat({ serviceClass: 'irregular', tier: 'span' }) as any)).toBe(true);
  });
});

describe('buildModeFilterClause', () => {
  it('returns null when no modes selected', () => {
    expect(buildModeFilterClause(new Set())).toBeNull();
  });

  it('compiles bus + LRT mode filter with headway clause', () => {
    const filter = productionLikeFilter(30, new Set([3, VIRTUAL_LRT_MODE]));
    expect(() => compileFilter(filter)).not.toThrow();
  });

  it('matches GTFS gondola and aerial tram routes', () => {
    const filter = productionLikeFilter(Infinity, new Set([6]));
    const compiled = compileFilter(filter);
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ day: 'Weekday', directionId: 0, routeType: 6 }) as any)).toBe(true);
    expect(compiled.filter(ctx, feat({ day: 'Weekday', directionId: 0, routeType: 3 }) as any)).toBe(false);
  });

  it('matches extended bus route types under the Bus mode', () => {
    const filter = productionLikeFilter(Infinity, new Set([3]));
    const compiled = compileFilter(filter);
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ day: 'Weekday', directionId: 0, routeType: 702 }) as any)).toBe(true);
  });

  it('on-demand alone matches only routes riders must book ahead (CIV-1006)', () => {
    const filter = buildModeFilterClause(new Set([ON_DEMAND_MODE]));
    const compiled = compileFilter(filter);
    const ctx = { zoom: 10 };
    expect(compiled.filter(ctx, feat({ day: 'Weekday', directionId: 0, routeType: 1501, bookingRequired: true }) as any)).toBe(true);
    expect(compiled.filter(ctx, feat({ day: 'Weekday', directionId: 0, routeType: 3 }) as any)).toBe(false);
    expect(compiled.filter(ctx, feat({ day: 'Weekday', directionId: 0, routeType: 1501 }) as any)).toBe(false);
  });
});
