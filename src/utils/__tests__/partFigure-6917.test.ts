import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeFrequencySegmentOverlay, sharedStretchStopPass } from '../../../shared/frequencySegments';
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

  it('a part that starts late or has no figure keeps its stops\' own values', () => {
    for (const reading of [{ t: 'tail', v: 8, from: 400, every: 8 }, { t: 'limited' }]) {
      const fc = load();
      for (const f of lines(fc)) for (const piece of propsOf(f).pieceReadings?.pieces ?? []) piece.periods.amPeak = reading as typeof piece.periods.amPeak;
      expect(overlay(fc, 15).partialMatches.map(m => m.headsign)).toEqual([LADNER]);
    }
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
