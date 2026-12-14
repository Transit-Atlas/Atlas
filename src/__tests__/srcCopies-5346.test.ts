// CIV-5346: the src/ copies folded into one helper each. Every expected value below is a literal worked out from the code
// as it was before the fold, so the one helper must give what each copy gave.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Agency } from '../App';
import { pruneAgencyLayers } from '../hooks/agencyLayerPrune';
import { getAgencyBbox, viewportAgencySlugs } from '../hooks/useAgencyData';
import { bboxInViewport, viewportCenter } from '../utils/agencySearch';
import { featureBbox, inViewport } from '../hooks/useIntervalStats';
import { featureInViewport, lonLatBboxInViewport } from '../utils/searchResults';
import { getMapContextAgencies } from '../utils/mapContext';
import { snapshotMonth } from '../utils/historyChart';
import { cellSortValue } from '../components/ui/DataTable';
import { SHORT_MONTHS } from '../../shared/dateText';
import { FALLBACK_GREY } from '../../shared/rules/colours';
import { MCP_DOCS } from '../../shared/mcpDocsCopy';
import { isFadedStop, stripLegendFlags, type RouteStripStop } from '../apps/live/components/routeStripModel';
import { cssVarColour } from '../components/Interval/map/routeStyle';
import { MAP_MOVE_MS } from '../components/Interval/map/routeFraming';
import { ACTION_PILL, KIND_OPTIONS } from '../pages/mcp/mcpShared';

const source = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8');

const agency = (slug: string, center: [number, number], bbox?: [number, number, number, number]) => ({ slug, name: slug, center, url: '', ...(bbox && { bbox }) }) as unknown as Agency;
const layer = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection;

describe('box against the viewport (agencyLayerPrune, useAgencyData, agencySearch)', () => {
  // CIV-5348: agencyLayerPrune and getAgencyBbox share one helper, so both pad a centre-only agency by AGENCY_BBOX_PAD 0.4 / 0.5.
  const a = agency('A', [40, -100]);
  const b = agency('B', [45, -100], [39, -101, 46, -99]);
  const layers = { A: layer, B: layer };
  const prune = (bounds: { s: number; w: number; n: number; e: number }) => pruneAgencyLayers(layers, [a, b], bounds, new Set(), 1)?.dropped;

  it('prune uses the shared 0.4 latitude pad', () => {
    expect(prune({ s: 40.39, n: 41, w: -100.2, e: -99.8 })).toEqual(['B']);
    expect(prune({ s: 40.41, n: 41, w: -100.2, e: -99.8 })).toEqual(['A']);
  });
  it('prune uses the shared 0.5 longitude pad', () => {
    expect(prune({ s: 39.9, n: 40.1, w: -99.51, e: -99 })).toEqual(['B']);
    expect(prune({ s: 39.9, n: 40.1, w: -99.49, e: -99 })).toEqual(['A']);
  });
  it('the agency index keeps the shared 0.4 / 0.5 pad', () => {
    const slugs = (s: number, w: number) => viewportAgencySlugs([a], { s, n: s + 1, w, e: w + 1 }, undefined);
    expect(slugs(40.38, -100.5)).toEqual(['A']);
    expect(slugs(40.41, -100.5)).toEqual([]);
    expect(slugs(40, -99.51)).toEqual(['A']);
    expect(slugs(40, -99.49)).toEqual([]);
    expect(getAgencyBbox(a)).toEqual([39.6, -100.5, 40.4, -99.5]);
  });
  it('a drawn bbox touching the viewport edge counts as in view', () => {
    const near = agency('N', [40.5, -100], [40, -100.5, 41, -99.5]);
    expect(bboxInViewport(near, { s: 41, n: 42, w: -100, e: -99 })).toBe(true);
    expect(bboxInViewport(near, { s: 41.01, n: 42, w: -100, e: -99 })).toBe(false);
    expect(bboxInViewport(near, { s: 40, n: 41, w: -99.5, e: -99 })).toBe(true);
    expect(bboxInViewport(near, { s: 40, n: 41, w: -99.49, e: -99 })).toBe(false);
    expect(bboxInViewport(near, null)).toBe(false);
    expect(bboxInViewport({}, { s: 40, n: 41, w: -100, e: -99 })).toBe(false);
  });
  it('a centre without a bbox is padded by the chip pad', () => {
    const centre = { center: [40, -100] as [number, number] };
    expect(bboxInViewport(centre, { s: 40.49, n: 41, w: -100.2, e: -99.8 })).toBe(true);
    expect(bboxInViewport(centre, { s: 40.51, n: 41, w: -100.2, e: -99.8 })).toBe(false);
    expect(bboxInViewport(centre, { s: 39.9, n: 40.1, w: -99.51, e: -99 })).toBe(true);
    expect(bboxInViewport(centre, { s: 39.9, n: 40.1, w: -99.49, e: -99 })).toBe(false);
  });
});

