import { describe, expect, it } from 'vitest';
import { labelDirectionGroups } from '../../shared/directionLabel';
import { leadingDirection, signDirection } from '../../shared/signDirection';
import { processConfigKey } from '../agencyFeeds';
import { stampSignDirections } from '../signDirections';

// CIV-7708 (Strategy, 2026-12-27): at an agency switched on, a card names its directions as the buses are signed, per route and day,
// where every sign each way gives one compass word and the two are opposites. Otherwise the line's shape decides.
const line = (routeId: string, directionId: number, day: string, to: [number, number]) => ({
  type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [[0, 0], to] },
  properties: { routeId, routeShortName: routeId, directionId, day } as Record<string, unknown>,
});
// The shape alone says direction 0 is Eastbound and 1 Westbound.
const rows = (id: string, day = 'Weekday') => [line(id, 0, day, [1, 0.5]), line(id, 1, day, [-1, -0.5])];
const timetable = (id: string, signs: [string, 0 | 1, number][]) => ({
  routes: [[id, id]] as [string, string][], headsigns: signs.map(s => s[0]), trips: signs.map((s, i) => [0, i, s[2], []] as [number, number, number, number[]]), tripDirections: signs.map(s => s[1]),
});
const names = (features: ReturnType<typeof rows>, listed?: Record<string, string>) => [...labelDirectionGroups(features as never, [0, 1], listed)].sort((a, b) => a[0] - b[0]).map(x => x[1]);

describe("an agency's directions from its buses' signs (CIV-7708)", () => {
  it.each([
    ['TTC', '31', 'North - 31 Greenwood towards Greenwood Station', 'South - 31 Greenwood towards Queen & Eastern'],
    ['MiWay', '31', '31 N Ogden To City Centre', '31 S Ogden To Long Branch'],
    ['CapMetro', '105', '105 Downtown/University of Texas NB', '105 Westgate SB'],
  ])('%s %s says Northbound and Southbound', (_agency, id, north, south) => {
    const features = rows(id);
    expect(names(features)).toEqual(['Eastbound', 'Westbound']);
    expect(stampSignDirections(features, timetable(id, [[north, 0, 7], [south, 1, 7]]) as never)).toBe(2);
    expect(names(features)).toEqual(['Northbound', 'Southbound']);
  });

  it.each([
    ['a sign with no direction', [['10 N A', 0, 1], ['Depot', 0, 1], ['10 S B', 1, 1]]],
    ['two that are not opposites', [['10 N A', 0, 1], ['10 E B', 1, 1]]],
    ['one way with no trips', [['10 N A', 0, 1]]],
  ] as [string, [string, 0 | 1, number][]][])('%s leaves the shape to decide', (_what, signs) => {
    const features = rows('10');
    expect(stampSignDirections(features, timetable('10', signs) as never)).toBe(0);
    expect(names(features)).toEqual(['Eastbound', 'Westbound']);
  });

  it('each day reads its own signs', () => {
    const features = [...rows('10'), ...rows('10', 'Sunday')];
    expect(stampSignDirections(features, timetable('10', [['10 N A', 0, 1], ['10 S B', 1, 1], ['A', 0, 4], ['B', 1, 4]]) as never)).toBe(2);
    expect(features.map(f => f.properties.signDirection)).toEqual(['Northbound', 'Southbound', undefined, undefined]);
  });

  it('a listed name still wins', () => {
    const features = rows('10');
    stampSignDirections(features, timetable('10', [['10 N A', 0, 1], ['10 S B', 1, 1]]) as never);
    expect(names(features, { 0: 'Outbound', 1: 'Inbound' })).toEqual(['Outbound', 'Inbound']);
  });

  it('switching it on makes the next refresh rebuild the agency', () => {
    const agency = { slug: 'x', name: 'X' } as never as Parameters<typeof processConfigKey>[0];
    expect(processConfigKey({ ...agency, directionsFromSigns: true })).not.toBe(processConfigKey(agency));
  });

  it("the stop tags read only a sign's first word, as before", () => {
    expect(signDirection('105 Westgate SB', '105')).toBe('Southbound');
    expect(leadingDirection('105 Westgate SB')).toBeNull();
    expect(leadingDirection('10 N Bristol')).toBeNull();
  });
});
