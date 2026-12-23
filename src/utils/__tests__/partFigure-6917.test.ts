import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeFrequencySegmentOverlay, failingRouteSharedRanges, sharedStretchStopPass } from '../../../shared/frequencySegments';
import { partFigures } from '../../../shared/partFigure';
import { headwayToTierColor } from '../../../shared/colors';
import type { AgencyLayers, ShapeProperties } from '../../../shared/cardTypes';

/**
 * CIV-6917: TransLink 640, weekday AM peak (December 22 build, trimmed). Westbound's shared stretch runs every 8 with one
 * 18-minute gap, so 34 of its stops show a range and publish its longest wait.
 */
const load = () => JSON.parse(readFileSync(resolve(__dirname, 'fixtures/translink-640-weekday-am-civ6917.json'), 'utf8')) as GeoJSON.FeatureCollection;
const propsOf = (f: GeoJSON.Feature) => f.properties as unknown as ShapeProperties;
const lines = (fc: GeoJSON.FeatureCollection) => fc.features.filter(f => f.geometry.type === 'LineString');
const overlay = (fc: GeoJSON.FeatureCollection, max: number) => computeFrequencySegmentOverlay({ translink: fc } as unknown as AgencyLayers, 'amPeak', max);
const row = (fc: GeoJSON.FeatureCollection, headsign: string) => propsOf(lines(fc).find(f => propsOf(f).headsign === headsign)!);
const LADNER = 'Ladner Exchange via Vantage Way';

