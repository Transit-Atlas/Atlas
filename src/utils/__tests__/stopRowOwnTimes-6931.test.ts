/**
 * CIV-6931: Metra's Heritage Corridor has three weekday afternoon trains to Joliet, the first at Summit 4:14 PM, Willow Springs 4:22 and
 * Lemont 4:31 (Metra's feed, January 13, 2027). The stop card read a bare "every 50 min" for 3-7 PM: its row dropped the direction's words
 * and never fell back to its own. It now says them, with that stop's own time.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { attachStopEdges, type AgencyStopEdges } from '../../../shared/stopEdges';
import { rowOwnWordsAtStop } from '../../../shared/stopEdgeWords';
import type { ShapeProperties } from '../../../shared/cardTypes';
import { buildStopRoutes, stopRouteDirectionGap, stopRouteLineHeadway, stopRowHeadway } from '../../../shared/stopRoutes';

type Props = Record<string, unknown>;
const { layer, edges } = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/metra-hc-weekday-civ6931.json'), 'utf8')) as { layer: GeoJSON.FeatureCollection; edges: AgencyStopEdges };
const joliet = (stop: string, change: (p: Props) => void = () => {}, file: AgencyStopEdges | null = edges) => {
  const features = structuredClone(layer.features);
  for (const f of features) change(f.properties as Props);
  const rows = buildStopRoutes({
    siblingIdsByAgency: { metra: new Set([stop]) },
    routesByAgency: { metra: new Set(['HC']) },
    layers: { metra: { type: 'FeatureCollection', features: attachStopEdges(features, file, [stop]) as GeoJSON.Feature[] } },
    day: 'Weekday',
    period: 'pmPeak',
  }).flatMap(r => r.branches);
  expect(rows.map(b => b.headsign)).toEqual(['Joliet']);
  return rows[0];
};
const perStop = (p: Props, key: string) => (p[key] as Record<string, Record<string, number>>);

describe('a stop row whose direction has other words says its own times (CIV-6931)', () => {
  it.each([['SUMMIT', '4:14 PM'], ['WILLOWSPRN', '4:22 PM'], ['LEMONT', '4:31 PM']])('%s: every 50 min from %s', (stop, time) => {
    expect(joliet(stop).periodText).toBe(`every 50 min from ${time}`);
  });

  it('a stop the data has no time of its own for keeps the bare number', () => {
    const row = joliet('SUMMIT', undefined, null);
    expect(row.periodText).toBeUndefined();
    expect(stopRowHeadway(row, 'pmPeak')).toBe(50);
  });

  it('where the words would give another number, the row keeps its own', () => {
    const row = joliet('SUMMIT', p => { perStop(p, 'stopOwnPeriodHeadways').SUMMIT.pmPeak = 55; });
    expect(row.periodText).toBeUndefined();
    expect(stopRowHeadway(row, 'pmPeak')).toBe(55);
  });

  it('a row that reads all the buses to its destination keeps their number (NJ Transit 107)', () => {
    const row = joliet('SUMMIT', p => { p.stopPeriodDeparturesToward = { SUMMIT: { pmPeak: 15 } }; });
    expect(row.periodText).toBeUndefined();
    expect(stopRowHeadway(row, 'pmPeak')).toBe(15);
  });

  it('a last bus within one wait of the period\'s end is no early end (TTC 96 at 11576: 10:56 PM, every 18, next 11:16)', () => {
    const row = { rowMeasuringStopEdge: { evening: { until: 1318, every: 18 } }, stopPeriodEdges: { here: { evening: [1153, 1376, 13] }, there: { evening: [1153, 1330, 13] } } } as unknown as ShapeProperties;
    expect(rowOwnWordsAtStop(row, 'evening', 'here', false)).toBeUndefined();
    expect(rowOwnWordsAtStop(row, 'evening', 'there', false)).toEqual({ until: 1330, every: 18 });
  });

  it('a lone trip moves a first bus, never a change of pace (TTC 45 at 4302: every 10 from 7:55 AM, a lone trip at 7:28)', () => {
    const at = (edge: object) => rowOwnWordsAtStop({ rowMeasuringStopEdge: { amPeak: edge } } as unknown as ShapeProperties, 'amPeak', 'here', true, new Set([448]));
    expect(at({ from: 475, every: 10, before: 27 })).toEqual({ from: 475, every: 10, before: 27 });
    expect(at({ from: 475, every: 10 })).toEqual({ from: 448, every: 10 });
  });

  it('the added time moves no figure: the row still counts by its number for live gaps and the route line', () => {
    const row = joliet('LEMONT');
    expect(row.wordsAddTime).toBe(true);
    expect(stopRouteDirectionGap([row], 'pmPeak')).toBe(50);
    expect(stopRouteLineHeadway([row], 'pmPeak')).toBe(stopRouteLineHeadway([{ ...row, periodText: undefined }], 'pmPeak'));
  });
});
