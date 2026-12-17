import { describe, expect, it } from 'vitest';
import { FALLBACK_GREY, PART_PERIOD_LINE_DARK, TEXT_ON_LIGHT } from '../../../../../shared/rules/colours';
import { FADED_STEP_SOLID_FROM, readableTextOn } from '../../../../../shared/colors';
import type { ShapeProperties } from '../../../../../shared/cardTypes';
import { evaluateMapFilter, routeFilterTileProps } from '../../../../../shared/routeHeadwayFilter';
import { normalizeRouteFilterFeatures } from '../../../../../shared/routeFilterNormalize';
import { buildTileHeadwayFilterClause } from '../../../../../shared/tileFilterExprs';
import { buildRouteTileFilter, partPeriodLineFilter, routeFeaturePassesMapFilter } from '../../../../../shared/routeTileFilter';
import { ALL_ROUTES_ZOOM, PART_PERIOD_LINE, partPeriodOpacityByZoom, withPartPeriodHits } from '../routeStyle';
import { MAP_ZOOM_HEADWAY_STEPS, NO_HEADWAY_LIMIT } from '../../../../../shared/rules/limits';
import cta35 from '../../../../../shared/__tests__/fixtures/cta-35-weekday.json';

/**
 * CIV-4269 (Ryan, 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"): the faded layer draws only the
 * marked lines the main route layers draw nothing for, through the map's own route filter.
 */
const tileLines = () => {
  const fc = structuredClone(cta35) as unknown as GeoJSON.FeatureCollection;
  const lines = fc.features.filter(f => f.geometry?.type === 'LineString');
  normalizeRouteFilterFeatures(lines as never);
  return lines.map(f => f.properties as unknown as ShapeProperties);
};

describe('the faded part-period layer (CIV-4269)', () => {
  it('draws CTA 35 weekday Late\'s marked line with Frequency on All, and nothing under a grade', () => {
    const lines = tileLines();
    const marked = lines.filter(l => l.partPeriodLineByPeriod?.late);
    expect(marked.length).toBeGreaterThan(0);
    const all = buildTileHeadwayFilterClause('late', Infinity);
    for (const line of marked) {
      const tile = routeFilterTileProps({ ...line });
      expect(evaluateMapFilter(partPeriodLineFilter('late', all, Infinity), tile)).toBe(true);
      expect(evaluateMapFilter(partPeriodLineFilter('late', buildTileHeadwayFilterClause('late', 60), 60), tile)).toBe(false);
    }
  });

  it('passes the full route filter the map builds (agency, day, hide settings) with Frequency on All, not the main layers', () => {
    const marked = tileLines().filter(l => l.partPeriodLineByPeriod?.late);
    const filter = (maxHeadway: number) => buildRouteTileFilter({ agencies: new Set(['cta']), day: 'Weekday', period: 'late', maxHeadway, hideSpan: false, hideLimitedService: false, modes: new Set<number>() });
    for (const line of marked) {
      const tile = { ...routeFilterTileProps({ ...line }), agencySlug: 'cta', day: 'Weekday' };
      expect(evaluateMapFilter(filter(Infinity), tile)).toBe(false);
      expect(evaluateMapFilter(partPeriodLineFilter('late', filter(Infinity), Infinity), tile)).toBe(true);
      expect(evaluateMapFilter(partPeriodLineFilter('late', filter(30), 30), tile)).toBe(false);
    }
  });

  it('counts them where the map draws them, and only when asked to (CIV-6342)', () => {
    const marked = tileLines().filter(l => l.partPeriodLineByPeriod?.late);
    const counted = (line: ShapeProperties, change: object = {}) => routeFeaturePassesMapFilter({ ...line, day: 'Weekday' },
      { agencies: new Set(['cta']), day: 'Weekday', period: 'late', maxHeadway: Infinity, modes: new Set<number>(), partPeriodLines: true, ...change }, 'cta');
    for (const line of marked) {
      expect(counted(line)).toBe(true);
      expect(counted(line, { partPeriodLines: false })).toBe(false);
      expect(counted(line, { maxHeadway: 30 })).toBe(false);
      expect(counted(line, { day: 'Sunday' })).toBe(false);
      expect(counted(line, { agencies: new Set(['metra']) })).toBe(false);
      expect(counted(line, { modes: new Set([1]) })).toBe(false);
    }
  });

  it('draws no line the main layers already draw, and none in Overnight or All day', () => {
    const all = buildTileHeadwayFilterClause('evening', Infinity);
    for (const line of tileLines()) {
      const tile = routeFilterTileProps({ ...line });
      expect(evaluateMapFilter(partPeriodLineFilter('evening', all, Infinity), tile)).toBe(false);
      expect(evaluateMapFilter(partPeriodLineFilter('overnight', null, Infinity), tile)).toBe(false);
      expect(evaluateMapFilter(partPeriodLineFilter('all', null, Infinity), tile)).toBe(false);
    }
  });

  it('can be clicked where it is drawn: from that zoom, and not behind a picked route (CIV-4910)', () => {
    const all = buildTileHeadwayFilterClause('late', Infinity);
    const hit = withPartPeriodHits(['==', ['get', 'agencySlug'], 'none'], 'late', all, Infinity, false) as unknown[];
    expect(hit[0]).toBe('any');
    expect(JSON.stringify(hit[2])).toContain(JSON.stringify(['step', ['zoom'], false, ALL_ROUTES_ZOOM, true]));
    expect(JSON.stringify(hit[2])).toContain('ppl_late');
    expect(withPartPeriodHits('gated', 'late', all, Infinity, true)).toBe('gated');
  });

  it('shows from the zoom where the map draws every route', () => {
    const allRoutesZoom = MAP_ZOOM_HEADWAY_STEPS.find(([, max]) => max >= NO_HEADWAY_LIMIT)![0];
    for (const light of [true, false]) {
      const byZoom = partPeriodOpacityByZoom(light);
      expect(byZoom[3]).toBe(allRoutesZoom);
      expect(byZoom[2]).toBe(0);
      expect(byZoom[4]).toBe(PART_PERIOD_LINE[light ? 'light' : 'dark'].opacity);
    }
  });

  // CIV-4910 (Ryan, 2026-12-17, picked 1): a plain line on the dark map, light and near solid so it stands out from the dimmed streets.
  it('is a plain line in both themes, near solid and lighter than Infrequent on the dark map', () => {
    expect(PART_PERIOD_LINE.light).toEqual({ colour: FALLBACK_GREY, opacity: 0.5 });
    expect(PART_PERIOD_LINE.dark.colour).toBe(PART_PERIOD_LINE_DARK);
    expect(PART_PERIOD_LINE.dark.opacity).toBeGreaterThanOrEqual(FADED_STEP_SOLID_FROM);
    expect(readableTextOn(PART_PERIOD_LINE_DARK)).toBe(TEXT_ON_LIGHT);
  });
});
