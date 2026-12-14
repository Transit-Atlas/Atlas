// CIV-5418 (Ryan picked 1): a route card's Shared stretch line never reads worse than its best route alone, by the map's rule
// (heldToBestPart, CIV-1092). RTD 15 westbound, weekday Late (release-mxlfarou), read "every 89 min" beside its one branch's every
// 15; it now reads 15. A line worded with its own edge (eastbound: "every 15 min until 12:43 AM, then every 30 min") keeps it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { directionHeadlineWork } from '../../../shared/routeCardDirectionReadings';
import { periodEdgeText } from '../../../shared/periodEdgeWords';
import type { ShapeProperties } from '../../hooks/useIntervalStats';

const fc = JSON.parse(readFileSync(join(__dirname, 'fixtures/civ-5418/rtd-15-weekday.json'), 'utf8')) as GeoJSON.FeatureCollection;
const directions = fc.features.map(f => f.properties as unknown as ShapeProperties);
const headlineOf = (dirId: number) => {
  const group = buildDirectionGroups({ routeShortName: '15', routeLongName: directions[0].routeLongName ?? null, directions } as never, 'late').find(g => g.dirId === dirId)!;
  return directionHeadlineWork(group as never, 'late', { agencyFeatures: fc.features, maxHeadway: Infinity, stretchMode: true, nightView: false } as never).headline;
};

describe('the Shared stretch line is held to its best route (CIV-5418)', () => {
  // Ryan's word-for-word OK (2026-12-14): "if service ends early in a period, it reads 'every N until [time]'": the stretch's last
  // departure, 12:31 AM, in the shared edge words.
  it('RTD 15 westbound Late reads its branch\'s 15 until its last bus, 12:31 AM, not 89', () => {
    expect(headlineOf(1)).toEqual({ headway: 15, edge: { until: 24 * 60 + 31, every: 15 } });
    expect(periodEdgeText(headlineOf(1)!.edge!)).toBe(periodEdgeText({ until: 24 * 60 + 31, every: 15 }));
  });

  it('a line with its own edge words keeps them (RTD 15 eastbound Late)', () => {
    expect(headlineOf(0)).toMatchObject({ headway: 30, edge: { every: 15, then: 30 } });
  });
});