describe('CIV-6917: the filtered map reads each part of a line at its own figure', () => {
  it('at 15 or better the 640 is drawn whole, not cut to its last stops', () => {
    expect(row(load(), LADNER).stopPeriodHeadways!['12808'].amPeak).toBe(18);
    expect(overlay(load(), 15).partialMatches).toEqual([]);
  });

  it('at 20 or better its shared stretch stays in the colour of every 10', () => {
    const colours = overlay(load(), 20).segments.filter(s => s.properties.directionId === 1).map(s => s.properties.color);
    expect(new Set(colours)).toEqual(new Set([headwayToTierColor(8)]));
  });

  it('a stop with no range that is slower than the filter still breaks the line', () => {
    const fc = load();
    delete row(fc, LADNER).stopPeriodRangeLows;
    expect(overlay(fc, 15).partialMatches.map(m => m.headsign)).toEqual([LADNER]);
  });

  it('a range stop is never drawn better than its own usual wait, the range\'s low end', () => {
    const fc = load(), p = row(fc, LADNER);
    expect(overlay(fc, 15).partialMatches).toEqual([]);
    for (const periods of Object.values(p.stopPeriodRangeLows!)) if (periods.amPeak != null) periods.amPeak = 17;
    expect(overlay(fc, 15).partialMatches.map(m => m.headsign)).toEqual([LADNER]);
  });

  it('a range stop with one wait far longer than its usual one keeps its own value: NJ Transit 31, weekday PM peak', () => {
    const drawnAt = (longest: number) => {
      const fc = load(), ladner = row(fc, LADNER);
      for (const stop of Object.keys(ladner.stopPeriodRangeLows!)) for (const f of lines(fc)) {
        const p = propsOf(f);
        if (p.directionId === ladner.directionId && p.stopPeriodHeadways?.[stop]?.amPeak != null) p.stopPeriodHeadways[stop].amPeak = longest;
      }
      return overlay(fc, 15).partialMatches.map(m => m.headsign);
    };
    expect(drawnAt(22)).toEqual([]);
    expect(drawnAt(62)).toEqual([LADNER]);
  });

  const setReading = (fc: GeoJSON.FeatureCollection, reading: object) => {
    for (const f of lines(fc)) for (const piece of propsOf(f).pieceReadings?.pieces ?? []) piece.periods.amPeak = reading as typeof piece.periods.amPeak;
  };
  it('a range stop whose longest wait meets the filter stays drawn where its part\'s figure is slower', () => {
    const fc = load();
    setReading(fc, { t: 'reading', v: 61 });
    expect(overlay(fc, 20).partialMatches).toEqual([]);
  });

  it('a part whose own figure is slower than the filter is never drawn in a colour the filter leaves out', () => {
    const fc = load();
    delete row(fc, LADNER).stopPeriodRangeLows;
    setReading(fc, { t: 'reading', v: 61 });
    const today = overlay(fc, 15).segments.map(s => s.properties.color);
    expect(today.length).toBeGreaterThan(0);
    expect(today).not.toContain(headwayToTierColor(61));
  });

  const passing = (fc: GeoJSON.FeatureCollection) => sharedStretchStopPass(lines(fc), fc.features, 'amPeak', 15, { includePassing: true, partFigures: true })
    .find(r => propsOf(r.feature).headsign === LADNER)?.ranges ?? [];

  it('a part with no figure keeps its stops\' own values', () => {
    const fc = load();
    setReading(fc, { t: 'limited' });
    expect(overlay(fc, 15).partialMatches.map(m => m.headsign)).toEqual([LADNER]);
  });

  it('a part that starts late keeps them only where that wait fails the route at this filter', () => {
    const fc = load();
    setReading(fc, { t: 'tail', v: 8, from: 400, every: 8 });
    const drawn = passing(fc);
    expect(drawn.length).toBeGreaterThan(0);
    for (const f of lines(fc)) propsOf(f).routeEdgeWaitFailByPeriod = { amPeak: 15 };
    expect(passing(fc)).not.toEqual(drawn);
  });

  it('a line drawn whole because none of its stops meets the filter is never cut by its range stops', () => {
    const fc = load(), p = row(fc, LADNER);
    for (const [stop, periods] of Object.entries(p.stopPeriodHeadways!)) if (periods.amPeak != null) p.stopPeriodHeadways![stop].amPeak = 21;
    for (const stop of Object.keys(p.stopPeriodRangeLows!).slice(3)) delete p.stopPeriodRangeLows![stop];
    expect(overlay(fc, 15).partialMatches).toEqual([]);
  });

  it('a row that qualifies whole draws its own line where a row of the same name is partial, as the map dims both', () => {
    const fc = load(), f = lines(fc).find(l => propsOf(l).headsign === LADNER)!;
    const twin = structuredClone(f);
    delete propsOf(twin).stopPeriodRangeLows;
    propsOf(twin).stopOrder = propsOf(twin).stopOrder!.map(id => `t${id}`);
    propsOf(twin).stopPeriodHeadways = Object.fromEntries(Object.entries(propsOf(twin).stopPeriodHeadways!).map(([id, v]) => [`t${id}`, v]));
    propsOf(twin).dropOffOnlyStops = propsOf(twin).dropOffOnlyStops?.map(id => `t${id}`);
    fc.features.push(twin);
    const o = overlay(fc, 15);
    expect(o.partialMatches.map(m => m.headsign)).toEqual([LADNER]);
    const start = (f.geometry as GeoJSON.LineString).coordinates[0];
    expect(o.segments.some(s => s.properties.headsign === LADNER && Math.hypot(s.geometry.coordinates[0][0] - start[0], s.geometry.coordinates[0][1] - start[1]) < 0.002)).toBe(true);
  });

  it('range stops alone never draw the main stretch whole (CIV-6137\'s rule), only themselves: NJ Transit 166, Saturday AM peak', () => {
    const fc = load(), ladner = row(fc, LADNER);
    for (const f of lines(fc)) {
      const p = propsOf(f);
      p.routeEdgeWaitFailByPeriod = { amPeak: 15 };
      p.trunkStopMask = `1*${p.stopOrder!.length}`;
    }
    // Past its tenth stop every wait is too long and none is a range.
    for (const stop of ladner.stopOrder!.slice(10)) for (const f of lines(fc)) {
      const p = propsOf(f);
      if (p.stopPeriodHeadways?.[stop]) p.stopPeriodHeadways[stop].amPeak = 20;
      delete p.stopPeriodRangeLows?.[stop];
    }
    const drawn = failingRouteSharedRanges(lines(fc), fc.features, 'amPeak', 15).find(r => propsOf(r.feature).headsign === LADNER)?.ranges ?? [];
    expect(drawn.length).toBeGreaterThan(0);
    expect(Math.max(...drawn.map(([, to]) => to))).toBeLessThan(10);
  });

  it('the route card still reads the stops\' own values', () => {
    const fc = load();
    const own = sharedStretchStopPass(lines(fc), fc.features, 'amPeak', 20, { includePassing: true }).find(r => propsOf(r.feature).headsign === LADNER)!;
    expect(Math.max(...own.ownValues.values())).toBeGreaterThanOrEqual(18);
  });
});

it('partFigures: a trunk stop reads the trunk, a branch stop its branch, a stop on neither nothing', () => {
  const p = {
    stopOrder: ['a', 'b', 'c', 'd'], trunkStopMask: '1*2,*2',
    pieceReadings: { pieces: [
      { kind: 'trunk', index: 0, stopCount: 2, refStop: 'a', periods: { midday: { t: 'reading', v: 10 } } },
      { kind: 'branch', index: 0, stopCount: 1, refStop: 'c', stops: ['c'], periods: { midday: { t: 'reading', v: 20 } } },
    ] },
  } as unknown as ShapeProperties;
  expect(['a', 'b', 'c', 'd'].map(partFigures(p, 'midday').figureAt)).toEqual([10, 10, 20, null]);
  expect(partFigures(p, 'evening').figureAt('a')).toBeNull();
});
