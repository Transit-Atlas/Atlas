/**
 * CIV-6794: on weekday afternoons Metra's UP-N has early trains from Chicago, but the first to Kenosha leaves Clybourn at 4:10 PM,
 * Winnetka at 4:35 and Glencoe at 4:39 (Metra's feed, January 13, 2027). The direction's words can't be used at a stop, so the
 * Kenosha row says its own, with that stop's own time, and never a bare "every 30 min" for 3-7 PM.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { attachStopEdges, type AgencyStopEdges } from '../../../shared/stopEdges';
import { buildStopRoutes, stopRouteDirectionGap, stopRouteLineHeadway, stopRowHeadway } from '../../../shared/stopRoutes';

const { layer, edges } = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/metra-upn-weekday-civ6794.json'), 'utf8')) as { layer: GeoJSON.FeatureCollection; edges: AgencyStopEdges };
const rowsAt = (stop: string, change: (p: Record<string, unknown>) => void = () => {}) => {
  const features = structuredClone(layer.features);
  for (const f of features) if (f.properties?.headsign === 'Kenosha') change(f.properties);
  return buildStopRoutes({
    siblingIdsByAgency: { metra: new Set([stop]) },
    routesByAgency: { metra: new Set(['UP-N']) },
    layers: { metra: { type: 'FeatureCollection', features: attachStopEdges(features, edges, [stop]) as GeoJSON.Feature[] } },
    day: 'Weekday',
    period: 'pmPeak',
  }).flatMap(r => r.branches);
};
const kenosha = (stop: string, change?: (p: Record<string, unknown>) => void) => rowsAt(stop, change).find(b => b.headsign === 'Kenosha')!;
const stopFigure = (stop: string, every: number) => (p: Record<string, unknown>) => { (p.stopOwnPeriodHeadways as Record<string, Record<string, number>>)[stop].pmPeak = every; };

describe('a stop row whose direction has other words says its own times (CIV-6794)', () => {
  it.each([['CLYBOURN', '4:10 PM'], ['WINNETKA', '4:35 PM'], ['GLENCOE', '4:39 PM']])('%s: every 30 min from %s', (stop, time) => {
    expect(kenosha(stop).periodText).toBe(`every 30 min from ${time}`);
  });

  it('a stop the data has no time of its own for keeps the bare number', () => {
    const features = layer.features as GeoJSON.Feature[];
    const row = buildStopRoutes({ siblingIdsByAgency: { metra: new Set(['CLYBOURN']) }, routesByAgency: { metra: new Set(['UP-N']) }, layers: { metra: { type: 'FeatureCollection', features } }, day: 'Weekday', period: 'pmPeak' }).flatMap(r => r.branches).find(b => b.headsign === 'Kenosha')!;
    expect(row.periodText).toBeUndefined();
    expect(stopRowHeadway(row, 'pmPeak')).toBe(30);
  });

  it('where the words would give another number, the row keeps its own', () => {
    const row = kenosha('CLYBOURN', stopFigure('CLYBOURN', 34));
    expect(row.periodText).toBeUndefined();
    expect(stopRowHeadway(row, 'pmPeak')).toBe(34);
  });

  it('a row that reads all the buses to its destination keeps their number (NJ Transit 107)', () => {
    const row = kenosha('CLYBOURN', p => { p.stopPeriodDeparturesToward = { CLYBOURN: { pmPeak: 15 } }; });
    expect(row.periodText).toBeUndefined();
    expect(stopRowHeadway(row, 'pmPeak')).toBe(15);
  });

  it('the added time moves no figure: the row still counts by its number on the route line and for live gaps', () => {
    const rows = rowsAt('CLYBOURN');
    const bare = rows.map(b => (b.wordsAddTime ? { ...b, periodText: undefined, wordsAddTime: undefined } : b));
    expect(rows.some(b => b.wordsAddTime)).toBe(true);
    expect(stopRouteLineHeadway(rows, 'pmPeak')).toBe(stopRouteLineHeadway(bare, 'pmPeak'));
    const own = rows.filter(b => b.headsign === 'Kenosha');
    expect(stopRouteDirectionGap(own, 'pmPeak')).toBe(30);
  });
});