describe('feature box and viewport test (searchResults, useIntervalStats, mapContext)', () => {
  const feature = (geometry: GeoJSON.Geometry | null) => ({ type: 'Feature', geometry, properties: {} }) as unknown as GeoJSON.Feature;
  it('boxes a point, a line, a multi-line and a geometry with no line', () => {
    expect(featureBbox(feature({ type: 'Point', coordinates: [-79.4, 43.6] }))).toEqual([-79.4, 43.6, -79.4, 43.6]);
    expect(featureBbox(feature({ type: 'LineString', coordinates: [[-79.4, 43.6], [-79.3, 43.7], [-79.5, 43.65]] }))).toEqual([-79.5, 43.6, -79.3, 43.7]);
    expect(featureBbox(feature({ type: 'MultiLineString', coordinates: [[[1, 2], [3, 4]], [[-1, 5], [0, 0]]] }))).toEqual([-1, 0, 3, 5]);
    expect(featureBbox(feature({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }))).toEqual([Infinity, Infinity, -Infinity, -Infinity]);
  });
  it('a box touching the viewport is in it; one beyond is not', () => {
    const line = feature({ type: 'LineString', coordinates: [[-79.4, 43.6], [-79.3, 43.7]] });
    expect(inViewport(line, { s: 43.7, n: 44, w: -79.3, e: -79 })).toBe(true);
    expect(inViewport(line, { s: 43.71, n: 44, w: -79.3, e: -79 })).toBe(false);
    expect(inViewport(line, { s: 43, n: 43.6, w: -80, e: -79.4 })).toBe(true);
    expect(inViewport(line, { s: 43, n: 43.59, w: -80, e: -79.4 })).toBe(false);
    expect(inViewport(line, { s: 43, n: 44, w: -79.29, e: -79 })).toBe(false);
    expect(inViewport(line, { s: 43, n: 44, w: -80, e: -79.41 })).toBe(false);
  });
  it('the map context counts a shape only when its box meets the viewport (a point, a line, an empty geometry)', () => {
    const agencies = [agency('x', [43, -79])];
    const row = (geometry: GeoJSON.Geometry, routeId: string) => ({ type: 'Feature', geometry, properties: { routeId, day: 'Weekday' } });
    const layersX = { x: { type: 'FeatureCollection', features: [
      row({ type: 'LineString', coordinates: [[-79.4, 43.6], [-79.3, 43.7]] }, 'touch'),
      row({ type: 'LineString', coordinates: [[-80, 43], [-79.9, 43.1]] }, 'away'),
      row({ type: 'LineString', coordinates: [] }, 'empty'),
      row({ type: 'MultiLineString', coordinates: [[[-79.4, 43.6], [-79.31, 43.61]], [[-79.2, 43.69], [-79.1, 43.8]]] }, 'multi'),
    ] } } as unknown as Record<string, GeoJSON.FeatureCollection>;
    const keys = (bounds: { s: number; w: number; n: number; e: number }) => getMapContextAgencies(agencies, layersX, bounds, 'Weekday').flatMap(r => r.routes.map(x => x.shortName)).sort();
    expect(keys({ s: 43.7, n: 44, w: -79.3, e: -79 })).toEqual(['multi', 'touch']);
    expect(keys({ s: 43.71, n: 44, w: -79.3, e: -79 })).toEqual(['multi']);
    expect(keys({ s: 43, n: 44, w: -79.15, e: -79 })).toEqual(['multi']);
    expect(keys({ s: 43, n: 43.5, w: -79.15, e: -79 })).toEqual([]);
  });
});

describe('month names (historyChart, DataTable)', () => {
  it('History reads a snapshot label by its month', () => {
    expect(snapshotMonth('Jan 2020')).toBe(0);
    expect(snapshotMonth('Nov 2019')).toBe(10);
    expect(snapshotMonth('DEC 2020')).toBe(11);
    expect(snapshotMonth('Sept 2020')).toBe(8);
    expect(snapshotMonth('2026')).toBeNull();
    expect(snapshotMonth('Foo 2020')).toBeNull();
  });
  it('a table sorts a date cell by its month', () => {
    expect(cellSortValue('Dec 4, 2025')).toBe(new Date(2025, 11, 4).getTime());
    expect(cellSortValue('Jan 31, 2024')).toBe(new Date(2024, 0, 31).getTime());
    expect(cellSortValue('Sept 3, 2023')).toBe(new Date(2023, 8, 3).getTime());
    expect(cellSortValue('Foo 3, 2024')).toBe('Foo 3, 2024');
  });
});

