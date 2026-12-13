import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { renameRoutes, type RouteRename } from '../route-renames';
import type { GtfsData } from '../../../types/gtfs';

const gtfs = (routes: Array<[string, string, string]>) =>
  ({ routes: routes.map(([route_id, route_short_name, route_long_name]) => ({ route_id, route_short_name, route_long_name, route_type: 3 })) }) as unknown as GtfsData;
const config = (slug: string) => JSON.parse(readFileSync(new URL(`../../../config/agencies/${slug}.json`, import.meta.url), 'utf8')) as { routeRenames: RouteRename[] };

describe('hand-checked route name fixes (CIV-2237)', () => {
  it('takes LakeXpress\'s number out of the long name where the short name is "Route", and leaves other routes alone', () => {
    const renames: RouteRename[] = [{ routeId: '4', from: { shortName: 'Route', longName: '4 Altoona to Zellwood' }, to: { shortName: '4', longName: 'Altoona to Zellwood' } }];
    const out = renameRoutes(gtfs([['4', 'Route', '4 Altoona to Zellwood'], ['27', '27', 'Express Leesburg to Clermont']]), renames);
    expect(out.gtfs.routes.map(r => [r.route_short_name, r.route_long_name])).toEqual([['4', 'Altoona to Zellwood'], ['27', 'Express Leesburg to Clermont']]);
    expect(out.renamed).toBe(1);
    expect(out.stale).toEqual([]);
  });

  it('leaves a route as published once the feed no longer gives the listed names, and reports the entry as stale', () => {
    const renames: RouteRename[] = [{ routeId: '4', from: { shortName: 'Route', longName: '4 Altoona to Zellwood' }, to: { shortName: '4', longName: 'Altoona to Zellwood' } }];
    const out = renameRoutes(gtfs([['4', '4', 'Altoona to Zellwood']]), renames);
    expect(out.gtfs.routes[0].route_short_name).toBe('4');
    expect(out.renamed).toBe(0);
    expect(out.stale.map(r => r.routeId)).toEqual(['4']);
  });

  it('each agency lists one entry per route, and names only from the feed', () => {
    for (const slug of ['danville-va', 'lakexpress', 'stjoseph-mo']) {
      const { routeRenames } = config(slug);
      const ids = routeRenames.map(r => r.routeId);
      expect(new Set(ids).size).toBe(ids.length);
      for (const r of routeRenames) expect(`${r.from.shortName} ${r.from.longName}`).toContain(r.to.shortName);
    }
  });

  it('Danville: a bus number\'s two loops read as their own lines, and the two buses on one loop read as one line', () => {
    const { routeRenames } = config('danville-va');
    const lines = new Map<string, string[]>();
    for (const r of routeRenames) lines.set(r.to.shortName, [...(lines.get(r.to.shortName) ?? []), r.from.shortName]);
    expect(lines.get('North Main')).toEqual(expect.arrayContaining(['1', '4']));
    expect(lines.get('Kemper Road - DCC')).toEqual(['1']);
  });

  it('Lewiston/Asotin: routes read as the agency names them on ridethevalley.org/routes (CIV-3162)', () => {
    const { routeRenames } = config('lewiston-asotin');
    expect(routeRenames.map(r => r.to.shortName)).toEqual([
      'Blue Line Route 1', 'Blue Line Route 2', 'Green Line Route 1', 'Green Line Route 2',
      'Red Line Route 1', 'Red Line Route 2', 'East Route', 'West Route',
    ]);
    expect(new Set(routeRenames.map(r => r.routeId)).size).toBe(routeRenames.length);
  });

  it('St. Joseph: every run of a line reads as the line', () => {
    const { routeRenames } = config('stjoseph-mo');
    const run = (sn: string) => routeRenames.find(r => r.from.shortName === sn)?.to.shortName;
    expect([run('1 A'), run('1 C SAT'), run('2/7 B'), run('5/8 D SAT')]).toEqual(['1', '1', '2/7', '5/8']);
  });
  it('LAX FlyAway: each direction route folds into its line, the to-LAX trips direction 0 and the from-LAX trips direction 1 (CIV-4838)', () => {
    const { routeRenames } = config('lax-flyaway');
    const feed = {
      ...gtfs([['TL-1', 'VN to LAX', 'FlyAway - Van Nuys to LAX'], ['TL-5', 'LAX to VN', 'FlyAway - LAX to Van Nuys'], ['TL-2', 'US to LAX', 'FlyAway - Union Station to LAX'], ['TL-6', 'LAX to US', 'FlyAway - LAX to Union Station']]),
      trips: [['a', 'TL-1'], ['b', 'TL-5'], ['c', 'TL-2'], ['d', 'TL-6']].map(([trip_id, route_id]) => ({ trip_id, route_id, service_id: 'TL-11', direction_id: '0' })),
    } as unknown as GtfsData;
    const { gtfs: out, renamed, merged, stale } = renameRoutes(feed, routeRenames);
    expect([renamed, merged, stale.length]).toEqual([4, 2, 0]);
    expect(out.routes!.map(r => [r.route_id, r.route_short_name])).toEqual([['TL-1', 'Van Nuys'], ['TL-2', 'Union Station']]);
    expect(out.trips!.map(t => [t.trip_id, t.route_id, t.direction_id])).toEqual([['a', 'TL-1', '0'], ['b', 'TL-1', '1'], ['c', 'TL-2', '0'], ['d', 'TL-2', '1']]);
  });
  it('a direction is set only by an entry that matches the feed', () => {
    const feed = { ...gtfs([['R1', 'A', 'B']]), trips: [{ trip_id: 't', route_id: 'R1', direction_id: '0' }] } as unknown as GtfsData;
    const { gtfs: out } = renameRoutes(feed, [{ routeId: 'R1', from: { shortName: 'A', longName: 'X' }, to: { shortName: 'Y', longName: '' }, directionId: '1' }]);
    expect(out.trips![0].direction_id).toBe('0');
  });
});
