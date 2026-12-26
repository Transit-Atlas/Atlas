import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { cardRowLines, cardRowReadings } from '../routeListRange';
import { routeFilterColourHeadway } from '../routeHeadwayFilter';
import { copyAsBefore, lineItself } from '../rowsAsBefore';
import notKnown from './fixtures/count-not-known-6775.json';
import ferry from './fixtures/steady-row-ferry-6775.json';

// CIV-6775 (found by the Studio chat in CIV-6520's dry run): the card is built again from copies where its trips can't be told, and the
// number for a row whose buses come evenly was written onto the copy, so the card said "Irregular" and the map lost the line's colour.
describe('a card built again as before', () => {
  const lines = () => (structuredClone(ferry)['mbta-Boat-F2H'] as unknown as { properties: ShapeProperties }[]);
  it('writes a steady row\'s number onto the line itself (MBTA\'s Hingham/Hull ferry to Long Wharf, weekday PM peak: every 48 min)', () => {
    const features = lines();
    normalizeRouteFilterFeatures(features as never);
    const inbound = features.map(f => f.properties).filter(p => p.steadyRowHeadwayByPeriod?.pmPeak != null);
    expect(inbound.map(p => [p.headsign, p.steadyRowHeadwayByPeriod!.pmPeak])).toEqual([['Long Wharf via Logan Airport', 48]]);
  });
  it('hands back the lines it was given, never copies', () => {
    const features = lines();
    normalizeRouteFilterFeatures(features as never);
    const given = features.map(f => f.properties);
    const read = cardRowLines(given, 'pmPeak');
    expect(read.length).toBeGreaterThan(0);
    for (const { feature } of read) expect(given).toContain(feature);
  });
  // The dry run's data, where the whole route is every 60 min or better; in the live data of 2026-12-25 it is 65, so the row says "Irregular".
  it('reads the ferry\'s row at every 48 min for the map, and draws its line at 48', () => {
    const features = lines();
    normalizeRouteFilterFeatures(features as never);
    const row = cardRowReadings(features.map(f => f.properties), 'pmPeak', true).find(r => r.feature.headsign === 'Long Wharf via Logan Airport')!;
    expect(row.value).toMatchObject({ displayH: 48, rowNoRegular: false });
    expect(routeFilterColourHeadway({ ...row.feature }, 'pmPeak')).toBe(48);
  });
  // The map's marks and the lists read rows this way; a copy here would lose what is written onto it (Bee-Line 6 to White Plains, Sunday 6-9 AM).
  it('hands the map and the lists the lines they gave, never copies', () => {
    const features = structuredClone(notKnown)['beeline-6'] as unknown as { properties: ShapeProperties }[];
    normalizeRouteFilterFeatures(features as never);
    const given = features.map(f => f.properties);
    for (const forMap of [undefined, true] as const) {
      const read = cardRowReadings(given, 'amPeak', forMap);
      expect(read.map(r => r.feature.headsign)).toContain('White Plains');
      for (const { feature } of read) expect(given).toContain(feature);
    }
  });
  it('knows which line a copy came from', () => {
    const line = { headsign: 'Downtown' } as ShapeProperties;
    expect(copyAsBefore(line)).toMatchObject({ headsign: 'Downtown', withoutTripWords: true });
    expect(lineItself(copyAsBefore(line))).toBe(line);
    expect(lineItself(line)).toBe(line);
  });
  it('leaves out a figure saved with the release, which may come from today\'s rules', () => {
    const line = { headsign: 'Downtown', directionReading: { pmPeak: { headline: 48 } } } as unknown as ShapeProperties;
    expect(copyAsBefore(line).directionReading).toBeUndefined();
    expect(line.directionReading).toBeDefined();
  });
});