describe('the one helper each copy now uses', () => {
  it('viewportCenter is [lat, lon] of the middle', () => {
    expect(viewportCenter({ s: 43, n: 44, w: -80, e: -79 })).toEqual([43.5, -79.5]);
    expect(viewportCenter({ s: -2, n: 4, w: 10, e: 11 })).toEqual([1, 10.5]);
  });
  it('lonLatBboxInViewport counts touching as in view', () => {
    const view = { s: 43, n: 44, w: -80, e: -79 };
    expect(lonLatBboxInViewport([-79, 44, -78, 45], view)).toBe(true);
    expect(lonLatBboxInViewport([-78.9, 44, -78, 45], view)).toBe(false);
    expect(lonLatBboxInViewport([-81, 42, -80, 43], view)).toBe(true);
    expect(lonLatBboxInViewport([-81, 42, -80.1, 43], view)).toBe(false);
    expect(lonLatBboxInViewport([-81, 44.1, -79.5, 45], view)).toBe(false);
    expect(lonLatBboxInViewport([-81, 41, -79.5, 42.9], view)).toBe(false);
    expect(featureInViewport({ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.5, 43.5] }, properties: {} }, view)).toBe(true);
    expect(featureInViewport({ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.5, 44.5] }, properties: {} }, view)).toBe(false);
  });
  it('the month list is the shared one, lower-cased where a label is matched', () => {
    expect(SHORT_MONTHS).toHaveLength(12);
    expect(SHORT_MONTHS.map(m => m.toLowerCase()).indexOf('sep')).toBe(8);
    expect(source('src/utils/historyChart.ts')).not.toMatch(/'jan', 'feb'/);
    expect(source('src/components/ui/DataTable.tsx')).not.toMatch(/'jan', 'feb'/);
  });
  it('the MCP link pages share one action pill and one kind list', () => {
    expect(ACTION_PILL).toEqual({ tone: 'control', size: 'segment', 'aria-pressed': undefined, className: 'disabled:opacity-40 disabled:cursor-default' });
    expect(KIND_OPTIONS).toEqual([['internal', MCP_DOCS.testers.kinds.internal], ['tester', MCP_DOCS.testers.kinds.tester], ['agency', MCP_DOCS.testers.kinds.agency]]);
    expect(source('src/pages/McpGeneratePage.tsx')).not.toMatch(/const (ACTION_PILL|KIND_OPTIONS)\b/);
  });
  it('a stop measured fewer than minN times (and at least once) is faded', () => {
    const stop = (n: number, bunchingN?: number) => ({ n, bunchingN }) as unknown as RouteStripStop;
    expect(isFadedStop(stop(3), 'delay', 5)).toBe(true);
    expect(isFadedStop(stop(5), 'delay', 5)).toBe(false);
    expect(isFadedStop(stop(0), 'delay', 5)).toBe(false);
    expect(isFadedStop(stop(9, 2), 'bunching', 5)).toBe(true);
    expect(isFadedStop(stop(2, 9), 'bunching', 5)).toBe(false);
    expect(isFadedStop(stop(2), 'bunching', 5)).toBe(true);
    expect(stripLegendFlags([stop(9), stop(3)], ['delay'], 5).anyFaded).toBe(true);
    expect(stripLegendFlags([stop(9), stop(5)], ['delay'], 5).anyFaded).toBe(false);
    expect(stripLegendFlags([stop(9, 1)], ['delay'], 5).anyFaded).toBe(false);
    expect(stripLegendFlags([stop(9, 1)], ['delay', 'bunching'], 5).anyFaded).toBe(true);
  });
  it('the map-move duration is one named 900', () => {
    expect(MAP_MOVE_MS).toBe(900);
    expect(source('src/components/Interval/map/useSelectionFraming.ts')).not.toMatch(/duration: 900/);
    expect(source('src/components/Interval/map/routeFraming.ts')).not.toMatch(/\?\? 900/);
  });
});

describe('cssVarColour (PageMapLayer, LateStopsMap)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const page = (vars: Record<string, string>) => {
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => vars[name] ?? '' }));
  };
  it('reads the token from the page, trimmed', () => {
    page({ '--strip-delay-1': '  #123456 ' });
    expect(cssVarColour('--strip-delay-1')).toBe('#123456');
  });
  it('falls back to the shared grey when the token is not set or blank', () => {
    page({ '--blank': '   ' });
    expect(cssVarColour('--missing')).toBe(FALLBACK_GREY);
    expect(cssVarColour('--blank')).toBe(FALLBACK_GREY);
  });
});
