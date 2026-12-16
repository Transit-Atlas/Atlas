import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeFrequencySegmentOverlay, failingRouteSharedRanges, sharedStretchStopPass } from '../../../shared/frequencySegments';
import { sharedStretchHeadway } from '../../../shared/routeCardTrunk';
import { decodeStopRuns } from '../../../shared/stopRuns';
import { headwayToTierColor } from '../../../shared/colors';
import type { AgencyLayers, ShapeProperties } from '../../../shared/cardTypes';

/**
 * CIV-6137: Metro Transit 54, weekday evening (release-mxq0kaiv, trimmed). Both branches together run every 15 between Mall
 * of America and downtown Saint Paul until about 10:30 PM, then every 30. At the 15 filter the line stopped at St Clair Ave,
 * because the long wait crosses 11 PM at some stops and not at others. Ryan, 2026-12-16: "the line runs every 15 to
 * downtown saint paul in the evenin so why would we hide it".
 */
const load = () => JSON.parse(readFileSync(resolve(__dirname, 'fixtures/metro-transit-54-weekday-civ6137.json'), 'utf8')) as GeoJSON.FeatureCollection;
const propsOf = (f: GeoJSON.Feature) => f.properties as unknown as ShapeProperties & { trunkStopMask?: string };
const mainStops = (f: GeoJSON.Feature) => decodeStopRuns(propsOf(f).trunkStopMask).flatMap((v, i) => (v === 1 ? [i] : []));
const lines = (fc: GeoJSON.FeatureCollection) => fc.features.filter(f => f.geometry.type === 'LineString');

describe('CIV-6137: a shared stretch is drawn whole at the filter its own figure meets', () => {
  it('the 54 reaches downtown Saint Paul at 15, with its branches still hidden', () => {
    const fc = load();
    const before = sharedStretchStopPass(lines(fc), fc.features, 'evening', 15);
    const after = failingRouteSharedRanges(lines(fc), fc.features, 'evening', 15);
    expect(after).toHaveLength(3);
    let grew = 0;
    for (const r of after) {
      const main = mainStops(r.feature);
      expect(r.ranges).toEqual([[main[0], main.at(-1)]]);
      const was = before.find(b => b.feature === r.feature)!;
      if (JSON.stringify(was.ranges) !== JSON.stringify(r.ranges)) grew++;
    }
    expect(grew).toBeGreaterThan(0);
    const overlay = computeFrequencySegmentOverlay({ mt: fc } as unknown as AgencyLayers, 'evening', 15);
    expect(new Set(overlay.segments.map(s => s.properties.color))).toEqual(new Set([headwayToTierColor(15)]));
  });

  it("the route card's shared stretch figure doesn't move", () => {
    const fc = load();
    for (const dir of [0, 1]) {
      const branches = lines(fc).map(propsOf).filter(p => p.directionId === dir);
      const figure = sharedStretchHeadway(fc.features, branches, 'evening', 15);
      if (dir === 0) expect(figure?.headway).toBe(15);
      else expect(figure).toBeNull(); // one pattern in the fixture's direction 1 has no shared stretch row
    }
  });

  it('nothing is added where the stretch misses the filter itself, or where no part of it was drawn', () => {
    const fc = load();
    for (const f of lines(fc)) propsOf(f).routeFilterHeadwayByPeriod = { evening: 16 };
    for (const f of lines(fc)) propsOf(f).routeTrunkHeadwayByPeriod = { evening: 16 };
    expect(failingRouteSharedRanges(lines(fc), fc.features, 'evening', 15).map(r => r.ranges))
      .toEqual(sharedStretchStopPass(lines(fc), fc.features, 'evening', 15).map(r => r.ranges));
    expect(failingRouteSharedRanges(lines(load()), fc.features, 'evening', 10)).toEqual([]);
  });

  it('a stretch that fails only on its figure, with no long first or last wait, keeps its stop-by-stop drawing', () => {
    const fc = load();
    for (const f of lines(fc)) delete propsOf(f).routeEdgeWaitFailByPeriod;
    for (const f of lines(fc)) propsOf(f).routeFilterHeadwayByPeriod = { evening: 20 };
    expect(failingRouteSharedRanges(lines(fc), fc.features, 'evening', 15).map(r => r.ranges))
      .toEqual(sharedStretchStopPass(lines(fc), fc.features, 'evening', 15).map(r => r.ranges));
  });

  it("a looser filter's broken wait hides the route at 15 too, so the stretch is drawn whole there as well (CIV-3685)", () => {
    const fc = load();
    for (const f of lines(fc)) propsOf(f).routeEdgeWaitFailByPeriod = { evening: 4 }; // only the every-20 wait is marked
    for (const r of failingRouteSharedRanges(lines(fc), fc.features, 'evening', 15)) {
      const main = mainStops(r.feature);
      expect(r.ranges).toEqual([[main[0], main.at(-1)]]);
    }
  });
});
