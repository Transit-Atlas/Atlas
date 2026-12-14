import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { HEADWAY_TIERS, PERIOD_KEYS } from '../config';
import { cardRowLines, cardRowReadings } from '../routeListRange';
import { featurePassesHeadwayFilter, routeFilterColourHeadway, routeFilterHeadway, routeFilterTileProps } from '../routeHeadwayFilter';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { pickTileRouteProperties, flattenPeriodHeadwayProps } from '../pmtilesProps';
import { stampSteadyRowHeadways, startStopCardRows, steadyRowFigure } from '../steadyCardRows';
import translink410 from './fixtures/translink-410-weekday.json';
import cta35 from './fixtures/cta-35-weekday.json';

const row = (p: Partial<ShapeProperties>) => p as ShapeProperties;

describe('steadyRowFigure (CIV-3748: one source for a steady row and its line)', () => {
  it('is the slower of the row\'s own figure and the route\'s', () => {
    expect(steadyRowFigure(row({ rowSteadyByPeriod: { amPeak: true }, headwayByPeriod: { amPeak: 31 }, routeFilterHeadwayByPeriod: { amPeak: 12 } }), 'amPeak')).toBe(31);
    expect(steadyRowFigure(row({ rowSteadyByPeriod: { amPeak: true }, headwayByPeriod: { amPeak: 8 }, routeFilterHeadwayByPeriod: { amPeak: 12 } }), 'amPeak')).toBe(12);
  });
  it('gives none without the steady flag, without a figure of its own, or off the public scale', () => {
    expect(steadyRowFigure(row({ rowSteadyByPeriod: { amPeak: false }, headwayByPeriod: { amPeak: 10 } }), 'amPeak')).toBeNull();
    expect(steadyRowFigure(row({ headwayByPeriod: { amPeak: 10 } }), 'amPeak')).toBeNull();
    expect(steadyRowFigure(row({ rowSteadyByPeriod: { amPeak: true } }), 'amPeak')).toBeNull();
    expect(steadyRowFigure(row({ rowSteadyByPeriod: { amPeak: true }, headwayByPeriod: { amPeak: 90 } }), 'amPeak')).toBeNull();
  });
});

// TransLink 410 weekday (release-mx9g1u6i, properties as published, lines cut to their two ends): "to Brighouse Station"
// read "Irregular" at midday though its own buses come every 15 (Ryan's example on the review page, picked 2026-12-05).
const load = () => {
  const fc = structuredClone(translink410) as unknown as GeoJSON.FeatureCollection;
  normalizeRouteFilterFeatures(fc.features as never);
  return fc.features.map(f => f.properties as unknown as ShapeProperties);
};
const brighouse = (rows: ShapeProperties[]) => rows.find(r => r.headsign === 'Brighouse Station')!;

describe('CIV-3748: a steady "Irregular" card row shows a number and its line is coloured at it', () => {
  it('TransLink 410 to Brighouse Station, weekday midday: the card shows 15 and the map colours the line at 15', () => {
    const rows = load();
    const line = brighouse(rows);
    expect(line.steadyRowHeadwayByPeriod?.midday).toBe(15);
    const card = cardRowLines(rows, 'midday').find(r => r.feature === line)!;
    expect(card.irregular).toBe(false);
    expect(routeFilterHeadway(line, 'midday')).toBe(15);
    expect(routeFilterColourHeadway(line, 'midday')).toBe(15);
  });

  it('every stamped line is a card row of its own showing the same number the map reads, in every period', () => {
    const rows = load();
    for (const period of PERIOD_KEYS) {
      const cardRows = new Map(cardRowLines(rows, period).map(r => [r.feature, r]));
      for (const line of rows) {
        const figure = line.steadyRowHeadwayByPeriod?.[period];
        if (figure == null) continue;
        const card = cardRows.get(line);
        expect(card, `${line.headsign} ${period}`).toBeDefined();
        expect(card!.irregular).toBe(false);
        expect(routeFilterHeadway(line, period)).toBe(figure);
      }
    }
  });

  it('stamping twice gives the same result (the app and the tile build both run it)', () => {
    const fc = structuredClone(translink410) as unknown as GeoJSON.FeatureCollection;
    normalizeRouteFilterFeatures(fc.features as never);
    const once = fc.features.map(f => JSON.stringify(f.properties?.steadyRowHeadwayByPeriod ?? null));
    normalizeRouteFilterFeatures(fc.features as never);
    expect(fc.features.map(f => JSON.stringify(f.properties?.steadyRowHeadwayByPeriod ?? null))).toEqual(once);
  });

  it('the figure reaches the tiles as srv_ keys', () => {
    const props = { ...brighouse(load()) } as unknown as Record<string, unknown>;
    flattenPeriodHeadwayProps(props);
    expect(pickTileRouteProperties(props).srv_midday).toBe(15);
  });

  it('a line with no steady flag is never stamped', () => {
    const fc = structuredClone(translink410) as unknown as GeoJSON.FeatureCollection;
    for (const f of fc.features) delete f.properties!.rowSteadyByPeriod;
    stampSteadyRowHeadways(fc.features as never);
    expect(fc.features.every(f => f.properties!.steadyRowHeadwayByPeriod === undefined)).toBe(true);
  });
});

// CTA 35 weekday (release-mxg3fst5, properties as published, lines cut to their two ends): Late reads "every 21 min until
// 12:10 AM" on the card, but the map has no colour value for that line in Late, so it drew nothing for it.
const loadCta = () => {
  const fc = structuredClone(cta35) as unknown as GeoJSON.FeatureCollection;
  const lines = fc.features.filter(f => f.geometry?.type === 'LineString');
  normalizeRouteFilterFeatures(lines as never);
  return lines.map(f => f.properties as unknown as ShapeProperties);
};
const LIMITS = [Infinity, ...HEADWAY_TIERS.map(t => t.max)];
/** Every reading the map's filter and colours take from a line (fresh copies, so no cached tile view is read). */
const readings = (line: ShapeProperties) => [...PERIOD_KEYS, 'all' as const].flatMap(period => [false, true].map(trunk => [
  routeFilterHeadway({ ...line }, period, trunk),
  routeFilterColourHeadway({ ...line }, period, trunk),
  LIMITS.map(limit => featurePassesHeadwayFilter({ ...line }, period, limit, trunk)),
]));

describe('CIV-4269: a card row with start/stop words the map has no colour for is marked to draw faded', () => {
  it('CTA 35 weekday Late: the row reads "every 21 min until 12:10 AM", has no map colour, and is marked for Late', () => {
    const rows = loadCta();
    const reading = cardRowReadings(rows, 'late').find(r => r.value.edgeText === 'every 21 min until 12:10 AM');
    expect(reading).toBeDefined();
    expect(reading!.value.shownHeadway).toBe(21);
    expect(reading!.feature.partPeriodLineByPeriod?.late).toBe(true);
    expect(routeFilterColourHeadway({ ...reading!.feature }, 'late')).toBeNull();
    // The tiles carry it as ppl_late. The frequency filter (and so the route lists) is unchanged: it still leaves the line
    // out; only the faded layer draws it (partPeriodLines.test.ts).
    expect(routeFilterTileProps({ ...reading!.feature }).ppl_late).toBe(true);
    expect(featurePassesHeadwayFilter({ ...reading!.feature }, 'late', Infinity)).toBe(false);
  });

  it('a line the map already colours gets no mark (CTA 35 weekday evening keeps its colour)', () => {
    const rows = loadCta();
    for (const line of rows) {
      for (const period of PERIOD_KEYS) {
        if (line.partPeriodLineByPeriod?.[period]) expect(routeFilterColourHeadway({ ...line }, period)).toBeNull();
      }
      expect(line.partPeriodLineByPeriod?.evening).toBeUndefined();
    }
  });

  it('never marks Overnight, nor a number off the public scale; never stamps a steady-row value', () => {
    const rows = loadCta();
    expect(startStopCardRows(rows, 'overnight').size).toBe(0);
    for (const [, figure] of startStopCardRows(rows, 'late')) expect(figure).toBeLessThanOrEqual(60);
    for (const line of rows) expect(line.partPeriodLineByPeriod?.overnight).toBeUndefined();
    for (const line of rows) expect(line.steadyRowHeadwayByPeriod?.late).toBeUndefined();
  });

  it('changes no filter value, colour value or filter result for any line, in any period, at any grade', () => {
    const rows = loadCta();
    const marked = rows.filter(r => r.partPeriodLineByPeriod);
    expect(marked.length).toBeGreaterThan(0);
    for (const line of rows) {
      const without = { ...line };
      delete without.partPeriodLineByPeriod;
      expect(readings(line)).toEqual(readings(without));
    }
  });

  it('marking twice gives the same result (the app and the tile build both run it)', () => {
    const fc = structuredClone(cta35) as unknown as GeoJSON.FeatureCollection;
    const lines = fc.features.filter(f => f.geometry?.type === 'LineString');
    normalizeRouteFilterFeatures(lines as never);
    const once = lines.map(f => JSON.stringify(f.properties?.partPeriodLineByPeriod ?? null));
    normalizeRouteFilterFeatures(lines as never);
    expect(lines.map(f => JSON.stringify(f.properties?.partPeriodLineByPeriod ?? null))).toEqual(once);
  });
});
